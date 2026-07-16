import { NextRequest, NextResponse } from "next/server";

import {
  handleRouteError,
  parseJsonBody,
  readLiteral,
} from "@/lib/server/api";
import { discoverCompileTargets } from "@/lib/server/compile-targets";
import {
  loadProjectConfig,
  updateProjectCoreSettings,
  updateProjectZoteroSettings,
} from "@/lib/server/project-config";
import type {
  TexforgeZoteroConfig,
  ZoteroLibraryType,
} from "@/lib/project/config";
import { resolvePreferredActiveWorkspaceRoot } from "@/lib/server/workspace";

export async function GET(req: NextRequest) {
  try {
    const { workspaceRoot } = await resolvePreferredActiveWorkspaceRoot(req.cookies);
    const project = await loadProjectConfig(workspaceRoot);
    const compileTargets = await discoverCompileTargets({
      preferredTarget: project.config.mainFile,
      workspaceRoot,
    });

    return NextResponse.json({
      ...project,
      compileTargets,
    });
  } catch (error) {
    return handleRouteError(error, "Unable to load the project configuration.");
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await parseJsonBody(req);
    const action = readLiteral(body, "action", [
      "update-project-settings",
      "update-zotero-settings",
    ]);
    const { workspaceRoot } = await resolvePreferredActiveWorkspaceRoot(req.cookies);

    if (action === "update-zotero-settings") {
      const settings = readZoteroSettings(body);
      await updateProjectZoteroSettings(settings, workspaceRoot);
    } else if (action === "update-project-settings") {
      await updateProjectCoreSettings(
        {
          mainFile: readNullableTrimmedString(body.mainFile) ?? undefined,
          pdfFile: readNullableTrimmedString(body.pdfFile) ?? undefined,
          projectName: readNullableTrimmedString(body.projectName) ?? undefined,
        },
        workspaceRoot
      );
    }

    const project = await loadProjectConfig(workspaceRoot);
    const compileTargets = await discoverCompileTargets({
      preferredTarget: project.config.mainFile,
      workspaceRoot,
    });

    return NextResponse.json({
      ...project,
      compileTargets,
      message:
        action === "update-project-settings"
          ? "Updated project settings."
          : "Updated Zotero settings.",
      ok: true,
    });
  } catch (error) {
    return handleRouteError(error, "Unable to update the project configuration.");
  }
}

function readZoteroSettings(body: Record<string, unknown>): TexforgeZoteroConfig {
  return {
    apiKey: readNullableTrimmedString(body.apiKey),
    betterBibtexExportPaths: readStringArray(body.betterBibtexExportPaths),
    libraryId: readNullableTrimmedString(body.libraryId),
    libraryLabel: readNullableTrimmedString(body.libraryLabel),
    libraryType: readLiteralValue<ZoteroLibraryType>(body.libraryType, [
      "user",
      "group",
    ]),
  };
}

function readStringArray(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function readNullableTrimmedString(value: unknown) {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value !== "string") {
    return null;
  }

  const trimmedValue = value.trim();
  return trimmedValue.length > 0 ? trimmedValue : null;
}

function readLiteralValue<T extends string>(
  value: unknown,
  allowed: readonly T[]
) {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    return allowed[0];
  }

  return value as T;
}

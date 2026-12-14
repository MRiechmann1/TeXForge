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
  LatexBibliographyMode,
  LatexBuildFeatureMode,
  LatexEngine,
  LatexExportHandlingMode,
  TexforgeBuildConfig,
  TexforgeExportConfig,
  TexforgeZoteroConfig,
  ZoteroLibraryType,
} from "@/lib/project/config";
import {
  assertActiveWorkspaceProject,
  hasActiveWorkspaceProject,
  resolvePreferredActiveWorkspaceRoot,
} from "@/lib/server/workspace";

export async function GET(req: NextRequest) {
  try {
    const { projects, workspacePath, workspaceRoot } =
      await resolvePreferredActiveWorkspaceRoot(req.cookies);
    const project = await loadProjectConfig(workspaceRoot);
    const compileTargets = hasActiveWorkspaceProject(workspacePath, projects)
      ? await discoverCompileTargets({
          preferredTarget: project.config.mainFile,
          workspaceRoot,
        })
      : [];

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
    const { projects, workspacePath, workspaceRoot } =
      await resolvePreferredActiveWorkspaceRoot(req.cookies);
    assertActiveWorkspaceProject(workspacePath, projects);

    if (action === "update-zotero-settings") {
      const settings = readZoteroSettings(body);
      await updateProjectZoteroSettings(settings, workspaceRoot);
    } else if (action === "update-project-settings") {
      await updateProjectCoreSettings(
        {
          build: readBuildSettings(body.build),
          export: readExportSettings(body.export),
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

function readExportSettings(value: unknown) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }

  const input = value as Record<keyof TexforgeExportConfig, unknown>;
  const settings: Partial<TexforgeExportConfig> = {};

  if (typeof input.includeReviewComments === "boolean") {
    settings.includeReviewComments = input.includeReviewComments;
  }

  for (const key of ["codeBlocks", "comments", "equations", "figures", "tables"] as const) {
    const mode = readOptionalExportMode(input[key]);

    if (!mode) {
      continue;
    }

    switch (key) {
      case "codeBlocks":
        settings.codeBlocks = mode;
        break;
      case "comments":
        settings.comments = mode;
        break;
      case "equations":
        settings.equations = mode;
        break;
      case "figures":
        settings.figures = mode;
        break;
      case "tables":
        settings.tables = mode;
        break;
    }
  }

  return settings;
}

function readOptionalExportMode(value: unknown): LatexExportHandlingMode | undefined {
  if (
    value === "placeholder" ||
    value === "preserve" ||
    value === "remove" ||
    value === "simplify"
  ) {
    return value;
  }

  return undefined;
}

function readBuildSettings(value: unknown) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }

  const input = value as Record<string, unknown>;
  const settings: Partial<
    Pick<
      TexforgeBuildConfig,
      "bibliography" | "engine" | "glossaries" | "index" | "timeoutMs"
    >
  > = {};

  if (
    input.engine === "pdflatex" ||
    input.engine === "xelatex" ||
    input.engine === "lualatex"
  ) {
    settings.engine = input.engine as LatexEngine;
  }

  if (
    input.glossaries === "auto" ||
    input.glossaries === "enabled" ||
    input.glossaries === "disabled"
  ) {
    settings.glossaries = input.glossaries as LatexBuildFeatureMode;
  }

  if (
    input.index === "auto" ||
    input.index === "enabled" ||
    input.index === "disabled"
  ) {
    settings.index = input.index as LatexBuildFeatureMode;
  }

  if (
    input.bibliography === "auto" ||
    input.bibliography === "biber" ||
    input.bibliography === "bibtex" ||
    input.bibliography === "disabled"
  ) {
    settings.bibliography = input.bibliography as LatexBibliographyMode;
  }

  if (typeof input.timeoutMs === "number" && Number.isFinite(input.timeoutMs)) {
    settings.timeoutMs = Math.trunc(input.timeoutMs);
  }

  return settings;
}

function readZoteroSettings(
  body: Record<string, unknown>
): TexforgeZoteroConfig & { preserveExistingApiKey?: boolean } {
  return {
    apiKey: readNullableTrimmedString(body.apiKey),
    betterBibtexExportPaths: readStringArray(body.betterBibtexExportPaths),
    libraryId: readNullableTrimmedString(body.libraryId),
    libraryLabel: readNullableTrimmedString(body.libraryLabel),
    libraryType: readLiteralValue<ZoteroLibraryType>(body.libraryType, [
      "user",
      "group",
    ]),
    preserveExistingApiKey: body.preserveExistingApiKey === true,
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

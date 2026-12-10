import { readFile } from "fs/promises";

import { NextRequest, NextResponse } from "next/server";

import { handleRouteError, parseOptionalJsonBody, readLiteral } from "@/lib/server/api";
import { resolveProjectZoteroConfig } from "@/lib/server/project-config";
import {
  listWorkspaceEntries,
  resolvePreferredActiveWorkspaceRoot,
  resolveWorkspacePath,
} from "@/lib/server/workspace";
import { fetchZoteroItems } from "@/lib/server/zotero";

type WorkspaceLabel = {
  path: string;
  value: string;
};

type WorkspaceGlossaryKey = {
  path: string;
  value: string;
};

type WorkspaceCustomCommand = {
  path: string;
  value: string;
};

export async function POST(req: NextRequest) {
  try {
    const body = await parseOptionalJsonBody(req);
    const action = readLiteral(body, "action", [
      "workspace-index",
      "zotero-search",
    ]);
    const { workspaceRoot } = await resolvePreferredActiveWorkspaceRoot(req.cookies);

    if (action === "workspace-index") {
      const index = await scanWorkspaceAssistIndex(workspaceRoot);

      return NextResponse.json({
        index,
        ok: true,
      });
    }

    const zoteroConfig = await resolveProjectZoteroConfig(workspaceRoot);
    const query =
      typeof body.query === "string" && body.query.trim().length > 0
        ? body.query.trim()
        : null;
    const limit =
      typeof body.limit === "number" && Number.isFinite(body.limit) && body.limit > 0
        ? Math.min(12, Math.floor(body.limit))
        : 8;
    const items = query
      ? await fetchZoteroItems(zoteroConfig, {
          limit,
          query,
        })
      : [];

    return NextResponse.json({
      items,
      ok: true,
    });
  } catch (error) {
    return handleRouteError(error, "Unable to prepare editor completions.");
  }
}

async function scanWorkspaceAssistIndex(workspaceRoot: string) {
  const entries = await listWorkspaceEntries(workspaceRoot);
  const texFiles = entries.filter(
    (entry) =>
      entry.kind === "file" &&
      [".tex", ".sty", ".cls"].includes(entry.extension.toLowerCase()) &&
      entry.size <= 512 * 1024
  );
  const labels: WorkspaceLabel[] = [];
  const seenLabels = new Set<string>();
  const glossaryKeys: WorkspaceGlossaryKey[] = [];
  const seenGlossary = new Set<string>();
  const customCommands: WorkspaceCustomCommand[] = [];
  const seenCommands = new Set<string>();

  for (const file of texFiles) {
    const { resolvedPath } = resolveWorkspacePath(file.path, { workspaceRoot });
    let content: string;

    try {
      content = await readFile(resolvedPath, "utf8");
    } catch {
      continue;
    }

    const labelPattern = /\\label\{([^}]+)\}/g;
    let match: RegExpExecArray | null = null;

    while ((match = labelPattern.exec(content)) !== null) {
      const value = match[1]?.trim();

      if (!value || seenLabels.has(value)) {
        continue;
      }

      seenLabels.add(value);
      labels.push({ path: file.path, value });
    }

    const glossaryPattern =
      /\\(?:(?:long)?newglossaryentry|newacronym|newabbreviation|newdualentry)(?:\[[^\]]*\])*\{([^}]+)\}/g;
    while ((match = glossaryPattern.exec(content)) !== null) {
      const value = match[1]?.trim();

      if (!value || seenGlossary.has(value)) {
        continue;
      }

      seenGlossary.add(value);
      glossaryKeys.push({ path: file.path, value });
    }

    const commandPattern =
      /\\(?:(?:re|provide)?newcommand\*?|DeclareMathOperator\*?)\s*\{?(\\[A-Za-z@]+)\}?/g;
    while ((match = commandPattern.exec(content)) !== null) {
      const value = match[1]?.trim();

      if (!value || seenCommands.has(value)) {
        continue;
      }

      seenCommands.add(value);
      customCommands.push({ path: file.path, value });
    }
  }

  return {
    customCommands: customCommands.sort((a, b) => a.value.localeCompare(b.value)),
    glossaryKeys: glossaryKeys.sort((a, b) => a.value.localeCompare(b.value)),
    labels: labels.sort((left, right) => left.value.localeCompare(right.value)),
  };
}

import { readFile } from "fs/promises";

import { NextRequest, NextResponse } from "next/server";

import { handleRouteError, parseOptionalJsonBody, readLiteral } from "@/lib/server/api";
import { loadProjectConfig } from "@/lib/server/project-config";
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

export async function POST(req: NextRequest) {
  try {
    const body = await parseOptionalJsonBody(req);
    const action = readLiteral(body, "action", [
      "workspace-index",
      "zotero-search",
    ]);
    const { workspaceRoot } = await resolvePreferredActiveWorkspaceRoot(req.cookies);

    if (action === "workspace-index") {
      const labels = await scanWorkspaceLabels(workspaceRoot);

      return NextResponse.json({
        index: { labels },
        ok: true,
      });
    }

    const project = await loadProjectConfig(workspaceRoot);
    const query =
      typeof body.query === "string" && body.query.trim().length > 0
        ? body.query.trim()
        : null;
    const limit =
      typeof body.limit === "number" && Number.isFinite(body.limit) && body.limit > 0
        ? Math.min(12, Math.floor(body.limit))
        : 8;
    const items = query
      ? await fetchZoteroItems(project.config.bibliography.zotero, {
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

async function scanWorkspaceLabels(workspaceRoot: string) {
  const entries = await listWorkspaceEntries(workspaceRoot);
  const texFiles = entries.filter(
    (entry) =>
      entry.kind === "file" &&
      [".tex", ".sty", ".cls"].includes(entry.extension.toLowerCase()) &&
      entry.size <= 512 * 1024
  );
  const labels: WorkspaceLabel[] = [];
  const seen = new Set<string>();

  for (const file of texFiles) {
    const { resolvedPath } = resolveWorkspacePath(file.path, { workspaceRoot });
    const content = await readFile(resolvedPath, "utf8");
    const pattern = /\\label\{([^}]+)\}/g;
    let match: RegExpExecArray | null = null;

    while ((match = pattern.exec(content)) !== null) {
      const value = match[1]?.trim();

      if (!value || seen.has(value)) {
        continue;
      }

      seen.add(value);
      labels.push({
        path: file.path,
        value,
      });
    }
  }

  return labels.sort((left, right) => left.value.localeCompare(right.value));
}

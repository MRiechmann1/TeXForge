import { readFile } from "fs/promises";
import path from "path";

import { listWorkspaceEntries } from "@/lib/server/workspace";

const DOCUMENT_CLASS_PATTERN = /\\documentclass(?:\[[^\]]*\])?\s*\{/;

export async function discoverCompileTargets(options: {
  preferredTarget?: string;
  workspaceRoot: string;
}) {
  const entries = await listWorkspaceEntries(options.workspaceRoot);
  const texFiles = entries
    .filter((entry) => entry.kind === "file" && entry.extension.toLowerCase() === ".tex")
    .map((entry) => entry.path)
    .sort((left, right) => left.localeCompare(right));

  const candidates = new Set<string>();

  if (
    options.preferredTarget &&
    texFiles.includes(options.preferredTarget)
  ) {
    candidates.add(options.preferredTarget);
  }

  for (const filePath of texFiles) {
    const content = await readFile(
      path.join(options.workspaceRoot, filePath),
      "utf8"
    ).catch(() => "");

    if (DOCUMENT_CLASS_PATTERN.test(content)) {
      candidates.add(filePath);
    }
  }

  if (candidates.size === 0) {
    const fallbackTarget =
      options.preferredTarget && texFiles.includes(options.preferredTarget)
        ? options.preferredTarget
        : texFiles[0];

    if (fallbackTarget) {
      candidates.add(fallbackTarget);
    }
  }

  return [...candidates];
}

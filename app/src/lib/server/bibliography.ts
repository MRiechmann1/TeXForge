import { readFile } from "fs/promises";

import { loadProjectConfig } from "@/lib/server/project-config";
import {
  listWorkspaceEntries,
  resolveWorkspacePath,
} from "@/lib/server/workspace";
import type {
  BibliographyEntry,
  BibliographyFile,
  BibliographyIndex,
  BibliographyIssue,
  WorkspaceFile,
} from "@/lib/workspace/types";

const ENTRY_START_PATTERN = /@([A-Za-z]+)\s*[{(]\s*([^,\s]+)\s*,/g;
const CITATION_PATTERN = /\\[A-Za-z]*cite[A-Za-z]*(?:\s*\[[^\]]*\]){0,2}\s*\{([^}]+)\}/g;
const FIELD_PATTERN = /([A-Za-z][A-Za-z0-9_-]*)\s*=\s*/g;
const VENUE_FIELDS = ["journaltitle", "journal", "booktitle", "publisher"];

export async function indexBibliography(options: {
  workspaceRoot: string;
}): Promise<BibliographyIndex> {
  const entries = await listWorkspaceEntries(options.workspaceRoot);
  const bibliographyFiles = await selectBibliographyFiles(
    entries.filter(
      (entry): entry is WorkspaceFile =>
        entry.kind === "file" && entry.extension.toLowerCase() === ".bib"
    ),
    options.workspaceRoot
  );
  const indexedFiles: BibliographyFile[] = [];
  const indexedEntries: BibliographyEntry[] = [];
  const issues: BibliographyIssue[] = [];

  for (const file of bibliographyFiles) {
    const { resolvedPath } = resolveWorkspacePath(file.path, {
      workspaceRoot: options.workspaceRoot,
    });
    const content = await readFile(resolvedPath, "utf8");
    const bibliography = parseBibliographyEntries(content, file.path);

    indexedFiles.push({
      entries: bibliography.entries.length,
      path: file.path,
    });
    indexedEntries.push(...bibliography.entries);
    issues.push(...bibliography.issues);
  }

  indexedEntries.sort((left, right) =>
    left.citationKey.localeCompare(right.citationKey)
  );
  issues.push(...findDuplicateCitationKeys(indexedEntries));
  issues.push(
    ...(await findMissingCitationKeys(
      entries.filter(
        (entry): entry is WorkspaceFile =>
          entry.kind === "file" && entry.extension.toLowerCase() === ".tex"
      ),
      indexedEntries,
      options.workspaceRoot
    ))
  );

  return {
    entries: indexedEntries,
    files: indexedFiles.sort((left, right) => left.path.localeCompare(right.path)),
    generatedAt: new Date().toISOString(),
    issues: issues.sort((left, right) => {
      const pathComparison = left.path.localeCompare(right.path);
      return pathComparison === 0 ? left.line - right.line : pathComparison;
    }),
    totalEntries: indexedEntries.length,
    totalFiles: indexedFiles.length,
    totalIssues: issues.length,
  };
}

export function parseBibliographyEntries(
  content: string,
  filePath: string
): { entries: BibliographyEntry[]; issues: BibliographyIssue[] } {
  const entries: BibliographyEntry[] = [];
  const issues: BibliographyIssue[] = [];
  const contentWithoutComments = stripLineComments(content);
  let match: RegExpExecArray | null;

  ENTRY_START_PATTERN.lastIndex = 0;

  while ((match = ENTRY_START_PATTERN.exec(contentWithoutComments)) !== null) {
    const entryType = match[1].toLowerCase();
    const citationKey = match[2].trim();

    if (entryType === "comment" || entryType === "preamble" || entryType === "string") {
      continue;
    }

    const openingOffset = match[0].search(/[({]/);
    const openingIndex = match.index + openingOffset;
    const closingIndex = findEntryClose(contentWithoutComments, openingIndex);

    if (closingIndex === -1) {
      issues.push({
        citationKey,
        kind: "malformed-entry",
        line: countLines(contentWithoutComments.slice(0, match.index)),
        message: `BibTeX entry "${citationKey}" is missing its closing delimiter.`,
        path: filePath,
        severity: "error",
      });
      continue;
    }

    const bodyStart = match.index + match[0].length;
    const body = contentWithoutComments.slice(bodyStart, closingIndex);
    const fields = parseBibFields(body);
    const venue =
      VENUE_FIELDS.map((fieldName) => fields[fieldName]).find(Boolean) ?? null;

    entries.push({
      authors: parseAuthorList(fields.author ?? fields.editor ?? ""),
      citationKey,
      doi: fields.doi ?? null,
      entryType,
      fields,
      line: countLines(contentWithoutComments.slice(0, match.index)),
      path: filePath,
      title: fields.title ?? null,
      venue,
      year: fields.year ?? fields.date ?? null,
    });

    ENTRY_START_PATTERN.lastIndex = closingIndex + 1;
  }

  return { entries, issues };
}

async function selectBibliographyFiles(
  discoveredFiles: WorkspaceFile[],
  workspaceRoot: string
) {
  const project = await loadProjectConfig(workspaceRoot);
  const configuredSources = new Set(project.config.bibliography.sources);

  if (configuredSources.size === 0) {
    return discoveredFiles;
  }

  return discoveredFiles.filter((file) => configuredSources.has(file.path));
}

function parseBibFields(body: string) {
  const fields: Record<string, string> = {};
  let match: RegExpExecArray | null;

  FIELD_PATTERN.lastIndex = 0;

  while ((match = FIELD_PATTERN.exec(body)) !== null) {
    const fieldName = match[1].toLowerCase();
    const valueStart = FIELD_PATTERN.lastIndex;
    const parsedValue = readBibValue(body, valueStart);

    if (!parsedValue) {
      continue;
    }

    fields[fieldName] = normalizeBibValue(parsedValue.value);
    FIELD_PATTERN.lastIndex = parsedValue.endIndex;
  }

  return fields;
}

function findDuplicateCitationKeys(entries: BibliographyEntry[]): BibliographyIssue[] {
  const entriesByKey = new Map<string, BibliographyEntry[]>();

  entries.forEach((entry) => {
    const key = entry.citationKey.toLowerCase();
    const matchingEntries = entriesByKey.get(key) ?? [];
    matchingEntries.push(entry);
    entriesByKey.set(key, matchingEntries);
  });

  return [...entriesByKey.values()]
    .filter((matchingEntries) => matchingEntries.length > 1)
    .flatMap((matchingEntries) =>
      matchingEntries.map((entry) => ({
        citationKey: entry.citationKey,
        kind: "duplicate-key" as const,
        line: entry.line,
        message: `Citation key "${entry.citationKey}" is duplicated.`,
        path: entry.path,
        severity: "error" as const,
      }))
    );
}

async function findMissingCitationKeys(
  texFiles: WorkspaceFile[],
  bibliographyEntries: BibliographyEntry[],
  workspaceRoot: string
): Promise<BibliographyIssue[]> {
  const knownKeys = new Set(
    bibliographyEntries.map((entry) => entry.citationKey.toLowerCase())
  );
  const issues: BibliographyIssue[] = [];

  for (const file of texFiles) {
    const { resolvedPath } = resolveWorkspacePath(file.path, { workspaceRoot });
    const content = await readFile(resolvedPath, "utf8");

    findCitationReferences(content, file.path).forEach((reference) => {
      if (reference.citationKey === "*" || knownKeys.has(reference.citationKey.toLowerCase())) {
        return;
      }

      issues.push({
        citationKey: reference.citationKey,
        kind: "missing-key",
        line: reference.line,
        message: `Citation key "${reference.citationKey}" is not present in the bibliography index.`,
        path: file.path,
        severity: "warning",
      });
    });
  }

  return issues;
}

function findCitationReferences(content: string, filePath: string) {
  const references: Array<{ citationKey: string; line: number; path: string }> = [];
  const contentWithoutComments = stripLineComments(content);
  let match: RegExpExecArray | null;

  CITATION_PATTERN.lastIndex = 0;

  while ((match = CITATION_PATTERN.exec(contentWithoutComments)) !== null) {
    const line = countLines(contentWithoutComments.slice(0, match.index));
    const keys = match[1]
      .split(",")
      .map((key) => key.trim())
      .filter(Boolean);

    keys.forEach((citationKey) => {
      references.push({
        citationKey,
        line,
        path: filePath,
      });
    });
  }

  return references;
}

function readBibValue(body: string, startIndex: number) {
  const index = skipWhitespace(body, startIndex);

  if (body[index] === "{") {
    return readDelimitedValue(body, index, "{", "}");
  }

  if (body[index] === '"') {
    return readQuotedValue(body, index);
  }

  const endIndex = findBareValueEnd(body, index);

  return {
    endIndex,
    value: body.slice(index, endIndex),
  };
}

function readDelimitedValue(
  body: string,
  startIndex: number,
  openCharacter: string,
  closeCharacter: string
) {
  let depth = 0;
  let escaped = false;

  for (let index = startIndex; index < body.length; index += 1) {
    const char = body[index];

    if (escaped) {
      escaped = false;
      continue;
    }

    if (char === "\\") {
      escaped = true;
      continue;
    }

    if (char === openCharacter) {
      depth += 1;
      continue;
    }

    if (char === closeCharacter) {
      depth -= 1;

      if (depth === 0) {
        return {
          endIndex: index + 1,
          value: body.slice(startIndex + 1, index),
        };
      }
    }
  }

  return null;
}

function readQuotedValue(body: string, startIndex: number) {
  let escaped = false;

  for (let index = startIndex + 1; index < body.length; index += 1) {
    const char = body[index];

    if (escaped) {
      escaped = false;
      continue;
    }

    if (char === "\\") {
      escaped = true;
      continue;
    }

    if (char === '"') {
      return {
        endIndex: index + 1,
        value: body.slice(startIndex + 1, index),
      };
    }
  }

  return null;
}

function findBareValueEnd(body: string, startIndex: number) {
  const commaIndex = body.indexOf(",", startIndex);
  return commaIndex === -1 ? body.length : commaIndex;
}

function skipWhitespace(value: string, startIndex: number) {
  let index = startIndex;

  while (/\s/.test(value[index] ?? "")) {
    index += 1;
  }

  return index;
}

function findEntryClose(content: string, openingIndex: number) {
  const openCharacter = content[openingIndex];
  const closeCharacter = openCharacter === "(" ? ")" : "}";
  let depth = 0;
  let escaped = false;

  for (let index = openingIndex; index < content.length; index += 1) {
    const char = content[index];

    if (escaped) {
      escaped = false;
      continue;
    }

    if (char === "\\") {
      escaped = true;
      continue;
    }

    if (char === openCharacter) {
      depth += 1;
      continue;
    }

    if (char === closeCharacter) {
      depth -= 1;

      if (depth === 0) {
        return index;
      }
    }
  }

  return -1;
}

function normalizeBibValue(value: string) {
  return value
    .replace(/\s+/g, " ")
    .replace(/[{}]/g, "")
    .trim();
}

function parseAuthorList(value: string) {
  if (!value.trim()) {
    return [];
  }

  return value
    .split(/\s+and\s+/i)
    .map((author) => normalizeBibValue(author))
    .filter(Boolean);
}

function stripLineComments(value: string) {
  return value
    .split(/\r?\n/)
    .map((line) => {
      const commentIndex = findUnescapedPercent(line);
      return commentIndex === -1 ? line : line.slice(0, commentIndex);
    })
    .join("\n");
}

function findUnescapedPercent(line: string) {
  let backslashCount = 0;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];

    if (char === "\\") {
      backslashCount += 1;
      continue;
    }

    if (char === "%" && backslashCount % 2 === 0) {
      return index;
    }

    backslashCount = 0;
  }

  return -1;
}

function countLines(value: string) {
  return value.length === 0 ? 1 : value.split(/\r?\n/).length;
}

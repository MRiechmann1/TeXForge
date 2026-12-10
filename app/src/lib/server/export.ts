import { readFile } from "fs/promises";
import path from "path";

import { GENERATED_EXTENSIONS } from "@/features/workspace/workspace-defaults";
import {
  createLlmLatexExport,
  createReadableLatexExport,
  prepareLatexReviewExport,
  type LatexExportReviewThread,
  type LatexExportFormat,
  type LatexReviewExportMarker,
} from "@/lib/latex-export";
import type { TexforgeExportConfig } from "@/lib/project/config";
import { listWorkspaceEntries, resolveWorkspacePath } from "@/lib/server/workspace";
import type { WorkspaceFile } from "@/lib/workspace/types";

const crc32Table = new Uint32Array(256).map((_, index) => {
  let value = index;

  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }

  return value >>> 0;
});

function sanitizeDownloadName(value: string) {
  const normalized = value
    .trim()
    .replaceAll(/[<>:"/\\|?*\x00-\x1f]+/g, "-")
    .replaceAll(/\s+/g, "-")
    .replaceAll(/-+/g, "-")
    .replaceAll(/^-|-$/g, "")
    .toLowerCase();

  return normalized || "texforge-project";
}

function createDosDateTime(date: Date) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((Math.floor(date.getSeconds() / 2) & 0x1f) << 0);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);

  return { dosDate, dosTime };
}

function crc32(buffer: Buffer) {
  let value = 0xffffffff;

  for (const byte of buffer) {
    value = crc32Table[(value ^ byte) & 0xff] ^ (value >>> 8);
  }

  return (value ^ 0xffffffff) >>> 0;
}

function createZipArchive(
  files: Array<{ content: Buffer; modifiedAt?: Date; path: string }>
) {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const fileNameBuffer = Buffer.from(file.path.replaceAll("\\", "/"), "utf8");
    const content = file.content;
    const { dosDate, dosTime } = createDosDateTime(file.modifiedAt ?? new Date());
    const checksum = crc32(content);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(content.length, 18);
    localHeader.writeUInt32LE(content.length, 22);
    localHeader.writeUInt16LE(fileNameBuffer.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(content.length, 20);
    centralHeader.writeUInt32LE(content.length, 24);
    centralHeader.writeUInt16LE(fileNameBuffer.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    localParts.push(localHeader, fileNameBuffer, content);
    centralParts.push(centralHeader, fileNameBuffer);

    offset += localHeader.length + fileNameBuffer.length + content.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(files.length, 8);
  endRecord.writeUInt16LE(files.length, 10);
  endRecord.writeUInt32LE(centralDirectory.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, endRecord]);
}

export async function createWorkspaceZip(options: {
  includeBuildOutputs: boolean;
  projectLabel: string;
  workspaceRoot: string;
}) {
  const entries = await listWorkspaceEntries(options.workspaceRoot);
  const fileEntries = entries.filter(
    (entry): entry is WorkspaceFile => entry.kind === "file"
  );
  const exportableFiles = fileEntries.filter((file) => {
    if (!options.includeBuildOutputs && GENERATED_EXTENSIONS.has(file.extension.toLowerCase())) {
      return false;
    }

    return true;
  });
  const zipRoot = sanitizeDownloadName(options.projectLabel);
  const zipFiles = await Promise.all(
    exportableFiles.map(async (file) => {
      const { resolvedPath } = resolveWorkspacePath(file.path, {
        workspaceRoot: options.workspaceRoot,
      });
      const content = await readFile(resolvedPath);

      return {
        content,
        path: path.posix.join(zipRoot, file.path.replaceAll("\\", "/")),
      };
    })
  );

  return createZipArchive(zipFiles);
}

export async function createProjectReadableExport(options: {
  exportConfig?: TexforgeExportConfig;
  format: LatexExportFormat;
  mainFile: string;
  projectLabel: string;
  workspaceRoot: string;
}) {
  const reviewThreads = options.exportConfig?.includeReviewComments
    ? await readProjectReviewThreads(options.workspaceRoot)
    : [];
  const preparedReviewMarkers: LatexReviewExportMarker[] = [];
  const expandedSource = await expandProjectLatexSource({
    filePath: options.mainFile,
    format: options.format,
    preparedReviewMarkers,
    reviewThreads,
    stack: [],
    workspaceRoot: options.workspaceRoot,
  });
  const exportedContent = createReadableLatexExport(
    expandedSource,
    options.format,
    {
      exportConfig: options.exportConfig,
      preparedReviewMarkers,
    }
  );

  if (options.format === "plain") {
    return exportedContent;
  }

  return `<!-- Exported from ${options.projectLabel} -->\n\n${exportedContent}`;
}

export async function createProjectLlmBundle(options: {
  exportConfig?: TexforgeExportConfig;
  includeRawSource: boolean;
  mainFile: string;
  projectLabel: string;
  workspaceRoot: string;
}) {
  const reviewThreads = options.exportConfig?.includeReviewComments
    ? await readProjectReviewThreads(options.workspaceRoot)
    : [];
  const sources = await collectProjectLatexSources({
    filePath: options.mainFile,
    stack: [],
    workspaceRoot: options.workspaceRoot,
  });
  const preparedReviewMarkers: LatexReviewExportMarker[] = [];
  const expandedContentSource = await expandProjectLatexSource({
    filePath: options.mainFile,
    format: "markdown",
    preparedReviewMarkers,
    reviewThreads,
    stack: [],
    workspaceRoot: options.workspaceRoot,
  });
  const combinedRawSource = sources
    .map((source) => `% TeXForge source: ${source.path}\n${source.content}`)
    .join("\n\n");
  const cleanedContent = createLlmLatexExport(expandedContentSource, {
    exportConfig: options.exportConfig,
    filePath: options.mainFile,
    includeMetadata: false,
    preparedReviewMarkers,
    projectName: options.projectLabel,
  });
  const zipRoot = `${sanitizeDownloadName(options.projectLabel)}-llm`;
  const files = [
    {
      content: Buffer.from(
        createProjectLlmOverview({
          mainFile: options.mainFile,
          projectLabel: options.projectLabel,
          sources,
        }),
        "utf8"
      ),
      path: path.posix.join(zipRoot, "overview.md"),
    },
    {
      content: Buffer.from(cleanedContent, "utf8"),
      path: path.posix.join(zipRoot, "content.md"),
    },
    {
      content: Buffer.from(createCitationAppendix(combinedRawSource), "utf8"),
      path: path.posix.join(zipRoot, "citation-appendix.md"),
    },
  ];

  if (options.includeRawSource) {
    files.push({
      content: Buffer.from(createRawSourceAppendix(sources), "utf8"),
      path: path.posix.join(zipRoot, "raw-source-appendix.md"),
    });
  }

  return createZipArchive(files);
}

async function collectProjectLatexSources(options: {
  filePath: string;
  stack: string[];
  workspaceRoot: string;
}): Promise<Array<{ content: string; path: string }>> {
  const normalizedFilePath = normalizeProjectTexPath(options.filePath, "");

  if (options.stack.includes(normalizedFilePath)) {
    return [];
  }

  const { resolvedPath } = resolveWorkspacePath(normalizedFilePath, {
    workspaceRoot: options.workspaceRoot,
  });
  const rawContent = await readFile(resolvedPath, "utf8");
  const nextStack = [...options.stack, normalizedFilePath];
  const sources = [{ content: rawContent, path: normalizedFilePath }];

  for (const line of rawContent.split(/\r?\n/)) {
    const include = readLatexInclude(line);

    if (!include) {
      continue;
    }

    const includedFilePath = normalizeProjectTexPath(
      include,
      path.posix.dirname(normalizedFilePath)
    );

    try {
      sources.push(
        ...(await collectProjectLatexSources({
          filePath: includedFilePath,
          stack: nextStack,
          workspaceRoot: options.workspaceRoot,
        }))
      );
    } catch {
      sources.push({
        content: `% Missing include: ${includedFilePath}`,
        path: includedFilePath,
      });
    }
  }

  return sources;
}

function createProjectLlmOverview(options: {
  mainFile: string;
  projectLabel: string;
  sources: Array<{ content: string; path: string }>;
}) {
  const headings = readProjectHeadings(options.sources);
  const lines = [
    "# LLM Project Export",
    "",
    `Project: ${options.projectLabel}`,
    `Main file: ${options.mainFile}`,
    `Files in reading order: ${options.sources.length}`,
    "",
    "## Reading Order",
    ...options.sources.map((source, index) => `${index + 1}. ${source.path}`),
  ];

  if (headings.length > 0) {
    lines.push(
      "",
      "## Document Structure",
      ...headings.map((heading) => {
        const indent = "  ".repeat(Math.max(0, heading.depth - 1));
        return `${indent}- ${heading.title} (${heading.path})`;
      })
    );
  }

  return `${lines.join("\n").trim()}\n`;
}

function readProjectHeadings(sources: Array<{ content: string; path: string }>) {
  const headings: Array<{ depth: number; path: string; title: string }> = [];
  const depths: Record<string, number> = {
    chapter: 1,
    paragraph: 5,
    part: 1,
    section: 2,
    subparagraph: 6,
    subsection: 3,
    subsubsection: 4,
  };
  const pattern =
    /\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?\{([^{}]*)\}/g;

  for (const source of sources) {
    let match: RegExpExecArray | null;
    pattern.lastIndex = 0;

    while ((match = pattern.exec(source.content)) !== null) {
      headings.push({
        depth: depths[match[1]] ?? 1,
        path: source.path,
        title: match[2].trim(),
      });
    }
  }

  return headings;
}

function createCitationAppendix(source: string) {
  const citations = readCommandKeys(
    source,
    /\\[A-Za-z]*[cC]ite[A-Za-z]*\*?(?:\[[^\]]*\]){0,2}\{([^{}]*)\}/g
  );
  const labels = readCommandKeys(source, /\\label\{([^{}]*)\}/g);
  const bibliographySources = [
    ...readCommandKeys(source, /\\addbibresource(?:\[[^\]]*\])?\{([^{}]*)\}/g),
    ...readCommandKeys(source, /\\bibliography\{([^{}]*)\}/g),
  ];
  const lines = ["# Citation Appendix"];

  lines.push("", "## Citation Keys");
  lines.push(citations.length > 0 ? citations.join(", ") : "None detected.");
  lines.push("", "## Labels");
  lines.push(labels.length > 0 ? labels.join(", ") : "None detected.");
  lines.push("", "## Bibliography Sources");
  lines.push(
    bibliographySources.length > 0
      ? [...new Set(bibliographySources)].join(", ")
      : "None detected."
  );

  return `${lines.join("\n").trim()}\n`;
}

function createRawSourceAppendix(
  sources: Array<{ content: string; path: string }>
) {
  const lines = ["# Raw Source Appendix"];

  for (const source of sources) {
    lines.push("", `## ${source.path}`, "", "```tex", source.content.trim(), "```");
  }

  return `${lines.join("\n").trim()}\n`;
}

function readCommandKeys(source: string, pattern: RegExp) {
  const keys = new Set<string>();
  let match: RegExpExecArray | null;

  pattern.lastIndex = 0;
  while ((match = pattern.exec(source)) !== null) {
    for (const key of match[1].split(",")) {
      const trimmedKey = key.trim();

      if (trimmedKey) {
        keys.add(trimmedKey);
      }
    }
  }

  return [...keys].sort((left, right) => left.localeCompare(right));
}

async function expandProjectLatexSource(options: {
  filePath: string;
  format?: LatexExportFormat;
  preparedReviewMarkers?: LatexReviewExportMarker[];
  reviewThreads?: ProjectReviewThread[];
  stack: string[];
  workspaceRoot: string;
}): Promise<string> {
  const normalizedFilePath = normalizeProjectTexPath(options.filePath, "");

  if (options.stack.includes(normalizedFilePath)) {
    return "";
  }

  const { resolvedPath } = resolveWorkspacePath(normalizedFilePath, {
    workspaceRoot: options.workspaceRoot,
  });
  const rawContent = await readFile(resolvedPath, "utf8");
  const preparedReviewExport = prepareLatexReviewExport(
    rawContent,
    options.format ?? "markdown",
    (options.reviewThreads ?? []).filter(
      (thread) => thread.path === normalizedFilePath
    ),
    undefined,
    normalizedFilePath
  );
  options.preparedReviewMarkers?.push(...preparedReviewExport.markers);
  const annotatedContent = preparedReviewExport.source;
  const nextStack = [...options.stack, normalizedFilePath];
  const expandedLines = await Promise.all(
    annotatedContent.split(/\r?\n/).map(async (line) => {
      const include = readLatexInclude(line);

      if (!include) {
        return line;
      }

      const includedFilePath = normalizeProjectTexPath(
        include,
        path.posix.dirname(normalizedFilePath)
      );

      try {
        const includedContent = await expandProjectLatexSource({
          filePath: includedFilePath,
          format: options.format,
          preparedReviewMarkers: options.preparedReviewMarkers,
          reviewThreads: options.reviewThreads,
          stack: nextStack,
          workspaceRoot: options.workspaceRoot,
        });

        return `\n${includedContent}\n`;
      } catch {
        return `[missing include: ${includedFilePath}]`;
      }
    })
  );

  return expandedLines.join("\n");
}

type ProjectReviewThread = LatexExportReviewThread & { path: string };

async function readProjectReviewThreads(
  workspaceRoot: string
): Promise<ProjectReviewThread[]> {
  try {
    const { resolvedPath } = resolveWorkspacePath(
      ".texforge/reviews/threads.json",
      { workspaceRoot }
    );
    const stored = JSON.parse(await readFile(resolvedPath, "utf8")) as {
      threads?: unknown;
    };

    if (!Array.isArray(stored.threads)) {
      return [];
    }

    return stored.threads.flatMap((entry) => {
      if (!isReviewExportRecord(entry)) {
        return [];
      }

      return [{
        author: entry.author,
        body: entry.body,
        comments: entry.comments.flatMap((comment) =>
          isReviewCommentRecord(comment)
            ? [{ author: comment.author, body: comment.body }]
            : []
        ),
        id: entry.id,
        line: typeof entry.line === "number" ? entry.line : null,
        path: entry.path,
        range: isReviewRangeRecord(entry.range) ? entry.range : null,
        status:
          entry.status === "resolved" || entry.status === "working"
            ? entry.status
            : "open",
        title: entry.title,
      } satisfies ProjectReviewThread];
    });
  } catch {
    return [];
  }
}

function isReviewExportRecord(value: unknown): value is {
  author: string;
  body: string;
  comments: unknown[];
  id: string;
  line?: unknown;
  path: string;
  range?: unknown;
  status?: unknown;
  title: string;
} {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const record = value as Record<string, unknown>;
  return (
    typeof record.author === "string" &&
    typeof record.body === "string" &&
    Array.isArray(record.comments) &&
    typeof record.id === "string" &&
    typeof record.path === "string" &&
    typeof record.title === "string"
  );
}

function isReviewCommentRecord(value: unknown): value is {
  author: string;
  body: string;
} {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const record = value as Record<string, unknown>;
  return typeof record.author === "string" && typeof record.body === "string";
}

function isReviewRangeRecord(value: unknown): value is {
  endColumn: number;
  endLine: number;
  startColumn: number;
  startLine: number;
} {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const record = value as Record<string, unknown>;
  return (
    typeof record.endColumn === "number" &&
    typeof record.endLine === "number" &&
    typeof record.startColumn === "number" &&
    typeof record.startLine === "number"
  );
}

function readLatexInclude(line: string) {
  const uncommentedLine = stripLatexLineComment(line);
  const match = uncommentedLine.match(/\\(?:input|include)\{([^{}]+)\}/);

  return match?.[1]?.trim() ?? null;
}

function stripLatexLineComment(line: string) {
  let escaped = false;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];

    if (character === "\\" && !escaped) {
      escaped = true;
      continue;
    }

    if (character === "%" && !escaped) {
      return line.slice(0, index);
    }

    escaped = false;
  }

  return line;
}

function normalizeProjectTexPath(inputPath: string, parentDirectory: string) {
  const withExtension = /\.tex$/i.test(inputPath) ? inputPath : `${inputPath}.tex`;
  const joinedPath = parentDirectory && parentDirectory !== "."
    ? path.posix.join(parentDirectory, withExtension)
    : withExtension;

  return path.posix.normalize(joinedPath).replace(/^\/+/, "");
}

export function createDownloadName(
  projectLabel: string,
  extension: "md" | "pdf" | "txt" | "zip"
) {
  return `${sanitizeDownloadName(projectLabel)}.${extension}`;
}

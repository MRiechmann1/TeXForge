"use client";

import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  derivePdfPathForTarget,
  type ProjectConfigResponse,
  type TexforgeConfig,
  type TexforgeZoteroConfig,
} from "@/lib/project/config";
import type {
  BibliographyIndex,
  CompileDiagnostic,
  GitDiffScope,
  GitFileDiff,
  GitRepositoryState,
  MountedProjectsRoot,
  WorkspaceCatalog,
  WorkspaceDirectory,
  WorkspaceEntry,
  WorkspaceFile,
  WorkspaceProject,
  WorkspaceProjectCreateTemplate,
  ZoteroRemoteCollection,
  ZoteroRemoteItem,
  ZoteroRemoteLibrary,
  ZoteroSyncState,
} from "@/lib/workspace/types";
import { AppDialog } from "@/features/workspace/AppDialog";
import SettingsPanel from "@/components/SettingsPanel";
import {
  buildDirtyOpenFiles,
  buildRecentWorkspaces,
  createLoadedSession,
  formatTimestamp,
  isAutoCompilePendingState,
  isEditableFile,
  isGeneratedFile,
  isPreviewableWorkspacePath,
  normalizeClientPath,
  pickCompileTarget,
  pickNextOpenFile,
  readJsonOrThrow,
  remapNestedPath,
} from "@/features/workspace/workspace-client";
import {
  AUTO_COMPILE_DEBOUNCE_MS,
  AUTO_COMPILE_STORAGE_KEY,
  BIBLIOGRAPHY_WATCH_POLL_MS,
  DEFAULT_BIBLIOGRAPHY_INDEX,
  DEFAULT_DOCUMENT_LIFECYCLE_STATE,
  DEFAULT_GIT_STATE,
  DEFAULT_MOUNTED_PROJECTS_ROOT,
  DEFAULT_PROJECT_CONFIG,
  DEFAULT_ZOTERO_SYNC_STATE,
  EDITABLE_EXTENSIONS,
  GENERATED_EXTENSIONS,
  deriveZoteroSyncIssues,
  parseBibliographyWatch,
  parseWorkspaceCatalog,
  readStoredAutoCompilePreference,
  readStoredRecentWorkspaces,
  shouldAutoOpenProjectSwitcher,
  RECENT_WORKSPACES_STORAGE_KEY,
} from "@/features/workspace/workspace-defaults";
import {
  buildGitRemoteUrl,
  redactGitRemoteSecrets,
  type GitRemoteAuthMode,
} from "@/features/workspace/git-remote-auth";
import {
  CITATION_PREVIEW_LIMIT_STORAGE_KEY,
  EDITOR_SESSION_STORAGE_KEY,
  SHOW_BUILD_FILES_STORAGE_KEY,
  WORD_SUGGESTIONS_STORAGE_KEY,
  ZOTERO_PREVIEW_LIMIT_STORAGE_KEY,
  normalizeWorkspaceStorageKey,
} from "@/features/workspace/workspace-persistence";
import { runDocumentLifecycleFlow } from "@/features/workspace/workspace-regression-flows";
import {
  WorkspaceContext,
  type AppDialogRequest,
  type BibliographyResponse,
  type CitationInsertRequest,
  type CommandPaletteMode,
  type CompileResponse,
  type CompileState,
  type DocumentLifecycleSource,
  type DocumentLifecycleState,
  type DocumentLifecyclePhase,
  type EditorContentChange,
  type EditorJumpTarget,
  type EntryListResponse,
  type FileContentResponse,
  type FileSession,
  type GitWorkflowNotice,
  type GitRepositoryResponse,
  type MutationResponse,
  type ProjectSwitcherActionMode,
  type PreviewJumpTarget,
  type ProjectConfigState,
  type ReviewComment,
  type ReviewThreadAnchor,
  type ReviewThreadRange,
  type ReviewThread,
  type ReviewThreadStatus,
  type SearchResponse,
  type SettingsSection,
  type StoredReviewThreads,
  type WorkspaceCatalogResponse,
  type WorkspaceContextValue,
  type ZoteroResponse,
} from "@/features/workspace/workspace-core";

const REVIEW_THREADS_STORAGE_KEY = "texforge.review-threads";
const REVIEW_THREADS_PATH = ".texforge/reviews/threads.json";

type StoredEditorWorkspaceSession = {
  activeFile: string;
  openFiles: string[];
};

function readStoredWordSuggestionsPreference() {
  if (typeof window === "undefined") {
    return true;
  }

  try {
    const rawValue = window.localStorage.getItem(WORD_SUGGESTIONS_STORAGE_KEY);

    if (rawValue === null) {
      return true;
    }

    return rawValue === "true";
  } catch {
    return true;
  }
}

function readStoredShowBuildFilesPreference() {
  if (typeof window === "undefined") {
    return false;
  }

  try {
    return window.localStorage.getItem(SHOW_BUILD_FILES_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function readStoredNumberPreference(
  storageKey: string,
  fallback: number,
  allowedValues: number[]
) {
  if (typeof window === "undefined") {
    return fallback;
  }

  try {
    const rawValue = window.localStorage.getItem(storageKey);
    const value = rawValue ? Number(rawValue) : fallback;

    return allowedValues.includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function normalizeReviewAnchorText(value: string | null | undefined) {
  return value?.replace(/\s+/g, " ").trim().toLowerCase() ?? "";
}

function splitReviewAnchorLines(content: string) {
  return content.replace(/\r\n/g, "\n").split("\n");
}

function normalizeReviewRange(
  range: ReviewThreadRange | null | undefined
): ReviewThreadRange | null {
  if (!range) {
    return null;
  }

  const startLine = Math.max(1, Math.trunc(range.startLine));
  const startColumn = Math.max(1, Math.trunc(range.startColumn));
  const endLine = Math.max(startLine, Math.trunc(range.endLine));
  const endColumn =
    endLine === startLine
      ? Math.max(startColumn, Math.trunc(range.endColumn))
      : Math.max(1, Math.trunc(range.endColumn));

  return {
    endColumn,
    endLine,
    startColumn,
    startLine,
  };
}

function normalizeReviewRangeForContent(
  content: string,
  range: ReviewThreadRange | null | undefined
): ReviewThreadRange | null {
  let normalizedRange = normalizeReviewRange(range);

  if (!normalizedRange) {
    return null;
  }

  const lines = splitReviewAnchorLines(content);

  while (normalizedRange.endLine > normalizedRange.startLine) {
    const trailingFragment = (lines[normalizedRange.endLine - 1] ?? "").slice(
      0,
      Math.max(0, normalizedRange.endColumn - 1)
    );

    if (normalizeReviewAnchorText(trailingFragment).length > 0) {
      break;
    }

    const adjustedEndLine: number = normalizedRange.endLine - 1;

    if (adjustedEndLine < normalizedRange.startLine) {
      break;
    }

    normalizedRange = {
      ...normalizedRange,
      endColumn: (lines[adjustedEndLine - 1] ?? "").length + 1,
      endLine: adjustedEndLine,
    };
  }

  return normalizedRange;
}

export function createReviewThreadAnchor(
  content: string,
  line: number | null | undefined,
  range?: ReviewThreadRange | null
): ReviewThreadAnchor | null {
  const lines = splitReviewAnchorLines(content);
  const normalizedRange = normalizeReviewRangeForContent(content, range);
  const fallbackLine =
    typeof line === "number" && Number.isFinite(line)
      ? Math.max(1, Math.trunc(line))
      : normalizedRange?.startLine ?? null;

  if (fallbackLine === null || lines.length === 0) {
    return null;
  }

  const startLineIndex = Math.max(
    0,
    Math.min(lines.length - 1, (normalizedRange?.startLine ?? fallbackLine) - 1)
  );
  const endLineIndex = Math.max(
    startLineIndex,
    Math.min(lines.length - 1, (normalizedRange?.endLine ?? fallbackLine) - 1)
  );
  let excerpt = lines[startLineIndex] ?? "";

  if (normalizedRange) {
    const selectedLines = lines.slice(startLineIndex, endLineIndex + 1);

    if (selectedLines.length === 1) {
      excerpt = selectedLines[0].slice(
        Math.max(0, normalizedRange.startColumn - 1),
        Math.max(normalizedRange.startColumn - 1, normalizedRange.endColumn - 1)
      );
    } else if (selectedLines.length > 1) {
      selectedLines[0] = selectedLines[0].slice(
        Math.max(0, normalizedRange.startColumn - 1)
      );
      selectedLines[selectedLines.length - 1] = selectedLines[
        selectedLines.length - 1
      ].slice(0, Math.max(0, normalizedRange.endColumn - 1));
      excerpt = selectedLines.join("\n");
    }
  }

  const contextBefore = startLineIndex > 0 ? lines[startLineIndex - 1] ?? "" : null;
  const contextAfter =
    endLineIndex < lines.length - 1 ? lines[endLineIndex + 1] ?? "" : null;

  if (
    normalizeReviewAnchorText(excerpt).length === 0 &&
    normalizeReviewAnchorText(contextBefore).length === 0 &&
    normalizeReviewAnchorText(contextAfter).length === 0
  ) {
    return null;
  }

  return {
    contextAfter,
    contextBefore,
    excerpt,
  };
}

function scoreReviewAnchorCandidate(
  lines: string[],
  lineIndex: number,
  anchor: ReviewThreadAnchor
) {
  let score = 0;

  if (
    normalizeReviewAnchorText(lines[lineIndex]) ===
    normalizeReviewAnchorText(anchor.excerpt)
  ) {
    score += 5;
  }

  if (
    anchor.contextBefore &&
    lineIndex > 0 &&
    normalizeReviewAnchorText(lines[lineIndex - 1]) ===
      normalizeReviewAnchorText(anchor.contextBefore)
  ) {
    score += 3;
  }

  if (
    anchor.contextAfter &&
    lineIndex < lines.length - 1 &&
    normalizeReviewAnchorText(lines[lineIndex + 1]) ===
      normalizeReviewAnchorText(anchor.contextAfter)
  ) {
    score += 3;
  }

  return score;
}

function buildNormalizedReviewTextIndex(content: string) {
  const rawContent = content.replace(/\r\n/g, "\n");
  let normalizedText = "";
  const rawStartOffsets: number[] = [];
  const rawEndOffsets: number[] = [];
  let rawIndex = 0;

  while (rawIndex < rawContent.length) {
    const currentCharacter = rawContent[rawIndex];

    if (/\s/.test(currentCharacter)) {
      const whitespaceStart = rawIndex;

      while (rawIndex < rawContent.length && /\s/.test(rawContent[rawIndex])) {
        rawIndex += 1;
      }

      if (
        normalizedText.length > 0 &&
        rawIndex < rawContent.length &&
        !/\s/.test(rawContent[rawIndex])
      ) {
        normalizedText += " ";
        rawStartOffsets.push(whitespaceStart);
        rawEndOffsets.push(rawIndex);
      }

      continue;
    }

    normalizedText += currentCharacter.toLowerCase();
    rawStartOffsets.push(rawIndex);
    rawEndOffsets.push(rawIndex + 1);
    rawIndex += 1;
  }

  return {
    normalizedText: normalizedText.trim(),
    rawContent,
    rawEndOffsets,
    rawStartOffsets,
  };
}

function readReviewPositionFromOffset(content: string, rawOffset: number): ReviewPosition {
  const clampedOffset = Math.max(0, Math.min(content.length, rawOffset));
  let line = 1;
  let column = 1;

  for (let index = 0; index < clampedOffset; index += 1) {
    if (content[index] === "\n") {
      line += 1;
      column = 1;
      continue;
    }

    column += 1;
  }

  return { column, line };
}

function relocateReviewThreadRange(content: string, thread: ReviewThread) {
  if (!thread.range || !thread.anchor?.excerpt) {
    return null;
  }

  const normalizedExcerpt = normalizeReviewAnchorText(thread.anchor.excerpt);

  if (!normalizedExcerpt) {
    return null;
  }

  const { normalizedText, rawContent, rawEndOffsets, rawStartOffsets } =
    buildNormalizedReviewTextIndex(content);
  let searchFrom = 0;
  let bestRange: ReviewThreadRange | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  while (searchFrom <= normalizedText.length) {
    const matchIndex = normalizedText.indexOf(normalizedExcerpt, searchFrom);

    if (matchIndex < 0) {
      break;
    }

    const rawStartOffset = rawStartOffsets[matchIndex];
    const rawEndOffset = rawEndOffsets[matchIndex + normalizedExcerpt.length - 1];

    if (
      typeof rawStartOffset === "number" &&
      typeof rawEndOffset === "number"
    ) {
      const start = readReviewPositionFromOffset(rawContent, rawStartOffset);
      const end = readReviewPositionFromOffset(rawContent, rawEndOffset);
      const candidateRange = normalizeReviewRangeForContent(content, {
        endColumn: end.column,
        endLine: end.line,
        startColumn: start.column,
        startLine: start.line,
      });
      const distance = Math.abs(
        (candidateRange?.startLine ?? thread.line ?? 1) - (thread.line ?? 1)
      );

      if (candidateRange && distance < bestDistance) {
        bestDistance = distance;
        bestRange = candidateRange;
      }
    }

    searchFrom = matchIndex + 1;
  }

  return bestRange;
}

function relocateReviewThreadLine(content: string, thread: ReviewThread) {
  if (!thread.path || thread.line === null || !thread.anchor?.excerpt) {
    return thread.line;
  }

  const normalizedExcerpt = normalizeReviewAnchorText(thread.anchor.excerpt);

  if (normalizedExcerpt.length > 0 && thread.anchor.excerpt.includes("\n")) {
    const normalizedContent = normalizeReviewAnchorText(content);
    const excerptIndex = normalizedContent.indexOf(normalizedExcerpt);

    if (excerptIndex >= 0) {
      const rawContent = content.replace(/\r\n/g, "\n");
      let rawIndex = 0;
      let normalizedIndex = 0;

      while (rawIndex < rawContent.length && normalizedIndex < excerptIndex) {
        const currentCharacter = rawContent[rawIndex];

        if (/\s/.test(currentCharacter)) {
          while (rawIndex < rawContent.length && /\s/.test(rawContent[rawIndex])) {
            rawIndex += 1;
          }
          normalizedIndex += 1;
          continue;
        }

        rawIndex += 1;
        normalizedIndex += 1;
      }

      return rawContent.slice(0, rawIndex).split("\n").length;
    }
  }

  const lines = splitReviewAnchorLines(content);

  if (lines.length === 0) {
    return thread.line;
  }

  const currentIndex = Math.max(
    0,
    Math.min(lines.length - 1, Math.trunc(thread.line) - 1)
  );

  if (
    scoreReviewAnchorCandidate(lines, currentIndex, thread.anchor) >= 5
  ) {
    return currentIndex + 1;
  }

  let bestIndex = -1;
  let bestScore = 0;

  for (let offset = 1; offset <= 24; offset += 1) {
    const candidateIndexes = [currentIndex - offset, currentIndex + offset].filter(
      (index) => index >= 0 && index < lines.length
    );

    for (const candidateIndex of candidateIndexes) {
      const score = scoreReviewAnchorCandidate(
        lines,
        candidateIndex,
        thread.anchor
      );

      if (score > bestScore) {
        bestScore = score;
        bestIndex = candidateIndex;
      }
    }
  }

  if (bestScore >= 5 && bestIndex >= 0) {
    return bestIndex + 1;
  }

  for (let index = 0; index < lines.length; index += 1) {
    const score = scoreReviewAnchorCandidate(lines, index, thread.anchor);

    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  }

  return bestScore >= 5 && bestIndex >= 0 ? bestIndex + 1 : thread.line;
}

async function relocateReviewThreadsForContent(
  threads: ReviewThread[],
  readContent: (path: string) => Promise<string>
) {
  const contentCache = new Map<string, string>();
  let changed = false;

  const nextThreads = await Promise.all(
    threads.map(async (thread) => {
      if (!thread.path || thread.line === null) {
        return thread;
      }

      const cacheKey = thread.path;
      const content = contentCache.has(cacheKey)
        ? (contentCache.get(cacheKey) ?? "")
        : await readContent(cacheKey).then((value) => {
            contentCache.set(cacheKey, value);
            return value;
          });
      const relocatedRange = relocateReviewThreadRange(content, thread);
      const relocatedLine = relocatedRange?.startLine ?? relocateReviewThreadLine(content, thread);
      const lineDelta =
        relocatedLine !== null && thread.line !== null
          ? relocatedLine - thread.line
          : 0;
      const nextRange = thread.range
        ? relocatedRange ??
          normalizeReviewRangeForContent(content, {
            ...thread.range,
            endLine: thread.range.endLine + lineDelta,
            startLine: thread.range.startLine + lineDelta,
          })
        : null;
      const nextAnchor = createReviewThreadAnchor(content, relocatedLine, nextRange);

      if (
        relocatedLine !== thread.line ||
        JSON.stringify(nextAnchor) !== JSON.stringify(thread.anchor ?? null) ||
        JSON.stringify(nextRange) !== JSON.stringify(thread.range ?? null)
      ) {
        changed = true;
        return {
          ...thread,
          anchor: nextAnchor,
          line: relocatedLine,
          range: nextRange,
        };
      }

      return thread;
    })
  );

  return {
    changed,
    threads: nextThreads,
  };
}

function relocateReviewThreadsForPathContent(
  threads: ReviewThread[],
  filePath: string,
  content: string
) {
  let changed = false;

  const nextThreads = threads.map((thread) => {
    if (thread.path !== filePath || thread.line === null) {
      return thread;
    }

    const relocatedRange = relocateReviewThreadRange(content, thread);
    const relocatedLine = relocatedRange?.startLine ?? relocateReviewThreadLine(content, thread);
    const lineDelta =
      relocatedLine !== null && thread.line !== null
        ? relocatedLine - thread.line
        : 0;
    const nextRange = thread.range
      ? relocatedRange ??
        normalizeReviewRangeForContent(content, {
          ...thread.range,
          endLine: thread.range.endLine + lineDelta,
          startLine: thread.range.startLine + lineDelta,
        })
      : null;
    const nextAnchor = createReviewThreadAnchor(content, relocatedLine, nextRange);

    if (
      relocatedLine === thread.line &&
      JSON.stringify(nextAnchor) === JSON.stringify(thread.anchor ?? null) &&
      JSON.stringify(nextRange) === JSON.stringify(thread.range ?? null)
    ) {
      return thread;
    }

    changed = true;
    return {
      ...thread,
      anchor: nextAnchor,
      line: relocatedLine,
      range: nextRange,
    };
  });

  return {
    changed,
    threads: nextThreads,
  };
}

type ReviewPosition = {
  column: number;
  line: number;
};

function compareReviewPositions(left: ReviewPosition, right: ReviewPosition) {
  return left.line === right.line
    ? left.column - right.column
    : left.line - right.line;
}

function readInsertedEndPosition(change: EditorContentChange) {
  const insertedLines = change.text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");

  if (insertedLines.length === 1) {
    return {
      column: change.range.startColumn + insertedLines[0].length,
      line: change.range.startLineNumber,
    };
  }

  return {
    column: (insertedLines.at(-1)?.length ?? 0) + 1,
    line: change.range.startLineNumber + insertedLines.length - 1,
  };
}

function transformReviewPositionAfterChange(
  position: ReviewPosition,
  change: EditorContentChange
): ReviewPosition {
  const editEnd = {
    column: change.range.endColumn,
    line: change.range.endLineNumber,
  };

  if (compareReviewPositions(position, editEnd) < 0) {
    return position;
  }

  const insertedEnd = readInsertedEndPosition(change);
  const lineDelta = insertedEnd.line - change.range.endLineNumber;

  if (position.line === change.range.endLineNumber) {
    return {
      column:
        insertedEnd.column + Math.max(0, position.column - change.range.endColumn),
      line: position.line + lineDelta,
    };
  }

  return {
    column: position.column,
    line: position.line + lineDelta,
  };
}

function isPureInsertion(change: EditorContentChange) {
  return (
    change.range.startLineNumber === change.range.endLineNumber &&
    change.range.startColumn === change.range.endColumn
  );
}

function transformReviewRangeByChange(
  range: ReviewThreadRange,
  change: EditorContentChange
): ReviewThreadRange {
  const start = { column: range.startColumn, line: range.startLine };
  const end = { column: range.endColumn, line: range.endLine };
  const editStart = {
    column: change.range.startColumn,
    line: change.range.startLineNumber,
  };
  const editEnd = {
    column: change.range.endColumn,
    line: change.range.endLineNumber,
  };
  const insertion = isPureInsertion(change);

  if (insertion) {
    if (compareReviewPositions(editStart, start) <= 0) {
      const nextStart = transformReviewPositionAfterChange(start, change);
      const nextEnd = transformReviewPositionAfterChange(end, change);
      return {
        endColumn: nextEnd.column,
        endLine: nextEnd.line,
        startColumn: nextStart.column,
        startLine: nextStart.line,
      };
    }

    if (compareReviewPositions(editStart, end) < 0) {
      const nextEnd = transformReviewPositionAfterChange(end, change);
      return {
        ...range,
        endColumn: nextEnd.column,
        endLine: nextEnd.line,
      };
    }

    return range;
  }

  if (compareReviewPositions(editEnd, start) <= 0) {
    const nextStart = transformReviewPositionAfterChange(start, change);
    const nextEnd = transformReviewPositionAfterChange(end, change);
    return {
      endColumn: nextEnd.column,
      endLine: nextEnd.line,
      startColumn: nextStart.column,
      startLine: nextStart.line,
    };
  }

  if (compareReviewPositions(editStart, end) >= 0) {
    return range;
  }

  const nextEnd = transformReviewPositionAfterChange(end, change);
  const nextStart =
    compareReviewPositions(editStart, start) < 0 ? editStart : start;

  return {
    endColumn: Math.max(nextStart.column, nextEnd.column),
    endLine: Math.max(nextStart.line, nextEnd.line),
    startColumn: nextStart.column,
    startLine: nextStart.line,
  };
}

function transformReviewLineByChange(line: number, change: EditorContentChange) {
  const linePosition = { column: 1, line };
  const editStart = {
    column: change.range.startColumn,
    line: change.range.startLineNumber,
  };

  if (isPureInsertion(change) && compareReviewPositions(editStart, linePosition) >= 0) {
    return line;
  }

  return transformReviewPositionAfterChange(linePosition, change).line;
}

export function transformReviewThreadsForContentChanges(
  threads: ReviewThread[],
  filePath: string,
  content: string,
  changes: EditorContentChange[]
) {
  let changed = false;

  const nextThreads = threads.map((thread) => {
    if (thread.path !== filePath || thread.line === null) {
      return thread;
    }

    const relocatedRange = relocateReviewThreadRange(content, thread);
    const transformedRange = thread.range
      ? normalizeReviewRangeForContent(
          content,
          changes.reduce(transformReviewRangeByChange, thread.range)
        )
      : null;
    const isCollapsedRange =
      transformedRange !== null &&
      transformedRange.startLine === transformedRange.endLine &&
      transformedRange.startColumn >= transformedRange.endColumn;
    const nextRange = thread.range ? relocatedRange ?? transformedRange : null;
    const nextLine = nextRange
      ? nextRange.startLine
      : changes.reduce(transformReviewLineByChange, thread.line);
    const computedAnchor = createReviewThreadAnchor(content, nextLine, nextRange);
    const hasOriginalExcerpt =
      normalizeReviewAnchorText(thread.anchor?.excerpt).length > 0;
    const computedExcerpt = normalizeReviewAnchorText(computedAnchor?.excerpt);
    const shouldPreserveOriginalAnchor =
      hasOriginalExcerpt &&
      !relocatedRange &&
      (isCollapsedRange || computedExcerpt.length === 0);
    const nextAnchor = shouldPreserveOriginalAnchor
      ? thread.anchor
      : computedAnchor ?? thread.anchor;

    if (
      nextLine === thread.line &&
      JSON.stringify(nextRange) === JSON.stringify(thread.range ?? null) &&
      JSON.stringify(nextAnchor) === JSON.stringify(thread.anchor ?? null)
    ) {
      return thread;
    }

    changed = true;
    return {
      ...thread,
      anchor: nextAnchor,
      line: nextLine,
      range: nextRange,
    };
  });

  return {
    changed,
    threads: nextThreads,
  };
}

function parseStoredReviewThreads(value: unknown) {
  if (typeof value !== "object" || value === null) {
    return [] as ReviewThread[];
  }

  const record = value as Partial<StoredReviewThreads> & {
    schemaVersion?: number;
    threads?: unknown[];
  };

  if (!Array.isArray(record.threads)) {
    return [] as ReviewThread[];
  }

  return record.threads
    .filter((entry) => typeof entry === "object" && entry !== null)
    .map((entry) => {
      const thread = entry as Partial<ReviewThread> & {
        anchor?: unknown;
        comments?: unknown[];
        range?: unknown;
      };
      const anchor =
        typeof thread.anchor === "object" && thread.anchor !== null
          ? {
              contextAfter:
                typeof (thread.anchor as ReviewThreadAnchor).contextAfter === "string"
                  ? (thread.anchor as ReviewThreadAnchor).contextAfter
                  : null,
              contextBefore:
                typeof (thread.anchor as ReviewThreadAnchor).contextBefore === "string"
                  ? (thread.anchor as ReviewThreadAnchor).contextBefore
                  : null,
              excerpt:
                typeof (thread.anchor as ReviewThreadAnchor).excerpt === "string"
                  ? (thread.anchor as ReviewThreadAnchor).excerpt
                  : null,
            }
          : null;
      const comments = Array.isArray(thread.comments)
        ? thread.comments
            .filter(
              (comment): comment is ReviewComment =>
                typeof comment === "object" &&
                comment !== null &&
                typeof (comment as ReviewComment).author === "string" &&
                typeof (comment as ReviewComment).body === "string" &&
                typeof (comment as ReviewComment).createdAt === "string" &&
                typeof (comment as ReviewComment).id === "string"
            )
            .map((comment) => ({
              author: comment.author,
              body: comment.body,
              createdAt: comment.createdAt,
              id: comment.id,
            }))
        : [];
      const range =
        typeof thread.range === "object" && thread.range !== null
          ? normalizeReviewRange({
              endColumn:
                typeof (thread.range as ReviewThreadRange).endColumn === "number"
                  ? (thread.range as ReviewThreadRange).endColumn
                  : 1,
              endLine:
                typeof (thread.range as ReviewThreadRange).endLine === "number"
                  ? (thread.range as ReviewThreadRange).endLine
                  : 1,
              startColumn:
                typeof (thread.range as ReviewThreadRange).startColumn === "number"
                  ? (thread.range as ReviewThreadRange).startColumn
                  : 1,
              startLine:
                typeof (thread.range as ReviewThreadRange).startLine === "number"
                  ? (thread.range as ReviewThreadRange).startLine
                  : 1,
            })
          : null;

      return {
        anchor,
        author:
          typeof thread.author === "string" ? thread.author : "TeXForge user",
        body: typeof thread.body === "string" ? thread.body : "",
        comments,
        createdAt:
          typeof thread.createdAt === "string"
            ? thread.createdAt
            : new Date(0).toISOString(),
        id: typeof thread.id === "string" ? thread.id : "",
        line:
          typeof thread.line === "number"
            ? thread.line
            : range?.startLine ?? null,
        path: typeof thread.path === "string" ? thread.path : null,
        range,
        status:
          thread.status === "resolved" ||
          thread.status === "working" ||
          thread.status === "open"
            ? thread.status
            : "open",
        title:
          typeof thread.title === "string" && thread.title.trim().length > 0
            ? thread.title
            : "Review note",
        updatedAt:
          typeof thread.updatedAt === "string"
            ? thread.updatedAt
            : typeof thread.createdAt === "string"
              ? thread.createdAt
              : new Date(0).toISOString(),
      } satisfies ReviewThread;
    })
    .filter((thread) => thread.id.length > 0 && thread.body.length > 0);
}

function readStoredReviewThreads() {
  if (typeof window === "undefined") {
    return {} as Record<string, ReviewThread[]>;
  }

  try {
    const rawValue = window.localStorage.getItem(REVIEW_THREADS_STORAGE_KEY);

    if (!rawValue) {
      return {};
    }

    const parsedValue = JSON.parse(rawValue) as unknown;

    if (typeof parsedValue !== "object" || parsedValue === null) {
      return {};
    }

    return Object.fromEntries(
      Object.entries(parsedValue).map(([workspaceKey, value]) => [
        workspaceKey,
        Array.isArray(value) ? parseStoredReviewThreads({ threads: value }) : [],
      ])
    );
  } catch {
    return {};
  }
}

function parseStoredEditorWorkspaceSession(
  value: unknown
): StoredEditorWorkspaceSession | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const record = value as Partial<StoredEditorWorkspaceSession> & {
    activeFile?: unknown;
    openFiles?: unknown;
  };

  return {
    activeFile:
      typeof record.activeFile === "string" ? normalizeClientPath(record.activeFile) : "",
    openFiles: Array.isArray(record.openFiles)
      ? record.openFiles
          .filter((entry): entry is string => typeof entry === "string")
          .map((entry) => normalizeClientPath(entry))
          .filter(Boolean)
      : [],
  };
}

function readStoredEditorWorkspaceSessions() {
  if (typeof window === "undefined") {
    return {} as Record<string, StoredEditorWorkspaceSession>;
  }

  try {
    const rawValue = window.localStorage.getItem(EDITOR_SESSION_STORAGE_KEY);

    if (!rawValue) {
      return {};
    }

    const parsedValue = JSON.parse(rawValue) as unknown;

    if (typeof parsedValue !== "object" || parsedValue === null) {
      return {};
    }

    return Object.fromEntries(
      Object.entries(parsedValue)
        .map(([workspaceKey, value]) => {
          const parsedSession = parseStoredEditorWorkspaceSession(value);
          return parsedSession ? [workspaceKey, parsedSession] : null;
        })
        .filter(
          (
            entry
          ): entry is [string, StoredEditorWorkspaceSession] => Array.isArray(entry)
        )
    );
  } catch {
    return {};
  }
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<WorkspaceEntry[]>([]);
  const [workspacePath, setWorkspacePath] = useState("");
  const [workspaces, setWorkspaces] = useState<WorkspaceProject[]>([]);
  const [recentWorkspacesState, setRecentWorkspacesState] = useState<
    WorkspaceProject[]
  >([]);
  const [autoCompileEnabled, setAutoCompileEnabledState] = useState(false);
  const [activeFile, setActiveFile] = useState("");
  const [openFiles, setOpenFiles] = useState<string[]>([]);
  const [fileSessions, setFileSessions] = useState<Record<string, FileSession>>(
    {}
  );
  const [loadingFilePath, setLoadingFilePath] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [compileState, setCompileState] = useState<CompileState>("idle");
  const [compileTarget, setCompileTargetState] = useState("");
  const [diagnostics, setDiagnostics] = useState<CompileDiagnostic[]>([]);
  const [documentLifecycle, setDocumentLifecycle] = useState<DocumentLifecycleState>(
    DEFAULT_DOCUMENT_LIFECYCLE_STATE
  );
  const [log, setLog] = useState("Compiler log will appear here.");
  const [pdfVersion, setPdfVersion] = useState(0);
  const [previewPdfFile, setPreviewPdfFile] = useState(
    DEFAULT_PROJECT_CONFIG.config.build.pdfFile
  );
  const [mountedProjectsRoot, setMountedProjectsRoot] = useState<MountedProjectsRoot>(
    DEFAULT_MOUNTED_PROJECTS_ROOT
  );
  const [project, setProject] = useState<ProjectConfigState>(
    DEFAULT_PROJECT_CONFIG
  );
  const [bibliography, setBibliography] = useState<BibliographyIndex>(
    DEFAULT_BIBLIOGRAPHY_INDEX
  );
  const [zotero, setZotero] = useState<ZoteroSyncState>(DEFAULT_ZOTERO_SYNC_STATE);
  const [git, setGit] = useState<GitRepositoryState>(DEFAULT_GIT_STATE);
  const [gitWorkflowNotice, setGitWorkflowNotice] = useState<GitWorkflowNotice>({
    action: null,
    code: null,
    message: null,
  });
  const [gitDiff, setGitDiff] = useState<{
    diff: GitFileDiff | null;
    error: string | null;
    isLoading: boolean;
  }>({
    diff: null,
    error: null,
    isLoading: false,
  });
  const [lastCompiledAt, setLastCompiledAt] = useState<string | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [commandPaletteMode, setCommandPaletteMode] =
    useState<CommandPaletteMode>("all");
  const [projectSwitcherOpen, setProjectSwitcherOpen] = useState(false);
  const [projectSwitcherMode, setProjectSwitcherMode] =
    useState<ProjectSwitcherActionMode>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] =
    useState<SettingsSection>("project");
  const [pendingCitationInsert, setPendingCitationInsert] =
    useState<CitationInsertRequest | null>(null);
  const [reviewThreads, setReviewThreads] = useState<ReviewThread[]>([]);
  const reviewThreadsRef = useRef<ReviewThread[]>([]);
  const dirtyReviewAnchorPathsRef = useRef<Set<string>>(new Set());
  const [gitPendingAction, setGitPendingAction] = useState<string | null>(null);
  const [highlightedReviewThreadId, setHighlightedReviewThreadId] =
    useState<string | null>(null);
  const [isDocumentVisible, setIsDocumentVisible] = useState(true);
  const [editorJumpTarget, setEditorJumpTarget] =
    useState<EditorJumpTarget | null>(null);
  const [isCompactLayout, setIsCompactLayout] = useState(false);
  const [previewJumpTarget, setPreviewJumpTarget] =
    useState<PreviewJumpTarget | null>(null);
  const [appDialogRequest, setAppDialogRequest] =
    useState<AppDialogRequest | null>(null);
  const [wordSuggestionsEnabled, setWordSuggestionsEnabledState] = useState(true);
  const [showBuildFiles, setShowBuildFilesState] = useState(false);
  const [citationPreviewLimit, setCitationPreviewLimitState] = useState(6);
  const [zoteroPreviewLimit, setZoteroPreviewLimitState] = useState(6);
  const suspendEditorSessionPersistenceRef = useRef(true);
  const hasBootstrappedRef = useRef(false);

  const activeSession = activeFile ? fileSessions[activeFile] : undefined;
  const content = activeSession?.content ?? "";
  const savedContent = activeSession?.savedContent ?? "";
  const isDirty = activeSession ? content !== savedContent : false;

  function commitReviewThreadsState(nextThreads: ReviewThread[]) {
    reviewThreadsRef.current = nextThreads;
    setReviewThreads(nextThreads);
  }
  const lastSavedAt = activeSession?.lastSavedAt ?? null;
  const isLoading = activeFile
    ? loadingFilePath === activeFile || !(activeSession?.isLoaded ?? false)
    : false;

  const files = useMemo(
    () => entries.filter((entry): entry is WorkspaceFile => entry.kind === "file"),
    [entries]
  );

  const directories = useMemo(
    () =>
      entries.filter(
        (entry): entry is WorkspaceDirectory => entry.kind === "directory"
      ),
    [entries]
  );

  const sourceFiles = useMemo(
    () => files.filter((file) => isEditableFile(file, EDITABLE_EXTENSIONS)),
    [files]
  );

  const generatedFiles = useMemo(
    () => files.filter((file) => isGeneratedFile(file, GENERATED_EXTENSIONS)),
    [files]
  );

  const recentWorkspaces = useMemo(
    () => buildRecentWorkspaces(workspacePath, workspaces, recentWorkspacesState),
    [recentWorkspacesState, workspacePath, workspaces]
  );
  const workspaceStorageKey = useMemo(
    () => normalizeWorkspaceStorageKey(workspacePath),
    [workspacePath]
  );

  const dirtyOpenFiles = useMemo(
    () => buildDirtyOpenFiles(openFiles, fileSessions),
    [fileSessions, openFiles]
  );
  const isAutoCompilePending = isAutoCompilePendingState({
    autoCompileEnabled,
    compileState,
    dirtyOpenFiles,
    isSaving,
  });

  function requestConfirmation(input: {
    confirmLabel?: string;
    danger?: boolean;
    message?: string;
    title: string;
  }) {
    return new Promise<boolean>((resolve) => {
      setAppDialogRequest({
        ...input,
        id: Date.now(),
        kind: "confirm",
        resolve,
      });
    });
  }

  function requestTextInput(input: {
    confirmLabel?: string;
    defaultValue?: string;
    inputType?: "password" | "text";
    message?: string;
    placeholder?: string;
    title: string;
  }) {
    return new Promise<string | null>((resolve) => {
      setAppDialogRequest({
        ...input,
        id: Date.now(),
        kind: "input",
        resolve,
      });
    });
  }

  function requestChoice<T extends string>(input: {
    choices: Array<{ label: string; value: T }>;
    message?: string;
    title: string;
  }) {
    return new Promise<T | null>((resolve) => {
      setAppDialogRequest({
        ...input,
        choices: input.choices,
        id: Date.now(),
        kind: "choice",
        resolve: (value) => resolve(value as T | null),
      });
    });
  }

  function rememberRecentWorkspace(nextWorkspace: WorkspaceProject) {
    setRecentWorkspacesState((currentValue) => {
      const nextValue = [
        nextWorkspace,
        ...currentValue.filter((workspace) => workspace.path !== nextWorkspace.path),
      ].slice(0, 8);

      try {
        window.localStorage.setItem(
          RECENT_WORKSPACES_STORAGE_KEY,
          JSON.stringify(nextValue)
        );
      } catch {
        return nextValue;
      }

      return nextValue;
    });
  }

  async function refreshWorkspaces() {
    try {
      const response = await fetch("/api/workspace", { cache: "no-store" });
      const data = await readJsonOrThrow<WorkspaceCatalogResponse>(response);
      const nextCatalog = parseWorkspaceCatalog(data.catalog);

      setWorkspacePath(nextCatalog.activeWorkspace.path);
      setMountedProjectsRoot(nextCatalog.mountedProjectsRoot);
      setWorkspaces(nextCatalog.projects);

      return nextCatalog;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to read available workspaces."
      );

      return {
        activeWorkspace: {
          path: workspacePath,
        },
        mountedProjectsRoot,
        projects: workspaces,
      };
    }
  }

  async function refreshFiles() {
    try {
      const response = await fetch("/api/file?mode=list", { cache: "no-store" });
      const data = await readJsonOrThrow<EntryListResponse>(response);
      const nextEntries = Array.isArray(data.entries) ? data.entries : [];
      setEntries(nextEntries);
      return nextEntries;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to read the workspace file list."
      );
      return entries;
    }
  }

  async function refreshBibliographyIndex() {
    try {
      const response = await fetch("/api/bibliography", { cache: "no-store" });
      const data = await readJsonOrThrow<BibliographyResponse>(response);
      const nextBibliography =
        data.bibliography &&
        typeof data.bibliography === "object" &&
        Array.isArray(data.bibliography.entries) &&
        Array.isArray(data.bibliography.files) &&
        typeof data.bibliography.generatedAt === "string" &&
        Array.isArray(data.bibliography.issues) &&
        typeof data.bibliography.totalEntries === "number" &&
        typeof data.bibliography.totalFiles === "number" &&
        typeof data.bibliography.totalIssues === "number"
          ? {
              ...data.bibliography,
              watch: parseBibliographyWatch(
                data.bibliography.watch,
                DEFAULT_BIBLIOGRAPHY_INDEX.watch
              ),
            }
          : DEFAULT_BIBLIOGRAPHY_INDEX;

      setBibliography(nextBibliography);
      setZotero((currentValue) => ({
        ...currentValue,
        issues: deriveZoteroSyncIssues(
          project.config.bibliography.zotero,
          currentValue.error
        ),
      }));
      return nextBibliography;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to index bibliography sources."
      );
      return bibliography;
    }
  }

  async function refreshBibliographyWatchStatus() {
    try {
      const response = await fetch("/api/bibliography?mode=status", {
        cache: "no-store",
      });
      const data = await readJsonOrThrow<BibliographyResponse>(response);
      const nextWatch = parseBibliographyWatch(
        data.watch,
        DEFAULT_BIBLIOGRAPHY_INDEX.watch
      );

      return nextWatch;
    } catch {
      return bibliography.watch;
    }
  }

  async function refreshGitRepository() {
    try {
      const response = await fetch("/api/git", { cache: "no-store" });
      const data = await readJsonOrThrow<GitRepositoryResponse>(response);
      const nextGitState =
        data.git &&
        typeof data.git === "object" &&
        typeof data.git.ahead === "number" &&
        typeof data.git.behind === "number" &&
        (typeof data.git.currentBranch === "string" ||
          data.git.currentBranch === null) &&
        Array.isArray(data.git.branches) &&
        Array.isArray(data.git.commits) &&
        typeof data.git.hasGit === "boolean" &&
        typeof data.git.identityConfigured === "boolean" &&
        typeof data.git.isRepository === "boolean" &&
        Array.isArray(data.git.remotes) &&
        (typeof data.git.rootPath === "string" || data.git.rootPath === null) &&
        Array.isArray(data.git.stagedChanges) &&
        (typeof data.git.userEmail === "string" || data.git.userEmail === null) &&
        (typeof data.git.userName === "string" || data.git.userName === null) &&
        Array.isArray(data.git.unstagedChanges)
          ? data.git
          : DEFAULT_GIT_STATE;

      setGit(nextGitState);
      if (
        nextGitState.stagedChanges.some((change) => change.kind === "unmerged") ||
        nextGitState.unstagedChanges.some((change) => change.kind === "unmerged")
      ) {
        setGitWorkflowNotice({
          action: "resolve",
          code: "GIT_CONFLICT_PENDING",
          message:
            "Git detected unresolved conflict files. Open each file, keep the final text you want, then stage it to mark the conflict resolved.",
        });
      } else {
        setGitWorkflowNotice((currentValue) =>
          currentValue.code === "GIT_CONFLICT_PENDING"
            ? { action: null, code: null, message: null }
            : currentValue
        );
      }
      return nextGitState;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to inspect the Git repository."
      );
      return git;
    }
  }

  async function showGitDiff(path: string, scope: GitDiffScope) {
    const normalizedPath = normalizeClientPath(path);

    if (!normalizedPath) {
      setGitDiff({
        diff: null,
        error: "A Git path is required.",
        isLoading: false,
      });
      return false;
    }

    setGitDiff({
      diff: {
        isBinary: false,
        path: normalizedPath,
        previousPath: null,
        rawDiff: "",
        scope,
      },
      error: null,
      isLoading: true,
    });

    try {
      const params = new URLSearchParams({
        mode: "diff",
        path: normalizedPath,
        scope,
      });
      const response = await fetch(`/api/git?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await readJsonOrThrow<GitRepositoryResponse>(response);

      if (!data.diff || typeof data.diff.rawDiff !== "string") {
        throw new Error("Git did not return a usable diff.");
      }

      if (data.git) {
        setGit(data.git);
      }

      setGitDiff({
        diff: data.diff,
        error: null,
        isLoading: false,
      });
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to load the Git diff.";

      setGitDiff({
        diff: null,
        error: message,
        isLoading: false,
      });
      setLog(message);
      return false;
    }
  }

  async function refreshGitDiff() {
    if (!gitDiff.diff) {
      return false;
    }

    return showGitDiff(gitDiff.diff.path, gitDiff.diff.scope);
  }

  async function refreshProjectConfig() {
    try {
      const response = await fetch("/api/project", { cache: "no-store" });
      const data = await readJsonOrThrow<ProjectConfigResponse>(response);
      const discoveredCompileTargets = Array.isArray(data.compileTargets)
        ? data.compileTargets.filter(
            (target): target is string => typeof target === "string"
          )
        : [];
      const nextProject = {
        compileTargets:
          discoveredCompileTargets.length > 0
            ? discoveredCompileTargets
            : [data.config.mainFile],
        config: data.config,
        configPath: data.configPath,
        exists: data.exists,
      };
      const nextCompileTarget = pickCompileTarget(
        nextProject.compileTargets,
        compileTarget,
        nextProject.config.mainFile
      );

      setProject(nextProject);
      setCompileTargetState(nextCompileTarget);
      setPreviewPdfFile(
        derivePdfPathForTarget(nextProject.config, nextCompileTarget)
      );
      setZotero((currentValue) => ({
        ...currentValue,
        issues: deriveZoteroSyncIssues(
          nextProject.config.bibliography.zotero,
          currentValue.error
        ),
      }));
      return nextProject;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to read texforge.json."
      );
      return project;
    }
  }

  async function persistReviewThreads(
    nextThreads: ReviewThread[],
    options?: { skipRefresh?: boolean }
  ) {
    const response = await fetch("/api/file", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "write",
        content: JSON.stringify(
          {
            schemaVersion: 4,
            threads: nextThreads,
          } satisfies StoredReviewThreads,
          null,
          2
        ),
        path: REVIEW_THREADS_PATH,
      }),
    });

    if (!response.ok) {
      throw new Error("Unable to save review threads.");
    }

    if (!options?.skipRefresh) {
      await refreshGitRepository();
    }
  }

  const persistDirtyReviewAnchors = useEffectEvent(() => {
    void (async () => {
      if (dirtyReviewAnchorPathsRef.current.size === 0) {
        return;
      }

      try {
        await persistReviewThreads(reviewThreadsRef.current, { skipRefresh: true });
        dirtyReviewAnchorPathsRef.current.clear();
      } catch (error) {
        setLog(
          error instanceof Error
            ? error.message
            : "Unable to save review threads."
        );
      }
    })();
  });

  useEffect(() => {
    if (dirtyReviewAnchorPathsRef.current.size === 0) {
      return;
    }

    const persistTimeout = window.setTimeout(() => {
      persistDirtyReviewAnchors();
    }, 900);

    return () => window.clearTimeout(persistTimeout);
  }, [reviewThreads]);

  async function refreshReviewThreads() {
    try {
      const response = await fetch(
        `/api/file?path=${encodeURIComponent(REVIEW_THREADS_PATH)}`,
        { cache: "no-store" }
      );

      if (response.status === 404) {
        const migratedThreads = readStoredReviewThreads()[workspaceStorageKey] ?? [];
        dirtyReviewAnchorPathsRef.current.clear();
        commitReviewThreadsState(migratedThreads);

        if (migratedThreads.length > 0) {
          await persistReviewThreads(migratedThreads, { skipRefresh: true });
        }

        return migratedThreads;
      }

      if (!response.ok) {
        throw new Error("Unable to load review threads.");
      }

      const data = (await response.json().catch(() => null)) as
        | { content?: string; ok?: boolean }
        | null;
      const parsedThreads = parseStoredReviewThreads(
        data?.content ? (JSON.parse(data.content) as unknown) : {}
      );
      const relocatedThreads = await relocateReviewThreadsForContent(
        parsedThreads,
        fetchFileContent
      );

      dirtyReviewAnchorPathsRef.current.clear();
      commitReviewThreadsState(relocatedThreads.threads);

      if (relocatedThreads.changed) {
        await persistReviewThreads(relocatedThreads.threads, { skipRefresh: true });
      }

      return relocatedThreads.threads;
    } catch {
      dirtyReviewAnchorPathsRef.current.clear();
      commitReviewThreadsState([]);
      return [] as ReviewThread[];
    }
  }

  async function updateStoredReviewThreads(
    updater: (currentThreads: ReviewThread[]) => ReviewThread[]
  ) {
    const nextThreads = updater(reviewThreadsRef.current);
    commitReviewThreadsState(nextThreads);

    try {
      await persistReviewThreads(nextThreads);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to save review threads."
      );
      await refreshReviewThreads();
      return false;
    }
  }

  async function createReviewThread(input: {
    body: string;
    line?: number | null;
    path?: string | null;
    range?: ReviewThreadRange | null;
    title: string;
  }) {
    const title = input.title.trim();
    const body = input.body.trim();

    if (!title || !body) {
      setLog("Review notes need both a title and a message.");
      return false;
    }

    const now = new Date().toISOString();
    const normalizedPath = input.path ? normalizeClientPath(input.path) : null;
    const baseContent =
      normalizedPath
        ? fileSessions[normalizedPath]?.isLoaded
          ? fileSessions[normalizedPath]?.content ?? ""
          : await fetchFileContent(normalizedPath).catch(() => "")
        : "";
    const normalizedLine =
      typeof input.line === "number" && Number.isFinite(input.line)
        ? Math.max(1, Math.trunc(input.line))
        : normalizeReviewRange(input.range)?.startLine ?? null;
    const normalizedRange = normalizeReviewRangeForContent(baseContent, input.range);
    const anchor =
      normalizedPath && normalizedLine !== null
        ? createReviewThreadAnchor(
            baseContent,
            normalizedLine,
            normalizedRange
          )
        : null;

    return updateStoredReviewThreads((currentThreads) => [
      {
        anchor,
        author: git.userName ?? "TeXForge user",
        body,
        comments: [],
        createdAt: now,
        id: `review-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        line: normalizedLine,
        path: normalizedPath,
        range: normalizedRange,
        status: "open",
        title,
        updatedAt: now,
      },
      ...currentThreads,
    ]);
  }

  async function addReviewThreadReply(input: {
    body: string;
    threadId: string;
  }) {
    const body = input.body.trim();

    if (!body) {
      setLog("Replies cannot be empty.");
      return false;
    }

    const comment: ReviewComment = {
      author: git.userName ?? "TeXForge user",
      body,
      createdAt: new Date().toISOString(),
      id: `review-reply-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    };

    return updateStoredReviewThreads((currentThreads) =>
      currentThreads.map((thread) =>
        thread.id === input.threadId
          ? {
              ...thread,
              comments: [...thread.comments, comment],
              updatedAt: comment.createdAt,
            }
          : thread
      )
    );
  }

  async function updateReviewReply(input: {
    body: string;
    commentId: string;
    threadId: string;
  }) {
    const body = input.body.trim();

    if (!body) {
      setLog("Replies cannot be empty.");
      return false;
    }

    return updateStoredReviewThreads((currentThreads) =>
      currentThreads.map((thread) =>
        thread.id === input.threadId
          ? {
              ...thread,
              comments: thread.comments.map((comment) =>
                comment.id === input.commentId
                  ? { ...comment, body }
                  : comment
              ),
              updatedAt: new Date().toISOString(),
            }
          : thread
      )
    );
  }

  async function updateReviewThread(input: {
    body: string;
    line?: number | null;
    range?: ReviewThreadRange | null;
    threadId: string;
    title: string;
  }) {
    const title = input.title.trim();
    const body = input.body.trim();

    if (!title || !body) {
      setLog("Review notes need both a title and a message.");
      return false;
    }

    const targetThread = reviewThreads.find((thread) => thread.id === input.threadId);

    if (!targetThread) {
      setLog("That review note could not be found.");
      return false;
    }

    const normalizedLine =
      typeof input.line === "number" && Number.isFinite(input.line)
        ? Math.max(1, Math.trunc(input.line))
        : normalizeReviewRange(input.range)?.startLine ??
          (targetThread.path ? targetThread.line : null);
    const baseContent =
      targetThread.path
        ? fileSessions[targetThread.path]?.isLoaded
          ? fileSessions[targetThread.path]?.content ?? ""
          : await fetchFileContent(targetThread.path).catch(() => "")
        : "";
    const normalizedRange =
      normalizeReviewRangeForContent(baseContent, input.range) ??
      targetThread.range ??
      null;
    const nextAnchor =
      targetThread.path && normalizedLine !== null
        ? createReviewThreadAnchor(
            baseContent,
            normalizedLine,
            normalizedRange
          )
        : null;

    return updateStoredReviewThreads((currentThreads) =>
      currentThreads.map((thread) =>
        thread.id === input.threadId
          ? {
              ...thread,
              anchor: nextAnchor,
              body,
              line: normalizedLine,
              range: normalizedRange,
              title,
              updatedAt: new Date().toISOString(),
            }
          : thread
      )
    );
  }

  async function deleteReviewThread(threadId: string) {
    const targetThread = reviewThreads.find((thread) => thread.id === threadId);

    if (!targetThread) {
      setLog("That review note could not be found.");
      return false;
    }

    return updateStoredReviewThreads((currentThreads) =>
      currentThreads.filter((thread) => thread.id !== threadId)
    );
  }

  async function updateReviewThreadStatus(
    threadId: string,
    status: ReviewThreadStatus
  ) {
    return updateStoredReviewThreads((currentThreads) =>
      currentThreads.map((thread) =>
        thread.id === threadId
          ? {
              ...thread,
              status,
              updatedAt: new Date().toISOString(),
            }
          : thread
      )
    );
  }

  async function refreshReviewAnchorsForPath(
    filePath: string,
    nextContent: string
  ) {
    const normalizedPath = normalizeClientPath(filePath);

    if (!normalizedPath) {
      return;
    }

    const currentThreads = reviewThreadsRef.current;
    const matchingThreads = currentThreads.filter(
      (thread) => thread.path === normalizedPath && thread.line !== null
    );

    if (matchingThreads.length === 0) {
      return;
    }

    const relocatedThreads = await relocateReviewThreadsForContent(
      currentThreads,
      async (path) => (path === normalizedPath ? nextContent : fetchFileContent(path))
    );

    if (relocatedThreads.changed) {
      commitReviewThreadsState(relocatedThreads.threads);
      await persistReviewThreads(relocatedThreads.threads, { skipRefresh: true });
      dirtyReviewAnchorPathsRef.current.delete(normalizedPath);
      return;
    }

    if (dirtyReviewAnchorPathsRef.current.has(normalizedPath)) {
      await persistReviewThreads(currentThreads, { skipRefresh: true });
      dirtyReviewAnchorPathsRef.current.delete(normalizedPath);
    }
  }

  async function updateProjectZoteroSettings(
    input: TexforgeZoteroConfig & { preserveExistingApiKey?: boolean }
  ) {
    try {
      const response = await fetch("/api/project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-zotero-settings",
          ...input,
        }),
      });
      const data = await readJsonOrThrow<ProjectConfigResponse & { message?: string }>(
        response
      );
      const discoveredCompileTargets = Array.isArray(data.compileTargets)
        ? data.compileTargets.filter(
            (target): target is string => typeof target === "string"
          )
        : [];
      const nextProject = {
        compileTargets:
          discoveredCompileTargets.length > 0
            ? discoveredCompileTargets
            : data.exists
              ? [data.config.mainFile]
              : [],
        config: data.config,
        configPath: data.configPath,
        exists: data.exists,
      };
      const nextCompileTarget =
        nextProject.compileTargets.length > 0
          ? pickCompileTarget(
              nextProject.compileTargets,
              compileTarget,
              nextProject.config.mainFile
            )
          : "";

      setProject(nextProject);
      setCompileTargetState(nextCompileTarget);
      setPreviewPdfFile(
        nextCompileTarget
          ? derivePdfPathForTarget(nextProject.config, nextCompileTarget)
          : ""
      );
      setZotero(DEFAULT_ZOTERO_SYNC_STATE);
      await refreshBibliographyIndex();
      setZotero((currentValue) => ({
        ...currentValue,
        issues: deriveZoteroSyncIssues(
          nextProject.config.bibliography.zotero,
          null
        ),
      }));
      await refreshWorkspaces();
      setLog(data.message ?? "Updated Zotero settings.");
      return true;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to update Zotero settings."
      );
      return false;
    }
  }

  async function updateProjectSettings(input: {
    build?: Partial<
      Pick<
        TexforgeConfig["build"],
        "bibliography" | "engine" | "glossaries" | "index" | "timeoutMs"
      >
    >;
    export?: Partial<TexforgeConfig["export"]>;
    mainFile?: string;
    pdfFile?: string;
    projectName?: string;
  }) {
    try {
      const response = await fetch("/api/project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-project-settings",
          build: input.build,
          export: input.export,
          mainFile: input.mainFile,
          pdfFile: input.pdfFile,
          projectName: input.projectName,
        }),
      });
      const data = await readJsonOrThrow<ProjectConfigResponse & { message?: string }>(
        response
      );
      const discoveredCompileTargets = Array.isArray(data.compileTargets)
        ? data.compileTargets.filter(
            (target): target is string => typeof target === "string"
          )
        : [];
      const nextProject = {
        compileTargets:
          discoveredCompileTargets.length > 0
            ? discoveredCompileTargets
            : data.exists
              ? [data.config.mainFile]
              : [],
        config: data.config,
        configPath: data.configPath,
        exists: data.exists,
      };
      const nextCompileTarget =
        nextProject.compileTargets.length > 0
          ? pickCompileTarget(
              nextProject.compileTargets,
              compileTarget,
              nextProject.config.mainFile
            )
          : "";

      setProject(nextProject);
      setCompileTargetState(nextCompileTarget);
      setPreviewPdfFile(
        nextCompileTarget
          ? derivePdfPathForTarget(nextProject.config, nextCompileTarget)
          : ""
      );
      setFileSessions((currentSessions) => {
        const configSession = currentSessions[nextProject.configPath];

        if (!configSession?.isLoaded) {
          return currentSessions;
        }

        const nextConfigContent = `${JSON.stringify(nextProject.config, null, 2)}\n`;

        return {
          ...currentSessions,
          [nextProject.configPath]: {
            ...configSession,
            content: nextConfigContent,
            savedContent: nextConfigContent,
          },
        };
      });
      await refreshWorkspaces();
      setLog(data.message ?? "Updated project settings.");
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to update project settings."
      );
      return false;
    }
  }

  async function discoverZoteroLibraries() {
    setZotero((currentValue) => ({
      ...currentValue,
      error: null,
      status: "loading",
    }));

    try {
      const response = await fetch("/api/zotero", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "discover-libraries" }),
      });
      const data = await readJsonOrThrow<ZoteroResponse>(response);
      const libraries = Array.isArray(data.libraries) ? data.libraries : [];

      setZotero((currentValue) => ({
        ...currentValue,
        error: null,
        issues: deriveZoteroSyncIssues(
          project.config.bibliography.zotero,
          null
        ),
        lastSyncedAt: new Date().toISOString(),
        libraries,
        status: "ready",
      }));
      return libraries;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to discover Zotero libraries.";

      setZotero((currentValue) => ({
        ...currentValue,
        error: message,
        issues: deriveZoteroSyncIssues(
          project.config.bibliography.zotero,
          message
        ),
        status: "error",
      }));
      setLog(message);
      return [] as ZoteroRemoteLibrary[];
    }
  }

  async function browseZoteroCollections() {
    setZotero((currentValue) => ({
      ...currentValue,
      error: null,
      status: "loading",
    }));

    try {
      const response = await fetch("/api/zotero", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "browse-collections" }),
      });
      const data = await readJsonOrThrow<ZoteroResponse>(response);
      const collections = Array.isArray(data.collections) ? data.collections : [];

      setZotero((currentValue) => ({
        ...currentValue,
        collections,
        error: null,
        issues: deriveZoteroSyncIssues(
          project.config.bibliography.zotero,
          null
        ),
        lastSyncedAt: new Date().toISOString(),
        status: "ready",
      }));
      return collections;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to browse Zotero collections.";

      setZotero((currentValue) => ({
        ...currentValue,
        error: message,
        issues: deriveZoteroSyncIssues(
          project.config.bibliography.zotero,
          message
        ),
        status: "error",
      }));
      setLog(message);
      return [] as ZoteroRemoteCollection[];
    }
  }

  async function refreshZoteroItems(options?: {
    collectionKey?: string | null;
    limit?: number;
  }) {
    setZotero((currentValue) => ({
      ...currentValue,
      error: null,
      status: "loading",
    }));

    try {
      const response = await fetch("/api/zotero", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "preview-items",
          collectionKey: options?.collectionKey ?? null,
          limit: options?.limit ?? null,
        }),
      });
      const data = await readJsonOrThrow<ZoteroResponse>(response);
      const items = Array.isArray(data.items) ? data.items : [];

      setZotero((currentValue) => ({
        ...currentValue,
        error: null,
        items,
        issues: deriveZoteroSyncIssues(
          project.config.bibliography.zotero,
          null
        ),
        lastSyncedAt: new Date().toISOString(),
        selectedCollectionKey: options?.collectionKey ?? null,
        status: "ready",
      }));
      setLog(
        items.length > 0
          ? `Loaded ${items.length} live Zotero item${items.length === 1 ? "" : "s"}.`
          : "No live Zotero items matched that scope."
      );
      return items;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to refresh live Zotero items.";

      setZotero((currentValue) => ({
        ...currentValue,
        error: message,
        issues: deriveZoteroSyncIssues(
          project.config.bibliography.zotero,
          message
        ),
        status: "error",
      }));
      setLog(message);
      return [] as ZoteroRemoteItem[];
    }
  }

  async function syncWorkspaceAfterGitMutation(options?: {
    rehydrateActiveFile?: boolean;
  }) {
    const nextEntries = await refreshFiles();
    await refreshProjectConfig();
    await refreshGitRepository();

    const nextFileSet = new Set(
      nextEntries
        .filter((entry): entry is WorkspaceFile => entry.kind === "file")
        .map((entry) => entry.path)
    );
    const nextOpenFiles = openFiles.filter((filePath) => nextFileSet.has(filePath));
    const nextActiveFile = nextFileSet.has(activeFile)
      ? activeFile
      : nextOpenFiles[0] ?? "";

    setOpenFiles(nextOpenFiles);
    setFileSessions((currentSessions) =>
      Object.fromEntries(
        Object.entries(currentSessions).filter(([filePath]) => nextFileSet.has(filePath))
      )
    );
    setActiveFile(nextActiveFile);

    if (options?.rehydrateActiveFile !== false && nextActiveFile) {
      await ensureFileLoaded(nextActiveFile, true);
    }
  }

  async function runGitMutation(
    body: Record<string, unknown>,
    successMessage: string,
    options?: { rehydrateActiveFile?: boolean }
  ) {
    const action = typeof body.action === "string" ? body.action : "git";

    try {
      setGitPendingAction(action);
      const response = await fetch("/api/git", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => null)) as
        | (GitRepositoryResponse & {
            code?: unknown;
            error?: unknown;
            ok?: boolean;
          })
        | null;

      if (!response.ok) {
        const code = typeof data?.code === "string" ? data.code : null;
        const message =
          typeof data?.error === "string"
            ? data.error
            : "Unable to complete the Git action.";

        setGitWorkflowNotice({
          action,
          code,
          message,
        });
        setLog(message);
        await refreshGitRepository();
        return false;
      }

      setGitWorkflowNotice({
        action: null,
        code: null,
        message: null,
      });

      if (typeof data?.message === "string" && data.message.trim().length > 0) {
        setLog(data.message);
      } else {
        setLog(successMessage);
      }

      await syncWorkspaceAfterGitMutation(options);
      return true;
    } catch (error) {
      setGitWorkflowNotice({
        action,
        code: "CLIENT_GIT_REQUEST_FAILED",
        message:
          error instanceof Error ? error.message : "Unable to complete the Git action.",
      });
      setLog(
        error instanceof Error ? error.message : "Unable to complete the Git action."
      );
      return false;
    } finally {
      setGitPendingAction(null);
    }
  }

  async function fetchFileContent(filePath: string) {
    const response = await fetch(
      `/api/file?path=${encodeURIComponent(filePath)}`,
      { cache: "no-store" }
    );
    const data = await readJsonOrThrow<FileContentResponse>(response);
    return typeof data.content === "string" ? data.content : "";
  }

  async function ensureFileLoaded(filePath: string, forceReload = false) {
    const normalizedPath = normalizeClientPath(filePath);

    if (!normalizedPath) {
      return false;
    }

    if (isPreviewableWorkspacePath(normalizedPath)) {
      setFileSessions((currentSessions) => {
        if (!forceReload && currentSessions[normalizedPath]?.isLoaded) {
          return currentSessions;
        }

        return {
          ...currentSessions,
          [normalizedPath]: createLoadedSession(""),
        };
      });
      return true;
    }

    if (!forceReload && fileSessions[normalizedPath]?.isLoaded) {
      return true;
    }

    setLoadingFilePath(normalizedPath);

    try {
      const nextContent = await fetchFileContent(normalizedPath);

      setFileSessions((currentSessions) => {
        if (!forceReload && currentSessions[normalizedPath]?.isLoaded) {
          return currentSessions;
        }

        return {
          ...currentSessions,
          [normalizedPath]: createLoadedSession(nextContent),
        };
      });

      return true;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : `Unable to load ${normalizedPath}.`
      );
      return false;
    } finally {
      setLoadingFilePath((currentPath) =>
        currentPath === normalizedPath ? null : currentPath
      );
    }
  }

  async function saveFileSession(filePath: string, nextContent?: string) {
    const normalizedPath = normalizeClientPath(filePath);
    const session = fileSessions[normalizedPath];

    if (!normalizedPath || !session?.isLoaded) {
      return true;
    }

    const contentToSave = nextContent ?? session.content;
    setIsSaving(true);

    try {
      const response = await fetch("/api/file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: contentToSave, path: normalizedPath }),
      });

      await readJsonOrThrow<MutationResponse>(response);
      const savedAt = new Date().toISOString();

      setFileSessions((currentSessions) => {
        const currentSession = currentSessions[normalizedPath];

        if (!currentSession) {
          return currentSessions;
        }

        return {
          ...currentSessions,
          [normalizedPath]: {
            ...currentSession,
            lastSavedAt: savedAt,
            savedContent: contentToSave,
          },
        };
      });

      if (normalizedPath === project.configPath) {
        await refreshProjectConfig();
      }

      await refreshFiles();
      await refreshWorkspaces();
      if (
        normalizedPath === project.configPath ||
        normalizedPath.toLowerCase().endsWith(".bib")
      ) {
        await refreshBibliographyIndex();
      }
      await refreshGitRepository();
      await refreshReviewAnchorsForPath(normalizedPath, contentToSave);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "An unknown save error occurred."
      );
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  async function saveActiveFile(value = content) {
    if (!activeFile) {
      return true;
    }

    return runCompileLifecycle({
      activeFileSave: {
        filePath: activeFile,
        value,
      },
      source: "save",
    });
  }

  async function saveDirtyOpenFiles(excludedPaths: string[] = []) {
    const excludedPathSet = new Set(
      excludedPaths.map((filePath) => normalizeClientPath(filePath)).filter(Boolean)
    );
    const dirtyFiles = openFiles.filter((filePath) => {
      const session = fileSessions[filePath];
      return (
        !excludedPathSet.has(filePath) &&
        session?.isLoaded &&
        session.content !== session.savedContent
      );
    });

    for (const filePath of dirtyFiles) {
      const session = fileSessions[filePath];
      const saved = await saveFileSession(filePath, session?.content);

      if (!saved) {
        return false;
      }
    }

    return true;
  }

  async function refreshDocumentArtifacts() {
    await refreshFiles();
    await refreshBibliographyIndex();
    await refreshGitRepository();
    await refreshReviewThreads();
  }

  async function searchWorkspace(query: string) {
    const trimmedQuery = query.trim();

    if (!trimmedQuery) {
      return [];
    }

    try {
      const response = await fetch(
        `/api/file?mode=search&query=${encodeURIComponent(trimmedQuery)}&limit=24`,
        { cache: "no-store" }
      );
      const data = await readJsonOrThrow<SearchResponse>(response);
      return Array.isArray(data.matches) ? data.matches : [];
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to search workspace files."
      );
      return [];
    }
  }

  function insertCitationKey(citationKey: string) {
    const trimmedKey = citationKey.trim();

    if (!trimmedKey) {
      setLog("A citation key is required.");
      return false;
    }

    if (!activeFile) {
      setLog("Open a source file before inserting a citation.");
      return false;
    }

    setPendingCitationInsert({
      citationKey: trimmedKey,
      id: Date.now(),
    });
    return true;
  }

  function resetWorkspaceView() {
    setEntries([]);
    setActiveFile("");
    setOpenFiles([]);
    setFileSessions({});
    setCompileState("idle");
    setDocumentLifecycle(DEFAULT_DOCUMENT_LIFECYCLE_STATE);
    setCompileTargetState("");
    setDiagnostics([]);
    setBibliography(DEFAULT_BIBLIOGRAPHY_INDEX);
    setZotero(DEFAULT_ZOTERO_SYNC_STATE);
    setGit(DEFAULT_GIT_STATE);
    setGitWorkflowNotice({
      action: null,
      code: null,
      message: null,
    });
    setGitDiff({ diff: null, error: null, isLoading: false });
    setPendingCitationInsert(null);
    dirtyReviewAnchorPathsRef.current.clear();
    commitReviewThreadsState([]);
    setGitPendingAction(null);
    setHighlightedReviewThreadId(null);
    setLog("Compiler log will appear here.");
    setLastCompiledAt(null);
    setPdfVersion(Date.now());
    setPreviewPdfFile("");
    setPreviewJumpTarget(null);
  }

  async function loadCurrentWorkspace(
    workspaceCatalog?: WorkspaceCatalog
  ) {
    suspendEditorSessionPersistenceRef.current = true;
    try {
      const nextProject = await refreshProjectConfig();
      const nextEntries = await refreshFiles();
      const nextWorkspacePath =
        workspaceCatalog?.activeWorkspace.path ?? workspacePath;
      const nextWorkspaceStorageKey = normalizeWorkspaceStorageKey(nextWorkspacePath);
      const currentWorkspace =
        workspaceCatalog?.projects.find(
          (workspace) => workspace.path === workspaceCatalog.activeWorkspace.path
        ) ??
        workspaces.find((workspace) => workspace.path === workspacePath) ??
        null;
      const preferredCompileTarget = pickCompileTarget(
        nextProject.compileTargets,
        currentWorkspace?.mainFile ?? nextProject.config.mainFile,
        nextProject.config.mainFile
      );
      const preferredFile = currentWorkspace?.mainFile ?? preferredCompileTarget;
      const initialFile = nextEntries.find(
        (entry) => entry.kind === "file" && entry.path === preferredFile
      );
      const availableFilePaths = new Set(
        nextEntries
          .filter((entry): entry is WorkspaceFile => entry.kind === "file")
          .map((entry) => entry.path)
      );
      const storedSession =
        readStoredEditorWorkspaceSessions()[nextWorkspaceStorageKey] ?? null;
      const restoredOpenFiles = (
        storedSession?.openFiles.length
          ? storedSession.openFiles
          : initialFile?.kind === "file"
            ? [initialFile.path]
            : []
      ).filter((filePath, index, collection) => {
        return (
          availableFilePaths.has(filePath) &&
          collection.indexOf(filePath) === index
        );
      });
      const restoredActiveFile =
        storedSession?.activeFile &&
        availableFilePaths.has(storedSession.activeFile)
          ? storedSession.activeFile
          : "";
      const nextOpenFiles =
        restoredActiveFile && !restoredOpenFiles.includes(restoredActiveFile)
          ? [...restoredOpenFiles, restoredActiveFile]
          : restoredOpenFiles;
      const nextActiveFile =
        restoredActiveFile && nextOpenFiles.includes(restoredActiveFile)
          ? restoredActiveFile
          : nextOpenFiles[0] ?? "";

      setCompileTargetState(preferredCompileTarget);
      setPreviewPdfFile(
        derivePdfPathForTarget(nextProject.config, preferredCompileTarget)
      );
      await refreshGitRepository();
      await refreshBibliographyIndex();
      await refreshReviewThreads();

      if (currentWorkspace) {
        rememberRecentWorkspace(currentWorkspace);
      }

      if (nextActiveFile) {
        setActiveFile(nextActiveFile);
        setOpenFiles(nextOpenFiles);
        await ensureFileLoaded(nextActiveFile, true);
        return;
      }

      setActiveFile("");
      setOpenFiles([]);
    } finally {
      suspendEditorSessionPersistenceRef.current = false;
    }
  }

  async function switchWorkspace(nextWorkspacePath: string) {
    const normalizedWorkspacePath = normalizeClientPath(nextWorkspacePath);

    if (normalizedWorkspacePath === workspacePath) {
      return true;
    }

    if (
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Switch",
        message: "Unsaved tab changes will be discarded.",
        title: "Switch workspaces?",
      }))
    ) {
      return false;
    }

    try {
      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: normalizedWorkspacePath }),
      });
      const data = await readJsonOrThrow<WorkspaceCatalogResponse>(response);
      const workspaceCatalog = parseWorkspaceCatalog(data.catalog);

      suspendEditorSessionPersistenceRef.current = true;
      setWorkspacePath(workspaceCatalog.activeWorkspace.path);
      setMountedProjectsRoot(workspaceCatalog.mountedProjectsRoot);
      setWorkspaces(workspaceCatalog.projects);
      setProjectSwitcherOpen(false);
      resetWorkspaceView();
      await loadCurrentWorkspace(workspaceCatalog);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to switch workspace."
      );
      return false;
    }
  }

  async function createWorkspaceProject(input: {
    path: string;
    projectName?: string;
    template: WorkspaceProjectCreateTemplate;
    templateFile?: File | null;
  }) {
    const normalizedWorkspacePath = normalizeClientPath(input.path);

    if (!normalizedWorkspacePath) {
      setLog("A project path is required.");
      return false;
    }

    if (
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Create",
        message: "Unsaved tab changes will be discarded.",
        title: "Create and switch projects?",
      }))
    ) {
      return false;
    }

    if (input.template === "custom" && !input.templateFile) {
      setLog("Select a ZIP file for the custom template.");
      return false;
    }

    try {
      const response =
        input.template === "custom"
          ? await fetch("/api/workspace", {
              method: "POST",
              body: (() => {
                const formData = new FormData();
                formData.set("action", "create");
                formData.set("path", normalizedWorkspacePath);
                formData.set("projectName", input.projectName ?? "");
                formData.set("template", input.template);
                formData.set("templateFile", input.templateFile as File);
                return formData;
              })(),
            })
          : await fetch("/api/workspace", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "create",
                path: normalizedWorkspacePath,
                projectName: input.projectName,
                template: input.template,
              }),
            });
      const data = await readJsonOrThrow<WorkspaceCatalogResponse>(response);
      const workspaceCatalog = parseWorkspaceCatalog(data.catalog);

      setWorkspacePath(workspaceCatalog.activeWorkspace.path);
      setMountedProjectsRoot(workspaceCatalog.mountedProjectsRoot);
      setWorkspaces(workspaceCatalog.projects);
      setProjectSwitcherOpen(false);
      resetWorkspaceView();
      await loadCurrentWorkspace(workspaceCatalog);
      setLog(`Created project ${workspaceCatalog.activeWorkspace.path}.`);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to create the project."
      );
      return false;
    }
  }

  async function importWorkspaceProject(input: {
    archiveFile?: File | null;
    folderEntries?: Array<{ file: File; path: string }>;
    mode?: "folder" | "workspace" | "zip";
    path: string;
    projectName?: string;
  }) {
    const normalizedWorkspacePath = normalizeClientPath(input.path);
    const importMode = input.mode ?? "workspace";

    if (!normalizedWorkspacePath) {
      setLog("A project path is required.");
      return false;
    }

    if (importMode === "zip" && !input.archiveFile) {
      setLog("Select a ZIP archive to import.");
      return false;
    }

    if (
      importMode === "folder" &&
      (!input.folderEntries || input.folderEntries.length === 0)
    ) {
      setLog("Select a local folder to import.");
      return false;
    }

    if (
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Import",
        message: "Unsaved tab changes will be discarded.",
        title: "Import and switch projects?",
      }))
    ) {
      return false;
    }

    try {
      const response =
        importMode === "zip"
          ? await fetch("/api/workspace", {
              method: "POST",
              body: (() => {
                const formData = new FormData();
                formData.set("action", "import");
                formData.set("importMode", "zip");
                formData.set("path", normalizedWorkspacePath);
                formData.set("projectName", input.projectName ?? "");
                formData.set("archiveFile", input.archiveFile as File);
                return formData;
              })(),
            })
          : importMode === "folder"
            ? await fetch("/api/workspace", {
                method: "POST",
                body: (() => {
                  const formData = new FormData();
                  formData.set("action", "import");
                  formData.set("importMode", "folder");
                  formData.set("path", normalizedWorkspacePath);
                  formData.set("projectName", input.projectName ?? "");
                  for (const entry of input.folderEntries ?? []) {
                    formData.append("files", entry.file);
                    formData.append("paths", entry.path);
                  }
                  return formData;
                })(),
              })
            : await fetch("/api/workspace", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "import",
                  path: normalizedWorkspacePath,
                  projectName: input.projectName,
                }),
              });
      const data = await readJsonOrThrow<WorkspaceCatalogResponse>(response);
      const workspaceCatalog = parseWorkspaceCatalog(data.catalog);

      setWorkspacePath(workspaceCatalog.activeWorkspace.path);
      setMountedProjectsRoot(workspaceCatalog.mountedProjectsRoot);
      setWorkspaces(workspaceCatalog.projects);
      setProjectSwitcherOpen(false);
      resetWorkspaceView();
      await loadCurrentWorkspace(workspaceCatalog);
      setLog(`Imported project ${workspaceCatalog.activeWorkspace.path}.`);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to import the project."
      );
      return false;
    }
  }

  async function configureGitIdentity(input: {
    scope: "global" | "local";
    userEmail: string;
    userName: string;
  }) {
    const userName = input.userName.trim();
    const userEmail = input.userEmail.trim();

    if (!userName || !userEmail) {
      setLog("Both Git user name and email are required.");
      return false;
    }

    return runGitMutation(
      {
        action: "set-identity",
        scope: input.scope,
        userEmail,
        userName,
      },
      "Git identity saved.",
      { rehydrateActiveFile: false }
    );
  }

  async function promptForGitIdentity(options?: {
    initialScope?: "global" | "local";
    title?: string;
  }) {
    const userName = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: git.userName ?? "",
      title: options?.title ?? "Git user.name",
    });

    if (!userName) {
      return false;
    }

    const userEmail = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: git.userEmail ?? "",
      title: "Git user.email",
    });

    if (!userEmail) {
      return false;
    }

    const scope = await requestChoice<"local" | "global">({
      choices:
        options?.initialScope === "global"
          ? [
              {
                label: "Global",
                value: "global",
              },
              {
                label: "Local",
                value: "local",
              },
            ]
          : [
              {
                label: "Local",
                value: "local",
              },
              {
                label: "Global",
                value: "global",
              },
            ],
      message:
        "Local saves the identity for just this repository. Global reuses it across TeXForge projects.",
      title: "Save Git identity where?",
    });

    if (!scope) {
      return false;
    }

    return configureGitIdentity({
      scope,
      userEmail,
      userName,
    });
  }

  function updateDocumentLifecycle(
    phase: DocumentLifecyclePhase,
    source: DocumentLifecycleSource | null,
    label: string
  ) {
    setDocumentLifecycle({
      label,
      phase,
      source,
    });
  }

  async function ensureGitIdentityForCommit() {
    if (git.identityConfigured) {
      return true;
    }

    return promptForGitIdentity({
      initialScope: git.isRepository ? "local" : "global",
      title: "Git user.name is required before committing",
    });
  }

  async function initializeGitRepository(options?: {
    includeLatexGitIgnore?: boolean;
  }) {
    if (git.isRepository) {
      setLog("This workspace is already inside a Git repository.");
      return false;
    }

    return runGitMutation(
      {
        action: "init",
        includeLatexGitIgnore: options?.includeLatexGitIgnore === true,
      },
      "Git repository initialized.",
      { rehydrateActiveFile: false }
    );
  }

  async function connectGitRemote(input: {
    authMode?: GitRemoteAuthMode;
    authToken?: string;
    authUserName?: string;
    name?: string;
    replaceExisting?: boolean;
    url: string;
  }) {
    const remoteName = (input.name ?? "origin").trim() || "origin";
    let remoteUrl: string;

    try {
      remoteUrl = buildGitRemoteUrl({
        authMode: input.authMode ?? "direct",
        authToken: input.authToken,
        authUserName: input.authUserName,
        remoteUrl: input.url,
      });
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to prepare the remote URL."
      );
      return false;
    }

    if (!git.isRepository) {
      setLog("Initialize a Git repository before connecting a remote.");
      return false;
    }

    const shouldReplace =
      input.replaceExisting ??
      (git.remotes.includes(remoteName) &&
        (await requestConfirmation({
          confirmLabel: "Replace",
          title: `Replace remote ${remoteName}?`,
        })));

    if (git.remotes.includes(remoteName) && !shouldReplace) {
      return false;
    }

    if (
      input.authMode === "token" &&
      !(await requestConfirmation({
        confirmLabel: "Store token",
        message:
          "This token will be written into the repository remote URL inside .git/config in this container.",
        title: "Store HTTPS credentials in the remote URL?",
      }))
    ) {
      return false;
    }

    return runGitMutation(
      {
        action: "add-remote",
        name: remoteName,
        replaceExisting: shouldReplace,
        url: remoteUrl,
      },
      "Remote connected.",
      { rehydrateActiveFile: false }
    );
  }

  async function cloneWorkspaceProjectFromRemote(input: {
    authMode?: GitRemoteAuthMode;
    authToken?: string;
    authUserName?: string;
    branch?: string;
    path: string;
    projectName?: string;
    remoteUrl: string;
  }) {
    const normalizedWorkspacePath = normalizeClientPath(input.path);

    if (!normalizedWorkspacePath) {
      setLog("A project path is required.");
      return false;
    }

    let remoteUrl: string;

    try {
      remoteUrl = buildGitRemoteUrl({
        authMode: input.authMode ?? "direct",
        authToken: input.authToken,
        authUserName: input.authUserName,
        remoteUrl: input.remoteUrl,
      });
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to prepare the remote URL."
      );
      return false;
    }

    if (
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Clone",
        message: "Unsaved tab changes will be discarded.",
        title: "Clone and switch projects?",
      }))
    ) {
      return false;
    }

    if (
      input.authMode === "token" &&
      !(await requestConfirmation({
        confirmLabel: "Store token",
        message:
          "The clone will store this token inside the cloned repository remote URL in .git/config within the container.",
        title: "Store HTTPS credentials in the cloned remote?",
      }))
    ) {
      return false;
    }

    try {
      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "clone-remote",
          branch: input.branch,
          path: normalizedWorkspacePath,
          projectName: input.projectName,
          remoteUrl,
        }),
      });
      const data = await readJsonOrThrow<WorkspaceCatalogResponse>(response);
      const workspaceCatalog = parseWorkspaceCatalog(data.catalog);

      setWorkspacePath(workspaceCatalog.activeWorkspace.path);
      setMountedProjectsRoot(workspaceCatalog.mountedProjectsRoot);
      setWorkspaces(workspaceCatalog.projects);
      setProjectSwitcherOpen(false);
      resetWorkspaceView();
      await loadCurrentWorkspace(workspaceCatalog);
      setLog(`Cloned project ${workspaceCatalog.activeWorkspace.path}.`);
      return true;
    } catch (error) {
      const message =
        error instanceof Error
          ? redactGitRemoteSecrets(error.message)
          : "Unable to clone the remote repository.";
      setLog(message);
      await requestTextInput({
        confirmLabel: "Close",
        defaultValue: message,
        message:
          "TeXForge could not clone this repository. Review the exact Git error below.",
        title: "Clone failed",
      });
      return false;
    }
  }

  async function importWorkspaceEntries(
    importEntries: Array<{ file: File; path: string }>,
    targetDirectory = ""
  ) {
    const normalizedTargetDirectory = normalizeClientPath(targetDirectory);
    const validEntries = importEntries.filter(
      (entry) => entry.path.trim().length > 0 && entry.file.size >= 0
    );

    if (validEntries.length === 0) {
      setLog("Select at least one file to import.");
      return false;
    }

    const formData = new FormData();
    formData.set("path", normalizedTargetDirectory);
    validEntries.forEach((entry) => {
      formData.append("files", entry.file, entry.file.name);
      formData.append("paths", normalizeClientPath(entry.path));
    });

    try {
      const response = await fetch("/api/file", {
        method: "POST",
        body: formData,
      });
      await readJsonOrThrow<MutationResponse & { paths?: string[] }>(response);
      await refreshFiles();
      await refreshBibliographyIndex();
      await refreshGitRepository();
      setLog(`Imported ${validEntries.length} file${validEntries.length === 1 ? "" : "s"}.`);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to import selected files."
      );
      return false;
    }
  }

  async function revealFolderInFileManager(projectPath = "") {
    const normalizedPath = normalizeClientPath(projectPath);

    try {
      const desktopBridge =
        typeof window !== "undefined"
          ? (
              window as Window & {
                texforgeDesktop?: {
                  openFolder?: (
                    subPath: string
                  ) => Promise<{ error?: string; ok: boolean }>;
                };
              }
            ).texforgeDesktop
          : undefined;

      if (desktopBridge?.openFolder) {
        const result = await desktopBridge.openFolder(normalizedPath);
        if (!result.ok) {
          setLog(result.error || "Unable to open folder in file manager.");
          return false;
        }
        return true;
      }

      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reveal-folder",
          path: normalizedPath,
        }),
      });
      await readJsonOrThrow<{ ok: boolean }>(response);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to open folder in file manager."
      );
      return false;
    }
  }

  async function renameWorkspaceProject(
    currentWorkspacePath: string,
    nextWorkspacePath: string
  ) {
    const normalizedCurrentPath = normalizeClientPath(currentWorkspacePath);
    const normalizedNextPath = normalizeClientPath(nextWorkspacePath);

    if (!normalizedCurrentPath || !normalizedNextPath) {
      setLog("Both the current project path and the new project path are required.");
      return false;
    }

    if (
      normalizedCurrentPath === workspacePath &&
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Rename",
        message: "Unsaved tab changes will be discarded.",
        title: "Rename the active project?",
      }))
    ) {
      return false;
    }

    try {
      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rename",
          nextPath: normalizedNextPath,
          path: normalizedCurrentPath,
        }),
      });
      const data = await readJsonOrThrow<WorkspaceCatalogResponse>(response);
      const workspaceCatalog = parseWorkspaceCatalog(data.catalog);

      setWorkspacePath(workspaceCatalog.activeWorkspace.path);
      setMountedProjectsRoot(workspaceCatalog.mountedProjectsRoot);
      setWorkspaces(workspaceCatalog.projects);

      if (normalizedCurrentPath === workspacePath) {
        resetWorkspaceView();
        await loadCurrentWorkspace(workspaceCatalog);
      }

      setLog(`Renamed project to ${normalizedNextPath}.`);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to rename the project."
      );
      return false;
    }
  }

  async function archiveWorkspaceProject(targetWorkspacePath: string) {
    const normalizedWorkspacePath = normalizeClientPath(targetWorkspacePath);

    if (!normalizedWorkspacePath) {
      setLog("A project path is required.");
      return false;
    }

    if (
      normalizedWorkspacePath === workspacePath &&
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Archive",
        message: "Unsaved tab changes will be discarded.",
        title: "Archive the active project?",
      }))
    ) {
      return false;
    }

    try {
      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "archive",
          path: normalizedWorkspacePath,
        }),
      });
      const data = await readJsonOrThrow<WorkspaceCatalogResponse>(response);
      const workspaceCatalog = parseWorkspaceCatalog(data.catalog);

      setWorkspacePath(workspaceCatalog.activeWorkspace.path);
      setMountedProjectsRoot(workspaceCatalog.mountedProjectsRoot);
      setWorkspaces(workspaceCatalog.projects);

      if (normalizedWorkspacePath === workspacePath) {
        resetWorkspaceView();
        await loadCurrentWorkspace(workspaceCatalog);
      }

      setLog(`Archived project ${normalizedWorkspacePath}.`);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to archive the project."
      );
      return false;
    }
  }

  async function deleteWorkspaceProject(
    targetWorkspacePath: string,
    confirmationPath: string
  ) {
    const normalizedWorkspacePath = normalizeClientPath(targetWorkspacePath);
    const normalizedConfirmationPath = normalizeClientPath(confirmationPath);

    if (!normalizedWorkspacePath || !normalizedConfirmationPath) {
      setLog("A project path and confirmation path are required.");
      return false;
    }

    if (
      normalizedWorkspacePath === workspacePath &&
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Delete",
        danger: true,
        message: "Unsaved tab changes will be discarded.",
        title: "Delete the active project?",
      }))
    ) {
      return false;
    }

    try {
      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete",
          confirmationPath: normalizedConfirmationPath,
          path: normalizedWorkspacePath,
        }),
      });
      const data = await readJsonOrThrow<WorkspaceCatalogResponse>(response);
      const workspaceCatalog = parseWorkspaceCatalog(data.catalog);

      setWorkspacePath(workspaceCatalog.activeWorkspace.path);
      setMountedProjectsRoot(workspaceCatalog.mountedProjectsRoot);
      setWorkspaces(workspaceCatalog.projects);

      if (normalizedWorkspacePath === workspacePath) {
        resetWorkspaceView();
        await loadCurrentWorkspace(workspaceCatalog);
      }

      setLog(`Deleted project ${normalizedWorkspacePath}.`);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to delete the project."
      );
      return false;
    }
  }

  async function runCompileLifecycle(input: {
    clean?: boolean;
    source: DocumentLifecycleSource;
    activeFileSave?: {
      filePath: string;
      value: string;
    };
  }) {
    const willSaveOtherDirtyFiles = openFiles.some((filePath) => {
      if (input.activeFileSave && filePath === input.activeFileSave.filePath) {
        return false;
      }

      const session = fileSessions[filePath];
      return session?.isLoaded && session.content !== session.savedContent;
    });

    const result = await runDocumentLifecycleFlow({
      activeFileSave: input.activeFileSave,
      applyCompileResponse: async (data: CompileResponse) => {
        const ok = data.ok === true;
        const cancelled = data.cancelled === true;
        const nextTarget =
          typeof data.target === "string" && data.target.length > 0
            ? data.target
            : compileTarget;
        const nextPdfFile =
          typeof data.pdfFile === "string" && data.pdfFile.length > 0
            ? data.pdfFile
            : derivePdfPathForTarget(project.config, nextTarget);
        const nextDiagnostics = Array.isArray(data.diagnostics)
          ? data.diagnostics.filter(
              (diagnostic): diagnostic is CompileDiagnostic => {
                return (
                  typeof diagnostic === "object" &&
                  diagnostic !== null &&
                  (diagnostic.severity === "error" ||
                    diagnostic.severity === "warning") &&
                  typeof diagnostic.message === "string" &&
                  typeof diagnostic.raw === "string" &&
                  typeof diagnostic.source === "string" &&
                  (typeof diagnostic.path === "string" ||
                    diagnostic.path === null) &&
                  (typeof diagnostic.line === "number" ||
                    diagnostic.line === null)
                );
              }
            )
          : [];
        const nextLog =
          typeof data.log === "string" && data.log.length > 0
            ? data.log
            : cancelled
              ? "Compilation cancelled."
              : ok
                ? "Compiled successfully."
                : "Compilation failed.";

        setCompileTargetState(nextTarget);
        setDiagnostics(nextDiagnostics);
        setPreviewPdfFile(nextPdfFile);
        setLog(nextLog);
        setCompileState(cancelled ? "idle" : ok ? "success" : "error");
        setPdfVersion(Date.now());

        if (ok) {
          setLastCompiledAt(new Date().toISOString());
        }
      },
      compileState,
      onCompileStateChange: setCompileState,
      onDiagnosticsReset: () => setDiagnostics([]),
      onLifecycleChange: (phase, source, label) =>
        updateDocumentLifecycle(phase, source, label),
      onLogChange: setLog,
      performCompile: async () => {
        const response = await fetch("/api/compile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            clean: input.clean === true,
            target: compileTarget,
          }),
        });

        return readJsonOrThrow<CompileResponse>(response);
      },
      refreshArtifacts: refreshDocumentArtifacts,
      saveDirtyOpenFiles,
      saveFileSession,
      source: input.source,
      willSaveOtherDirtyFiles,
    });

    return result.ok;
  }

  async function compileProject(options?: { clean?: boolean }) {
    await runCompileLifecycle({
      clean: options?.clean === true,
      source: options?.clean ? "rebuild-compile" : "manual-compile",
    });
  }

  async function rebuildProject() {
    await runCompileLifecycle({
      clean: true,
      source: "rebuild-compile",
    });
  }

  async function cancelCompile() {
    if (compileState !== "running") {
      return false;
    }

    setLog("Cancelling compile...");

    try {
      const response = await fetch("/api/compile", { method: "DELETE" });
      await readJsonOrThrow<Record<string, unknown>>(response);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to cancel the active compile."
      );
      return false;
    }
  }

  async function stageGitPaths(paths: string[]) {
    const targetPaths = paths.map((path) => normalizeClientPath(path)).filter(Boolean);

    for (const path of targetPaths) {
      const session = fileSessions[path];

      if (session?.isLoaded && session.content !== session.savedContent) {
        const saved = await saveFileSession(path, session.content);

        if (!saved) {
          return false;
        }
      }
    }

    return runGitMutation(
      { action: "stage", paths: targetPaths },
      "Changes staged.",
      { rehydrateActiveFile: true }
    );
  }

  async function unstageGitPaths(paths: string[]) {
    return runGitMutation(
      {
        action: "unstage",
        paths: paths.map((path) => normalizeClientPath(path)).filter(Boolean),
      },
      "Changes unstaged.",
      { rehydrateActiveFile: false }
    );
  }

  async function discardGitPaths(paths: string[]) {
    const targetPaths = paths.map((path) => normalizeClientPath(path)).filter(Boolean);
    const hasDirtySession = targetPaths.some((path) => {
      const session = fileSessions[path];
      return session?.isLoaded && session.content !== session.savedContent;
    });

    if (
      hasDirtySession &&
      !(await requestConfirmation({
        confirmLabel: "Discard",
        danger: true,
        message: "Unsaved editor content for the selected paths will be lost.",
        title: "Discard changes?",
      }))
    ) {
      return false;
    }

    return runGitMutation(
      { action: "discard", paths: targetPaths },
      "Changes discarded.",
      { rehydrateActiveFile: true }
    );
  }

  async function restoreGitFileFromHistory(input: {
    path: string;
    reference: string;
  }) {
    const normalizedPath = normalizeClientPath(input.path);
    const reference = input.reference.trim();

    if (!normalizedPath || !reference) {
      setLog("A file path and commit ref are required.");
      return false;
    }

    const session = fileSessions[normalizedPath];

    if (
      session?.isLoaded &&
      session.content !== session.savedContent &&
      !(await requestConfirmation({
        confirmLabel: "Restore",
        danger: true,
        message:
          "Unsaved editor content for this file will be replaced after a safety snapshot is written.",
        title: `Restore ${normalizedPath}?`,
      }))
    ) {
      return false;
    }

    const restored = await runGitMutation(
      {
        action: "restore-file",
        path: normalizedPath,
        reference,
      },
      "File restored.",
      { rehydrateActiveFile: true }
    );

    if (restored) {
      await ensureFileLoaded(normalizedPath, true);
    }

    return restored;
  }

  async function restoreGitProjectFromHistory(reference: string) {
    const normalizedReference = reference.trim();

    if (!normalizedReference) {
      setLog("A commit ref is required.");
      return false;
    }

    if (
      !(await requestConfirmation({
        confirmLabel: "Restore project",
        danger: true,
        message:
          "Tracked project files will be overwritten from history. Open editor changes will be saved first, then TeXForge will create a Git stash safety snapshot so you can apply it later.",
        title: `Restore project from ${normalizedReference.slice(0, 12)}?`,
      }))
    ) {
      return false;
    }

    const savedAllDirtyFiles = await saveDirtyOpenFiles();

    if (!savedAllDirtyFiles) {
      return false;
    }

    return runGitMutation(
      {
        action: "restore-project",
        reference: normalizedReference,
      },
      "Project restored.",
      { rehydrateActiveFile: true }
    );
  }

  async function commitGitChanges(message: string) {
    const identityReady = await ensureGitIdentityForCommit();

    if (!identityReady) {
      return false;
    }

    const savedAllDirtyFiles = await saveDirtyOpenFiles();

    if (!savedAllDirtyFiles) {
      return false;
    }

    return runGitMutation(
      { action: "commit", message },
      "Commit created.",
      { rehydrateActiveFile: true }
    );
  }

  async function checkoutGitReference(reference: string) {
    if (
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Checkout",
        message: "Dirty open tabs will be saved before switching refs.",
        title: `Checkout ${reference}?`,
      }))
    ) {
      return false;
    }

    const savedAllDirtyFiles = await saveDirtyOpenFiles();

    if (!savedAllDirtyFiles) {
      return false;
    }

    return runGitMutation(
      { action: "checkout", reference },
      "Checkout completed.",
      { rehydrateActiveFile: true }
    );
  }

  async function createGitBranch(input: { name: string; startPoint?: string }) {
    const name = input.name.trim();
    const startPoint = input.startPoint?.trim();

    if (!name) {
      setLog("A local branch name is required.");
      return false;
    }

    if (
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Create branch",
        message: "Dirty open tabs will be saved before creating and switching branches.",
        title: `Create branch ${name}?`,
      }))
    ) {
      return false;
    }

    const savedAllDirtyFiles = await saveDirtyOpenFiles();

    if (!savedAllDirtyFiles) {
      return false;
    }

    return runGitMutation(
      {
        action: "create-branch",
        name,
        startPoint,
      },
      "Branch created and checked out.",
      { rehydrateActiveFile: true }
    );
  }

  async function checkoutTrackingGitBranch(input: {
    localName?: string;
    remoteReference: string;
  }) {
    const remoteReference = input.remoteReference.trim();
    const localName = input.localName?.trim();

    if (!remoteReference) {
      setLog("A remote branch is required.");
      return false;
    }

    if (
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Track branch",
        message: "Dirty open tabs will be saved before creating and switching branches.",
        title: `Track ${remoteReference}?`,
      }))
    ) {
      return false;
    }

    const savedAllDirtyFiles = await saveDirtyOpenFiles();

    if (!savedAllDirtyFiles) {
      return false;
    }

    return runGitMutation(
      {
        action: "checkout-tracking-branch",
        localName,
        remoteReference,
      },
      "Tracking branch created and checked out.",
      { rehydrateActiveFile: true }
    );
  }

  async function mergeGitReference(reference: string) {
    const normalizedReference = reference.trim();

    if (!normalizedReference) {
      setLog("A branch or ref is required.");
      return false;
    }

    if (
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Merge",
        message: "Dirty open tabs will be saved before merging.",
        title: `Merge ${normalizedReference}?`,
      }))
    ) {
      return false;
    }

    const savedAllDirtyFiles = await saveDirtyOpenFiles();

    if (!savedAllDirtyFiles) {
      return false;
    }

    return runGitMutation(
      { action: "merge", reference: normalizedReference },
      "Merge completed.",
      { rehydrateActiveFile: true }
    );
  }

  async function abortGitMerge() {
    if (
      !(await requestConfirmation({
        confirmLabel: "Abort merge",
        danger: true,
        message: "Abort the in-progress merge and restore the pre-merge state?",
        title: "Abort Git merge?",
      }))
    ) {
      return false;
    }

    return runGitMutation(
      { action: "abort-merge" },
      "Merge aborted.",
      { rehydrateActiveFile: true }
    );
  }

  async function fetchGitRepository() {
    return runGitMutation(
      { action: "fetch" },
      "Fetch completed.",
      { rehydrateActiveFile: false }
    );
  }

  async function pullGitRepository() {
    if (
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Pull",
        message: "Dirty open tabs will be saved before pulling.",
        title: "Pull remote changes?",
      }))
    ) {
      return false;
    }

    const savedAllDirtyFiles = await saveDirtyOpenFiles();

    if (!savedAllDirtyFiles) {
      return false;
    }

    if (
      !(await requestConfirmation({
        confirmLabel: "Pull",
        title: "Pull remote changes with fast-forward only?",
      }))
    ) {
      return false;
    }

    return runGitMutation(
      { action: "pull" },
      "Pull completed.",
      { rehydrateActiveFile: true }
    );
  }

  async function pushGitRepository() {
    if (
      !(await requestConfirmation({
        confirmLabel: "Push",
        title: "Push local commits to the configured remote?",
      }))
    ) {
      return false;
    }

    return runGitMutation(
      { action: "push" },
      "Push completed.",
      { rehydrateActiveFile: false }
    );
  }

  async function retryCompile() {
    await runCompileLifecycle({
      source: "retry-compile",
    });
  }

  async function revealSourceInPreview(location: {
    column: number;
    line: number;
    path: string;
  }) {
    try {
      const response = await fetch("/api/synctex", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          column: location.column,
          direction: "forward",
          inputPath: normalizeClientPath(location.path),
          line: location.line,
          pdfPath: previewPdfFile,
        }),
      });
      const data = await readJsonOrThrow<{
        h?: number | null;
        height?: number | null;
        page?: number;
        width?: number | null;
        x?: number;
        y?: number;
      }>(response);

      if (
        typeof data.page !== "number" ||
        typeof data.x !== "number" ||
        typeof data.y !== "number"
      ) {
        throw new Error("SyncTeX did not return a usable preview position.");
      }

      setPreviewJumpTarget({
        h: typeof data.h === "number" ? data.h : null,
        height: typeof data.height === "number" ? data.height : null,
        page: data.page,
        width: typeof data.width === "number" ? data.width : null,
        x: data.x,
        y: data.y,
      });
      return true;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to reveal this source location in the preview."
      );
      return false;
    }
  }

  async function revealPreviewPositionInSource(location: {
    page: number;
    x: number;
    y: number;
  }) {
    try {
      const response = await fetch("/api/synctex", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          direction: "backward",
          page: location.page,
          pdfPath: previewPdfFile,
          x: location.x,
          y: location.y,
        }),
      });
      const data = await readJsonOrThrow<{
        column?: number;
        line?: number;
        path?: string;
      }>(response);

      if (
        typeof data.path !== "string" ||
        typeof data.line !== "number"
      ) {
        throw new Error("SyncTeX did not return a usable source location.");
      }

      await openFileAtPosition(data.path, {
        column: typeof data.column === "number" ? data.column : 1,
        line: data.line,
      });
      return true;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to reveal this preview position in the source."
      );
      return false;
    }
  }

  function setAutoCompileEnabled(enabled: boolean) {
    setAutoCompileEnabledState(enabled);

    try {
      window.localStorage.setItem(AUTO_COMPILE_STORAGE_KEY, String(enabled));
    } catch {}
  }

  function setWordSuggestionsEnabled(enabled: boolean) {
    setWordSuggestionsEnabledState(enabled);

    try {
      window.localStorage.setItem(
        WORD_SUGGESTIONS_STORAGE_KEY,
        String(enabled)
      );
    } catch {}
  }

  function setShowBuildFiles(enabled: boolean) {
    setShowBuildFilesState(enabled);

    try {
      window.localStorage.setItem(
        SHOW_BUILD_FILES_STORAGE_KEY,
        String(enabled)
      );
    } catch {}
  }

  function setCitationPreviewLimit(limit: number) {
    const normalizedLimit = [4, 6, 8, 12].includes(limit) ? limit : 6;
    setCitationPreviewLimitState(normalizedLimit);

    try {
      window.localStorage.setItem(
        CITATION_PREVIEW_LIMIT_STORAGE_KEY,
        String(normalizedLimit)
      );
    } catch {}
  }

  function setZoteroPreviewLimit(limit: number) {
    const normalizedLimit = [3, 6, 8, 12].includes(limit) ? limit : 6;
    setZoteroPreviewLimitState(normalizedLimit);

    try {
      window.localStorage.setItem(
        ZOTERO_PREVIEW_LIMIT_STORAGE_KEY,
        String(normalizedLimit)
      );
    } catch {}
  }

  function setCompileTarget(target: string) {
    const normalizedTarget = normalizeClientPath(target);
    if (project.compileTargets.length === 0) {
      setCompileTargetState("");
      setPreviewPdfFile("");
      return;
    }
    const nextTarget = pickCompileTarget(
      project.compileTargets,
      normalizedTarget,
      project.config.mainFile
    );

    setCompileTargetState(nextTarget);
    setPreviewPdfFile(derivePdfPathForTarget(project.config, nextTarget));
  }

  async function openFile(filePath: string) {
    const normalizedPath = normalizeClientPath(filePath);

    if (!normalizedPath || loadingFilePath) {
      return;
    }

    setOpenFiles((currentFiles) =>
      currentFiles.includes(normalizedPath)
        ? currentFiles
        : [...currentFiles, normalizedPath]
    );
    setActiveFile(normalizedPath);

    if (fileSessions[normalizedPath]?.isLoaded) {
      return;
    }

    await ensureFileLoaded(normalizedPath);
  }

  async function openFileAtPosition(
    filePath: string,
    position: { column?: number; endColumn?: number; line?: number }
  ) {
    const rawNormalizedPath = normalizeClientPath(filePath);

    if (!rawNormalizedPath) {
      return;
    }

    const normalizedPath =
      files.find((file) => file.path === rawNormalizedPath)?.path ??
      files.find(
        (file) => file.path.toLowerCase() === rawNormalizedPath.toLowerCase()
      )?.path ??
      rawNormalizedPath;

    const column = Math.max(1, position.column ?? 1);
    const endColumn = Math.max(column, position.endColumn ?? column + 1);
    const line = Math.max(1, position.line ?? 1);

    setEditorJumpTarget({
      column,
      endColumn,
      line,
      path: normalizedPath,
    });

    await openFile(normalizedPath);
  }

  async function createFile(filePath: string, initialContent = "") {
    const normalizedPath = normalizeClientPath(filePath);

    if (!normalizedPath) {
      setLog("A file path is required.");
      return false;
    }

    try {
      const response = await fetch("/api/file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create-file",
          content: initialContent,
          path: normalizedPath,
        }),
      });

      await readJsonOrThrow<MutationResponse>(response);
      const savedAt = new Date().toISOString();

      setFileSessions((currentSessions) => ({
        ...currentSessions,
        [normalizedPath]: createLoadedSession(initialContent, savedAt),
      }));

      if (normalizedPath === project.configPath) {
        await refreshProjectConfig();
      }

      await refreshFiles();
      if (
        normalizedPath === project.configPath ||
        normalizedPath.toLowerCase().endsWith(".bib")
      ) {
        await refreshBibliographyIndex();
      }
      await refreshGitRepository();
      await openFile(normalizedPath);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to create the file."
      );
      return false;
    }
  }

  async function createDirectory(directoryPath: string) {
    const normalizedPath = normalizeClientPath(directoryPath);

    if (!normalizedPath) {
      setLog("A directory path is required.");
      return false;
    }

    try {
      const response = await fetch("/api/file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create-directory",
          path: normalizedPath,
        }),
      });

      await readJsonOrThrow<MutationResponse>(response);
      await refreshFiles();
      await refreshGitRepository();
      return true;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to create the directory."
      );
      return false;
    }
  }

  async function renameEntry(entryPath: string, nextPath: string) {
    const currentPath = normalizeClientPath(entryPath);
    const normalizedNextPath = normalizeClientPath(nextPath);

    if (!currentPath || !normalizedNextPath) {
      setLog("Both the current path and the new path are required.");
      return false;
    }

    try {
      const response = await fetch("/api/file", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nextPath: normalizedNextPath,
          path: currentPath,
        }),
      });

      await readJsonOrThrow<MutationResponse>(response);

      setOpenFiles((currentFiles) =>
        currentFiles.map((currentFile) =>
          remapNestedPath(currentFile, currentPath, normalizedNextPath)
        )
      );
      setActiveFile((currentFile) =>
        remapNestedPath(currentFile, currentPath, normalizedNextPath)
      );
      setFileSessions((currentSessions) => {
        const nextSessions: Record<string, FileSession> = {};

        Object.entries(currentSessions).forEach(([filePath, session]) => {
          nextSessions[
            remapNestedPath(filePath, currentPath, normalizedNextPath)
          ] = session;
        });

        return nextSessions;
      });

      if (
        currentPath === project.configPath ||
        normalizedNextPath === project.configPath
      ) {
        await refreshProjectConfig();
      } else if (
        compileTarget === currentPath ||
        compileTarget.startsWith(`${currentPath}/`)
      ) {
        setCompileTarget(
          remapNestedPath(compileTarget, currentPath, normalizedNextPath)
        );
      }

      await refreshFiles();
      if (
        currentPath === project.configPath ||
        normalizedNextPath === project.configPath ||
        currentPath.toLowerCase().endsWith(".bib") ||
        normalizedNextPath.toLowerCase().endsWith(".bib")
      ) {
        await refreshBibliographyIndex();
      }
      await refreshGitRepository();
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to rename that entry."
      );
      return false;
    }
  }

  async function deleteEntry(entryPath: string) {
    const normalizedPath = normalizeClientPath(entryPath);

    if (!normalizedPath) {
      setLog("A workspace path is required.");
      return false;
    }

    try {
      const response = await fetch("/api/file", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: normalizedPath }),
      });

      await readJsonOrThrow<MutationResponse>(response);

      const nextOpenFiles = openFiles.filter(
        (currentFile) =>
          currentFile !== normalizedPath &&
          !currentFile.startsWith(`${normalizedPath}/`)
      );
      const fallbackPath =
        activeFile === normalizedPath ||
        activeFile.startsWith(`${normalizedPath}/`)
          ? pickNextOpenFile(openFiles, normalizedPath)
          : activeFile;

      setFileSessions((currentSessions) => {
        const nextSessions: Record<string, FileSession> = {};

        Object.entries(currentSessions).forEach(([filePath, session]) => {
          if (
            filePath !== normalizedPath &&
            !filePath.startsWith(`${normalizedPath}/`)
          ) {
            nextSessions[filePath] = session;
          }
        });

        return nextSessions;
      });

      if (nextOpenFiles.length > 0) {
        setOpenFiles(nextOpenFiles);
      } else if (files.some((file) => file.path === project.config.mainFile)) {
        setOpenFiles([project.config.mainFile]);
      } else {
        setOpenFiles([]);
      }

      if (fallbackPath) {
        setActiveFile(fallbackPath);

        if (!fileSessions[fallbackPath]?.isLoaded) {
          await ensureFileLoaded(fallbackPath);
        }
      } else {
        setActiveFile("");
      }

      await refreshFiles();
      if (
        normalizedPath === project.configPath ||
        normalizedPath.toLowerCase().endsWith(".bib")
      ) {
        await refreshBibliographyIndex();
      }

      if (
        normalizedPath === project.configPath ||
        compileTarget === normalizedPath ||
        compileTarget.startsWith(`${normalizedPath}/`)
      ) {
        await refreshProjectConfig();
      }

      await refreshGitRepository();

      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to delete that entry."
      );
      return false;
    }
  }

  async function closeOpenFiles(filePaths: string[]) {
    const normalizedPaths = Array.from(
      new Set(filePaths.map((filePath) => normalizeClientPath(filePath)).filter(Boolean))
    ).filter((filePath) => openFiles.includes(filePath));

    if (normalizedPaths.length === 0) {
      return false;
    }

    const dirtyPaths = normalizedPaths.filter((filePath) => {
      const session = fileSessions[filePath];
      return session?.isLoaded && session.content !== session.savedContent;
    });

    if (
      dirtyPaths.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Close",
        danger: true,
        message:
          dirtyPaths.length === 1
            ? `Unsaved changes in ${dirtyPaths[0]} will be lost.`
            : `Unsaved changes in ${dirtyPaths.length} tabs will be lost.`,
        title:
          dirtyPaths.length === 1
            ? `Close ${dirtyPaths[0]}?`
            : `Close ${dirtyPaths.length} tabs?`,
      }))
    ) {
      return false;
    }

    const nextOpenFiles = openFiles.filter(
      (currentFile) => !normalizedPaths.includes(currentFile)
    );
    const nextActivePath = normalizedPaths.includes(activeFile)
      ? nextOpenFiles[0] ?? ""
      : activeFile;

    setOpenFiles(nextOpenFiles);
    setFileSessions((currentSessions) => {
      const nextSessions = { ...currentSessions };

      normalizedPaths.forEach((filePath) => {
        delete nextSessions[filePath];
      });

      return nextSessions;
    });

    setActiveFile(nextActivePath);

    if (nextActivePath && !fileSessions[nextActivePath]?.isLoaded) {
      await ensureFileLoaded(nextActivePath);
    }

    return true;
  }

  async function closeActiveFile(filePath: string) {
    await closeOpenFiles([filePath]);
  }

  function updateContent(value: string, changes?: EditorContentChange[]) {
    if (!activeFile) {
      return;
    }

    setFileSessions((currentSessions) => {
      const currentSession = currentSessions[activeFile];

      if (!currentSession) {
        return currentSessions;
      }

      return {
        ...currentSessions,
        [activeFile]: {
          ...currentSession,
          content: value,
        },
      };
    });

    const currentThreadState = reviewThreadsRef.current;
    const relocatedThreads =
      changes && changes.length > 0
        ? transformReviewThreadsForContentChanges(
            currentThreadState,
            activeFile,
            value,
            changes
          )
        : relocateReviewThreadsForPathContent(
            currentThreadState,
            activeFile,
            value
          );

    if (relocatedThreads.changed) {
      dirtyReviewAnchorPathsRef.current.add(activeFile);
      commitReviewThreadsState(relocatedThreads.threads);
    }
  }

  const bootstrapWorkspace = useEffectEvent(() => {
    void (async () => {
      suspendEditorSessionPersistenceRef.current = true;
      setAutoCompileEnabledState(readStoredAutoCompilePreference());
      setWordSuggestionsEnabledState(readStoredWordSuggestionsPreference());
      setShowBuildFilesState(readStoredShowBuildFilesPreference());
      setCitationPreviewLimitState(
        readStoredNumberPreference(CITATION_PREVIEW_LIMIT_STORAGE_KEY, 6, [
          4,
          6,
          8,
          12,
        ])
      );
      setZoteroPreviewLimitState(
        readStoredNumberPreference(ZOTERO_PREVIEW_LIMIT_STORAGE_KEY, 6, [
          3,
          6,
          8,
          12,
        ])
      );
      setRecentWorkspacesState(readStoredRecentWorkspaces());
      const workspaceCatalog = await refreshWorkspaces();
      setProjectSwitcherOpen(shouldAutoOpenProjectSwitcher(workspaceCatalog));
      await loadCurrentWorkspace(workspaceCatalog);
    })();
  });
  const runAutoCompile = useEffectEvent(() => {
    void runCompileLifecycle({
      source: "auto-compile",
    });
  });
  const pollBibliographyWatch = useEffectEvent(() => {
    void (async () => {
      const nextWatch = await refreshBibliographyWatchStatus();

      if (!nextWatch.enabled) {
        if (bibliography.watch.enabled) {
          setBibliography((currentValue) => ({
            ...currentValue,
            watch: nextWatch,
          }));
        }

        return;
      }

      if (nextWatch.fingerprint === bibliography.watch.fingerprint) {
        if (
          nextWatch.availableExportPaths.join("|") !==
            bibliography.watch.availableExportPaths.join("|") ||
          nextWatch.exportPaths.join("|") !== bibliography.watch.exportPaths.join("|") ||
          nextWatch.newestUpdateAt !== bibliography.watch.newestUpdateAt
        ) {
          setBibliography((currentValue) => ({
            ...currentValue,
            watch: nextWatch,
          }));
        }

        return;
      }

      const nextBibliography = await refreshBibliographyIndex();

      if (nextBibliography.watch.fingerprint !== bibliography.watch.fingerprint) {
        setLog(
          nextBibliography.watch.availableExportPaths.length > 0
            ? "Detected a Better BibTeX export change and refreshed the bibliography index."
            : "Zotero export watch updated."
        );
      }
    })();
  });

  useEffect(() => {
    if (hasBootstrappedRef.current) {
      return;
    }

    hasBootstrappedRef.current = true;
    queueMicrotask(() => {
      bootstrapWorkspace();
    });
  }, []);

  useEffect(() => {
    if (dirtyOpenFiles.length === 0) {
      return;
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [dirtyOpenFiles.length]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 1024px)");
    const syncLayout = () => setIsCompactLayout(mediaQuery.matches);

    syncLayout();
    mediaQuery.addEventListener("change", syncLayout);

    return () => mediaQuery.removeEventListener("change", syncLayout);
  }, []);

  useEffect(() => {
    const syncVisibility = () => {
      setIsDocumentVisible(document.visibilityState === "visible");
    };

    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);

    return () => {
      document.removeEventListener("visibilitychange", syncVisibility);
    };
  }, []);

  useEffect(() => {
    if (!isAutoCompilePending) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      runAutoCompile();
    }, AUTO_COMPILE_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [
    compileTarget,
    isAutoCompilePending,
    dirtyOpenFiles,
  ]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    if (suspendEditorSessionPersistenceRef.current) {
      return;
    }

    try {
      const currentSessions = readStoredEditorWorkspaceSessions();
      currentSessions[workspaceStorageKey] = {
        activeFile,
        openFiles,
      };
      window.localStorage.setItem(
        EDITOR_SESSION_STORAGE_KEY,
        JSON.stringify(currentSessions)
      );
    } catch {}
  }, [activeFile, openFiles, workspaceStorageKey]);

  useEffect(() => {
    if (
      !bibliography.watch.enabled ||
      bibliography.watch.exportPaths.length === 0 ||
      !isDocumentVisible
    ) {
      return;
    }

    pollBibliographyWatch();
    const intervalId = window.setInterval(() => {
      pollBibliographyWatch();
    }, BIBLIOGRAPHY_WATCH_POLL_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [
    bibliography.watch.enabled,
    bibliography.watch.exportPaths.length,
    isDocumentVisible,
  ]);

  const hasActiveProject =
    workspacePath.length > 0 ||
    project.exists ||
    workspaces.some((entry) => entry.path === "");

  const value: WorkspaceContextValue = {
    activeFile,
    autoCompileEnabled,
    bibliography,
    citationPreviewLimit,
    compileTarget,
    compileState,
    content,
    documentLifecycle,
    diagnostics,
    directories,
    dirtyOpenFiles,
    entries,
    files,
    generatedFiles,
    git,
    gitWorkflowNotice,
    gitDiff,
    hasActiveProject,
    isDirty,
    isLoading,
    isSaving,
    lastCompiledAt,
    lastCompiledLabel: formatTimestamp(lastCompiledAt),
    lastSavedAt,
    lastSavedLabel: formatTimestamp(lastSavedAt),
    log,
    mountedProjectsRoot,
    openFiles,
    pdfVersion,
    project,
    previewPdfFile,
    recentWorkspaces,
    reviewThreads,
    showBuildFiles,
    sourceFiles,
    workspacePath,
    workspaces,
    wordSuggestionsEnabled,
    zoteroPreviewLimit,
    zotero,
    ui: {
      commandPaletteOpen,
      commandPaletteMode,
      projectSwitcherMode,
      projectSwitcherOpen,
      settingsOpen,
      settingsSection,
      pendingCitationInsert,
      editorJumpTarget,
      gitPendingAction,
      highlightedReviewThreadId,
      isCompactLayout,
      isAutoCompilePending,
      previewJumpTarget,
    },
    actions: {
      abortGitMerge,
      cancelCompile,
      clearPendingCitationInsert: (id) =>
        setPendingCitationInsert((currentRequest) =>
          currentRequest?.id === id ? null : currentRequest
        ),
      clearHighlightedReviewThread: () => setHighlightedReviewThreadId(null),
      clearGitWorkflowNotice: () =>
        setGitWorkflowNotice({
          action: null,
          code: null,
          message: null,
        }),
      clearEditorJumpTarget: () => setEditorJumpTarget(null),
      clearPreviewJumpTarget: () => setPreviewJumpTarget(null),
      checkoutGitReference,
      checkoutTrackingGitBranch,
      cloneWorkspaceProjectFromRemote,
      browseZoteroCollections,
      closeGitDiff: () =>
        setGitDiff({ diff: null, error: null, isLoading: false }),
      closeActiveFile,
      closeOpenFiles,
      closeCommandPalette: () => {
        setCommandPaletteOpen(false);
        setCommandPaletteMode("all");
      },
      closeProjectSwitcher: () => {
        setProjectSwitcherOpen(false);
        setProjectSwitcherMode(null);
      },
      closeSettings: () => setSettingsOpen(false),
      compileProject,
      rebuildProject,
      commitGitChanges,
      configureGitIdentity,
      connectGitRemote,
      createGitBranch,
      createReviewThread,
      createDirectory,
      createFile,
      createWorkspaceProject,
      discoverZoteroLibraries,
      initializeGitRepository,
      mergeGitReference,
      importWorkspaceEntries,
      importWorkspaceProject,
      archiveWorkspaceProject,
      deleteWorkspaceProject,
      discardGitPaths,
      deleteEntry,
      fetchGitRepository,
      insertCitationKey,
      openCommandPalette: (mode = "all") => {
        setCommandPaletteMode(mode);
        setCommandPaletteOpen(true);
      },
      openProjectSwitcher: (mode = null) => {
        setProjectSwitcherMode(mode);
        setProjectSwitcherOpen(true);
      },
      openSettings: (section) => {
        const nextSection =
          !hasActiveProject ? "editor" : (section ?? "project");
        setSettingsSection(nextSection);
        setSettingsOpen(true);
      },
      openFile,
      openFileAtPosition,
      pullGitRepository,
      pushGitRepository,
      requestChoice,
      requestConfirmation,
      requestTextInput,
      refreshBibliographyIndex,
      refreshFiles,
      refreshGitDiff,
      refreshGitRepository,
      refreshProjectConfig,
      refreshReviewThreads,
      refreshZoteroItems,
      refreshWorkspaces,
      renameWorkspaceProject,
      renameEntry,
      revealFolderInFileManager,
      revealPreviewPositionInSource,
      revealSourceInPreview,
      restoreGitFileFromHistory,
      restoreGitProjectFromHistory,
      retryCompile,
      saveActiveFile,
      searchWorkspace,
      showGitDiff,
      addReviewThreadReply,
      deleteReviewThread,
      updateReviewReply,
      highlightReviewThread: (threadId) => setHighlightedReviewThreadId(threadId),
      stageGitPaths,
      setAutoCompileEnabled,
      setCitationPreviewLimit,
      setCompileTarget,
      setContent: updateContent,
      setSettingsSection,
      setShowBuildFiles,
      setWordSuggestionsEnabled,
      setZoteroPreviewLimit,
      switchWorkspace,
      toggleCommandPalette: () => {
        setCommandPaletteMode("all");
        setCommandPaletteOpen((currentValue) => !currentValue);
      },
      toggleProjectSwitcher: () => {
        setProjectSwitcherMode(null);
        setProjectSwitcherOpen((currentValue) => !currentValue);
      },
      unstageGitPaths,
      updateReviewThread,
      updateReviewThreadStatus,
      updateProjectSettings,
      updateProjectZoteroSettings,
    },
  };

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
      <SettingsPanel />
      <AppDialog
        key={appDialogRequest?.id ?? "empty"}
        request={appDialogRequest}
        onClose={() => setAppDialogRequest(null)}
      />
    </WorkspaceContext.Provider>
  );
}

export { useWorkspace } from "@/features/workspace/workspace-core";
export type {
  CompileState,
  CommandPaletteMode,
  DocumentLifecycleState,
  WorkspaceContextValue,
} from "@/features/workspace/workspace-core";

"use client";

import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Folder,
  FolderPlus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  TriangleAlert,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import {
  EXPANDED_DIRECTORIES_STORAGE_KEY,
  SIDEBAR_TAB_STORAGE_KEY,
} from "@/features/workspace/workspace-persistence";
import { isLatexIntermediateFile } from "@/features/workspace/workspace-defaults";
import type {
  ReviewThreadRange,
  ReviewThread,
} from "@/features/workspace/workspace-core";
import { useWorkspace } from "@/features/workspace/WorkspaceProvider";
import type {
  BibliographyAttachment,
  BibliographyEntry,
  BibliographyIssue,
  CompileDiagnostic,
  GitCommit,
  GitComparison,
  GitDiffScope,
  GitFileChange,
  GitFileDiff,
  WorkspaceEntry,
  WorkspaceDirectory,
  WorkspaceFile,
} from "@/lib/workspace/types";

type SidebarTab = "files" | "citations" | "git" | "review";
type ReviewComposerMode = "general" | "source";
type ReviewFilter = "all" | "open" | "resolved" | "working";
type SidebarRefreshTarget = "bibliography" | "files" | "git" | "review";
type MergeHistoryState = {
  commits: GitCommit[];
  error: string | null;
  isLoading: boolean;
};
type BranchHistoryState = MergeHistoryState;
type GitComparisonState = {
  comparison: GitComparison | null;
  error: string | null;
  isLoading: boolean;
};
type HistoryWorkflowAction =
  | "browse"
  | "compare-file"
  | "compare-project"
  | "restore-file"
  | "restore-project";
type HistoryWorkflowRequest = {
  action: HistoryWorkflowAction;
  path?: string;
  reference: string;
};
type GitSnapshotState = {
  commit: GitCommit | null;
  content: string;
  entries: WorkspaceEntry[];
  error: string | null;
  isLoading: boolean;
  path: string;
  reference: string;
};
type CitationContextMenuState = {
  entry: BibliographyEntry;
  x: number;
  y: number;
};

const SIDEBAR_TABS: Array<{ id: SidebarTab; label: string }> = [
  { id: "files", label: "Files" },
  { id: "citations", label: "Citations" },
  { id: "git", label: "Git" },
  { id: "review", label: "Review" },
];
const HISTORY_WORKFLOW_EVENT = "texforge:history-workflow";
const REVIEW_FILTERS: Array<{ id: ReviewFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "working", label: "In progress" },
  { id: "resolved", label: "Resolved" },
];

function CommitSelectionCheckbox({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <span className="relative flex h-4 w-4 shrink-0 items-center justify-center">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="absolute inset-0 z-10 cursor-pointer opacity-0"
      />
      <span
        className={`flex h-4 w-4 items-center justify-center rounded-[5px] border shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition ${
          checked
            ? "border-[rgba(231,145,58,0.42)] bg-[linear-gradient(180deg,rgba(231,145,58,0.26),rgba(231,145,58,0.14))]"
            : "border-[var(--tf-border)] bg-[rgba(8,12,18,0.88)]"
        }`}
      >
        <Check
          className={`h-3 w-3 transition ${
            checked ? "text-[var(--tf-accent)] opacity-100" : "opacity-0"
          }`}
        />
      </span>
    </span>
  );
}

type TreeNode = {
  children: TreeNode[];
  depth: number;
  directory?: WorkspaceDirectory;
  file?: WorkspaceFile;
  id: string;
  kind: "directory" | "file" | "root";
  label: string;
  path: string;
};

type DroppedEntry = {
  file: File;
  path: string;
};

type FileSystemEntryLike = {
  fullPath: string;
  isDirectory: boolean;
  isFile: boolean;
  name: string;
};

type FileSystemFileEntryLike = FileSystemEntryLike & {
  file: (successCallback: (file: File) => void, errorCallback?: () => void) => void;
};

type FileSystemDirectoryEntryLike = FileSystemEntryLike & {
  createReader: () => {
    readEntries: (
      successCallback: (entries: FileSystemEntryLike[]) => void,
      errorCallback?: () => void
    ) => void;
  };
};

function formatReviewTimestamp(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
  }).format(new Date(value));
}

function formatGitCommitTimestamp(commit: GitCommit) {
  if (!commit.authoredAt) {
    return commit.relativeDate;
  }

  return new Intl.DateTimeFormat(undefined, {
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(commit.authoredAt));
}

function formatReviewRangeValue(
  range: ReviewThreadRange | null | undefined,
  fallbackLine: number | null | undefined
) {
  if (range) {
    return `${range.startLine}:${range.startColumn}-${range.endLine}:${range.endColumn}`;
  }

  return typeof fallbackLine === "number" ? String(fallbackLine) : "1";
}

function parseReviewRangeInput(value: string): {
  line: number | null;
  range: ReviewThreadRange | null;
} | null {
  const trimmed = value.trim();

  if (!trimmed) {
    return null;
  }

  const singleLineMatch = trimmed.match(/^(\d+)$/);

  if (singleLineMatch) {
    return {
      line: Math.max(1, Number.parseInt(singleLineMatch[1], 10)),
      range: null,
    };
  }

  const singlePointMatch = trimmed.match(/^(\d+):(\d+)$/);

  if (singlePointMatch) {
    const line = Math.max(1, Number.parseInt(singlePointMatch[1], 10));
    const column = Math.max(1, Number.parseInt(singlePointMatch[2], 10));
    return {
      line,
      range: {
        endColumn: column + 1,
        endLine: line,
        startColumn: column,
        startLine: line,
      },
    };
  }

  const rangeMatch = trimmed.match(/^(\d+):(\d+)-(\d+):(\d+)$/);

  if (!rangeMatch) {
    return null;
  }

  const startLine = Math.max(1, Number.parseInt(rangeMatch[1], 10));
  const startColumn = Math.max(1, Number.parseInt(rangeMatch[2], 10));
  const endLine = Math.max(startLine, Number.parseInt(rangeMatch[3], 10));
  const endColumn = Math.max(1, Number.parseInt(rangeMatch[4], 10));

  return {
    line: startLine,
    range: {
      endColumn,
      endLine,
      startColumn,
      startLine,
    },
  };
}

function getNextReviewStatus(status: ReviewThread["status"]): ReviewThread["status"] {
  if (status === "open") {
    return "working";
  }

  if (status === "working") {
    return "resolved";
  }

  return "open";
}

function getReviewStatusActionLabel(status: ReviewThread["status"]) {
  if (status === "open") {
    return "Working";
  }

  if (status === "working") {
    return "Resolve";
  }

  return "Reopen";
}

function getReviewStatusLabel(status: ReviewThread["status"]) {
  if (status === "open") {
    return "Open";
  }

  if (status === "working") {
    return "In progress";
  }

  return "Resolved";
}

function getReviewStatusActionClassName(status: ReviewThread["status"]) {
  if (status === "open") {
    return "border-[rgba(132,184,255,0.18)] text-[#b7d6ff] hover:bg-[rgba(132,184,255,0.12)]";
  }

  if (status === "working") {
    return "border-[rgba(104,184,132,0.18)] text-[#b9e6c6] hover:bg-[rgba(104,184,132,0.12)]";
  }

  return "border-[rgba(231,145,58,0.18)] text-[#f3bf80] hover:bg-[rgba(231,145,58,0.12)]";
}

function buildTree(
  directories: WorkspaceDirectory[],
  files: WorkspaceFile[]
): TreeNode {
  const root: TreeNode = {
    children: [],
    depth: 0,
    id: "__root__",
    kind: "root",
    label: "workspace",
    path: "",
  };

  const nodeMap = new Map<string, TreeNode>([[root.path, root]]);
  const sortedDirectories = [...directories].sort((left, right) =>
    left.path.localeCompare(right.path)
  );
  const sortedFiles = [...files].sort((left, right) =>
    left.path.localeCompare(right.path)
  );

  for (const directory of sortedDirectories) {
    const parentPath = directory.path.includes("/")
      ? directory.path.slice(0, directory.path.lastIndexOf("/"))
      : "";
    const parent = nodeMap.get(parentPath) ?? root;
    const node: TreeNode = {
      children: [],
      depth: parent.depth + 1,
      directory,
      id: `dir:${directory.path}`,
      kind: "directory",
      label: directory.name,
      path: directory.path,
    };

    parent.children.push(node);
    nodeMap.set(directory.path, node);
  }

  for (const file of sortedFiles) {
    const parentPath = file.path.includes("/")
      ? file.path.slice(0, file.path.lastIndexOf("/"))
      : "";
    const parent = nodeMap.get(parentPath) ?? root;
    const node: TreeNode = {
      children: [],
      depth: parent.depth + 1,
      file,
      id: `file:${file.path}`,
      kind: "file",
      label: file.name,
      path: file.path,
    };

    parent.children.push(node);
  }

  const sortBranch = (node: TreeNode) => {
    node.children.sort((left, right) => {
      if (left.kind === right.kind) {
        return left.label.localeCompare(right.label);
      }

      if (left.kind === "directory") {
        return -1;
      }

      if (right.kind === "directory") {
        return 1;
      }

      return 0;
    });

    node.children.forEach(sortBranch);
  };

  sortBranch(root);
  return root;
}

function collectAncestorPaths(filePath: string) {
  const ancestors = new Set<string>();
  const parts = filePath.split("/").filter(Boolean);

  for (let index = 1; index < parts.length; index += 1) {
    ancestors.add(parts.slice(0, index).join("/"));
  }

  return ancestors;
}

function fileListToImportEntries(files: FileList | File[]) {
  return Array.from(files).map((file) => {
    const relativePath = (file as File & { webkitRelativePath?: string })
      .webkitRelativePath;

    return {
      file,
      path: relativePath && relativePath.length > 0 ? relativePath : file.name,
    };
  });
}

function readFileEntry(entry: FileSystemFileEntryLike, parentPath: string) {
  return new Promise<DroppedEntry>((resolve, reject) => {
    entry.file(
      (file) => {
        resolve({
          file,
          path: parentPath ? `${parentPath}/${file.name}` : file.name,
        });
      },
      () => reject(new Error(`Unable to read ${entry.name}.`))
    );
  });
}

async function readDirectoryEntries(
  entry: FileSystemDirectoryEntryLike,
  parentPath: string
): Promise<DroppedEntry[]> {
  const reader = entry.createReader();
  const children = await new Promise<FileSystemEntryLike[]>((resolve, reject) => {
    reader.readEntries(resolve, () =>
      reject(new Error(`Unable to read ${entry.name}.`))
    );
  });
  const directoryPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
  const nestedEntries = await Promise.all(
    children.map((child) => readDroppedEntry(child, directoryPath))
  );

  return nestedEntries.flat();
}

function readDroppedEntry(
  entry: FileSystemEntryLike,
  parentPath = ""
): Promise<DroppedEntry[]> {
  if (entry.isFile) {
    return readFileEntry(entry as FileSystemFileEntryLike, parentPath).then(
      (fileEntry) => [fileEntry]
    );
  }

  if (entry.isDirectory) {
    return readDirectoryEntries(entry as FileSystemDirectoryEntryLike, parentPath);
  }

  return Promise.resolve([]);
}

async function collectDroppedImportEntries(dataTransfer: DataTransfer) {
  const itemEntries = Array.from(dataTransfer.items)
    .map((item) => {
      const entryGetter = item as DataTransferItem & {
        webkitGetAsEntry?: () => FileSystemEntryLike | null;
      };

      return entryGetter.webkitGetAsEntry?.() ?? null;
    })
    .filter((entry) => entry !== null);

  if (itemEntries.length === 0) {
    return fileListToImportEntries(dataTransfer.files);
  }

  const droppedEntries = await Promise.all(
    itemEntries.map((entry) => readDroppedEntry(entry))
  );

  return droppedEntries.flat();
}

function readStoredExpandedDirectories() {
  if (typeof window === "undefined") {
    return {} as Record<string, string[]>;
  }

  try {
    const rawValue = window.localStorage.getItem(
      EXPANDED_DIRECTORIES_STORAGE_KEY
    );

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
        Array.isArray(value)
          ? value.filter((entry): entry is string => typeof entry === "string")
          : [],
      ])
    );
  } catch {
    return {};
  }
}

function readStoredSidebarTabs() {
  if (typeof window === "undefined") {
    return {} as Record<string, SidebarTab>;
  }

  try {
    const rawValue = window.localStorage.getItem(SIDEBAR_TAB_STORAGE_KEY);

    if (!rawValue) {
      return {};
    }

    const parsedValue = JSON.parse(rawValue) as unknown;

    if (typeof parsedValue !== "object" || parsedValue === null) {
      return {};
    }

    return Object.fromEntries(
      Object.entries(parsedValue).filter((entry): entry is [string, SidebarTab] => {
        const value = entry[1];
        return (
          typeof value === "string" &&
          SIDEBAR_TABS.some((tab) => tab.id === value)
        );
      })
    );
  } catch {
    return {};
  }
}

function createDiagnosticSummaryMap(
  directories: WorkspaceDirectory[],
  diagnostics: CompileDiagnostic[]
) {
  const summaryMap = new Map<string, { errors: number; warnings: number }>();

  const addSummary = (entryPath: string, severity: CompileDiagnostic["severity"]) => {
    const currentValue = summaryMap.get(entryPath) ?? { errors: 0, warnings: 0 };

    if (severity === "error") {
      currentValue.errors += 1;
    } else {
      currentValue.warnings += 1;
    }

    summaryMap.set(entryPath, currentValue);
  };

  diagnostics.forEach((diagnostic) => {
    if (!diagnostic.path) {
      return;
    }

    addSummary(diagnostic.path, diagnostic.severity);

    const pathSegments = diagnostic.path.split("/").filter(Boolean);

    for (let index = 1; index < pathSegments.length; index += 1) {
      addSummary(
        pathSegments.slice(0, index).join("/"),
        diagnostic.severity
      );
    }
  });

  directories.forEach((directory) => {
    if (!summaryMap.has(directory.path)) {
      summaryMap.set(directory.path, { errors: 0, warnings: 0 });
    }
  });

  return summaryMap;
}

function formatGitChange(change: GitFileChange) {
  const label = {
    added: "Added",
    copied: "Copied",
    deleted: "Deleted",
    modified: "Modified",
    renamed: "Renamed",
    "type-changed": "Type",
    unmerged: "Conflict",
    untracked: "Untracked",
  }[change.kind];

  return change.previousPath
    ? `${label}: ${change.previousPath} -> ${change.path}`
    : `${label}: ${change.path}`;
}

function deriveLocalBranchNameFromRemote(reference: string) {
  const normalized = reference.replace(/^remotes\//, "").trim();
  const segments = normalized.split("/").filter(Boolean);
  return segments.length > 1 ? segments.slice(1).join("/") : normalized;
}

function classifyGitWorkflowNotice(notice: {
  action: string | null;
  code: string | null;
  message: string | null;
}) {
  if (!notice.message) {
    return null;
  }

  if (notice.code === "GIT_DIRTY_WORKTREE") {
    return {
      cta: "Commit, stash, or discard local edits before pulling.",
      tone: "warning" as const,
      title: "Local changes are blocking pull",
    };
  }

  if (
    notice.code === "GIT_COMMAND_FAILED" &&
    notice.action === "pull" &&
    notice.message.toLowerCase().includes("fast-forward")
  ) {
    return {
      cta: "Fetch first if needed, then push local commits or merge the remote branch.",
      tone: "warning" as const,
      title: "This branch has diverged from the remote",
    };
  }

  if (notice.code === "GIT_CONFLICT_PENDING") {
    return {
      cta: "Open each conflicted file, keep the final text, then stage it to mark the conflict resolved.",
      tone: "danger" as const,
      title: "Merge conflicts still need resolution",
    };
  }

  return {
    cta: "Review the Git message below before retrying the action.",
    tone: "danger" as const,
    title: "Git needs attention",
  };
}

function formatCitationEntry(entry: BibliographyEntry) {
  const author = entry.authors[0] ?? "Unknown author";
  const year = entry.year ?? "n.d.";
  const publication = entry.publication ? `, ${entry.publication}` : "";

  return `${author}, ${year}${publication}`;
}

function formatCitationReference(entry: BibliographyEntry) {
  const title = entry.title ? ` ${entry.title}.` : "";
  const authorList =
    entry.authors.length > 0 ? entry.authors.join(", ") : "Unknown author";
  const publication = entry.publication ? ` ${entry.publication}.` : "";
  const year = entry.year ? ` ${entry.year}.` : "";
  const doi = entry.doi ? ` DOI: ${entry.doi}.` : "";

  return `${authorList}.${year}${title}${publication}${doi}`.trim();
}

function normalizeCitationSearchQuery(value: string) {
  return value.trim().toLowerCase();
}

function createCitationSearchText(entry: BibliographyEntry) {
  return [
    entry.citationKey,
    entry.entryType,
    entry.title,
    entry.publication,
    entry.venue,
    entry.year,
    entry.doi,
    entry.path,
    ...entry.authors,
    ...entry.tags,
    ...entry.collections,
    ...entry.attachments.map((attachment) =>
      [attachment.label, attachment.target, attachment.mimeType]
        .filter((value): value is string => Boolean(value))
        .join(" ")
    ),
  ]
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toLowerCase();
}

function entryMatchesCollection(
  entry: BibliographyEntry,
  collectionLabel: string | null
) {
  if (!collectionLabel) {
    return true;
  }

  const normalizedLabel = collectionLabel.toLowerCase();
  return entry.collections.some(
    (collection) =>
      collection.toLowerCase() === normalizedLabel ||
      collection.toLowerCase().includes(normalizedLabel) ||
      normalizedLabel.includes(collection.toLowerCase())
  );
}

function resolveWorkspaceAttachment(
  attachment: BibliographyAttachment,
  bibliographyPath: string,
  filePaths: Set<string>
) {
  const normalizedTarget = attachment.target.replace(/^\.\/+/, "");

  if (filePaths.has(normalizedTarget)) {
    return normalizedTarget;
  }

  const bibliographyDirectory = bibliographyPath.includes("/")
    ? bibliographyPath.slice(0, bibliographyPath.lastIndexOf("/"))
    : "";
  const relativeTarget = bibliographyDirectory
    ? `${bibliographyDirectory}/${normalizedTarget}`.replace(/\/{2,}/g, "/")
    : normalizedTarget;

  if (filePaths.has(relativeTarget)) {
    return relativeTarget;
  }

  return null;
}

function isAbsoluteLocalAttachmentPath(target: string) {
  return /^[A-Za-z]:\//.test(target) || /^\/\//.test(target);
}

function createFileUriFromAttachmentTarget(target: string) {
  if (/^[A-Za-z]:\//.test(target)) {
    return encodeURI(`file:///${target}`);
  }

  if (/^\/\//.test(target)) {
    return encodeURI(`file:${target}`);
  }

  return null;
}

function isIsoTimestampNewer(left: string | null, right: string | null) {
  if (!left || !right) {
    return false;
  }

  return new Date(left).getTime() > new Date(right).getTime();
}

function getDiffLineClass(line: string) {
  if (line.startsWith("@@")) {
    return "border-[rgba(132,184,255,0.18)] bg-[rgba(132,184,255,0.08)] text-[#b7d6ff]";
  }

  if (line.startsWith("+") && !line.startsWith("+++")) {
    return "border-[rgba(104,184,132,0.18)] bg-[rgba(104,184,132,0.1)] text-[#b9e6c6]";
  }

  if (line.startsWith("-") && !line.startsWith("---")) {
    return "border-[rgba(235,96,91,0.18)] bg-[rgba(235,96,91,0.1)] text-[#f1a29d]";
  }

  if (
    line.startsWith("Binary files ") ||
    line.startsWith("diff --git") ||
    line.startsWith("index ") ||
    line.startsWith("---") ||
    line.startsWith("+++")
  ) {
    return "border-[rgba(231,145,58,0.18)] bg-[rgba(231,145,58,0.08)] text-[#f3bf80]";
  }

  return "border-transparent text-[var(--tf-text-soft)]";
}

type ParsedDiffSection = {
  id: string;
  lines: string[];
  path: string;
};

function parseDiffSections(rawDiff: string): ParsedDiffSection[] {
  const lines = rawDiff ? rawDiff.split(/\r?\n/) : [];
  const sections: ParsedDiffSection[] = [];
  let currentSection: ParsedDiffSection | null = null;

  const pushSection = () => {
    if (currentSection) {
      sections.push(currentSection);
    }
  };

  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      pushSection();
      currentSection = {
        id: `section:${sections.length}:${line}`,
        lines: [line],
        path: readDiffPathFromHeader(line) ?? `Change ${sections.length + 1}`,
      };
      continue;
    }

    if (!currentSection) {
      currentSection = {
        id: "section:0",
        lines: [],
        path: "Changes",
      };
    }

    currentSection.lines.push(line);

    if (line.startsWith("+++ b/")) {
      currentSection.path = line.slice("+++ b/".length);
    } else if (line.startsWith("--- a/") && currentSection.path === "/dev/null") {
      currentSection.path = line.slice("--- a/".length);
    }
  }

  pushSection();
  return sections.filter((section) => section.lines.length > 0);
}

function readDiffPathFromHeader(line: string) {
  const match = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
  return match?.[2] ?? match?.[1] ?? null;
}

function GitDiffOverlay({
  diff,
  error,
  isLoading,
  onClose,
  onRefresh,
}: {
  diff: GitFileDiff | null;
  error: string | null;
  isLoading: boolean;
  onClose: () => void;
  onRefresh: () => void;
}) {
  if (!diff && !error && !isLoading) {
    return null;
  }

  const diffLines = diff?.rawDiff ? diff.rawDiff.split(/\r?\n/) : [];

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 px-3 py-4 backdrop-blur-sm">
      <section className="flex h-[min(820px,92vh)] w-[min(1120px,96vw)] flex-col overflow-hidden rounded-[22px] border border-[var(--tf-border)] bg-[var(--tf-panel)] shadow-2xl">
        <div className="flex min-h-[88px] items-center justify-between gap-3 border-b border-[var(--tf-border)] px-4 py-3">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-[0.2em] text-[var(--tf-text-muted)]">
              Git diff
            </div>
            <h2 className="mt-1 truncate font-serif text-[18px] text-[var(--tf-text)]">
              {diff?.path ?? "Unable to load diff"}
            </h2>
            <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
              {diff ? (
                <span className="rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-0.5">
                  {diff.scope}
                </span>
              ) : null}
              {diff?.previousPath ? (
                <span className="rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-0.5">
                  from {diff.previousPath}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              disabled={!diff || isLoading}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1 text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
              title="Close diff"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto bg-[#14171c] p-3">
          {isLoading ? (
            <div className="flex h-full items-center justify-center text-sm text-[var(--tf-text-soft)]">
              Loading diff...
            </div>
          ) : error ? (
            <div className="rounded-lg border border-[rgba(235,96,91,0.22)] bg-[rgba(235,96,91,0.08)] px-2 py-1.5 text-[11px] text-[#f1a29d]">
              {error}
            </div>
          ) : diff?.isBinary ? (
            <div className="rounded-lg border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-1.5 text-[11px] text-[var(--tf-text-soft)]">
              Binary file diffs are not shown.
            </div>
          ) : diffLines.length > 0 ? (
            <div className="min-w-max font-mono text-[12px] leading-5">
              {diffLines.map((line, index) => (
                <div
                  key={`${index}:${line}`}
                  className={`border-l-2 px-3 ${getDiffLineClass(line)}`}
                >
                  <span className="mr-4 inline-block w-10 select-none text-right text-[var(--tf-text-muted)]">
                    {index + 1}
                  </span>
                  <code>{line || " "}</code>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-1.5 text-[11px] text-[var(--tf-text-soft)]">
              No textual diff is available for this change.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function GitComparisonPanel({
  comparison,
  error,
  isLoading,
}: {
  comparison: GitComparison | null;
  error: string | null;
  isLoading: boolean;
}) {
  const diffSections = useMemo(
    () => parseDiffSections(comparison?.rawDiff ?? ""),
    [comparison?.rawDiff]
  );
  const diffKey = comparison?.rawDiff ?? "";
  const [collapsedSectionState, setCollapsedSectionState] = useState<{
    key: string;
    map: Record<string, boolean>;
  }>({ key: diffKey, map: {} });
  const collapsedSectionMap =
    collapsedSectionState.key === diffKey ? collapsedSectionState.map : {};
  const setCollapsedSectionMap = (
    updater: (currentValue: Record<string, boolean>) => Record<string, boolean>
  ) => {
    setCollapsedSectionState((currentState) => {
      const baseMap = currentState.key === diffKey ? currentState.map : {};
      return {
        key: diffKey,
        map: updater(baseMap),
      };
    });
  };
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  if (!comparison && !error && !isLoading) {
    return null;
  }

  function scrollToChangedFile(filePath: string) {
    const section = diffSections.find(
      (entry) => entry.path === filePath || entry.path.endsWith(`/${filePath}`)
    );

    if (!section) {
      return;
    }

    setCollapsedSectionMap((currentValue) => ({
      ...currentValue,
      [section.id]: false,
    }));
    queueMicrotask(() => {
      sectionRefs.current[section.id]?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-[var(--tf-border)] px-3 py-2">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-[0.2em] text-[var(--tf-text-muted)]">
            History compare
          </div>
          <h2 className="mt-1 truncate text-[13px] font-semibold text-[var(--tf-text)]">
            {comparison
              ? `${comparison.baseReference} -> ${comparison.targetReference}`
              : "Unable to load comparison"}
          </h2>
          {comparison ? (
            <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
              <span className="rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-0.5">
                {comparison.targetType === "current" ? "against current" : "between commits"}
              </span>
              <span className="rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-0.5">
                {comparison.path ?? "Project"}
              </span>
              <span className="rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-0.5">
                {comparison.changes.length} changed file{comparison.changes.length === 1 ? "" : "s"}
              </span>
            </div>
          ) : null}
        </div>
      </div>

      {comparison?.changes.length ? (
        <div className="max-h-28 overflow-auto border-b border-[var(--tf-border)] bg-white/[0.02] px-4 py-2">
          <div className="flex flex-wrap gap-1.5">
            {comparison.changes.map((change) => (
              <button
                type="button"
                key={`${change.kind}:${change.previousPath ?? ""}:${change.path}`}
                onClick={() => scrollToChangedFile(change.path)}
                title={formatGitChange(change)}
                className="rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-0.5 text-left text-[10px] text-[var(--tf-text-soft)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] hover:text-[var(--tf-text)]"
              >
                {formatGitChange(change)}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto bg-[#14171c] p-3">
        {isLoading ? (
          <div className="flex h-full items-center justify-center text-sm text-[var(--tf-text-soft)]">
            Loading comparison...
          </div>
        ) : error ? (
          <div className="rounded-lg border border-[rgba(235,96,91,0.22)] bg-[rgba(235,96,91,0.08)] px-2 py-1.5 text-[11px] text-[#f1a29d]">
            {error}
          </div>
        ) : comparison?.isBinary ? (
          <div className="rounded-lg border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-1.5 text-[11px] text-[var(--tf-text-soft)]">
            Binary file diffs are not shown.
          </div>
        ) : diffSections.length > 0 ? (
          <div className="min-w-max space-y-2 font-mono text-[12px] leading-5">
            {diffSections.map((section) => {
              const collapsed = collapsedSectionMap[section.id] === true;

              return (
                <div
                  key={section.id}
                  ref={(node) => {
                    sectionRefs.current[section.id] = node;
                  }}
                  className="overflow-hidden rounded-[10px] border border-[var(--tf-border)] bg-[rgba(255,255,255,0.02)]"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedSectionMap((currentValue) => ({
                        ...currentValue,
                        [section.id]: !collapsed,
                      }))
                    }
                    className="flex w-full items-center justify-between gap-3 border-b border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-left text-[11px] text-[var(--tf-text)] transition hover:bg-white/[0.06]"
                  >
                    <span className="min-w-0 truncate">{section.path}</span>
                    <span className="flex shrink-0 items-center gap-1 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                      {collapsed ? "Show" : "Hide"}
                      {collapsed ? (
                        <ChevronRight className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </span>
                  </button>
                  {collapsed ? null : (
                    <div>
                      {section.lines.map((line, index) => (
                        <div
                          key={`${section.id}:${index}:${line}`}
                          className={`border-l-2 px-3 ${getDiffLineClass(line)}`}
                        >
                          <span className="mr-4 inline-block w-10 select-none text-right text-[var(--tf-text-muted)]">
                            {index + 1}
                          </span>
                          <code>{line || " "}</code>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-1.5 text-[11px] text-[var(--tf-text-soft)]">
            No textual differences found.
          </div>
        )}
      </div>
    </div>
  );
}

function TreeRow({
  activeFile,
  diagnosticSummaryMap,
  editingPath,
  expandedDirectories,
  onCancelRename,
  onCommitRename,
  onCreateDirectory,
  onCreateFile,
  onDelete,
  onOpenFile,
  onRename,
  onToggleDirectory,
  node,
}: {
  activeFile: string;
  diagnosticSummaryMap: Map<string, { errors: number; warnings: number }>;
  editingPath: string | null;
  expandedDirectories: Set<string>;
  onCancelRename: () => void;
  onCommitRename: (currentPath: string, nextPath: string) => void;
  onCreateDirectory: (directoryPath: string) => void;
  onCreateFile: (directoryPath: string) => void;
  onDelete: (entryPath: string) => void;
  onOpenFile: (filePath: string) => void;
  onRename: (entryPath: string) => void;
  onToggleDirectory: (directoryPath: string) => void;
  node: TreeNode;
}) {
  const isDirectory = node.kind === "directory";
  const isFile = node.kind === "file";
  const isExpanded = isDirectory && expandedDirectories.has(node.path);
  const isActive = isFile && node.path === activeFile;
  const isRenaming = editingPath === node.path;
  const leftPadding = 10 + node.depth * 14;
  const diagnosticSummary = diagnosticSummaryMap.get(node.path) ?? {
    errors: 0,
    warnings: 0,
  };

  return (
    <div>
      <div
        className={`group flex items-center justify-between gap-2 rounded-md border border-transparent px-1.5 py-1 transition ${
          isActive
            ? "bg-[rgba(231,145,58,0.14)] text-[var(--tf-text)]"
            : "hover:bg-white/[0.045]"
        }`}
        style={{ paddingLeft: `${leftPadding}px` }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 text-left">
          {isDirectory ? (
            <button
              type="button"
              onClick={() => onToggleDirectory(node.path)}
              className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--tf-text-muted)] transition hover:text-[var(--tf-text)]"
              title={isExpanded ? "Collapse folder" : "Expand folder"}
            >
              {isExpanded ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>
          ) : (
            <div className="w-4 shrink-0" />
          )}

          {isDirectory ? (
            <Folder className="h-4 w-4 shrink-0 text-[var(--tf-accent)]" />
          ) : (
            <FileText
              className={`h-4 w-4 shrink-0 ${
                isActive ? "text-[var(--tf-accent)]" : "text-[var(--tf-text-muted)]"
              }`}
            />
          )}

          {isRenaming ? (
            <form
              className="min-w-0 flex-1"
              onSubmit={(event) => {
                event.preventDefault();
                const formData = new FormData(event.currentTarget);
                const nextPath = String(formData.get("path") ?? "");
                onCommitRename(node.path, nextPath);
              }}
            >
              <input
                autoFocus
                name="path"
                defaultValue={node.path}
                onBlur={(event) => onCommitRename(node.path, event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    onCancelRename();
                  }
                }}
                className="w-full rounded-md border border-[var(--tf-border-strong)] bg-[rgba(9,12,18,0.86)] px-2 py-1 text-[13px] font-medium text-[var(--tf-text)] outline-none"
              />
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (isDirectory) {
                  onToggleDirectory(node.path);
                  return;
                }

                if (isFile) {
                  onOpenFile(node.path);
                }
              }}
              className="min-w-0 flex-1 text-left"
            >
              <span className="block truncate text-[13px] font-medium text-[var(--tf-text)]">
                {node.label}
              </span>
            </button>
          )}
        </div>

        {!isRenaming ? (
          <div className="flex shrink-0 items-center gap-1">
            {diagnosticSummary.errors > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-[rgba(235,96,91,0.12)] px-1.5 py-0.5 text-[10px] font-medium text-[#f1a29d]">
                <AlertCircle className="h-3 w-3" />
                {diagnosticSummary.errors}
              </span>
            ) : null}
            {diagnosticSummary.warnings > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-[rgba(231,145,58,0.12)] px-1.5 py-0.5 text-[10px] font-medium text-[#f3bf80]">
                <TriangleAlert className="h-3 w-3" />
                {diagnosticSummary.warnings}
              </span>
            ) : null}

            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
            {isDirectory ? (
              <>
                <button
                  type="button"
                  onClick={() => onCreateFile(node.path)}
                  className="rounded-md p-1 text-[var(--tf-text-muted)] transition hover:bg-white/[0.07] hover:text-[var(--tf-text)]"
                  title="New file in folder"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onCreateDirectory(node.path)}
                  className="rounded-md p-1 text-[var(--tf-text-muted)] transition hover:bg-white/[0.07] hover:text-[var(--tf-text)]"
                  title="New subfolder"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                </button>
              </>
            ) : null}

            <button
              type="button"
              onClick={() => onRename(node.path)}
              className="rounded-md p-1 text-[var(--tf-text-muted)] transition hover:bg-white/[0.07] hover:text-[var(--tf-text)]"
              title="Rename"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onDelete(node.path)}
              className="rounded-md p-1 text-[var(--tf-text-muted)] transition hover:bg-white/[0.07] hover:text-[var(--tf-text)]"
              title="Delete"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
            </div>
          </div>
        ) : null}
      </div>

      {isDirectory && isExpanded ? (
        <div className="mt-0.5 space-y-0.5">
          {node.children.length > 0 ? (
            node.children.map((child) => (
              <TreeRow
                key={child.id}
                activeFile={activeFile}
                diagnosticSummaryMap={diagnosticSummaryMap}
                editingPath={editingPath}
                expandedDirectories={expandedDirectories}
                onCancelRename={onCancelRename}
                onCommitRename={onCommitRename}
                onCreateDirectory={onCreateDirectory}
                onCreateFile={onCreateFile}
                onDelete={onDelete}
                onOpenFile={onOpenFile}
                onRename={onRename}
                onToggleDirectory={onToggleDirectory}
                node={child}
              />
            ))
          ) : (
            <div
              className="rounded-xl border border-dashed border-[var(--tf-border)] px-3 py-2 text-xs text-[var(--tf-text-soft)]"
              style={{ marginLeft: `${leftPadding + 28}px` }}
            >
              Empty folder
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

function SnapshotTreeRow({
  activePath,
  node,
  onSelectFile,
}: {
  activePath: string;
  node: TreeNode;
  onSelectFile: (filePath: string) => void;
}) {
  const isDirectory = node.kind === "directory";
  const isFile = node.kind === "file";
  const isActive = isFile && node.path === activePath;
  const leftPadding = 10 + node.depth * 14;

  if (node.kind === "root") {
    return (
      <div className="space-y-0.5">
        {node.children.map((child) => (
          <SnapshotTreeRow
            key={child.id}
            activePath={activePath}
            node={child}
            onSelectFile={onSelectFile}
          />
        ))}
      </div>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => {
          if (isFile) {
            onSelectFile(node.path);
          }
        }}
        disabled={isDirectory}
        className={`flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition ${
          isActive
            ? "bg-[rgba(231,145,58,0.14)] text-[var(--tf-text)]"
            : isDirectory
              ? "cursor-default text-[var(--tf-text-soft)]"
              : "text-[var(--tf-text)] hover:bg-white/[0.045]"
        }`}
        style={{ paddingLeft: `${leftPadding}px` }}
      >
        {isDirectory ? (
          <Folder className="h-4 w-4 shrink-0 text-[var(--tf-accent)]" />
        ) : (
          <FileText
            className={`h-4 w-4 shrink-0 ${
              isActive ? "text-[var(--tf-accent)]" : "text-[var(--tf-text-muted)]"
            }`}
          />
        )}
        <span className="min-w-0 truncate text-[12px] font-medium">
          {node.label}
        </span>
      </button>
      {node.children.length > 0 ? (
        <div className="mt-0.5 space-y-0.5">
          {node.children.map((child) => (
            <SnapshotTreeRow
              key={child.id}
              activePath={activePath}
              node={child}
              onSelectFile={onSelectFile}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function Sidebar() {
  const {
    activeFile,
    bibliography,
    citationPreviewLimit,
    diagnostics,
    directories,
    files,
    git,
    gitDiff,
    gitWorkflowNotice,
    hasActiveProject,
    mountedProjectsRoot,
    previewPdfFile,
    project,
    reviewThreads,
    showBuildFiles,
    sourceFiles,
    workspacePath,
    workspaces,
    zotero,
    ui: { gitPendingAction, highlightedReviewThreadId },
    actions: {
      abortGitMerge,
      addReviewThreadReply,
      checkoutGitReference,
      checkoutTrackingGitBranch,
      clearHighlightedReviewThread,
      closeGitDiff,
      clearGitWorkflowNotice,
      commitGitChanges,
      configureGitIdentity,
      createDirectory,
      createGitBranch,
      createFile,
      discardGitPaths,
      deleteReviewThread,
      importWorkspaceEntries,
      initializeGitRepository,
      insertCitationKey,
      mergeGitReference,
      openProjectSwitcher,
      openSettings,
      deleteEntry,
      openFile,
      openFileAtPosition,
      pullGitRepository,
      pushGitRepository,
      requestChoice,
      requestConfirmation,
      requestTextInput,
      fetchGitRepository,
      refreshBibliographyIndex,
      refreshFiles,
      refreshGitRepository,
      refreshGitDiff,
      refreshReviewThreads,
      refreshWorkspaces,
      renameEntry,
      restoreGitFileFromHistory,
      restoreGitProjectFromHistory,
      revealFolderInFileManager,
      setShowBuildFiles,
      showGitDiff,
      stageGitPaths,
      switchWorkspace,
      unstageGitPaths,
      updateReviewReply,
      updateReviewThread,
      updateReviewThreadStatus,
      createReviewThread,
    },
  } = useWorkspace();
  const [expandedDirectoryMap, setExpandedDirectoryMap] = useState<
    Record<string, string[]>
  >({});
  const [activeTabMap, setActiveTabMap] = useState<Record<string, SidebarTab>>({});
  const [storedSidebarPreferencesLoaded, setStoredSidebarPreferencesLoaded] =
    useState(false);
  const [citationQuery, setCitationQuery] = useState("");
  const [reviewComposerMode, setReviewComposerMode] = useState<ReviewComposerMode | null>(null);
  const [reviewDraftTitle, setReviewDraftTitle] = useState("");
  const [reviewDraftBody, setReviewDraftBody] = useState("");
  const [reviewDraftPath, setReviewDraftPath] = useState("");
  const [reviewDraftRange, setReviewDraftRange] = useState("1");
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("all");
  const [isReviewFilterOpen, setIsReviewFilterOpen] = useState(false);
  const [editingReviewThreadId, setEditingReviewThreadId] = useState<string | null>(null);
  const [replyDraftThreadId, setReplyDraftThreadId] = useState<string | null>(null);
  const [replyDraftBody, setReplyDraftBody] = useState("");
  const [editingReplyState, setEditingReplyState] = useState<{
    body: string;
    commentId: string;
    threadId: string;
  } | null>(null);
  const [citationContextMenu, setCitationContextMenu] =
    useState<CitationContextMenuState | null>(null);
  const [isGitHistoryOpen, setIsGitHistoryOpen] = useState(false);
  const [gitComparisonState, setGitComparisonState] = useState<GitComparisonState>({
    comparison: null,
    error: null,
    isLoading: false,
  });
  const [selectedSnapshotComparisonTarget, setSelectedSnapshotComparisonTarget] =
    useState("current");
  const [gitSnapshotState, setGitSnapshotState] = useState<GitSnapshotState>({
    commit: null,
    content: "",
    entries: [],
    error: null,
    isLoading: false,
    path: "",
    reference: "",
  });
  const [isCommitDetailsOpen, setIsCommitDetailsOpen] = useState(false);
  const [sidebarRefreshTarget, setSidebarRefreshTarget] =
    useState<SidebarRefreshTarget | null>(null);
  const [isGitInitDialogOpen, setIsGitInitDialogOpen] = useState(false);
  const [gitInitUserName, setGitInitUserName] = useState("");
  const [gitInitUserEmail, setGitInitUserEmail] = useState("");
  const [gitInitIdentityScope, setGitInitIdentityScope] = useState<"global" | "local">(
    "local"
  );
  const [gitInitIncludeIgnore, setGitInitIncludeIgnore] = useState(true);
  const [gitInitError, setGitInitError] = useState<string | null>(null);
  const [isSubmittingGitInit, setIsSubmittingGitInit] = useState(false);
  const [isBranchDialogOpen, setIsBranchDialogOpen] = useState(false);
  const [isMergeDialogOpen, setIsMergeDialogOpen] = useState(false);
  const [selectedCheckoutReference, setSelectedCheckoutReference] = useState("");
  const [selectedRemoteBranchReference, setSelectedRemoteBranchReference] = useState("");
  const [selectedBranchStartPoint, setSelectedBranchStartPoint] = useState("");
  const [branchHistoryReference, setBranchHistoryReference] = useState("");
  const [trackingLocalBranchName, setTrackingLocalBranchName] = useState("");
  const [newBranchName, setNewBranchName] = useState("");
  const [branchHistoryState, setBranchHistoryState] = useState<BranchHistoryState>({
    commits: [],
    error: null,
    isLoading: false,
  });
  const [selectedMergeReference, setSelectedMergeReference] = useState("");
  const [mergeHistoryState, setMergeHistoryState] = useState<MergeHistoryState>({
    commits: [],
    error: null,
    isLoading: false,
  });
  const [excludedCommitPathMap, setExcludedCommitPathMap] = useState<
    Record<string, boolean>
  >({});
  const [isImportMenuOpen, setIsImportMenuOpen] = useState(false);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [isDraggingImport, setIsDraggingImport] = useState(false);
  const importMenuRef = useRef<HTMLDivElement | null>(null);
  const fileImportInputRef = useRef<HTMLInputElement | null>(null);
  const folderImportInputRef = useRef<HTMLInputElement | null>(null);
  const reviewThreadRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const workspaceStorageKey = workspacePath || "__root__";
  const activeTab = activeTabMap[workspaceStorageKey] ?? "files";
  const expandedDirectories = useMemo(
    () => new Set(expandedDirectoryMap[workspaceStorageKey] ?? []),
    [expandedDirectoryMap, workspaceStorageKey]
  );
  const mergeableBranches = useMemo(
    () =>
      git.branches
        .filter((branch) => branch.name !== git.currentBranch)
        .sort((left, right) => {
          if (left.remote !== right.remote) {
            return left.remote ? 1 : -1;
          }

          return left.name.localeCompare(right.name);
        }),
    [git.branches, git.currentBranch]
  );
  const localBranches = useMemo(
    () =>
      git.branches
        .filter((branch) => !branch.remote)
        .sort((left, right) => {
          if (left.current !== right.current) {
            return left.current ? -1 : 1;
          }

          return left.name.localeCompare(right.name);
        }),
    [git.branches]
  );
  const remoteBranches = useMemo(
    () =>
      git.branches
        .filter((branch) => branch.remote)
        .sort((left, right) => left.name.localeCompare(right.name)),
    [git.branches]
  );
  const snapshotDirectories = useMemo(
    () =>
      gitSnapshotState.entries.filter(
        (entry): entry is WorkspaceDirectory => entry.kind === "directory"
      ),
    [gitSnapshotState.entries]
  );
  const snapshotFiles = useMemo(
    () =>
      gitSnapshotState.entries.filter(
        (entry): entry is WorkspaceFile => entry.kind === "file"
      ),
    [gitSnapshotState.entries]
  );
  const snapshotTree = useMemo(
    () => buildTree(snapshotDirectories, snapshotFiles),
    [snapshotDirectories, snapshotFiles]
  );

  const hydrateExpandedDirectories = useEffectEvent(() => {
    setExpandedDirectoryMap(readStoredExpandedDirectories());
  });

  const hydrateSidebarPreferences = useEffectEvent(() => {
    setActiveTabMap(readStoredSidebarTabs());
    setStoredSidebarPreferencesLoaded(true);
  });

  useEffect(() => {
    queueMicrotask(() => {
      hydrateExpandedDirectories();
    });
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      hydrateSidebarPreferences();
    });
  }, []);

  useEffect(() => {
    if (!storedSidebarPreferencesLoaded || typeof window === "undefined") {
      return;
    }

    window.localStorage.setItem(
      SIDEBAR_TAB_STORAGE_KEY,
      JSON.stringify(activeTabMap)
    );
  }, [activeTabMap, storedSidebarPreferencesLoaded]);

  useEffect(() => {
    if (!isImportMenuOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (!importMenuRef.current?.contains(event.target as Node)) {
        setIsImportMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [isImportMenuOpen]);

  useEffect(() => {
    if (!citationContextMenu) {
      return;
    }

    const closeMenu = () => setCitationContextMenu(null);

    document.addEventListener("click", closeMenu);
    document.addEventListener("contextmenu", closeMenu);
    window.addEventListener("blur", closeMenu);

    return () => {
      document.removeEventListener("click", closeMenu);
      document.removeEventListener("contextmenu", closeMenu);
      window.removeEventListener("blur", closeMenu);
    };
  }, [citationContextMenu]);

  useEffect(() => {
    if (!isBranchDialogOpen) {
      return;
    }

    if (
      selectedCheckoutReference &&
      !localBranches.some((branch) => branch.name === selectedCheckoutReference)
    ) {
      setSelectedCheckoutReference(localBranches[0]?.name ?? "");
    }

    if (!selectedCheckoutReference && localBranches.length > 0) {
      setSelectedCheckoutReference(git.currentBranch ?? localBranches[0]?.name ?? "");
    }

    if (
      selectedRemoteBranchReference &&
      !remoteBranches.some((branch) => branch.name === selectedRemoteBranchReference)
    ) {
      setSelectedRemoteBranchReference(remoteBranches[0]?.name ?? "");
    }

    if (!selectedRemoteBranchReference && remoteBranches.length > 0) {
      setSelectedRemoteBranchReference(remoteBranches[0]?.name ?? "");
    }

    if (
      selectedBranchStartPoint &&
      !git.branches.some((branch) => branch.name === selectedBranchStartPoint)
    ) {
      setSelectedBranchStartPoint(git.currentBranch ?? localBranches[0]?.name ?? "");
    }

    if (!selectedBranchStartPoint) {
      setSelectedBranchStartPoint(git.currentBranch ?? localBranches[0]?.name ?? "");
    }
  }, [
    git.branches,
    git.currentBranch,
    isBranchDialogOpen,
    localBranches,
    remoteBranches,
    selectedBranchStartPoint,
    selectedCheckoutReference,
    selectedRemoteBranchReference,
  ]);

  useEffect(() => {
    if (!isBranchDialogOpen) {
      return;
    }

    if (!branchHistoryReference) {
      setBranchHistoryState({
        commits: [],
        error: null,
        isLoading: false,
      });
      return;
    }

    void loadBranchReferenceHistory(branchHistoryReference);
  }, [branchHistoryReference, isBranchDialogOpen]);

  useEffect(() => {
    if (!isMergeDialogOpen) {
      return;
    }

    if (
      selectedMergeReference &&
      !mergeableBranches.some((branch) => branch.name === selectedMergeReference)
    ) {
      setSelectedMergeReference(mergeableBranches[0]?.name ?? "");
      return;
    }

    if (!selectedMergeReference && mergeableBranches.length > 0) {
      setSelectedMergeReference(mergeableBranches[0]?.name ?? "");
    }
  }, [isMergeDialogOpen, mergeableBranches, selectedMergeReference]);

  useEffect(() => {
    if (!isMergeDialogOpen || !selectedMergeReference) {
      return;
    }

    void loadMergeReferenceHistory(selectedMergeReference);
  }, [isMergeDialogOpen, selectedMergeReference]);

  useEffect(() => {
    if (!highlightedReviewThreadId) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setActiveTabMap((currentValue) => ({
        ...currentValue,
        [workspaceStorageKey]: "review",
      }));
      reviewThreadRefs.current[highlightedReviewThreadId]?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }, 60);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [highlightedReviewThreadId, workspaceStorageKey]);

  const handleStartSourceReviewComposerEvent = useEffectEvent(
    (detail?: {
      line?: number;
      path?: string;
      range?: ReviewThreadRange | null;
      title?: string;
    }) => {
      setActiveTabMap((currentValue) => ({
        ...currentValue,
        [workspaceStorageKey]: "review",
      }));
      startSourceReviewComposer(detail);
    }
  );

  useEffect(() => {
    const handleStartSourceReviewComposer = (
      event: Event
    ) => {
      const customEvent = event as CustomEvent<{
        line?: number;
        path?: string;
        range?: ReviewThreadRange | null;
        title?: string;
      }>;
      handleStartSourceReviewComposerEvent(customEvent.detail);
    };

    window.addEventListener(
      "texforge:start-source-review-note",
      handleStartSourceReviewComposer as EventListener
    );

    return () => {
      window.removeEventListener(
        "texforge:start-source-review-note",
        handleStartSourceReviewComposer as EventListener
      );
    };
  }, []);

  function toggleShowBuildFiles() {
    setShowBuildFiles(!showBuildFiles);
  }

  const generatedBuildPdfPaths = useMemo(() => {
    const paths = new Set<string>();

    if (project.config.build.pdfFile) {
      paths.add(project.config.build.pdfFile);
    }

    if (previewPdfFile) {
      paths.add(previewPdfFile);
    }

    return paths;
  }, [previewPdfFile, project.config.build.pdfFile]);

  const hiddenBuildFileCount = useMemo(
    () =>
      files.filter(
        (file) =>
          isLatexIntermediateFile(file.path) ||
          generatedBuildPdfPaths.has(file.path)
      ).length,
    [files, generatedBuildPdfPaths]
  );

  const tree = useMemo(
    () =>
      buildTree(
        directories,
        showBuildFiles
          ? files
          : files.filter((file) => {
              if (generatedBuildPdfPaths.has(file.path)) {
                return false;
              }

              if (isLatexIntermediateFile(file.path)) {
                return false;
              }

              return true;
            })
      ),
    [directories, files, generatedBuildPdfPaths, showBuildFiles]
  );
  const diagnosticSummaryMap = useMemo(
    () => createDiagnosticSummaryMap(directories, diagnostics),
    [diagnostics, directories]
  );
  const totalErrorCount = diagnostics.filter(
    (diagnostic) => diagnostic.severity === "error"
  ).length;
  const totalWarningCount = diagnostics.length - totalErrorCount;
  const workspaceFilePaths = useMemo(
    () => new Set(files.map((file) => file.path)),
    [files]
  );
  const bibliographyStatusRows = useMemo(() => {
    const rows: Array<{ message: string; severity: "error" | "warning" }> = [];

    if (bibliography.watch.missingExportPaths.length > 0) {
      rows.push({
        message:
          bibliography.watch.missingExportPaths.length === 1
            ? `Missing Better BibTeX export: ${bibliography.watch.missingExportPaths[0]}`
            : `Missing Better BibTeX exports: ${bibliography.watch.missingExportPaths.join(", ")}`,
        severity: "warning",
      });
    }

    if (
      isIsoTimestampNewer(
        bibliography.watch.newestUpdateAt,
        bibliography.generatedAt || null
      )
    ) {
      rows.push({
        message:
          "A Better BibTeX export changed after the current bibliography index was generated.",
        severity: "warning",
      });
    }

    return rows;
  }, [
    bibliography.generatedAt,
    bibliography.watch.missingExportPaths,
    bibliography.watch.newestUpdateAt,
  ]);
  const selectedZoteroCollection = useMemo(
    () =>
      zotero.collections.find(
        (collection) => collection.key === zotero.selectedCollectionKey
      ) ?? null,
    [zotero.collections, zotero.selectedCollectionKey]
  );
  const normalizedCitationQuery = useMemo(
    () => normalizeCitationSearchQuery(citationQuery),
    [citationQuery]
  );
  const filteredBibliographyEntries = useMemo(() => {
    return bibliography.entries.filter((entry) => {
      if (
        !entryMatchesCollection(entry, selectedZoteroCollection?.label ?? null)
      ) {
        return false;
      }

      if (normalizedCitationQuery.length === 0) {
        return true;
      }

      return createCitationSearchText(entry).includes(normalizedCitationQuery);
    });
  }, [
    bibliography.entries,
    normalizedCitationQuery,
    selectedZoteroCollection,
  ]);
  const visibleCitationEntries = useMemo(
    () => filteredBibliographyEntries.slice(0, citationPreviewLimit),
    [citationPreviewLimit, filteredBibliographyEntries]
  );
  const reviewSourceFiles = useMemo(
    () =>
      sourceFiles
        .filter((file) => file.extension.toLowerCase() === ".tex")
        .sort((left, right) => left.path.localeCompare(right.path)),
    [sourceFiles]
  );
  const unresolvedReviewThreads = useMemo(
    () => reviewThreads.filter((thread) => thread.status !== "resolved"),
    [reviewThreads]
  );
  const visibleReviewThreads = useMemo(
    () =>
      [...reviewThreads]
        .filter((thread) =>
          reviewFilter === "all" ? true : thread.status === reviewFilter
        )
        .sort((left, right) => {
          if (left.status === "resolved" && right.status !== "resolved") {
            return 1;
          }

          if (left.status !== "resolved" && right.status === "resolved") {
            return -1;
          }

          return (
            new Date(right.updatedAt).getTime() -
            new Date(left.updatedAt).getTime()
          );
        }),
    [reviewFilter, reviewThreads]
  );
  const gitWorkflowGuidance = useMemo(
    () => classifyGitWorkflowNotice(gitWorkflowNotice),
    [gitWorkflowNotice]
  );
  const gitRemoteStatusLabel = useMemo(() => {
    if (git.remotes.length === 0) {
      return "Local only";
    }

    if (git.ahead > 0 && git.behind > 0) {
      return `diverged ${git.ahead}/${git.behind}`;
    }

    if (git.behind > 0) {
      return `behind ${git.behind}`;
    }

    if (git.ahead > 0) {
      return `ahead ${git.ahead}`;
    }

    return "up to date";
  }, [git.ahead, git.behind, git.remotes.length]);
  const conflictChanges = useMemo(
    () =>
      [
        ...git.unstagedChanges.filter((change) => change.kind === "unmerged"),
        ...git.stagedChanges.filter((change) => change.kind === "unmerged"),
      ].filter(
        (change, index, collection) =>
          collection.findIndex((candidate) => candidate.path === change.path) ===
          index
      ),
    [git.stagedChanges, git.unstagedChanges]
  );
  const gitActionLabel = useMemo(() => {
    switch (gitPendingAction) {
      case "commit":
        return "Committing...";
      case "pull":
        return "Pulling...";
      case "push":
        return "Pushing...";
      case "fetch":
        return "Refreshing remote status...";
      case "checkout":
        return "Switching branch...";
      case "merge":
        return "Merging branch...";
      case "stage":
        return "Staging changes...";
      case "unstage":
        return "Unstaging changes...";
      default:
        return null;
    }
  }, [gitPendingAction]);
  const isGitBusy = gitPendingAction !== null;
  const isGitStatusRefreshing =
    sidebarRefreshTarget === "git" || gitPendingAction === "fetch";
  const commitCandidateChanges = useMemo(() => {
    const changesByPath = new Map<string, GitFileChange>();

    [...git.stagedChanges, ...git.unstagedChanges].forEach((change) => {
      if (change.kind !== "unmerged") {
        changesByPath.set(change.path, change);
      }
    });

    return [...changesByPath.values()].sort((left, right) =>
      left.path.localeCompare(right.path)
    );
  }, [git.stagedChanges, git.unstagedChanges]);
  const visibleExcludedCommitPathMap = useMemo(() => {
    const candidatePathSet = new Set(
      commitCandidateChanges.map((change) => change.path)
    );

    return Object.fromEntries(
      Object.entries(excludedCommitPathMap).filter(([path]) =>
        candidatePathSet.has(path)
      )
    );
  }, [commitCandidateChanges, excludedCommitPathMap]);
  const includedCommitPaths = useMemo(
    () =>
      commitCandidateChanges
        .map((change) => change.path)
        .filter((path) => !visibleExcludedCommitPathMap[path]),
    [commitCandidateChanges, visibleExcludedCommitPathMap]
  );
  const visibleExpandedDirectories = useMemo(() => {
    const nextValue = new Set(expandedDirectories);
    collectAncestorPaths(activeFile).forEach((entryPath) =>
      nextValue.add(entryPath)
    );
    return nextValue;
  }, [activeFile, expandedDirectories]);
  const selectedMergeBranch =
    mergeableBranches.find((branch) => branch.name === selectedMergeReference) ?? null;
  const selectedBranchHistoryBranch =
    git.branches.find((branch) => branch.name === branchHistoryReference) ?? null;

  function updateExpandedDirectories(
    updater: (currentValue: Set<string>) => Set<string>
  ) {
    setExpandedDirectoryMap((currentValue) => {
      const nextSet = updater(new Set(currentValue[workspaceStorageKey] ?? []));
      const nextValue = {
        ...currentValue,
        [workspaceStorageKey]: [...nextSet].sort((left, right) =>
          left.localeCompare(right)
        ),
      };

      try {
        window.localStorage.setItem(
          EXPANDED_DIRECTORIES_STORAGE_KEY,
          JSON.stringify(nextValue)
        );
      } catch {
        return nextValue;
      }

      return nextValue;
    });
  }

  function toggleDirectory(directoryPath: string) {
    updateExpandedDirectories((currentValue) => {
      const nextValue = new Set(currentValue);

      if (nextValue.has(directoryPath)) {
        nextValue.delete(directoryPath);
      } else {
        nextValue.add(directoryPath);
      }

      return nextValue;
    });
  }

  async function promptForFile(parentDirectory = "") {
    const defaultPath = parentDirectory
      ? `${parentDirectory}/untitled.tex`
      : "sections/introduction.tex";
    const filePath = await requestTextInput({
      confirmLabel: "Create",
      defaultValue: defaultPath,
      title: "New file path",
    });

    if (!filePath) {
      return;
    }

    void createFile(filePath)
      .then((created) => {
        if (created && parentDirectory) {
          updateExpandedDirectories((currentValue) =>
            new Set(currentValue).add(parentDirectory)
          );
        }
      })
      .catch(() => {});
  }

  async function promptForDirectory(parentDirectory = "") {
    const defaultPath = parentDirectory
      ? `${parentDirectory}/new-folder`
      : "sections";
    const directoryPath = await requestTextInput({
      confirmLabel: "Create",
      defaultValue: defaultPath,
      title: "New folder path",
    });

    if (!directoryPath) {
      return;
    }

    void createDirectory(directoryPath)
      .then((created) => {
        if (created && parentDirectory) {
          updateExpandedDirectories((currentValue) =>
            new Set(currentValue).add(parentDirectory)
          );
        }
      })
      .catch(() => {});
  }

  function startGeneralReviewComposer() {
    setEditingReviewThreadId(null);
    setReplyDraftThreadId(null);
    setEditingReplyState(null);
    setReviewComposerMode("general");
    setReviewDraftTitle("General note");
    setReviewDraftBody("");
    setReviewDraftPath("");
    setReviewDraftRange("1");
  }

  function startSourceReviewComposer(input?: {
    line?: number;
    path?: string;
    range?: ReviewThreadRange | null;
    title?: string;
  }) {
    const defaultSourcePath =
      (input?.path && sourceFiles.some((file) => file.path === input.path)
        ? input.path
        : activeFile && sourceFiles.some((file) => file.path === activeFile)
          ? activeFile
        : sourceFiles.find((file) => file.extension.toLowerCase() === ".tex")?.path) ?? "";

    setEditingReviewThreadId(null);
    setReplyDraftThreadId(null);
    setEditingReplyState(null);
    setReviewComposerMode("source");
    setReviewDraftTitle(input?.title ?? "Source note");
    setReviewDraftBody("");
    setReviewDraftPath(defaultSourcePath);
    setReviewDraftRange(
      formatReviewRangeValue(input?.range ?? null, input?.line ?? 1)
    );
  }

  function cancelReviewComposer() {
    setReviewComposerMode(null);
    setEditingReviewThreadId(null);
    setReviewDraftTitle("");
    setReviewDraftBody("");
    setReviewDraftPath("");
    setReviewDraftRange("1");
  }

  function startEditingReviewThread(thread: ReviewThread) {
    setReplyDraftThreadId(null);
    setEditingReplyState(null);
    setReviewComposerMode(thread.path ? "source" : "general");
    setEditingReviewThreadId(thread.id);
    setReviewDraftTitle(thread.title);
    setReviewDraftBody(thread.body);
    setReviewDraftPath(thread.path ?? "");
    setReviewDraftRange(formatReviewRangeValue(thread.range, thread.line));
  }

  async function submitReviewComposer() {
    const title = reviewDraftTitle.trim();
    const body = reviewDraftBody.trim();

    if (!title || !body) {
      return;
    }

    if (reviewComposerMode === "source") {
      const targetPath = reviewDraftPath.trim();
      const parsedRange = parseReviewRangeInput(reviewDraftRange);

      if (!targetPath || !parsedRange) {
        return;
      }

      const ok = editingReviewThreadId
        ? await updateReviewThread({
            body,
            line: parsedRange.line,
            range: parsedRange.range,
            threadId: editingReviewThreadId,
            title,
          })
        : await createReviewThread({
            body,
            line: parsedRange.line,
            path: targetPath,
            range: parsedRange.range,
            title,
          });

      if (ok) {
        cancelReviewComposer();
      }

      return;
    }

    const ok = editingReviewThreadId
      ? await updateReviewThread({
          body,
          threadId: editingReviewThreadId,
          title,
        })
      : await createReviewThread({
          body,
          title,
        });

    if (ok) {
      cancelReviewComposer();
    }
  }

  async function submitReviewReply(threadId: string) {
    const body = replyDraftBody.trim();

    if (!body) {
      return;
    }

    const ok = await addReviewThreadReply({
      body,
      threadId,
    });

    if (ok) {
      setReplyDraftThreadId(null);
      setReplyDraftBody("");
    }
  }

  function startEditingReply(threadId: string, commentId: string, body: string) {
    setReplyDraftThreadId(null);
    setEditingReplyState({
      body,
      commentId,
      threadId,
    });
  }

  async function submitEditedReply() {
    if (!editingReplyState) {
      return;
    }

    const ok = await updateReviewReply(editingReplyState);

    if (ok) {
      setEditingReplyState(null);
    }
  }

  async function pullGitRepositoryAndReloadReviews() {
    const pulled = await pullGitRepository();

    if (pulled) {
      await refreshReviewThreads();
    }
  }

  async function runSidebarRefresh<T>(
    target: SidebarRefreshTarget,
    action: () => Promise<T>
  ) {
    setSidebarRefreshTarget(target);

    try {
      return await action();
    } finally {
      setSidebarRefreshTarget(null);
    }
  }

  async function refreshFilesFromSidebar() {
    await runSidebarRefresh("files", async () => {
      if (!hasActiveProject) {
        await refreshWorkspaces();
        return;
      }
      await refreshFiles();
    });
  }

  async function refreshBibliographyFromSidebar() {
    await runSidebarRefresh("bibliography", refreshBibliographyIndex);
  }

  async function refreshReviewThreadsFromSidebar() {
    await runSidebarRefresh("review", refreshReviewThreads);
  }

  async function refreshGitAndReviewState() {
    await runSidebarRefresh("git", async () => {
      if (git.remotes.length > 0) {
        const fetched = await fetchGitRepository();

        if (!fetched) {
          return;
        }
      } else {
        await refreshGitRepository();
      }

      await refreshReviewThreads();
    });
  }

  function promptForRename(currentPath: string) {
    setRenamingPath(currentPath);
  }

  function commitInlineRename(currentPath: string, nextPath: string) {
    setRenamingPath(null);

    if (!nextPath || nextPath === currentPath) {
      return;
    }

    void renameEntry(currentPath, nextPath)
      .then((renamed) => {
        if (!renamed) {
          return;
        }

        updateExpandedDirectories((currentValue) => {
          const nextValue = new Set<string>();

          currentValue.forEach((entryPath) => {
            if (entryPath === currentPath) {
              nextValue.add(nextPath);
              return;
            }

            if (entryPath.startsWith(`${currentPath}/`)) {
              nextValue.add(`${nextPath}${entryPath.slice(currentPath.length)}`);
              return;
            }

            nextValue.add(entryPath);
          });

          return nextValue;
        });
      })
      .catch(() => {});
  }

  async function confirmDelete(entryPath: string) {
    const confirmed = await requestConfirmation({
      confirmLabel: "Delete",
      danger: true,
      title: `Delete ${entryPath}?`,
    });

    if (!confirmed) {
      return;
    }

    void deleteEntry(entryPath)
      .then((deleted) => {
        if (!deleted) {
          return;
        }

        updateExpandedDirectories((currentValue) => {
          const nextValue = new Set<string>();

          currentValue.forEach((currentPath) => {
            if (
              currentPath !== entryPath &&
              !currentPath.startsWith(`${entryPath}/`)
            ) {
              nextValue.add(currentPath);
            }
          });

          return nextValue;
        });
      })
      .catch(() => {});
  }

  async function promptForCommit() {
    const candidatePaths = commitCandidateChanges.map((change) => change.path);
    const includedPaths = candidatePaths.filter(
      (path) => !excludedCommitPathMap[path]
    );
    const excludedPaths = candidatePaths.filter(
      (path) => excludedCommitPathMap[path]
    );

    if (candidatePaths.length > 0 && includedPaths.length === 0) {
      await requestConfirmation({
        confirmLabel: "Close",
        title: "No files selected for commit.",
      });
      return;
    }

    const message = await requestTextInput({
      confirmLabel: "Commit",
      defaultValue: "Update project",
      title: "Commit message",
    });

    if (!message) {
      return;
    }

    const excludedPathSet = new Set(excludedPaths);
    const includedPathSet = new Set(includedPaths);
    const excludedStagedPaths = git.stagedChanges
      .map((change) => change.path)
      .filter((path) => excludedPathSet.has(path));
    const includedUnstagedPaths = git.unstagedChanges
      .map((change) => change.path)
      .filter((path) => includedPathSet.has(path));

    if (excludedStagedPaths.length > 0) {
      const unstaged = await unstageGitPaths(excludedStagedPaths);

      if (!unstaged) {
        return;
      }
    }

    if (includedUnstagedPaths.length > 0) {
      const staged = await stageGitPaths(includedUnstagedPaths);

      if (!staged) {
        return;
      }
    }

    void commitGitChanges(message).catch(() => {});
  }

  async function promptForGitIdentity() {
    const userName = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: git.userName ?? "",
      title: "Git user.name",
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
      choices: git.isRepository
        ? [
            { label: "Local", value: "local" },
            { label: "Global", value: "global" },
          ]
        : [{ label: "Global", value: "global" }],
      message:
        git.isRepository
          ? "Local saves the identity for this repository. Global reuses it across TeXForge projects."
          : "Global identity can be saved before the repository exists and reused across TeXForge projects.",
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

  function promptForGitInit() {
    setGitInitUserName(git.userName ?? "");
    setGitInitUserEmail(git.userEmail ?? "");
    setGitInitIdentityScope("local");
    setGitInitIncludeIgnore(true);
    setGitInitError(null);
    setIsGitInitDialogOpen(true);
  }

  async function submitGitInitDialog() {
    const userName = gitInitUserName.trim();
    const userEmail = gitInitUserEmail.trim();
    const shouldConfigureIdentity = userName.length > 0 || userEmail.length > 0;

    if (shouldConfigureIdentity && (!userName || !userEmail)) {
      setGitInitError("Git identity needs both user.name and user.email.");
      return;
    }

    setGitInitError(null);
    setIsSubmittingGitInit(true);
    const initialized = await initializeGitRepository({
      includeLatexGitIgnore: gitInitIncludeIgnore,
    });

    if (!initialized) {
      setIsSubmittingGitInit(false);
      return;
    }

    if (shouldConfigureIdentity) {
      const configured = await configureGitIdentity({
        scope: gitInitIdentityScope,
        userEmail,
        userName,
      });

      if (!configured) {
        setIsSubmittingGitInit(false);
        return;
      }
    }

    setIsSubmittingGitInit(false);
    setIsGitInitDialogOpen(false);
  }

  async function promptForBranches() {
    const initialLocalReference = git.currentBranch ?? localBranches[0]?.name ?? "";
    const initialRemoteReference = remoteBranches[0]?.name ?? "";
    const initialStartPoint = initialLocalReference || initialRemoteReference;

    setSelectedCheckoutReference(initialLocalReference);
    setSelectedRemoteBranchReference(initialRemoteReference);
    setTrackingLocalBranchName(
      initialRemoteReference ? deriveLocalBranchNameFromRemote(initialRemoteReference) : ""
    );
    setSelectedBranchStartPoint(initialStartPoint);
    setNewBranchName("");
    setBranchHistoryReference(initialLocalReference || initialRemoteReference);
    setBranchHistoryState({
      commits: [],
      error: null,
      isLoading: false,
    });
    setIsBranchDialogOpen(true);
  }

  async function promptForMerge() {
    if (mergeableBranches.length === 0) {
      return;
    }

    setSelectedMergeReference(mergeableBranches[0]?.name ?? "");
    setMergeHistoryState({
      commits: [],
      error: null,
      isLoading: false,
    });
    setIsMergeDialogOpen(true);
  }

  async function loadBranchReferenceHistory(reference: string) {
    if (!reference) {
      setBranchHistoryState({
        commits: [],
        error: null,
        isLoading: false,
      });
      return;
    }

    setBranchHistoryState((currentValue) => ({
      ...currentValue,
      error: null,
      isLoading: true,
    }));

    try {
      const response = await fetch(
        `/api/git?mode=history&reference=${encodeURIComponent(reference)}`
      );
      const data = (await response.json().catch(() => null)) as
        | { commits?: GitCommit[]; message?: string }
        | null;

      if (!response.ok) {
        throw new Error(data?.message || "Unable to load branch history.");
      }

      setBranchHistoryState({
        commits: Array.isArray(data?.commits) ? data.commits : [],
        error: null,
        isLoading: false,
      });
    } catch (error) {
      setBranchHistoryState({
        commits: [],
        error:
          error instanceof Error ? error.message : "Unable to load branch history.",
        isLoading: false,
      });
    }
  }

  async function loadMergeReferenceHistory(reference: string) {
    if (!reference) {
      setMergeHistoryState({
        commits: [],
        error: null,
        isLoading: false,
      });
      return;
    }

    setMergeHistoryState((currentValue) => ({
      ...currentValue,
      error: null,
      isLoading: true,
    }));

    try {
      const response = await fetch(
        `/api/git?mode=history&reference=${encodeURIComponent(reference)}`
      );
      const data = (await response.json().catch(() => null)) as
        | { commits?: GitCommit[]; message?: string }
        | null;

      if (!response.ok) {
        throw new Error(data?.message || "Unable to load branch history.");
      }

      setMergeHistoryState({
        commits: Array.isArray(data?.commits) ? data.commits : [],
        error: null,
        isLoading: false,
      });
    } catch (error) {
      setMergeHistoryState({
        commits: [],
        error:
          error instanceof Error ? error.message : "Unable to load branch history.",
        isLoading: false,
      });
    }
  }

  async function openGitSnapshot(commit: GitCommit, filePath?: string) {
    setGitComparisonState({
      comparison: null,
      error: null,
      isLoading: false,
    });
    if (!filePath) {
      setSelectedSnapshotComparisonTarget("current");
    }
    setGitSnapshotState((currentValue) => ({
      ...currentValue,
      commit,
      error: null,
      isLoading: true,
      reference: commit.hash,
    }));

    try {
      const params = new URLSearchParams({
        mode: "snapshot",
        reference: commit.hash,
      });

      if (filePath) {
        params.set("path", filePath);
      }

      const response = await fetch(`/api/git?${params.toString()}`);
      const data = (await response.json().catch(() => null)) as
        | {
            message?: string;
            snapshot?: {
              content: string;
              entries: WorkspaceEntry[];
              path: string;
              reference: string;
            };
          }
        | null;

      if (!response.ok || !data?.snapshot) {
        throw new Error(data?.message || "Unable to open commit snapshot.");
      }

      setGitSnapshotState({
        commit,
        content: data.snapshot.content,
        entries: data.snapshot.entries,
        error: null,
        isLoading: false,
        path: data.snapshot.path,
        reference: data.snapshot.reference,
      });
    } catch (error) {
      setGitSnapshotState((currentValue) => ({
        ...currentValue,
        error:
          error instanceof Error ? error.message : "Unable to open commit snapshot.",
        isLoading: false,
      }));
    }
  }

  function closeGitSnapshot() {
    closeGitComparison();
    setGitSnapshotState({
      commit: null,
      content: "",
      entries: [],
      error: null,
      isLoading: false,
      path: "",
      reference: "",
    });
  }

  async function openGitComparison(options: {
    baseReference: string;
    path?: string | null;
    targetReference?: string | null;
  }) {
    setGitComparisonState({
      comparison: null,
      error: null,
      isLoading: true,
    });

    try {
      const params = new URLSearchParams({
        base: options.baseReference,
        mode: "compare",
      });

      if (options.targetReference) {
        params.set("target", options.targetReference);
      }

      if (options.path) {
        params.set("path", options.path);
      }

      const response = await fetch(`/api/git?${params.toString()}`);
      const data = (await response.json().catch(() => null)) as
        | { comparison?: GitComparison; message?: string }
        | null;

      if (!response.ok || !data?.comparison) {
        throw new Error(data?.message || "Unable to compare history.");
      }

      setGitComparisonState({
        comparison: data.comparison,
        error: null,
        isLoading: false,
      });
    } catch (error) {
      setGitComparisonState({
        comparison: null,
        error: error instanceof Error ? error.message : "Unable to compare history.",
        isLoading: false,
      });
    }
  }

  function closeGitComparison() {
    setGitComparisonState({
      comparison: null,
      error: null,
      isLoading: false,
    });
  }

  async function restoreSelectedSnapshotFile() {
    if (!gitSnapshotState.path || !gitSnapshotState.reference) {
      return;
    }

    await restoreSnapshotFileFromHistory(
      gitSnapshotState.path,
      gitSnapshotState.reference,
      gitSnapshotState.commit
    );
  }

  async function restoreSnapshotFileFromHistory(
    filePath: string,
    reference: string,
    commit?: GitCommit | null
  ) {
    if (!filePath || !reference) {
      return;
    }

    const confirmed = await requestConfirmation({
      confirmLabel: "Restore file",
      danger: true,
      message:
        "The current working copy of this file will be overwritten after TeXForge writes a safety snapshot.",
      title: `Restore ${filePath} from ${commit?.shortHash ?? reference}?`,
    });

    if (!confirmed) {
      return;
    }

    const restored = await restoreGitFileFromHistory({
      path: filePath,
      reference,
    });

    if (restored && commit) {
      await openGitSnapshot(commit, filePath);
    }
  }

  async function restoreSnapshotProject() {
    if (!gitSnapshotState.reference) {
      return;
    }

    await restoreSnapshotProjectFromHistory(
      gitSnapshotState.reference,
      gitSnapshotState.commit,
      gitSnapshotState.path || undefined
    );
  }

  async function restoreSnapshotProjectFromHistory(
    reference: string,
    commit?: GitCommit | null,
    filePath?: string
  ) {
    if (!reference) {
      return;
    }

    const restored = await restoreGitProjectFromHistory(reference);

    if (restored && commit) {
      await openGitSnapshot(commit, filePath);
    }
  }

  async function runHistoryWorkflowRequest(input: HistoryWorkflowRequest) {
    const commit =
      git.commits.find((entry) => entry.hash === input.reference) ??
      ({
        authoredAt: null,
        authorName: "History",
        hash: input.reference,
        relativeDate: "",
        shortHash: input.reference.slice(0, 7),
        subject: "Selected commit",
      } satisfies GitCommit);

    if (!input.reference) {
      return;
    }

    setActiveTabMap((currentValue) => ({
      ...currentValue,
      [workspaceStorageKey]: "git",
    }));
    setIsGitHistoryOpen(true);

    if (input.action === "browse") {
      await openGitSnapshot(commit, input.path);
      return;
    }

    if (input.action === "compare-file") {
      await openGitSnapshot(commit, input.path);
      await openGitComparison({
        baseReference: input.reference,
        path: input.path,
      });
      return;
    }

    if (input.action === "compare-project") {
      await openGitSnapshot(commit, input.path);
      await openGitComparison({
        baseReference: input.reference,
      });
      return;
    }

    if (input.action === "restore-file" && input.path) {
      await openGitSnapshot(commit, input.path);
      await restoreSnapshotFileFromHistory(input.path, input.reference, commit);
      return;
    }

    if (input.action === "restore-project") {
      await openGitSnapshot(commit, input.path);
      await restoreSnapshotProjectFromHistory(input.reference, commit, input.path);
    }
  }

  async function refreshMergeDialog() {
    await refreshGitRepository();
    await loadMergeReferenceHistory(selectedMergeReference);
  }

  async function refreshBranchDialog() {
    await refreshGitRepository();
    await loadBranchReferenceHistory(branchHistoryReference);
  }

  async function confirmBranchCheckout() {
    if (!selectedCheckoutReference || selectedCheckoutReference === git.currentBranch) {
      return;
    }

    const ok = await checkoutGitReference(selectedCheckoutReference);

    if (ok) {
      setIsBranchDialogOpen(false);
    }
  }

  async function confirmTrackRemoteBranch() {
    if (!selectedRemoteBranchReference) {
      return;
    }

    const ok = await checkoutTrackingGitBranch({
      localName: trackingLocalBranchName.trim() || undefined,
      remoteReference: selectedRemoteBranchReference,
    });

    if (ok) {
      setIsBranchDialogOpen(false);
    }
  }

  async function confirmCreateBranch() {
    if (!newBranchName.trim()) {
      return;
    }

    const ok = await createGitBranch({
      name: newBranchName,
      startPoint: selectedBranchStartPoint || undefined,
    });

    if (ok) {
      setIsBranchDialogOpen(false);
    }
  }

  async function confirmMergeFromDialog() {
    if (!selectedMergeReference) {
      return;
    }

    const ok = await mergeGitReference(selectedMergeReference);

    if (ok) {
      setIsMergeDialogOpen(false);
    }
  }

  async function copyToClipboard(value: string, successMessage: string) {
    try {
      await navigator.clipboard.writeText(value);
      return successMessage;
    } catch {
      return null;
    }
  }

  async function copyCitationKey(entry: BibliographyEntry) {
    const message = await copyToClipboard(
      entry.citationKey,
      `Copied citation key ${entry.citationKey}.`
    );

    if (!message) {
      void requestTextInput({
        confirmLabel: "Close",
        defaultValue: entry.citationKey,
        title: "Copy citation key",
      });
      return;
    }
  }

  async function copyCitationReference(entry: BibliographyEntry) {
    const reference = formatCitationReference(entry);
    const message = await copyToClipboard(
      reference,
      `Copied a formatted reference for ${entry.citationKey}.`
    );

    if (!message) {
      void requestTextInput({
        confirmLabel: "Close",
        defaultValue: reference,
        title: "Copy reference",
      });
      return;
    }
  }

  async function openCitationSource(entry: BibliographyEntry) {
    await openFileAtPosition(entry.path, {
      column: 1,
      endColumn: 1,
      line: entry.line,
    });
  }

  async function openBibliographyIssue(issue: BibliographyIssue) {
    await openFileAtPosition(issue.path, {
      column: 1,
      endColumn: 1,
      line: issue.line,
    });
  }

  async function revealCitationAttachment(entry: BibliographyEntry) {
    const attachment = entry.attachments[0];

    if (!attachment) {
      return;
    }

    const workspaceAttachmentPath =
      attachment.kind === "file"
        ? resolveWorkspaceAttachment(attachment, entry.path, workspaceFilePaths)
        : null;

    if (workspaceAttachmentPath) {
      const attachmentWindow = window.open(
        `/api/file?mode=raw&path=${encodeURIComponent(workspaceAttachmentPath)}`,
        "_blank",
        "noopener,noreferrer"
      );

      if (!attachmentWindow) {
        void requestTextInput({
          confirmLabel: "Close",
          defaultValue: workspaceAttachmentPath,
          message: "The browser blocked the preview tab. Open this workspace path manually if needed.",
          title: "Open attachment",
        });
      }

      return;
    }

    if (attachment.kind === "url") {
      const attachmentWindow = window.open(
        attachment.target,
        "_blank",
        "noopener,noreferrer"
      );

      if (!attachmentWindow) {
        void requestTextInput({
          confirmLabel: "Close",
          defaultValue: attachment.target,
          message: "The browser blocked the external link. Open this URL manually if needed.",
          title: "Open attachment URL",
        });
      }

      return;
    }

    if (isAbsoluteLocalAttachmentPath(attachment.target)) {
      const fileUri = createFileUriFromAttachmentTarget(attachment.target);

      if (fileUri) {
        const attachmentWindow = window.open(
          fileUri,
          "_blank",
          "noopener,noreferrer"
        );

        if (!attachmentWindow) {
          void requestTextInput({
            confirmLabel: "Close",
            defaultValue: attachment.target,
            message:
              "Your browser blocked the local file open request. Use this path directly in your file explorer.",
            title: "Local attachment path",
          });
        }

        return;
      }
    }

    const attachmentSummary = [
      attachment.label ?? "Attachment",
      attachment.target,
      attachment.mimeType ? `Type: ${attachment.mimeType}` : null,
    ]
      .filter((value): value is string => Boolean(value))
      .join(" | ");

    await copyToClipboard(
      attachmentSummary,
      `Copied attachment details for ${entry.citationKey}.`
    );

    void requestTextInput({
      confirmLabel: "Close",
      defaultValue: attachmentSummary,
      message: "TeXForge could not open this attachment directly, so here are the attachment details.",
      title: "Attachment metadata",
    });
  }

  async function switchGitBranch(reference: string) {
    if (!reference || reference === git.currentBranch) {
      return;
    }

    const confirmed = await requestConfirmation({
      confirmLabel: "Switch",
      title: `Switch to ${reference}?`,
    });

    if (!confirmed) {
      return;
    }

    void checkoutGitReference(reference).catch(() => {});
  }

  function openDiff(change: GitFileChange, scope: GitDiffScope) {
    void showGitDiff(change.path, scope).catch(() => {});
  }

  function importSelectedFiles(files: FileList | null) {
    if (!files || files.length === 0) {
      return;
    }

    void importWorkspaceEntries(fileListToImportEntries(files)).catch(() => {});
  }

  async function importDroppedFiles(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setIsDraggingImport(false);

    const droppedEntries = await collectDroppedImportEntries(event.dataTransfer);
    void importWorkspaceEntries(droppedEntries).catch(() => {});
  }

  function openImportPicker(mode: "files" | "folder") {
    setIsImportMenuOpen(false);

    if (mode === "folder") {
      folderImportInputRef.current?.click();
      return;
    }

    fileImportInputRef.current?.click();
  }

  const handleHistoryWorkflowEvent = useEffectEvent(
    (detail: Partial<HistoryWorkflowRequest> | undefined) => {
      if (
        !detail ||
        typeof detail.reference !== "string" ||
        ![
          "browse",
          "compare-file",
          "compare-project",
          "restore-file",
          "restore-project",
        ].includes(String(detail.action))
      ) {
        return;
      }

      void runHistoryWorkflowRequest({
        action: detail.action as HistoryWorkflowAction,
        path: typeof detail.path === "string" ? detail.path : undefined,
        reference: detail.reference,
      });
    }
  );

  useEffect(() => {
    const handleHistoryWorkflow = (event: Event) => {
      const detail = (event as CustomEvent<Partial<HistoryWorkflowRequest>>).detail;
      handleHistoryWorkflowEvent(detail);
    };

    window.addEventListener(HISTORY_WORKFLOW_EVENT, handleHistoryWorkflow);

    return () => {
      window.removeEventListener(HISTORY_WORKFLOW_EVENT, handleHistoryWorkflow);
    };
  }, []);

  return (
    <aside className="flex h-full flex-col overflow-hidden rounded-[14px] border border-[var(--tf-border)] bg-[var(--tf-panel)]">
      <div className="shrink-0 border-b border-[var(--tf-border)] px-2.5 py-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[9px] uppercase tracking-[0.2em] text-[var(--tf-text-muted)]">
              Explorer
            </div>
            <div className="mt-0.5 truncate text-[13px] font-medium text-[var(--tf-text)]">
              {hasActiveProject
                ? project.config.projectName || workspacePath || mountedProjectsRoot.name
                : "No project open"}
            </div>
            <div className="truncate text-[10px] text-[var(--tf-text-muted)]">
              {hasActiveProject
                ? workspacePath || mountedProjectsRoot.name
                : mountedProjectsRoot.name}
            </div>
          </div>

          <div className="flex shrink-0 gap-1">
            <button
              type="button"
              onClick={() => openProjectSwitcher()}
              className="flex h-7 items-center justify-center rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-2 text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
              title="Open project switcher"
            >
              Projects
            </button>
            <input
              ref={fileImportInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(event) => {
                importSelectedFiles(event.currentTarget.files);
                event.currentTarget.value = "";
              }}
            />
            <input
              ref={(node) => {
                folderImportInputRef.current = node;
                node?.setAttribute("webkitdirectory", "");
              }}
              type="file"
              multiple
              className="hidden"
              onChange={(event) => {
                importSelectedFiles(event.currentTarget.files);
                event.currentTarget.value = "";
              }}
            />
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col px-2 py-2">
        <div className="mb-2 rounded-[14px] border border-[var(--tf-border)] bg-[rgba(255,255,255,0.025)] p-1">
          <div className="grid grid-cols-2 gap-1">
          {SIDEBAR_TABS.map((tab) => {
            const selected = tab.id === activeTab;

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() =>
                  setActiveTabMap((currentValue) => ({
                    ...currentValue,
                    [workspaceStorageKey]: tab.id,
                  }))
                }
                className={`min-w-0 rounded-[10px] border px-2 py-1.5 text-left text-xs font-medium transition ${
                  selected
                    ? "border-[rgba(231,145,58,0.22)] bg-[rgba(231,145,58,0.12)] text-[var(--tf-text)]"
                    : "border-transparent text-[var(--tf-text-muted)] hover:bg-white/[0.04] hover:text-[var(--tf-text)]"
                }`}
              >
                <span className="block truncate">{tab.label}</span>
              </button>
            );
          })}
          </div>
        </div>

        <div
          className="min-h-0 flex-1 overflow-auto pr-1"
          style={{ scrollbarGutter: "stable" }}
        >
        <section
          className={activeTab === "files" ? "flex min-h-0 flex-col" : "hidden"}
          onDragEnter={(event) => {
            if (!hasActiveProject) {
              return;
            }
            event.preventDefault();
            setIsDraggingImport(true);
          }}
          onDragOver={(event) => {
            if (!hasActiveProject) {
              return;
            }
            event.preventDefault();
            setIsDraggingImport(true);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setIsDraggingImport(false);
            }
          }}
          onDrop={(event) => {
            if (!hasActiveProject) {
              event.preventDefault();
              setIsDraggingImport(false);
              return;
            }
            void importDroppedFiles(event);
          }}
        >
          <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
            <span>{hasActiveProject ? "Workspace tree" : "Workspace projects"}</span>
            {hasActiveProject && (hiddenBuildFileCount > 0 || showBuildFiles) ? (
              <button
                type="button"
                onClick={toggleShowBuildFiles}
                title="Toggle LaTeX intermediate build files (.aux, .log, .glo, .toc, etc.)"
                className={`rounded-md border px-1.5 py-0.5 text-[9px] tracking-[0.12em] transition ${
                  showBuildFiles
                    ? "border-[rgba(231,145,58,0.28)] bg-[rgba(231,145,58,0.12)] text-[#ffd19a]"
                    : "border-[var(--tf-border)] bg-white/[0.02] text-[var(--tf-text-muted)] hover:border-[var(--tf-border-strong)] hover:text-[var(--tf-text)]"
                }`}
              >
                {showBuildFiles
                  ? "Hide build files"
                  : `Build files (${hiddenBuildFileCount})`}
              </button>
            ) : null}
          </div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1 text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
              {totalErrorCount > 0 ? (
                <span className="rounded-full border border-[rgba(235,96,91,0.24)] bg-[rgba(235,96,91,0.1)] px-1.5 py-0.5 text-[#f1a29d]">
                  {totalErrorCount} error{totalErrorCount === 1 ? "" : "s"}
                </span>
              ) : null}
              {totalWarningCount > 0 ? (
                <span className="rounded-full border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.1)] px-1.5 py-0.5 text-[#f3bf80]">
                  {totalWarningCount} warning{totalWarningCount === 1 ? "" : "s"}
                </span>
              ) : null}
            </div>
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                disabled={!hasActiveProject}
                onClick={() => promptForFile()}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-40"
                title={hasActiveProject ? "New file" : "Open or create a project first"}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!hasActiveProject}
                onClick={() => promptForDirectory()}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-40"
                title={hasActiveProject ? "New folder" : "Open or create a project first"}
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
              {mountedProjectsRoot.canRevealInFileManager ? (
                <button
                  type="button"
                  onClick={() => void revealFolderInFileManager(hasActiveProject ? workspacePath : "")}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                  title={
                    hasActiveProject
                      ? "Open project folder in Explorer / Finder"
                      : "Open workspace folder in Explorer / Finder"
                  }
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
              ) : null}
              <div className="relative" ref={importMenuRef}>
                <button
                  type="button"
                  disabled={!hasActiveProject}
                  onClick={() => setIsImportMenuOpen((currentValue) => !currentValue)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)] disabled:cursor-default disabled:opacity-40"
                  title={
                    hasActiveProject
                      ? "Import files or folder"
                      : "Open or create a project first"
                  }
                >
                  <Upload className="h-3.5 w-3.5" />
                </button>

                {hasActiveProject && isImportMenuOpen ? (
                  <div className="absolute right-0 top-9 z-20 w-40 rounded-[14px] border border-[var(--tf-border)] bg-[rgba(17,21,28,0.98)] p-1.5 shadow-[0_20px_45px_rgba(0,0,0,0.35)] backdrop-blur">
                    <button
                      type="button"
                      onClick={() => openImportPicker("files")}
                      className="flex w-full items-center justify-between rounded-[10px] px-2.5 py-2 text-left text-[11px] text-[var(--tf-text)] transition hover:bg-white/[0.05]"
                    >
                      <span>Import files</span>
                      <FileText className="h-3.5 w-3.5 text-[var(--tf-text-muted)]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openImportPicker("folder")}
                      className="flex w-full items-center justify-between rounded-[10px] px-2.5 py-2 text-left text-[11px] text-[var(--tf-text)] transition hover:bg-white/[0.05]"
                    >
                      <span>Import folder</span>
                      <Folder className="h-3.5 w-3.5 text-[var(--tf-text-muted)]" />
                    </button>
                    <div className="px-2.5 pb-1 pt-1 text-[10px] leading-4 text-[var(--tf-text-muted)]">
                      You can also drag files or folders directly into the tree.
                    </div>
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => void refreshFilesFromSidebar()}
                disabled={sidebarRefreshTarget === "files"}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                title="Refresh files"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${sidebarRefreshTarget === "files" ? "animate-spin" : ""}`} />
              </button>
            </div>
          </div>

          <div
            className={`min-h-32 rounded-lg border border-transparent p-1 transition ${
              isDraggingImport
                ? "border-[rgba(231,145,58,0.5)] bg-[rgba(231,145,58,0.08)]"
                : ""
            }`}
          >
          <div className="space-y-1">
            {!hasActiveProject ? (
              <div className="space-y-2">
                <div className="rounded-xl border border-[rgba(231,145,58,0.2)] bg-[rgba(231,145,58,0.06)] px-2.5 py-2 text-[11px] leading-4 text-[var(--tf-text-soft)]">
                  <div className="font-medium text-[var(--tf-text)]">No active project</div>
                  <div className="mt-0.5 text-[var(--tf-text-muted)]">
                    {workspaces.length > 0
                      ? "Click a project below to open it, or create/import a new one."
                      : "Create, import, or clone a project before adding files."}
                  </div>
                </div>

                {workspaces.length > 0 ? (
                  <div className="space-y-1">
                    {workspaces.map((entry) => (
                      <button
                        key={entry.path || "__root__"}
                        type="button"
                        onClick={() => void switchWorkspace(entry.path)}
                        className="group flex w-full items-start gap-2 rounded-lg border border-[var(--tf-border)] bg-white/[0.025] px-2.5 py-2 text-left transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                      >
                        <Folder className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--tf-accent)]" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate text-xs font-medium text-[var(--tf-text)]">
                              {entry.projectName}
                            </span>
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] uppercase tracking-[0.1em] ${
                                entry.entryFileState === "ready"
                                  ? "border border-[rgba(104,184,132,0.24)] bg-[rgba(104,184,132,0.1)] text-[#b9e6c6]"
                                  : "border border-[rgba(231,145,58,0.28)] bg-[rgba(231,145,58,0.12)] text-[#f3bf80]"
                              }`}
                            >
                              {entry.entryFileState === "ready" ? "Ready" : "Setup"}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[10px] text-[var(--tf-text-muted)]">
                            {entry.path || mountedProjectsRoot.name}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => openProjectSwitcher("create")}
                      className="rounded-lg bg-[var(--tf-accent)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--tf-accent-ink)] transition hover:brightness-105"
                    >
                      Create project
                    </button>
                    <button
                      type="button"
                      onClick={() => openProjectSwitcher("import")}
                      className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                    >
                      Import
                    </button>
                  </div>
                )}
              </div>
            ) : tree.children.length > 0 ? (
              tree.children.map((node) => (
                <TreeRow
                  key={node.id}
                  activeFile={activeFile}
                  diagnosticSummaryMap={diagnosticSummaryMap}
                  editingPath={renamingPath}
                  expandedDirectories={visibleExpandedDirectories}
                  onCancelRename={() => setRenamingPath(null)}
                  onCommitRename={commitInlineRename}
                  onCreateDirectory={promptForDirectory}
                  onCreateFile={promptForFile}
                  onDelete={confirmDelete}
                  onOpenFile={(filePath) => void openFile(filePath)}
                  onRename={promptForRename}
                  onToggleDirectory={toggleDirectory}
                  node={node}
                />
              ))
            ) : (
              <div className="rounded-lg border border-dashed border-[var(--tf-border)] bg-white/[0.02] px-2 py-2 text-[11px] text-[var(--tf-text-soft)]">
                No editable files were detected yet.
              </div>
            )}
          </div>
          </div>
        </section>

        {!hasActiveProject && activeTab !== "files" ? (
          <div className="rounded-xl border border-dashed border-[var(--tf-border)] bg-white/[0.02] p-3 text-xs text-[var(--tf-text-soft)]">
            <div className="font-medium text-[var(--tf-text)]">No active project</div>
            <p className="mt-1 text-[11px] leading-5 text-[var(--tf-text-muted)]">
              Open, create, or import a project to use{" "}
              {activeTab === "citations"
                ? "citations & Zotero"
                : activeTab === "git"
                  ? "Git version control"
                  : "review threads"}
              .
            </p>
            <button
              type="button"
              onClick={() => openProjectSwitcher()}
              className="mt-2.5 rounded-lg border border-[var(--tf-border)] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.08]"
            >
              Open Projects
            </button>
          </div>
        ) : null}

        <section
          className={hasActiveProject && activeTab === "citations" ? "shrink-0" : "hidden"}
        >
          <div className="mb-1.5 text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
            <span>Bibliography</span>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                <span className="rounded-full border border-[rgba(104,184,132,0.22)] bg-[rgba(104,184,132,0.08)] px-2 py-0.5 text-[#b9e6c6]">
                  {bibliography.totalEntries} keys
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 ${
                    bibliography.totalIssues > 0
                      ? "border-[rgba(235,96,91,0.22)] bg-[rgba(235,96,91,0.08)] text-[#f1a29d]"
                      : "border-[var(--tf-border)] bg-white/[0.03]"
                  }`}
                >
                  {bibliography.totalIssues} issues
                </span>
                <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5">
                  {zotero.items.length} live
                </span>
              </div>
              <button
                type="button"
                onClick={() => void refreshBibliographyFromSidebar()}
                disabled={sidebarRefreshTarget === "bibliography"}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                title="Refresh bibliography"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${sidebarRefreshTarget === "bibliography" ? "animate-spin" : ""}`} />
              </button>
            </div>

            <label className="relative block">
              <span className="sr-only">Search citations</span>
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--tf-text-muted)]" />
              <input
                type="text"
                value={citationQuery}
                onChange={(event) => setCitationQuery(event.target.value)}
                placeholder="Search citations, authors, tags, DOI..."
                className="w-full rounded-2xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] py-1.5 pl-7 pr-3 text-[11px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)] focus:border-[var(--tf-border-strong)]"
              />
            </label>

            <div>
              {bibliography.entries.length > 0 ? (
                <>
                  <div className="mb-1 flex items-center justify-between gap-2 px-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                    <span>
                      {normalizedCitationQuery.length > 0
                        ? `${filteredBibliographyEntries.length} match${
                            filteredBibliographyEntries.length === 1 ? "" : "es"
                          }`
                        : `${filteredBibliographyEntries.length} visible citation${
                            filteredBibliographyEntries.length === 1 ? "" : "s"
                          }`}
                    </span>
                    <span>Showing {visibleCitationEntries.length}</span>
                  </div>
                  {filteredBibliographyEntries.length > 0 ? (
                    <div className="space-y-1">
                      {visibleCitationEntries.map((entry) => (
                        <div
                          key={`${entry.path}:${entry.citationKey}`}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            setCitationContextMenu({
                              entry,
                              x: event.clientX,
                              y: event.clientY,
                            });
                          }}
                          className="rounded-[10px] border border-[rgba(104,184,132,0.16)] bg-[rgba(104,184,132,0.05)] px-2 py-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-mono text-[11px] text-[#b9e6c6]">
                              {entry.citationKey}
                            </span>
                            <span className="shrink-0 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                              {entry.entryType}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[10px] text-[var(--tf-text-soft)]">
                            {entry.title ?? formatCitationEntry(entry)}
                          </div>
                          <div className="mt-0.5 truncate text-[10px] text-[var(--tf-text-muted)]">
                            {formatCitationEntry(entry)}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                insertCitationKey(entry.citationKey);
                              }}
                              className="rounded-full border border-[rgba(104,184,132,0.18)] bg-[rgba(104,184,132,0.08)] px-2 py-0.5 text-[9px] font-medium uppercase tracking-[0.12em] text-[#b9e6c6] transition hover:bg-[rgba(104,184,132,0.14)]"
                            >
                              Insert
                            </button>
                            <button
                              type="button"
                              onClick={() => void copyCitationKey(entry)}
                              className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5 text-[9px] font-medium uppercase tracking-[0.12em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                            >
                              Copy key
                            </button>
                            <button
                              type="button"
                              onClick={() => void openCitationSource(entry)}
                              className="rounded-full border border-[rgba(132,184,255,0.18)] bg-[rgba(132,184,255,0.08)] px-2 py-0.5 text-[9px] font-medium uppercase tracking-[0.12em] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)]"
                            >
                              Source
                            </button>
                          </div>
                          {entry.tags.length > 0 || entry.collections.length > 0 ? (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {entry.tags.slice(0, 2).map((tag) => (
                                <span
                                  key={`${entry.citationKey}:tag:${tag}`}
                                  className="rounded-full border border-[rgba(132,184,255,0.18)] bg-[rgba(132,184,255,0.08)] px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em] text-[#b7d6ff]"
                                >
                                  {tag}
                                </span>
                              ))}
                              {entry.collections.slice(0, 1).map((collection) => (
                                <span
                                  key={`${entry.citationKey}:collection:${collection}`}
                                  className="rounded-full border border-[rgba(231,145,58,0.18)] bg-[rgba(231,145,58,0.08)] px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em] text-[#f3bf80]"
                                >
                                  {collection}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-[var(--tf-border)] px-2 py-1.5 text-[11px] text-[var(--tf-text-soft)]">
                      No citations match the current search or collection filter.
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-lg border border-dashed border-[var(--tf-border)] px-2 py-1.5 text-[11px] text-[var(--tf-text-soft)]">
                  Add a `.bib` file to index citation keys.
                </div>
              )}
            </div>

            {bibliographyStatusRows.length > 0 ||
            zotero.issues.length > 0 ||
            bibliography.issues.length > 0 ? (
              <div className="border-t border-[var(--tf-border)] pt-2">
                <div className="mb-1.5 text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
                  Warnings
                </div>
                <div className="space-y-1">
                  {bibliographyStatusRows.map((statusRow, index) => (
                    <div
                      key={`bibliography-status-${index}`}
                      className={`rounded-lg border px-2 py-1.5 text-[11px] leading-4 ${
                        statusRow.severity === "error"
                          ? "border-[rgba(235,96,91,0.2)] bg-[rgba(235,96,91,0.08)] text-[#ffd2ce]"
                          : "border-[rgba(231,145,58,0.2)] bg-[rgba(231,145,58,0.08)] text-[#f3bf80]"
                      }`}
                    >
                      {statusRow.message}
                    </div>
                  ))}
                  {zotero.issues.map((issue, index) => (
                    <div
                      key={`zotero-issue-${index}`}
                      className={`rounded-lg border px-2 py-1.5 text-[11px] leading-4 ${
                        issue.severity === "error"
                          ? "border-[rgba(235,96,91,0.2)] bg-[rgba(235,96,91,0.08)] text-[#ffd2ce]"
                          : "border-[rgba(231,145,58,0.2)] bg-[rgba(231,145,58,0.08)] text-[#f3bf80]"
                      }`}
                    >
                      {issue.message}
                    </div>
                  ))}
                  {bibliography.issues.slice(0, 3).map((issue) => (
                    <div
                      key={`${issue.kind}:${issue.path}:${issue.line}:${issue.citationKey ?? ""}`}
                      onDoubleClick={() => void openBibliographyIssue(issue)}
                      title="Double-click to open this warning in the source file"
                      className={`cursor-pointer rounded-lg border px-2 py-1.5 text-[11px] leading-4 transition hover:border-[var(--tf-border-strong)] ${
                        issue.severity === "error"
                          ? "border-[rgba(235,96,91,0.2)] bg-[rgba(235,96,91,0.08)] text-[#f1a29d]"
                          : "border-[rgba(231,145,58,0.2)] bg-[rgba(231,145,58,0.08)] text-[#f3bf80]"
                      }`}
                    >
                      <div className="font-medium">{issue.message}</div>
                      <div className="mt-0.5 truncate text-[10px] text-[var(--tf-text-muted)]">
                        {issue.path}:{issue.line}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

          </div>
        </section>

        <section className={hasActiveProject && activeTab === "git" ? "shrink-0" : "hidden"}>
          <div className="mb-1.5 text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
            <span>Git</span>
          </div>

          <div className="space-y-2.5">
            {git.isRepository ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap gap-1 text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                    <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-1.5 py-0.5">
                      Branch {git.currentBranch ?? "detached"}
                    </span>
                    <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-1.5 py-0.5">
                      {git.remotes.length} remote{git.remotes.length === 1 ? "" : "s"}
                    </span>
                    <span
                      className={`rounded-full border px-1.5 py-0.5 ${
                        git.behind > 0 || (git.ahead > 0 && git.behind > 0)
                          ? "border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.1)] text-[#f3bf80]"
                          : "border-[rgba(104,184,132,0.22)] bg-[rgba(104,184,132,0.08)] text-[#b9e6c6]"
                      }`}
                    >
                      {gitRemoteStatusLabel}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void refreshGitAndReviewState()}
                    disabled={isGitBusy || sidebarRefreshTarget === "git"}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-45"
                    title="Refresh Git status"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isGitStatusRefreshing ? "animate-spin" : ""}`} />
                  </button>
                </div>

                {git.isMerging || git.hasMergeConflict ? (
                  <div className="mt-2 rounded-[12px] border border-[rgba(235,96,91,0.28)] bg-[rgba(235,96,91,0.1)] px-2.5 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 text-[11px] leading-4 text-[#ffd2ce]">
                        {git.hasMergeConflict
                          ? "Merge conflict detected. Resolve conflicted files and commit, or abort the merge."
                          : "A Git merge is currently in progress."}
                      </div>
                      <button
                        type="button"
                        onClick={() => void abortGitMerge()}
                        disabled={isGitBusy}
                        className="shrink-0 rounded-full border border-[rgba(235,96,91,0.3)] bg-[rgba(235,96,91,0.16)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#ffd2ce] transition hover:bg-[rgba(235,96,91,0.24)] disabled:opacity-45"
                      >
                        Abort merge
                      </button>
                    </div>
                  </div>
                ) : null}

                {!git.identityConfigured ? (
                  <div className="mt-2 rounded-[12px] border border-[rgba(235,96,91,0.2)] bg-[rgba(235,96,91,0.08)] px-2.5 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 text-[11px] leading-4 text-[#ffd2ce]">
                        Git identity is required before creating commits.
                      </div>
                      <button
                        type="button"
                        onClick={() => void promptForGitIdentity()}
                        className="shrink-0 rounded-full border border-[rgba(235,96,91,0.22)] bg-[rgba(235,96,91,0.1)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#ffd2ce] transition hover:bg-[rgba(235,96,91,0.16)]"
                      >
                        Set identity
                      </button>
                    </div>
                  </div>
                ) : null}

                {gitWorkflowGuidance ? (
                  <div
                    className={`mt-2 rounded-[12px] border px-2.5 py-2 ${
                      gitWorkflowGuidance.tone === "warning"
                        ? "border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.1)]"
                        : "border-[rgba(235,96,91,0.22)] bg-[rgba(235,96,91,0.1)]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                          Git notice
                        </div>
                        <div className="mt-1 text-[11px] font-medium leading-4.5 text-[var(--tf-text)]">
                          {gitWorkflowGuidance.title}
                        </div>
                        <div className="mt-1 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                          {gitWorkflowNotice.message}
                        </div>
                        <div className="mt-1 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                          {gitWorkflowGuidance.cta}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={clearGitWorkflowNotice}
                        className="rounded-full border border-white/[0.1] px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:bg-white/[0.08]"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ) : null}

                {conflictChanges.length > 0 ? (
                  <div className="mt-2 rounded-[12px] border border-[rgba(235,96,91,0.22)] bg-[rgba(235,96,91,0.08)] p-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                          Conflict resolution
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--tf-text-soft)]">
                          Resolve text conflicts in the editor, then stage the file when it looks right.
                        </div>
                      </div>
                      <div className="text-[10px] text-[#ffd2ce]">
                        {conflictChanges.length} file{conflictChanges.length === 1 ? "" : "s"}
                      </div>
                    </div>

                    <div className="mt-2 space-y-1">
                      {conflictChanges.map((change) => (
                        <div
                          key={`conflict:${change.path}`}
                          className="rounded-lg border border-[rgba(235,96,91,0.18)] bg-[rgba(17,21,28,0.32)] px-2 py-1.5 text-[11px] leading-4 text-[var(--tf-text)]"
                        >
                          <div>{formatGitChange(change)}</div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                void openFileAtPosition(change.path, { line: 1 })
                              }
                              className="rounded-full border border-[rgba(132,184,255,0.18)] px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.12)]"
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              onClick={() => openDiff(change, "unstaged")}
                              className="rounded-full border border-white/[0.1] px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:bg-white/[0.08]"
                            >
                              Diff
                            </button>
                            <button
                              type="button"
                              onClick={() => void stageGitPaths([change.path])}
                              className="rounded-full border border-[rgba(104,184,132,0.18)] px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] text-[#b9e6c6] transition hover:bg-[rgba(104,184,132,0.12)]"
                            >
                              Mark resolved
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {gitActionLabel ? (
                  <div className="mt-2 rounded-[12px] border border-[rgba(132,184,255,0.18)] bg-[rgba(132,184,255,0.08)] px-2.5 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                          Git activity
                        </div>
                        <div className="mt-1 text-[11px] font-medium text-[var(--tf-text)]">
                          {gitActionLabel}
                        </div>
                      </div>
                      <div className="h-2.5 w-2.5 rounded-full bg-[#b7d6ff] shadow-[0_0_14px_rgba(132,184,255,0.55)]" />
                    </div>
                  </div>
                ) : null}

                <div className="mt-2 border-t border-[var(--tf-border)] pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="min-w-0">
                      <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                        Branch
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-[var(--tf-text-soft)]">
                        {git.currentBranch ?? "Detached HEAD"}
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <button
                        type="button"
                        onClick={promptForBranches}
                        disabled={isGitBusy}
                        className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-45"
                      >
                        Branches
                      </button>
                      <button
                        type="button"
                        onClick={promptForMerge}
                        disabled={isGitBusy || mergeableBranches.length === 0}
                        className="rounded-full border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)] disabled:cursor-default disabled:opacity-45"
                      >
                        Merge
                      </button>
                    </div>
                  </div>

                  <select
                    value={git.currentBranch ?? ""}
                    onChange={(event) => switchGitBranch(event.target.value)}
                    disabled={isGitBusy}
                    className="mt-2 w-full rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.7)] px-2.5 py-1.5 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)] disabled:cursor-default disabled:opacity-45"
                  >
                    <option value="">Detached HEAD</option>
                    {git.branches
                      .filter((branch) => !branch.remote)
                      .map((branch) => (
                        <option key={branch.name} value={branch.name}>
                          {branch.name}
                          {branch.upstream ? ` -> ${branch.upstream}` : ""}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="mt-2 border-t border-[var(--tf-border)] pt-2">
                  <div className="mb-2 text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                    Actions
                  </div>

                  {git.remotes.length > 0 ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => void pullGitRepositoryAndReloadReviews()}
                        disabled={isGitBusy}
                        className="rounded-[12px] border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-2 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)] disabled:cursor-default disabled:opacity-45"
                      >
                        Pull
                      </button>
                      <button
                        type="button"
                        onClick={promptForCommit}
                        disabled={isGitBusy || includedCommitPaths.length === 0}
                        className="rounded-[12px] border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] px-2 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[#f3bf80] transition hover:bg-[rgba(231,145,58,0.18)] disabled:cursor-default disabled:opacity-45"
                      >
                        Commit
                      </button>
                      <button
                        type="button"
                        onClick={() => void pushGitRepository()}
                        disabled={isGitBusy}
                        className="rounded-[12px] border border-[rgba(104,184,132,0.22)] bg-[rgba(104,184,132,0.08)] px-2 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[#b9e6c6] transition hover:bg-[rgba(104,184,132,0.14)] disabled:cursor-default disabled:opacity-45"
                      >
                        Push
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsCommitDetailsOpen((currentValue) => !currentValue)}
                        disabled={isGitBusy}
                        className="rounded-[12px] border border-[var(--tf-border)] bg-white/[0.03] px-2 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-45"
                      >
                        Files
                      </button>
                    </div>
                  ) : (
                    <div className="grid gap-1.5">
                      <button
                        type="button"
                        onClick={() => openSettings("git")}
                        disabled={isGitBusy}
                        className="rounded-[12px] border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-2 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)] disabled:cursor-default disabled:opacity-45"
                      >
                        Remote
                      </button>
                      <button
                        type="button"
                        onClick={promptForCommit}
                        disabled={isGitBusy || includedCommitPaths.length === 0}
                        className="rounded-[12px] border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] px-2 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[#f3bf80] transition hover:bg-[rgba(231,145,58,0.18)] disabled:cursor-default disabled:opacity-45"
                      >
                        Commit
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsCommitDetailsOpen((currentValue) => !currentValue)}
                        disabled={isGitBusy}
                        className="rounded-[12px] border border-[var(--tf-border)] bg-white/[0.03] px-2 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-45"
                      >
                        Files
                      </button>
                    </div>
                  )}

                  <div className="mt-2 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                    {includedCommitPaths.length} file{includedCommitPaths.length === 1 ? "" : "s"} selected for commit.
                  </div>
                </div>

                {isCommitDetailsOpen ? (
                  <div className="mt-2 border-t border-[var(--tf-border)] pt-2">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                        Commit files
                      </div>
                      <div className="text-[10px] text-[var(--tf-text-muted)]">
                        {includedCommitPaths.length}/{commitCandidateChanges.length}
                      </div>
                    </div>

                    <div className="max-h-52 space-y-1 overflow-auto pr-1">
                      {commitCandidateChanges.length > 0 ? (
                        commitCandidateChanges.map((change) => {
                          const included = !excludedCommitPathMap[change.path];
                          const staged = git.stagedChanges.some(
                            (candidate) => candidate.path === change.path
                          );
                          const unstaged = git.unstagedChanges.some(
                            (candidate) => candidate.path === change.path
                          );
                          const diffScope: GitDiffScope = unstaged ? "unstaged" : "staged";

                          return (
                            <label
                              key={`commit-candidate:${change.path}:${change.kind}`}
                              className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-[11px] leading-4 transition ${
                                included
                                  ? "border-[rgba(231,145,58,0.2)] bg-[rgba(231,145,58,0.08)] text-[var(--tf-text)]"
                                  : "border-[var(--tf-border)] bg-white/[0.02] text-[var(--tf-text-muted)]"
                              }`}
                            >
                              <CommitSelectionCheckbox
                                checked={included}
                                onChange={(checked) =>
                                  setExcludedCommitPathMap((currentValue) => ({
                                    ...currentValue,
                                    [change.path]: !checked,
                                  }))
                                }
                              />
                              <span className="min-w-0 flex-1 truncate">
                                {formatGitChange(change)}
                              </span>
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  openDiff(change, diffScope);
                                }}
                                className="shrink-0 rounded-full border border-white/[0.1] px-2 py-0.5 text-[9px] uppercase tracking-[0.12em] text-[var(--tf-text)] transition hover:bg-white/[0.08]"
                              >
                                Diff
                              </button>
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  void discardGitPaths([change.path]).catch(() => {});
                                }}
                                className="shrink-0 rounded-full border border-[rgba(235,96,91,0.2)] px-2 py-0.5 text-[9px] uppercase tracking-[0.12em] text-[#ffd2ce] transition hover:bg-[rgba(235,96,91,0.12)]"
                              >
                                Discard
                              </button>
                              <span className="shrink-0 text-[9px] uppercase tracking-[0.12em] text-[var(--tf-text-muted)]">
                                {staged ? (unstaged ? "staged + dirty" : "staged") : "will stage"}
                              </span>
                            </label>
                          );
                        })
                      ) : (
                        <div className="rounded-lg border border-dashed border-[var(--tf-border)] px-2 py-1.5 text-[11px] text-[var(--tf-text-soft)]">
                          No file changes to commit.
                        </div>
                      )}
                    </div>
                  </div>
                ) : null}

                <div className="mt-3 border-t border-[var(--tf-border)] pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setIsGitHistoryOpen((currentValue) => !currentValue)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                          Commit history
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-[var(--tf-text-soft)]">
                          {git.currentBranch ?? "Detached HEAD"} - {git.commits.length} commit{git.commits.length === 1 ? "" : "s"}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                        <span>{isGitHistoryOpen ? "Hide" : "Show"}</span>
                        {isGitHistoryOpen ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void refreshGitRepository()}
                      disabled={isGitBusy}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text-muted)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] hover:text-[var(--tf-text)] disabled:cursor-default disabled:opacity-45"
                      title="Refresh commit history"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isGitBusy ? "animate-spin" : ""}`} />
                    </button>
                  </div>

                  {isGitHistoryOpen ? (
                    <div className="mt-2 max-h-72 space-y-1.5 overflow-auto pr-1">
                      {git.commits.length > 0 ? (
                        git.commits.slice(0, 12).map((commit) => (
                          <div
                            key={commit.hash}
                            className="rounded-[12px] border border-[var(--tf-border)] bg-white/[0.025] px-2.5 py-2"
                            title={`Commit ${commit.hash}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[11px] font-medium text-[var(--tf-text)]">
                                {commit.subject}
                              </span>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span className="font-mono text-[10px] text-[#f3bf80]">
                                  {commit.shortHash}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void openGitSnapshot(commit)}
                                  className="rounded-full border border-[var(--tf-border)] px-2 py-0.5 text-[9px] uppercase tracking-[0.12em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                                  title="Open read-only snapshot"
                                >
                                  Open
                                </button>
                              </div>
                            </div>
                            <div className="mt-1 grid gap-0.5 text-[10px] text-[var(--tf-text-soft)]">
                              <div className="truncate">
                                {commit.authorName} - {formatGitCommitTimestamp(commit)}
                              </div>
                              <div className="truncate font-mono text-[9px] text-[var(--tf-text-muted)]">
                                {commit.hash}
                              </div>
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="rounded-lg border border-dashed border-[var(--tf-border)] px-2 py-1.5 text-[11px] text-[var(--tf-text-soft)]">
                          No commits yet.
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="space-y-2">
                <div className="rounded-lg border border-dashed border-[var(--tf-border)] px-2 py-1.5 text-[11px] text-[var(--tf-text-soft)]">
                  {!git.hasGit
                    ? "Git is not available in this environment."
                    : "No repository initialized."}
                </div>

                {!git.identityConfigured && git.hasGit ? (
                  <div className="rounded-lg border border-[rgba(235,96,91,0.18)] bg-[rgba(235,96,91,0.08)] px-2 py-1.5 text-[11px] leading-4 text-[#ffd2ce]">
                    Set `user.name` and `user.email` before creating your first commit.
                  </div>
                ) : null}

                <div className="grid gap-1.5 border-t border-[var(--tf-border)] pt-2">
                  <button
                    type="button"
                    onClick={promptForGitInit}
                    className="rounded-[12px] border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] px-2 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[#f3bf80] transition hover:bg-[rgba(231,145,58,0.18)]"
                  >
                    Init repository
                  </button>
                  <button
                    type="button"
                    onClick={() => openProjectSwitcher()}
                    className="rounded-[12px] border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-2 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)]"
                  >
                    Clone repository
                  </button>
                </div>

              </div>
            )}
          </div>
        </section>

        <section className={hasActiveProject && activeTab === "review" ? "shrink-0" : "hidden"}>
          <div className="mb-1.5 text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
            <span>Review</span>
          </div>

          <div className="space-y-2.5">
            {conflictChanges.length > 0 ? (
              <div className="rounded-[12px] border border-[rgba(235,96,91,0.22)] bg-[rgba(235,96,91,0.08)] px-2 py-1.5 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                Git conflict files are still unresolved. Finish those before treating review feedback as settled, since the final source text may still change.
              </div>
            ) : null}

            <div className={conflictChanges.length > 0 ? "mt-2" : ""}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1 text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                  <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-1.5 py-0.5">
                    {reviewThreads.length} thread{reviewThreads.length === 1 ? "" : "s"}
                  </span>
                  <span className="rounded-full border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.1)] px-1.5 py-0.5 text-[#f3bf80]">
                    {unresolvedReviewThreads.length} open
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshReviewThreadsFromSidebar()}
                  disabled={sidebarRefreshTarget === "review"}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                  title="Refresh review threads"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${sidebarRefreshTarget === "review" ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>

            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={startGeneralReviewComposer}
                className="rounded-full border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#f3bf80] transition hover:bg-[rgba(231,145,58,0.18)]"
              >
                New note
              </button>
              <button
                type="button"
                onClick={() => startSourceReviewComposer()}
                className="rounded-full border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)]"
              >
                New source note
              </button>
            </div>

            <div className="mt-2 border-t border-[var(--tf-border)] pt-2">
              <button
                type="button"
                onClick={() => setIsReviewFilterOpen((currentValue) => !currentValue)}
                className="flex w-full items-center justify-between gap-3 text-left"
              >
                <div className="min-w-0 text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                  Filter
                </div>
                <div className="flex items-center gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  <span>{REVIEW_FILTERS.find((option) => option.id === reviewFilter)?.label ?? "All"}</span>
                  {isReviewFilterOpen ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                </div>
              </button>

              {isReviewFilterOpen ? (
                <div className="mt-2 flex flex-wrap gap-1">
                  {REVIEW_FILTERS.map((filterOption) => {
                    const selected = reviewFilter === filterOption.id;

                    return (
                      <button
                        key={filterOption.id}
                        type="button"
                        onClick={() => setReviewFilter(filterOption.id)}
                        className={`rounded-full border px-2 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] transition ${
                          selected
                            ? "border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] text-[#f3bf80]"
                            : "border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                        }`}
                      >
                        {filterOption.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            {reviewComposerMode ? (
              <div className="mt-3 border-t border-[var(--tf-border)] pt-2.5">
                <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                  {editingReviewThreadId ? "Edit note" : reviewComposerMode === "source" ? "New source note" : "New note"}
                </div>
                <div className="mt-2 space-y-2">
                  <input
                    value={reviewDraftTitle}
                    onChange={(event) => setReviewDraftTitle(event.target.value)}
                    placeholder="Review note title"
                    className="w-full rounded-xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2.5 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                  />
                  {reviewComposerMode === "source" ? (
                    <>
                      <div className="grid grid-cols-[minmax(0,1fr)_88px] gap-2">
                        <select
                          value={reviewDraftPath}
                          onChange={(event) => setReviewDraftPath(event.target.value)}
                          className="min-w-0 w-full rounded-xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2.5 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                        >
                          {reviewSourceFiles.map((file) => (
                            <option key={file.path} value={file.path}>
                              {file.path}
                            </option>
                          ))}
                        </select>
                        <input
                          value={reviewDraftRange}
                          onChange={(event) => setReviewDraftRange(event.target.value)}
                          placeholder="12 or 12:5-14:8"
                          className="w-full rounded-xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2.5 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                        />
                      </div>
                      <div className="text-[10px] leading-4 text-[var(--tf-text-muted)]">
                        Editor selections fill this automatically.
                      </div>
                    </>
                  ) : null}
                  <textarea
                    value={reviewDraftBody}
                    onChange={(event) => setReviewDraftBody(event.target.value)}
                    placeholder="Describe the review point, requested change, or follow-up question."
                    rows={4}
                    className="w-full resize-y rounded-xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2.5 py-2 text-[12px] leading-5 text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => void submitReviewComposer()}
                      className="rounded-full border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#f3bf80] transition hover:bg-[rgba(231,145,58,0.18)]"
                    >
                      {editingReviewThreadId ? "Save" : "Create"}
                    </button>
                    <button
                      type="button"
                      onClick={cancelReviewComposer}
                      className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="mt-3 space-y-2">
              {reviewThreads.length > 0 ? (
                visibleReviewThreads.map((thread) => (
                  <div
                    key={thread.id}
                    ref={(node) => {
                      reviewThreadRefs.current[thread.id] = node;
                    }}
                    className={`rounded-[10px] border px-2.5 py-2 transition ${
                      highlightedReviewThreadId === thread.id
                        ? "border-[rgba(231,145,58,0.28)] bg-[rgba(231,145,58,0.08)]"
                        : thread.status === "resolved"
                          ? "border-[rgba(183,189,200,0.12)] bg-[rgba(183,189,200,0.04)]"
                        : "border-[var(--tf-border)] bg-[rgba(255,255,255,0.02)]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-medium text-[var(--tf-text)]">
                          {thread.title}
                        </div>
                        <div className="mt-0.5 flex flex-wrap gap-1 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                          <span
                            className={`rounded-full border px-1.5 py-0.5 ${
                              thread.status === "resolved"
                                ? "border-[rgba(104,184,132,0.22)] bg-[rgba(104,184,132,0.08)] text-[#b9e6c6]"
                                : thread.status === "working"
                                  ? "border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] text-[#b7d6ff]"
                                  : "border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.1)] text-[#f3bf80]"
                            }`}
                          >
                            {getReviewStatusLabel(thread.status)}
                          </span>
                          <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-1.5 py-0.5">
                            {thread.path
                              ? `${thread.path}${formatReviewRangeValue(thread.range, thread.line) ? `:${formatReviewRangeValue(thread.range, thread.line)}` : ""}`
                              : "General note"}
                          </span>
                          <span>{formatReviewTimestamp(thread.updatedAt)}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEditingReviewThread(thread)}
                          title="Edit note"
                          className="rounded-full border border-[var(--tf-border)] p-1 text-[var(--tf-text-muted)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] hover:text-[var(--tf-text)]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void requestConfirmation({
                              confirmLabel: "Delete",
                              danger: true,
                              title: `Delete "${thread.title}"?`,
                            }).then((confirmed) => {
                              if (!confirmed) {
                                return;
                              }

                              void deleteReviewThread(thread.id);
                            });
                          }}
                          title="Delete note"
                          className="rounded-full border border-[rgba(235,96,91,0.18)] p-1 text-[#f1a29d] transition hover:bg-[rgba(235,96,91,0.12)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        {highlightedReviewThreadId === thread.id ? (
                          <button
                            type="button"
                            onClick={clearHighlightedReviewThread}
                            title="Clear focus"
                            className="rounded-full border border-[var(--tf-border)] p-1 text-[var(--tf-text-muted)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] hover:text-[var(--tf-text)]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <div className="mt-2 text-[11px] leading-5 text-[var(--tf-text-soft)]">
                      {thread.body}
                    </div>

                    {thread.comments.length > 0 ? (
                      <div className="mt-2 space-y-1.5 border-t border-white/[0.05] pt-2">
                        {thread.comments.map((comment) => (
                          <div
                            key={comment.id}
                            onDoubleClick={() =>
                              startEditingReply(thread.id, comment.id, comment.body)
                            }
                            className="rounded-lg border border-white/[0.05] bg-white/[0.025] px-2 py-1.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                              <span>{comment.author}</span>
                              <span>{formatReviewTimestamp(comment.createdAt)}</span>
                            </div>
                            {editingReplyState?.threadId === thread.id &&
                            editingReplyState.commentId === comment.id ? (
                              <div className="mt-1.5 space-y-2">
                                <textarea
                                  value={editingReplyState.body}
                                  onChange={(event) =>
                                    setEditingReplyState((currentValue) =>
                                      currentValue
                                        ? { ...currentValue, body: event.target.value }
                                        : currentValue
                                    )
                                  }
                                  rows={3}
                                  className="w-full resize-y rounded-xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2.5 py-2 text-[11px] leading-5 text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                                />
                                <div className="flex flex-wrap gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => void submitEditedReply()}
                                    className="rounded-full border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)]"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingReplyState(null)}
                                    className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="mt-1 text-[10px] leading-4.5 text-[var(--tf-text-soft)]">
                                {comment.body}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {replyDraftThreadId === thread.id ? (
                      <div className="mt-2 space-y-2 border-t border-white/[0.05] pt-2">
                        <textarea
                          value={replyDraftBody}
                          onChange={(event) => setReplyDraftBody(event.target.value)}
                          placeholder="Write a reply for this note."
                          rows={3}
                          className="w-full resize-y rounded-xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2.5 py-2 text-[12px] leading-5 text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                        />
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => void submitReviewReply(thread.id)}
                            className="rounded-full border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)]"
                          >
                            Reply
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReplyDraftThreadId(null);
                              setReplyDraftBody("");
                            }}
                            className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : null}

                    <div className="mt-2 flex flex-wrap gap-1">
                      {thread.path ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (!thread.path) {
                              return;
                            }

                            void openFileAtPosition(thread.path, {
                              line: thread.line ?? 1,
                            });
                          }}
                          className="rounded-full border border-[rgba(132,184,255,0.18)] px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.12)]"
                        >
                          Open source
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          setReplyDraftThreadId(thread.id);
                          setReplyDraftBody("");
                        }}
                        className="rounded-full border border-[var(--tf-border)] px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:bg-white/[0.08]"
                      >
                        Reply
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void updateReviewThreadStatus(
                            thread.id,
                            getNextReviewStatus(thread.status)
                          )
                        }
                        className={`rounded-full border px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] transition ${getReviewStatusActionClassName(thread.status)}`}
                      >
                        {getReviewStatusActionLabel(thread.status)}
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <div className="rounded-lg border border-dashed border-[var(--tf-border)] px-2 py-1.5 text-[11px] leading-4 text-[var(--tf-text-soft)]">
                  No review threads yet.
                </div>
              )}
            </div>
          </div>
        </section>
        </div>
      </div>
      <GitDiffOverlay
        diff={gitDiff.diff}
        error={gitDiff.error}
        isLoading={gitDiff.isLoading}
        onClose={closeGitDiff}
        onRefresh={() => void refreshGitDiff()}
      />
      {gitSnapshotState.commit ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 px-3 py-4 backdrop-blur-sm">
          <div className="flex h-[min(860px,calc(100vh-1.25rem))] w-[min(1500px,calc(100vw-1.25rem))] flex-col overflow-hidden rounded-[18px] border border-[var(--tf-border-strong)] bg-[var(--tf-panel)] shadow-[0_30px_90px_rgba(0,0,0,0.45)]">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--tf-border)] px-4 py-3.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
                    Snapshot mode
                  </span>
                  <span className="rounded-full border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] px-2 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#f3bf80]">
                    Read only
                  </span>
                  <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5 font-mono text-[9px] text-[var(--tf-text-muted)]">
                    {gitSnapshotState.commit.shortHash}
                  </span>
                </div>
                <h2 className="mt-1 truncate text-[15px] font-semibold text-[var(--tf-text)]">
                  {gitSnapshotState.commit.subject}
                </h2>
                <p className="mt-1 text-[11px] leading-4.5 text-[var(--tf-text-soft)]">
                  Browsing this commit will not edit or switch the live workspace.
                </p>
              </div>
              <button
                type="button"
                onClick={closeGitSnapshot}
                className="rounded-full border border-[var(--tf-border)] p-1 text-[var(--tf-text-muted)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] hover:text-[var(--tf-text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid min-h-0 flex-1 gap-0 border-b border-[var(--tf-border)] md:grid-cols-[280px_minmax(0,1fr)]">
              <aside className="flex min-h-0 flex-col overflow-hidden border-b border-[var(--tf-border)] md:border-b-0 md:border-r">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--tf-border)] px-3 py-2">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                    Files
                  </div>
                  <div className="text-[10px] text-[var(--tf-text-soft)]">
                    {snapshotFiles.length} file{snapshotFiles.length === 1 ? "" : "s"}
                  </div>
                </div>
                <div className="min-h-0 flex-1 overflow-auto px-2 py-2">
                  {snapshotFiles.length > 0 ? (
                    <SnapshotTreeRow
                      activePath={gitSnapshotState.path}
                      node={snapshotTree}
                      onSelectFile={(filePath) =>
                        gitSnapshotState.commit
                          ? void openGitSnapshot(gitSnapshotState.commit, filePath)
                          : undefined
                      }
                    />
                  ) : gitSnapshotState.isLoading ? (
                    <div className="rounded-lg border border-dashed border-[var(--tf-border)] px-2.5 py-2 text-[11px] text-[var(--tf-text-soft)]">
                      Loading snapshot...
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-[var(--tf-border)] px-2.5 py-2 text-[11px] text-[var(--tf-text-soft)]">
                      No files found in this commit.
                    </div>
                  )}
                </div>
              </aside>

              <section className="flex min-h-0 flex-col">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--tf-border)] px-3 py-2">
                  <div className="min-w-0 truncate font-mono text-[11px] text-[var(--tf-text)]">
                    {gitComparisonState.comparison ||
                    gitComparisonState.error ||
                    gitComparisonState.isLoading
                      ? "History comparison"
                      : gitSnapshotState.path || "No file selected"}
                  </div>
                  <div className="shrink-0 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                    {gitComparisonState.comparison ||
                    gitComparisonState.error ||
                    gitComparisonState.isLoading
                      ? "Compare"
                      : "Source preview"}
                  </div>
                </div>
                <div className="flex min-h-0 flex-1 overflow-auto bg-[rgba(8,11,16,0.92)]">
                  {gitComparisonState.comparison ||
                  gitComparisonState.error ||
                  gitComparisonState.isLoading ? (
                    <GitComparisonPanel
                      comparison={gitComparisonState.comparison}
                      error={gitComparisonState.error}
                      isLoading={gitComparisonState.isLoading}
                    />
                  ) : gitSnapshotState.error ? (
                    <div className="m-3 rounded-[12px] border border-[rgba(235,96,91,0.2)] bg-[rgba(235,96,91,0.08)] px-3 py-2 text-[11px] text-[#ffd2ce]">
                      {gitSnapshotState.error}
                    </div>
                  ) : gitSnapshotState.isLoading ? (
                    <div className="px-4 py-3 text-[12px] text-[var(--tf-text-soft)]">
                      Loading source...
                    </div>
                  ) : gitSnapshotState.path ? (
                    <pre className="min-h-full whitespace-pre-wrap break-words px-4 py-3 font-mono text-[12px] leading-5 text-[var(--tf-text)]">
                      {gitSnapshotState.content || " "}
                    </pre>
                  ) : (
                    <div className="px-4 py-3 text-[12px] text-[var(--tf-text-soft)]">
                      Select a file from the snapshot.
                    </div>
                  )}
                </div>
              </section>
            </div>

            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <div className="min-w-0 truncate font-mono text-[10px] text-[var(--tf-text-muted)]">
                {gitSnapshotState.reference}
              </div>
              <div className="flex shrink-0 flex-wrap justify-end gap-2">
                <select
                  value={selectedSnapshotComparisonTarget}
                  onChange={(event) =>
                    setSelectedSnapshotComparisonTarget(event.target.value)
                  }
                  className="min-w-44 rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.82)] px-3 py-1.5 text-[11px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                  title="Compare target"
                >
                  <option value="current">Current workspace</option>
                  {git.commits
                    .filter((commit) => commit.hash !== gitSnapshotState.reference)
                    .map((commit) => (
                      <option key={`snapshot-target:${commit.hash}`} value={commit.hash}>
                        {commit.shortHash} - {commit.subject}
                      </option>
                    ))}
                </select>
                {gitComparisonState.comparison ||
                gitComparisonState.error ||
                gitComparisonState.isLoading ? (
                  <button
                    type="button"
                    onClick={closeGitComparison}
                    className="rounded-[12px] border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                  >
                    Source
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() =>
                    void openGitComparison({
                      baseReference: gitSnapshotState.reference,
                      targetReference:
                        selectedSnapshotComparisonTarget === "current"
                          ? null
                          : selectedSnapshotComparisonTarget,
                    })
                  }
                  className="rounded-[12px] border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-3 py-1.5 text-[11px] font-medium text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)]"
                >
                  Compare all files
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void openGitComparison({
                      baseReference: gitSnapshotState.reference,
                      path: gitSnapshotState.path,
                      targetReference:
                        selectedSnapshotComparisonTarget === "current"
                          ? null
                          : selectedSnapshotComparisonTarget,
                    })
                  }
                  disabled={!gitSnapshotState.path}
                  className="rounded-[12px] border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.1)] px-3 py-1.5 text-[11px] font-medium text-[#f3bf80] transition hover:bg-[rgba(231,145,58,0.16)] disabled:cursor-default disabled:opacity-45"
                >
                  Compare file
                </button>
                <button
                  type="button"
                  onClick={() => void restoreSelectedSnapshotFile()}
                  disabled={!gitSnapshotState.path}
                  className="rounded-[12px] border border-[rgba(235,96,91,0.22)] bg-[rgba(235,96,91,0.08)] px-3 py-1.5 text-[11px] font-medium text-[#ffd2ce] transition hover:bg-[rgba(235,96,91,0.14)] disabled:cursor-default disabled:opacity-45"
                >
                  Restore file
                </button>
                <button
                  type="button"
                  onClick={() => void restoreSnapshotProject()}
                  className="rounded-[12px] border border-[rgba(235,96,91,0.28)] bg-[rgba(235,96,91,0.12)] px-3 py-1.5 text-[11px] font-semibold text-[#ffd2ce] transition hover:bg-[rgba(235,96,91,0.18)]"
                >
                  Restore project
                </button>
                <button
                  type="button"
                  onClick={closeGitSnapshot}
                  className="rounded-[12px] border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
      {isGitInitDialogOpen ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 px-3 py-4 backdrop-blur-sm">
          <div className="w-full max-w-lg overflow-hidden rounded-[18px] border border-[var(--tf-border-strong)] bg-[var(--tf-panel)] shadow-[0_30px_90px_rgba(0,0,0,0.45)]">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--tf-border)] px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
                  Git setup
                </div>
                <h2 className="mt-1 text-[15px] font-semibold text-[var(--tf-text)]">
                  Initialize repository
                </h2>
                <p className="mt-1 text-[11px] leading-4.5 text-[var(--tf-text-soft)]">
                  Create the repository first, then optionally store a Git identity locally for this repo or globally for future projects.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsGitInitDialogOpen(false)}
                className="rounded-full border border-[var(--tf-border)] p-1 text-[var(--tf-text-muted)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] hover:text-[var(--tf-text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 px-4 py-3.5">
              <label className="flex items-center gap-2 rounded-[12px] border border-[var(--tf-border)] bg-[var(--tf-surface)] px-3 py-2 text-[12px] text-[var(--tf-text)]">
                <input
                  type="checkbox"
                  checked={gitInitIncludeIgnore}
                  onChange={(event) => setGitInitIncludeIgnore(event.target.checked)}
                  className="h-4 w-4 accent-[var(--tf-accent)]"
                />
                Add a LaTeX-focused <code>.gitignore</code>
              </label>

              <div className="rounded-[14px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-3">
                <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                  Optional identity
                </div>
                <div className="mt-2 grid gap-2">
                  <input
                    value={gitInitUserName}
                    onChange={(event) => setGitInitUserName(event.target.value)}
                    placeholder="Git user.name"
                    className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)] placeholder:text-[var(--tf-text-muted)]"
                  />
                  <input
                    value={gitInitUserEmail}
                    onChange={(event) => setGitInitUserEmail(event.target.value)}
                    placeholder="Git user.email"
                    className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)] placeholder:text-[var(--tf-text-muted)]"
                  />
                  <select
                    value={gitInitIdentityScope}
                    onChange={(event) =>
                      setGitInitIdentityScope(event.target.value as "global" | "local")
                    }
                    className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                  >
                    <option value="local">Save for this repository</option>
                    <option value="global">Save globally</option>
                  </select>
                </div>
              </div>

              {gitInitError ? (
                <div className="rounded-[12px] border border-[rgba(235,96,91,0.2)] bg-[rgba(235,96,91,0.08)] px-3 py-2 text-[11px] text-[#ffd2ce]">
                  {gitInitError}
                </div>
              ) : null}
            </div>

            <div className="flex justify-end gap-2 border-t border-[var(--tf-border)] px-4 py-3">
              <button
                type="button"
                onClick={() => setIsGitInitDialogOpen(false)}
                className="rounded-[12px] border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void submitGitInitDialog()}
                disabled={isSubmittingGitInit}
                className="rounded-[12px] border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] px-3 py-1.5 text-[11px] font-semibold text-[#f3bf80] transition hover:bg-[rgba(231,145,58,0.18)] disabled:cursor-default disabled:opacity-45"
              >
                {isSubmittingGitInit ? "Initializing..." : "Initialize Git"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {isBranchDialogOpen ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 px-3 py-4 backdrop-blur-sm">
          <div className="w-full max-w-3xl overflow-hidden rounded-[18px] border border-[var(--tf-border-strong)] bg-[var(--tf-panel)] shadow-[0_30px_90px_rgba(0,0,0,0.45)]">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--tf-border)] px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
                  Branches
                </div>
                <h2 className="mt-1 text-[15px] font-semibold text-[var(--tf-text)]">
                  Switch or create branches
                </h2>
                <p className="mt-1 text-[11px] leading-4.5 text-[var(--tf-text-soft)]">
                  Check out local branches, create a tracking branch from a remote, or start a new local branch from an existing ref.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsBranchDialogOpen(false)}
                className="rounded-full border border-[var(--tf-border)] p-1 text-[var(--tf-text-muted)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] hover:text-[var(--tf-text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-3 px-4 py-3.5 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="space-y-3">
                <div className="rounded-[14px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-3">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                    Local branches
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <select
                      value={selectedCheckoutReference}
                      onChange={(event) => {
                        setSelectedCheckoutReference(event.target.value);
                        setBranchHistoryReference(event.target.value);
                      }}
                      className="min-w-0 flex-1 rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                    >
                      {localBranches.map((branch) => (
                        <option key={branch.name} value={branch.name}>
                          {branch.name}
                          {branch.current ? "  [current]" : ""}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void confirmBranchCheckout()}
                      disabled={
                        !selectedCheckoutReference ||
                        selectedCheckoutReference === git.currentBranch ||
                        isGitBusy
                      }
                      className="rounded-[12px] border border-[var(--tf-border)] bg-white/[0.03] px-3 py-2 text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-45"
                    >
                      Checkout
                    </button>
                  </div>
                </div>

                <div className="rounded-[14px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-3">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                    Track remote branch
                  </div>
                  <div className="mt-2 grid gap-2">
                    <select
                      value={selectedRemoteBranchReference}
                      onChange={(event) => {
                        const nextValue = event.target.value;
                        setSelectedRemoteBranchReference(nextValue);
                        setTrackingLocalBranchName(deriveLocalBranchNameFromRemote(nextValue));
                        setBranchHistoryReference(nextValue);
                      }}
                      className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                    >
                      {remoteBranches.map((branch) => (
                        <option key={branch.name} value={branch.name}>
                          {branch.name.replace(/^remotes\//, "")}
                        </option>
                      ))}
                    </select>
                    <input
                      value={trackingLocalBranchName}
                      onChange={(event) => setTrackingLocalBranchName(event.target.value)}
                      placeholder="New local branch name"
                      className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)] placeholder:text-[var(--tf-text-muted)]"
                    />
                    <button
                      type="button"
                      onClick={() => void confirmTrackRemoteBranch()}
                      disabled={!selectedRemoteBranchReference || isGitBusy}
                      className="rounded-[12px] border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.12)] px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.18)] disabled:cursor-default disabled:opacity-45"
                    >
                      Create and track
                    </button>
                  </div>
                </div>

                <div className="rounded-[14px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-3">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                    New local branch
                  </div>
                  <div className="mt-2 grid gap-2">
                    <input
                      value={newBranchName}
                      onChange={(event) => setNewBranchName(event.target.value)}
                      placeholder="feature/new-section"
                      className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)] placeholder:text-[var(--tf-text-muted)]"
                    />
                    <select
                      value={selectedBranchStartPoint}
                      onChange={(event) => {
                        setSelectedBranchStartPoint(event.target.value);
                        setBranchHistoryReference(event.target.value);
                      }}
                      className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                    >
                      {[...localBranches, ...remoteBranches].map((branch) => (
                        <option key={branch.name} value={branch.name}>
                          {branch.remote ? `${branch.name.replace(/^remotes\//, "")}  [remote]` : branch.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void confirmCreateBranch()}
                      disabled={!newBranchName.trim() || isGitBusy}
                      className="rounded-[12px] border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#f3bf80] transition hover:bg-[rgba(231,145,58,0.18)] disabled:cursor-default disabled:opacity-45"
                    >
                      Create branch
                    </button>
                  </div>
                </div>
              </div>

              <div className="rounded-[14px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                    Recent commits
                  </div>
                  <button
                    type="button"
                    onClick={() => void refreshBranchDialog()}
                    disabled={branchHistoryState.isLoading || isGitBusy}
                    className="inline-flex items-center gap-1 rounded-[12px] border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-45"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${branchHistoryState.isLoading ? "animate-spin" : ""}`} />
                    Refresh
                  </button>
                </div>

                <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5">
                    {branchHistoryReference || "No branch selected"}
                  </span>
                  {selectedBranchHistoryBranch ? (
                    <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5">
                      {selectedBranchHistoryBranch.remote ? "Remote branch" : "Local branch"}
                    </span>
                  ) : null}
                  {selectedBranchHistoryBranch?.upstream ? (
                    <span className="rounded-full border border-[rgba(132,184,255,0.18)] bg-[rgba(132,184,255,0.08)] px-2 py-0.5 text-[#b7d6ff]">
                      Upstream {selectedBranchHistoryBranch.upstream}
                    </span>
                  ) : null}
                </div>

                {branchHistoryState.error ? (
                  <div className="mt-2 rounded-[12px] border border-[rgba(235,96,91,0.2)] bg-[rgba(235,96,91,0.08)] px-2.5 py-2 text-[11px] leading-4.5 text-[#ffd2ce]">
                    {branchHistoryState.error}
                  </div>
                ) : null}

                <div className="mt-2 max-h-[26rem] space-y-1.5 overflow-auto pr-1">
                  {branchHistoryState.isLoading ? (
                    <div className="rounded-lg border border-dashed border-[var(--tf-border)] px-2.5 py-2 text-[11px] text-[var(--tf-text-soft)]">
                      Loading branch history...
                    </div>
                  ) : branchHistoryState.commits.length > 0 ? (
                    branchHistoryState.commits.map((commit) => (
                      <div
                        key={`${branchHistoryReference}:${commit.hash}`}
                        className="rounded-[12px] border border-[var(--tf-border)] bg-white/[0.025] px-2.5 py-2"
                        title={commit.hash}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 truncate text-[11px] font-medium text-[var(--tf-text)]">
                            {commit.subject}
                          </div>
                          <div className="shrink-0 font-mono text-[10px] text-[#f3bf80]">
                            {commit.shortHash}
                          </div>
                        </div>
                        <div className="mt-1 text-[10px] text-[var(--tf-text-soft)]">
                          {commit.authorName} - {commit.relativeDate}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="rounded-lg border border-dashed border-[var(--tf-border)] px-2.5 py-2 text-[11px] text-[var(--tf-text-soft)]">
                      No commit history found for this branch.
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-[var(--tf-border)] px-4 py-3">
              <button
                type="button"
                onClick={() => setIsBranchDialogOpen(false)}
                className="rounded-[12px] border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {isMergeDialogOpen ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 px-3 py-4 backdrop-blur-sm">
          <div className="w-full max-w-lg overflow-hidden rounded-[18px] border border-[var(--tf-border-strong)] bg-[var(--tf-panel)] shadow-[0_30px_90px_rgba(0,0,0,0.45)]">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--tf-border)] px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
                  Merge branch
                </div>
                <h2 className="mt-1 text-[15px] font-semibold text-[var(--tf-text)]">
                  Merge into {git.currentBranch ?? "current branch"}
                </h2>
                <p className="mt-1 text-[11px] leading-4.5 text-[var(--tf-text-soft)]">
                  Pick a branch, refresh the branch list if needed, and review its latest commits before merging.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsMergeDialogOpen(false)}
                className="rounded-full border border-[var(--tf-border)] p-1 text-[var(--tf-text-muted)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] hover:text-[var(--tf-text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 px-4 py-3.5">
              <div className="flex items-center gap-2">
                <select
                  value={selectedMergeReference}
                  onChange={(event) => setSelectedMergeReference(event.target.value)}
                  className="min-w-0 flex-1 rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                >
                  {mergeableBranches.map((branch) => (
                    <option key={branch.name} value={branch.name}>
                      {branch.name}
                      {branch.remote ? "  [remote]" : ""}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void refreshMergeDialog()}
                  disabled={mergeHistoryState.isLoading || isGitBusy}
                  className="inline-flex items-center gap-1 rounded-[12px] border border-[var(--tf-border)] bg-white/[0.03] px-3 py-2 text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-45"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${mergeHistoryState.isLoading ? "animate-spin" : ""}`} />
                  Refresh
                </button>
              </div>

              {selectedMergeBranch ? (
                <div className="rounded-[12px] border border-[var(--tf-border)] bg-white/[0.02] px-3 py-2">
                  <div className="flex flex-wrap gap-1.5 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                    <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5">
                      {selectedMergeBranch.remote ? "Remote branch" : "Local branch"}
                    </span>
                    {selectedMergeBranch.upstream ? (
                      <span className="rounded-full border border-[rgba(132,184,255,0.18)] bg-[rgba(132,184,255,0.08)] px-2 py-0.5 text-[#b7d6ff]">
                        Upstream {selectedMergeBranch.upstream}
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <div className="rounded-[14px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                    Recent commits
                  </div>
                  <div className="text-[10px] text-[var(--tf-text-muted)]">
                    {selectedMergeReference || "No branch selected"}
                  </div>
                </div>

                {mergeHistoryState.error ? (
                  <div className="mt-2 rounded-[12px] border border-[rgba(235,96,91,0.2)] bg-[rgba(235,96,91,0.08)] px-2.5 py-2 text-[11px] leading-4.5 text-[#ffd2ce]">
                    {mergeHistoryState.error}
                  </div>
                ) : null}

                <div className="mt-2 max-h-60 space-y-1.5 overflow-auto pr-1">
                  {mergeHistoryState.isLoading ? (
                    <div className="rounded-lg border border-dashed border-[var(--tf-border)] px-2.5 py-2 text-[11px] text-[var(--tf-text-soft)]">
                      Loading branch history...
                    </div>
                  ) : mergeHistoryState.commits.length > 0 ? (
                    mergeHistoryState.commits.map((commit) => (
                      <div
                        key={`${selectedMergeReference}:${commit.hash}`}
                        className="rounded-[12px] border border-[var(--tf-border)] bg-white/[0.025] px-2.5 py-2"
                        title={commit.hash}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 truncate text-[11px] font-medium text-[var(--tf-text)]">
                            {commit.subject}
                          </div>
                          <div className="shrink-0 font-mono text-[10px] text-[#f3bf80]">
                            {commit.shortHash}
                          </div>
                        </div>
                        <div className="mt-1 text-[10px] text-[var(--tf-text-soft)]">
                          {commit.authorName} - {commit.relativeDate}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="rounded-lg border border-dashed border-[var(--tf-border)] px-2.5 py-2 text-[11px] text-[var(--tf-text-soft)]">
                      No commit history found for this branch.
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-[var(--tf-border)] px-4 py-3">
              <button
                type="button"
                onClick={() => setIsMergeDialogOpen(false)}
                className="rounded-[12px] border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmMergeFromDialog()}
                disabled={!selectedMergeReference || isGitBusy}
                className="rounded-[12px] border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.12)] px-3 py-1.5 text-[11px] font-semibold text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.18)] disabled:cursor-default disabled:opacity-45"
              >
                Merge branch
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {citationContextMenu ? (
        <div
          className="fixed z-40 min-w-44 rounded-[14px] border border-[var(--tf-border)] bg-[rgba(17,21,28,0.98)] p-1.5 shadow-[0_20px_45px_rgba(0,0,0,0.35)] backdrop-blur"
          style={{
            left: Math.min(citationContextMenu.x, window.innerWidth - 196),
            top: Math.min(citationContextMenu.y, window.innerHeight - 132),
          }}
        >
          <button
            type="button"
            onClick={() => {
              void copyCitationReference(citationContextMenu.entry);
              setCitationContextMenu(null);
            }}
            className="flex w-full items-center justify-between rounded-[10px] px-2.5 py-2 text-left text-[11px] text-[var(--tf-text)] transition hover:bg-white/[0.05]"
          >
            <span>Copy reference</span>
          </button>
          {citationContextMenu.entry.attachments.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                void revealCitationAttachment(citationContextMenu.entry);
                setCitationContextMenu(null);
              }}
              className="flex w-full items-center justify-between rounded-[10px] px-2.5 py-2 text-left text-[11px] text-[var(--tf-text)] transition hover:bg-white/[0.05]"
            >
              <span>Open attachment</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </aside>
  );
}

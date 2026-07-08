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
  BookOpen,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderPlus,
  Pencil,
  Plus,
  Search,
  TriangleAlert,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import {
  describeGitIdentityPersistence,
  EXPANDED_DIRECTORIES_STORAGE_KEY,
  PERSISTENCE_RULES,
  SIDEBAR_TAB_STORAGE_KEY,
} from "@/features/workspace/workspace-persistence";
import type {
  ReviewThreadRange,
  ReviewThread,
} from "@/features/workspace/workspace-core";
import {
  importZoteroItemToLocalBibliography,
} from "@/features/workspace/workspace-zotero-import";
import { useWorkspace } from "@/features/workspace/WorkspaceProvider";
import type {
  BibliographyAttachment,
  BibliographyEntry,
  BibliographyIssue,
  CompileDiagnostic,
  GitDiffScope,
  GitFileChange,
  GitFileDiff,
  WorkspaceDirectory,
  WorkspaceFile,
  WorkspaceProject,
  ZoteroRemoteItem,
} from "@/lib/workspace/types";

const GIT_ADVANCED_MODE_STORAGE_KEY = "texforge.git-display-mode";

type SidebarTab = "files" | "citations" | "git" | "review";
type ReviewComposerMode = "general" | "source";

const SIDEBAR_TABS: Array<{ id: SidebarTab; label: string }> = [
  { id: "files", label: "Files" },
  { id: "citations", label: "Citations" },
  { id: "git", label: "Git" },
  { id: "review", label: "Review" },
];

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

function formatProjectLastOpened(value: string | null) {
  if (!value) {
    return "Not opened yet";
  }

  return new Intl.DateTimeFormat(undefined, {
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
  }).format(new Date(value));
}

function formatReviewTimestamp(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
  }).format(new Date(value));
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

function getReviewStatusActionClassName(status: ReviewThread["status"]) {
  if (status === "open") {
    return "border-[rgba(132,184,255,0.18)] text-[#b7d6ff] hover:bg-[rgba(132,184,255,0.12)]";
  }

  if (status === "working") {
    return "border-[rgba(104,184,132,0.18)] text-[#b9e6c6] hover:bg-[rgba(104,184,132,0.12)]";
  }

  return "border-[rgba(231,145,58,0.18)] text-[#f3bf80] hover:bg-[rgba(231,145,58,0.12)]";
}

function createProjectStatusLabel(project: WorkspaceProject | null) {
  if (!project) {
    return "No project selected";
  }

  if (project.entryFileState === "ready") {
    return "Entry file ready";
  }

  if (project.entryFileState === "invalid") {
    return "Project config needs attention";
  }

  return "Entry file missing";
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

function readStoredGitDisplayModes() {
  if (typeof window === "undefined") {
    return {} as Record<string, boolean>;
  }

  try {
    const rawValue = window.localStorage.getItem(GIT_ADVANCED_MODE_STORAGE_KEY);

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
        value === true,
      ])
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

function describeGitSyncState(git: {
  ahead: number;
  behind: number;
  currentBranch: string | null;
  remotes: string[];
}) {
  if (git.remotes.length === 0) {
    return {
      detail: "Connect a remote when you want to share changes with collaborators.",
      label: "Local-only history",
      tone: "neutral" as const,
    };
  }

  if (git.ahead > 0 && git.behind > 0) {
    return {
      detail: "Get updates before sharing so you can reconcile incoming work first.",
      label: "You and the remote both changed",
      tone: "warning" as const,
    };
  }

  if (git.behind > 0) {
    return {
      detail: "Incoming changes are available on the remote branch.",
      label: `Update available on ${git.currentBranch ?? "current branch"}`,
      tone: "info" as const,
    };
  }

  if (git.ahead > 0) {
    return {
      detail: "Your local snapshots are ready to share with collaborators.",
      label: "Local changes ready to publish",
      tone: "success" as const,
    };
  }

  return {
    detail: "Your local branch matches the configured remote state.",
    label: "Project is in sync",
    tone: "neutral" as const,
  };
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
      cta: "Save a snapshot or discard local edits before pulling.",
      tone: "warning" as const,
      title: "Local edits are blocking remote updates",
    };
  }

  if (
    notice.code === "GIT_COMMAND_FAILED" &&
    notice.action === "pull" &&
    notice.message.toLowerCase().includes("fast-forward")
  ) {
    return {
      cta: "Fetch first if needed, then either share your local commits or switch to a manual Git merge outside the guided flow.",
      tone: "warning" as const,
      title: "The branch has diverged from the remote",
    };
  }

  if (notice.code === "GIT_CONFLICT_PENDING") {
    return {
      cta: "Open each conflicted file, keep the final text, then stage it to mark the conflict resolved.",
      tone: "danger" as const,
      title: "This repository has unresolved conflict files",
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

function formatZoteroItemSummary(item: ZoteroRemoteItem) {
  const author = item.authors[0] ?? "Unknown author";
  const year = item.year ?? "n.d.";
  const publication = item.publication ? `, ${item.publication}` : "";

  return `${author}, ${year}${publication}`;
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
    line.startsWith("diff --git") ||
    line.startsWith("index ") ||
    line.startsWith("---") ||
    line.startsWith("+++")
  ) {
    return "border-[rgba(231,145,58,0.18)] bg-[rgba(231,145,58,0.08)] text-[#f3bf80]";
  }

  return "border-transparent text-[var(--tf-text-soft)]";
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
              className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1 text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-50"
            >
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
            <div className="rounded-2xl border border-[rgba(235,96,91,0.22)] bg-[rgba(235,96,91,0.08)] px-4 py-3 text-sm text-[#f1a29d]">
              {error}
            </div>
          ) : diff?.isBinary ? (
            <div className="rounded-2xl border border-[var(--tf-border)] bg-[var(--tf-surface)] px-4 py-3 text-sm text-[var(--tf-text-soft)]">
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
            <div className="rounded-2xl border border-dashed border-[var(--tf-border)] bg-[var(--tf-surface)] px-4 py-3 text-sm text-[var(--tf-text-soft)]">
              No textual diff is available for this change.
            </div>
          )}
        </div>
      </section>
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
            isExpanded ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-[var(--tf-text-muted)]" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--tf-text-muted)]" />
            )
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

export default function Sidebar() {
  const {
    activeFile,
    bibliography,
    diagnostics,
    directories,
    files,
    git,
    gitDiff,
    gitWorkflowNotice,
    mountedProjectsRoot,
    project,
    reviewThreads,
    sourceFiles,
    workspacePath,
    workspaces,
    zotero,
    ui: { gitPendingAction, highlightedReviewThreadId },
    actions: {
      addReviewThreadReply,
      browseZoteroCollections,
      checkoutGitReference,
      cloneWorkspaceProjectFromRemote,
      clearHighlightedReviewThread,
      closeGitDiff,
      clearGitWorkflowNotice,
      commitGitChanges,
      configureGitIdentity,
      connectGitRemote,
      createDirectory,
      createFile,
      deleteReviewThread,
      discoverZoteroLibraries,
      importWorkspaceEntries,
      initializeGitRepository,
      insertCitationKey,
      openProjectSwitcher,
      discardGitPaths,
      deleteEntry,
      fetchGitRepository,
      openFile,
      openFileAtPosition,
      pullGitRepository,
      pushGitRepository,
      requestChoice,
      requestConfirmation,
      requestTextInput,
      refreshBibliographyIndex,
      refreshGitRepository,
      refreshGitDiff,
      refreshReviewThreads,
      refreshZoteroItems,
      renameEntry,
      showGitDiff,
      stageGitPaths,
      switchWorkspace,
      unstageGitPaths,
      updateReviewReply,
      updateReviewThread,
      updateReviewThreadStatus,
      createReviewThread,
      updateProjectZoteroSettings,
    },
  } = useWorkspace();
  const [expandedDirectoryMap, setExpandedDirectoryMap] = useState<
    Record<string, string[]>
  >({});
  const [activeTabMap, setActiveTabMap] = useState<Record<string, SidebarTab>>({});
  const [gitAdvancedModeMap, setGitAdvancedModeMap] = useState<Record<string, boolean>>({});
  const [storedSidebarPreferencesLoaded, setStoredSidebarPreferencesLoaded] =
    useState(false);
  const [citationPreviewLimit, setCitationPreviewLimit] = useState("6");
  const [citationQuery, setCitationQuery] = useState("");
  const [reviewComposerMode, setReviewComposerMode] = useState<ReviewComposerMode | null>(null);
  const [reviewDraftTitle, setReviewDraftTitle] = useState("");
  const [reviewDraftBody, setReviewDraftBody] = useState("");
  const [reviewDraftPath, setReviewDraftPath] = useState("");
  const [reviewDraftRange, setReviewDraftRange] = useState("1");
  const [editingReviewThreadId, setEditingReviewThreadId] = useState<string | null>(null);
  const [replyDraftThreadId, setReplyDraftThreadId] = useState<string | null>(null);
  const [replyDraftBody, setReplyDraftBody] = useState("");
  const [editingReplyState, setEditingReplyState] = useState<{
    body: string;
    commentId: string;
    threadId: string;
  } | null>(null);
  const [isProjectDetailsOpen, setIsProjectDetailsOpen] = useState(false);
  const [isGitHistoryOpen, setIsGitHistoryOpen] = useState(false);
  const [isGitSetupOpen, setIsGitSetupOpen] = useState(false);
  const [isImportMenuOpen, setIsImportMenuOpen] = useState(false);
  const [isZoteroPreviewOpen, setIsZoteroPreviewOpen] = useState(false);
  const [livePreviewLimit, setLivePreviewLimit] = useState("6");
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [isDraggingImport, setIsDraggingImport] = useState(false);
  const importMenuRef = useRef<HTMLDivElement | null>(null);
  const fileImportInputRef = useRef<HTMLInputElement | null>(null);
  const folderImportInputRef = useRef<HTMLInputElement | null>(null);
  const previousLivePreviewLimitRef = useRef(livePreviewLimit);
  const reviewThreadRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const workspaceStorageKey = workspacePath || "__root__";
  const activeTab = activeTabMap[workspaceStorageKey] ?? "files";
  const gitAdvancedMode = gitAdvancedModeMap[workspaceStorageKey] === true;
  const showAdvancedGitContent = gitAdvancedMode || isGitSetupOpen;
  const expandedDirectories = useMemo(
    () => new Set(expandedDirectoryMap[workspaceStorageKey] ?? []),
    [expandedDirectoryMap, workspaceStorageKey]
  );

  const hydrateExpandedDirectories = useEffectEvent(() => {
    setExpandedDirectoryMap(readStoredExpandedDirectories());
  });

  const hydrateSidebarPreferences = useEffectEvent(() => {
    setActiveTabMap(readStoredSidebarTabs());
    setGitAdvancedModeMap(readStoredGitDisplayModes());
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
    if (!storedSidebarPreferencesLoaded || typeof window === "undefined") {
      return;
    }

    window.localStorage.setItem(
      GIT_ADVANCED_MODE_STORAGE_KEY,
      JSON.stringify(gitAdvancedModeMap)
    );
  }, [gitAdvancedModeMap, storedSidebarPreferencesLoaded]);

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

  const tree = useMemo(
    () => buildTree(directories, sourceFiles),
    [directories, sourceFiles]
  );
  const diagnosticSummaryMap = useMemo(
    () => createDiagnosticSummaryMap(directories, diagnostics),
    [diagnostics, directories]
  );
  const currentWorkspace = useMemo(
    () => workspaces.find((workspace) => workspace.path === workspacePath) ?? null,
    [workspacePath, workspaces]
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
    () => filteredBibliographyEntries.slice(0, Number(citationPreviewLimit)),
    [citationPreviewLimit, filteredBibliographyEntries]
  );
  const visibleZoteroItems = useMemo(
    () => zotero.items.slice(0, Number(livePreviewLimit)),
    [livePreviewLimit, zotero.items]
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
  const gitSyncState = useMemo(
    () =>
      describeGitSyncState({
        ahead: git.ahead,
        behind: git.behind,
        currentBranch: git.currentBranch,
        remotes: git.remotes,
      }),
    [git.ahead, git.behind, git.currentBranch, git.remotes]
  );
  const gitWorkflowGuidance = useMemo(
    () => classifyGitWorkflowNotice(gitWorkflowNotice),
    [gitWorkflowNotice]
  );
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
  const staleLocalWorkWarning = useMemo(() => {
    if (git.behind === 0) {
      return null;
    }

    const localChangeCount = git.stagedChanges.length + git.unstagedChanges.length;

    if (localChangeCount === 0) {
      return null;
    }

    return `${localChangeCount} local change${localChangeCount === 1 ? "" : "s"} should be reviewed before pulling in remote updates.`;
  }, [git.behind, git.stagedChanges.length, git.unstagedChanges.length]);
  const gitActionLabel = useMemo(() => {
    switch (gitPendingAction) {
      case "commit":
        return "Saving snapshot...";
      case "pull":
        return "Getting updates...";
      case "push":
        return "Sharing changes...";
      case "fetch":
        return "Refreshing remote status...";
      case "checkout":
        return "Switching branch...";
      case "stage":
        return "Staging changes...";
      case "unstage":
        return "Unstaging changes...";
      default:
        return null;
    }
  }, [gitPendingAction]);
  const isGitBusy = gitPendingAction !== null;
  const visibleExpandedDirectories = useMemo(() => {
    const nextValue = new Set(expandedDirectories);
    collectAncestorPaths(activeFile).forEach((entryPath) =>
      nextValue.add(entryPath)
    );
    return nextValue;
  }, [activeFile, expandedDirectories]);

  useEffect(() => {
    if (previousLivePreviewLimitRef.current === livePreviewLimit) {
      return;
    }

    previousLivePreviewLimitRef.current = livePreviewLimit;

    if (zotero.status === "idle" || zotero.lastSyncedAt === null) {
      return;
    }

    void refreshZoteroItems({
      collectionKey: zotero.selectedCollectionKey,
      limit: Number(livePreviewLimit),
    }).catch(() => {});
  }, [
    livePreviewLimit,
    refreshZoteroItems,
    zotero.lastSyncedAt,
    zotero.selectedCollectionKey,
    zotero.status,
  ]);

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
    setReviewDraftTitle("General review note");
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
    setReviewDraftTitle(input?.title ?? "Source review note");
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

  async function refreshGitAndReviewState() {
    await refreshGitRepository();
    await refreshReviewThreads();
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
    const message = await requestTextInput({
      confirmLabel: "Commit",
      defaultValue: "Update project",
      title: "Commit message",
    });

    if (!message) {
      return;
    }

    const unstagedPaths = git.unstagedChanges.map((change) => change.path);

    if (unstagedPaths.length > 0) {
      const staged = await stageGitPaths(unstagedPaths);

      if (!staged) {
        return;
      }
    }

    void commitGitChanges(message).catch(() => {});
  }

  async function promptForAdvancedCommit() {
    const message = await requestTextInput({
      confirmLabel: "Commit",
      defaultValue: "Update project",
      title: "Commit message",
    });

    if (!message) {
      return;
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
      return;
    }

    const userEmail = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: git.userEmail ?? "",
      title: "Git user.email",
    });

    if (!userEmail) {
      return;
    }

    const scope = await requestChoice<"global" | "local">({
      choices: [
        {
          label: "Add local",
          value: "local",
        },
        {
          label: "Add global",
          value: "global",
        },
      ],
      message:
        `Local keeps the identity in this repository only: ${describeGitIdentityPersistence("local")} Global reuses it across TeXForge projects: ${describeGitIdentityPersistence("global")}`,
      title: "Save Git identity where?",
    });

    if (!scope) {
      return;
    }

    void configureGitIdentity({
      scope,
      userEmail,
      userName,
    }).catch(() => {});
  }

  async function promptForRemote() {
    const remoteUrl = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: "",
      title: "Remote repository URL",
    });

    if (!remoteUrl) {
      return;
    }

    const remoteName = await requestTextInput({
      confirmLabel: "Connect",
      defaultValue: "origin",
      title: "Remote name",
    });

    if (!remoteName) {
      return;
    }

    void connectGitRemote({
      name: remoteName,
      url: remoteUrl,
    }).catch(() => {});
  }

  async function promptForCloneFromRemote() {
    const remoteUrl = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: "",
      title: "Clone remote repository",
    });

    if (!remoteUrl) {
      return;
    }

    const projectPath = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: "projects/cloned-project",
      title: "Destination project path",
    });

    if (!projectPath) {
      return;
    }

    const projectName = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: "",
      title: "Project name override",
    });

    if (projectName === null) {
      return;
    }

    const branch = await requestTextInput({
      confirmLabel: "Clone",
      defaultValue: "",
      title: "Optional branch or tag",
    });

    if (branch === null) {
      return;
    }

    void cloneWorkspaceProjectFromRemote({
      branch: branch.trim() || undefined,
      path: projectPath,
      projectName: projectName.trim() || undefined,
      remoteUrl,
    }).catch(() => {});
  }

  async function promptForGitInit() {
    const includeLatexGitIgnore = await requestConfirmation({
      confirmLabel: "Use .gitignore",
      message:
        "Add a LaTeX-focused `.gitignore` with common build artifacts. Choose Cancel to initialize without it.",
      title: "Initialize Git with a LaTeX .gitignore?",
    });

    void initializeGitRepository({
      includeLatexGitIgnore,
    }).catch(() => {});
  }

  async function promptForCheckout() {
    const reference = await requestTextInput({
      confirmLabel: "Checkout",
      defaultValue: git.currentBranch ?? "",
      title: "Checkout branch or ref",
    });

    if (!reference || reference === git.currentBranch) {
      return;
    }

    void checkoutGitReference(reference).catch(() => {});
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

  async function promptForZoteroSettings() {
    const bibliographyFiles = sourceFiles
      .filter((file) => file.extension.toLowerCase() === ".bib")
      .sort((left, right) => left.path.localeCompare(right.path));
    let betterBibtexExportPaths =
      project.config.bibliography.zotero.betterBibtexExportPaths;

    if (bibliographyFiles.length > 0) {
      const exportPathMode = await requestChoice<
        "choose-existing" | "clear" | "manual"
      >({
        choices: [
          { label: "Choose project .bib", value: "choose-existing" },
          { label: "Manual path", value: "manual" },
          { label: "Clear export", value: "clear" },
        ],
        message:
          "Pick an exported bibliography file from the current project, or fall back to manual entry.",
        title: "Better BibTeX export source",
      });

      if (!exportPathMode) {
        return;
      }

      if (exportPathMode === "clear") {
        betterBibtexExportPaths = [];
      } else if (exportPathMode === "choose-existing") {
        const selectedBibFile = await requestChoice<string>({
          choices: bibliographyFiles.slice(0, 12).map((file) => ({
            label: file.name,
            value: file.path,
          })),
          message: "Choose the `.bib` export file TeXForge should watch for this project.",
          title: "Select bibliography file",
        });

        if (!selectedBibFile) {
          return;
        }

        betterBibtexExportPaths = [selectedBibFile];
      } else {
        const exportPathsInput = await requestTextInput({
          confirmLabel: "Next",
          defaultValue:
            project.config.bibliography.zotero.betterBibtexExportPaths.join(", "),
          message:
            "Enter workspace-relative Better BibTeX export paths as a comma-separated list. Leave blank to clear them.",
          title: "Better BibTeX export paths",
        });

        if (exportPathsInput === null) {
          return;
        }

        betterBibtexExportPaths = exportPathsInput
          .split(",")
          .map((entry) => entry.trim())
          .filter(Boolean);
      }
    } else {
      const exportPathsInput = await requestTextInput({
        confirmLabel: "Next",
        defaultValue:
          project.config.bibliography.zotero.betterBibtexExportPaths.join(", "),
        message:
          "No `.bib` files were found in the project yet, so enter a workspace-relative export path manually.",
        title: "Better BibTeX export paths",
      });

      if (exportPathsInput === null) {
        return;
      }

      betterBibtexExportPaths = exportPathsInput
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean);
    }

    const libraryLabel = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: project.config.bibliography.zotero.libraryLabel ?? "",
      message:
        "Optional label shown in TeXForge, for example your library or collection name.",
      title: "Zotero library label",
    });

    if (libraryLabel === null) {
      return;
    }

    const credentialMode = await requestChoice<"clear" | "keep" | "update">({
      choices: [
        { label: "Keep current", value: "keep" },
        { label: "Update API", value: "update" },
        { label: "Clear API", value: "clear" },
      ],
      message:
        "Optional direct API credentials are only needed for the later sync flow.",
      title: "Zotero API credentials",
    });

    if (!credentialMode) {
      return;
    }

    let libraryId = project.config.bibliography.zotero.libraryId;
    let libraryType = project.config.bibliography.zotero.libraryType;
    let apiKey = project.config.bibliography.zotero.apiKey;

    if (credentialMode === "clear") {
      libraryId = null;
      apiKey = null;
    }

    if (credentialMode === "update") {
      const nextLibraryId = await requestTextInput({
        confirmLabel: "Next",
        defaultValue: libraryId ?? "",
        message: "Optional Zotero library identifier used for direct API sync.",
        title: "Zotero library ID",
      });

      if (nextLibraryId === null) {
        return;
      }

      const nextLibraryType = await requestChoice<"group" | "user">({
        choices: [
          { label: "User library", value: "user" },
          { label: "Group library", value: "group" },
        ],
        title: "Zotero library type",
      });

      if (!nextLibraryType) {
        return;
      }

      const nextApiKey = await requestTextInput({
        confirmLabel: "Save",
        defaultValue: apiKey ?? "",
        message: "Optional Zotero API key for direct sync.",
        title: "Zotero API key",
      });

      if (nextApiKey === null) {
        return;
      }

      libraryId = nextLibraryId.trim() || null;
      libraryType = nextLibraryType;
      apiKey = nextApiKey.trim() || null;
    }

    void updateProjectZoteroSettings({
      apiKey,
      betterBibtexExportPaths,
      libraryId,
      libraryLabel: libraryLabel.trim() || null,
      libraryType,
    }).catch(() => {});
  }

  async function promptForZoteroLibraryDiscovery() {
    const libraries = await discoverZoteroLibraries();

    if (libraries.length === 0) {
      return;
    }

    const selectedLibrary = await requestChoice<string>({
      choices: libraries.slice(0, 12).map((library) => ({
        label: library.label,
        value: `${library.type}:${library.id}`,
      })),
      message: "Choose the Zotero library TeXForge should use for live sync.",
      title: "Select Zotero library",
    });

    if (!selectedLibrary) {
      return;
    }

    const [libraryType, libraryId] = selectedLibrary.split(":");
    const library = libraries.find(
      (entry) => entry.id === libraryId && entry.type === libraryType
    );

    if (!library) {
      return;
    }

    void updateProjectZoteroSettings({
      ...project.config.bibliography.zotero,
      libraryId: library.id,
      libraryLabel: library.label,
      libraryType: library.type,
    }).catch(() => {});
  }

  async function promptForZoteroCollections() {
    const collections = await browseZoteroCollections();

    if (collections.length === 0) {
      return;
    }

    const collectionChoice = await requestChoice<string>({
      choices: [
        { label: "Top-level items", value: "__all__" },
        ...collections.slice(0, 11).map((collection) => ({
          label: collection.label,
          value: collection.key,
        })),
      ],
      message: "Choose a Zotero collection to preview live items from.",
      title: "Browse Zotero collections",
    });

    if (!collectionChoice) {
      return;
    }

    void refreshZoteroItems({
      collectionKey: collectionChoice === "__all__" ? null : collectionChoice,
      limit: Number(livePreviewLimit),
    }).catch(() => {});
  }

  async function importZoteroItemToBibliography(item: ZoteroRemoteItem) {
    await importZoteroItemToLocalBibliography({
      bibliographyFiles: sourceFiles
        .filter((file) => file.extension.toLowerCase() === ".bib")
        .map((file) => ({ name: file.name, path: file.path })),
      configuredSources: project.config.bibliography.sources,
      createFile: async (targetPath, content) => createFile(targetPath, content),
      exportItem: async (itemKey) => {
        try {
          const exportResponse = await fetch("/api/zotero", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "export-item",
              itemKey,
            }),
          });

          if (!exportResponse.ok) {
            return null;
          }

          const exportData = (await exportResponse.json().catch(() => null)) as
            | { entry?: string; ok?: boolean }
            | null;

          return typeof exportData?.entry === "string" && exportData.entry.trim().length > 0
            ? exportData.entry
            : null;
        } catch {
          return null;
        }
      },
      item,
      readFile: async (targetPath) => {
        const response = await fetch(
          `/api/file?path=${encodeURIComponent(targetPath)}`,
          { method: "GET" }
        );
        const data = (await response.json().catch(() => null)) as
          | { content?: string; ok?: boolean }
          | null;

        if (!response.ok) {
          throw new Error("Unable to read the selected bibliography file.");
        }

        return data?.content ?? "";
      },
      refreshBibliographyIndex: async () => {
        await refreshBibliographyIndex();
      },
      requestChoice: ({ choices, message, title }) =>
        requestChoice<string>({ choices, message, title }),
      requestConfirmation,
      writeFile: async (targetPath, content) => {
        const writeResponse = await fetch("/api/file", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "write",
            content,
            path: targetPath,
          }),
        });

        return writeResponse.ok;
      },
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

  return (
    <aside className="flex h-full flex-col overflow-hidden rounded-[14px] border border-[var(--tf-border)] bg-[var(--tf-panel)]">
      <div className="shrink-0 border-b border-[var(--tf-border)] px-2.5 py-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[9px] uppercase tracking-[0.2em] text-[var(--tf-text-muted)]">
              Explorer
            </div>
            <div className="mt-0.5 truncate text-[13px] font-medium text-[var(--tf-text)]">
              {(currentWorkspace?.projectName ?? workspacePath) || mountedProjectsRoot.name}
            </div>
            <div className="truncate text-[10px] text-[var(--tf-text-muted)]">
              {workspacePath || mountedProjectsRoot.name}
            </div>
          </div>

          <div className="flex shrink-0 gap-1">
            <button
              type="button"
              onClick={openProjectSwitcher}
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
        <div className="mt-2 rounded-[12px] border border-[var(--tf-border)] bg-white/[0.02] px-2 py-1.5">
          <button
            type="button"
            onClick={() => setIsProjectDetailsOpen((currentValue) => !currentValue)}
            className="flex w-full items-center justify-between gap-3 text-left"
          >
            <div className="min-w-0">
              <div className="text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                Project setup
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--tf-text-soft)]">
                Switch projects, inspect entry file health, and review workspace metadata.
              </div>
            </div>
            <div className="flex items-center gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
              <span>{isProjectDetailsOpen ? "Hide" : "Show"}</span>
              {isProjectDetailsOpen ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </div>
          </button>

          {isProjectDetailsOpen ? (
            <div className="mt-2 space-y-2">
              <label className="sr-only" htmlFor="workspace-select">
                Active workspace
              </label>
              <select
                id="workspace-select"
                value={workspacePath}
                onChange={(event) => void switchWorkspace(event.target.value)}
                className="w-full rounded-md border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-xs text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
              >
                {workspaces.map((workspace) => (
                  <option key={workspace.path || "__root__"} value={workspace.path}>
                    {workspace.projectName}
                    {workspace.path ? ` (${workspace.path})` : " (workspace root)"}
                  </option>
                ))}
              </select>

              <div className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(255,255,255,0.02)] px-2 py-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-medium text-[var(--tf-text)]">
                      {currentWorkspace?.projectName ?? mountedProjectsRoot.name}
                    </div>
                    <div className="truncate text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                      {workspacePath || "workspace root"}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                    <span
                      className={`rounded-full border px-1.5 py-0.5 ${
                        currentWorkspace?.entryFileState === "ready"
                          ? "border-[rgba(104,184,132,0.22)] bg-[rgba(104,184,132,0.08)] text-[#b9e6c6]"
                          : currentWorkspace?.entryFileState === "invalid"
                            ? "border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.1)] text-[#f3bf80]"
                            : "border-[rgba(235,96,91,0.22)] bg-[rgba(235,96,91,0.08)] text-[#f1a29d]"
                      }`}
                    >
                      {createProjectStatusLabel(currentWorkspace)}
                    </span>
                    <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-1.5 py-0.5">
                      {currentWorkspace?.hasGitRepository ? "Git repo" : "No Git"}
                    </span>
                    <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-1.5 py-0.5">
                      {currentWorkspace?.bibliographySources.length ?? 0} bib
                    </span>
                  </div>
                </div>
                <div className="mt-1 grid gap-0.5 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                  Main file: {currentWorkspace?.mainFile ?? "not configured"}
                  <div className="truncate text-[10px] text-[var(--tf-text-muted)]">
                    Last opened: {formatProjectLastOpened(currentWorkspace?.lastOpenedAt ?? null)}
                  </div>
                </div>
              </div>

              <div className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(255,255,255,0.02)] px-2 py-1.5">
                <div className="text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  Persistence
                </div>
                <div className="mt-1 space-y-1.5">
                  {PERSISTENCE_RULES.map((rule) => (
                    <div
                      key={rule.label}
                      className="rounded-[10px] border border-white/[0.04] bg-white/[0.02] px-2 py-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[10px] font-medium text-[var(--tf-text)]">
                          {rule.label}
                        </div>
                        <div className="text-[9px] uppercase tracking-[0.12em] text-[var(--tf-text-muted)]">
                          {rule.scope}
                        </div>
                      </div>
                      <div className="mt-1 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                        {rule.detail}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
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

        <div className="min-h-0 flex-1 overflow-auto pr-1" style={{ scrollbarGutter: "stable" }}>
        <section
          className={activeTab === "files" ? "flex min-h-0 flex-col" : "hidden"}
          onDragEnter={(event) => {
            event.preventDefault();
            setIsDraggingImport(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDraggingImport(true);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setIsDraggingImport(false);
            }
          }}
          onDrop={(event) => void importDroppedFiles(event)}
        >
          <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
            <span>Workspace tree</span>
            <span>{sourceFiles.length} files</span>
          </div>
          <div className="mb-2 flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => promptForFile()}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                title="New file"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => promptForDirectory()}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                title="New folder"
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
              <div className="relative" ref={importMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsImportMenuOpen((currentValue) => !currentValue)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)]"
                  title="Import files or folder"
                >
                  <Upload className="h-3.5 w-3.5" />
                </button>

                {isImportMenuOpen ? (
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
          </div>
          <div className="mb-2 flex flex-wrap items-center gap-1 text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
            <span className="rounded-full border border-[rgba(235,96,91,0.24)] bg-[rgba(235,96,91,0.1)] px-1.5 py-0.5 text-[#f1a29d]">
              {totalErrorCount} error{totalErrorCount === 1 ? "" : "s"}
            </span>
            <span className="rounded-full border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.1)] px-1.5 py-0.5 text-[#f3bf80]">
              {totalWarningCount} warning{totalWarningCount === 1 ? "" : "s"}
            </span>
          </div>

          <div
            className={`min-h-32 rounded-lg border border-transparent p-1 transition ${
              isDraggingImport
                ? "border-[rgba(231,145,58,0.5)] bg-[rgba(231,145,58,0.08)]"
                : ""
            }`}
          >
          <div className="space-y-1">
            {tree.children.length > 0 ? (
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
              <div className="rounded-2xl border border-dashed border-[var(--tf-border)] bg-[rgba(255,255,255,0.02)] px-3 py-4 text-sm text-[var(--tf-text-soft)]">
                No editable files were detected yet.
              </div>
            )}
          </div>
          </div>
        </section>

        <section className={activeTab === "citations" ? "shrink-0" : "hidden"}>
          <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
            <span>Bibliography</span>
            <span>
              {bibliography.totalIssues > 0
                ? `${bibliography.totalIssues} issue${
                    bibliography.totalIssues === 1 ? "" : "s"
                  }`
                : `${bibliography.totalFiles} source${
                    bibliography.totalFiles === 1 ? "" : "s"
                  }`}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="rounded-[16px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
              <div className="flex items-start gap-2">
                <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-[var(--tf-accent)]" />
                <div className="min-w-0">
                  <div className="text-[12px] leading-4.5 text-[var(--tf-text)]">
                    {bibliography.totalEntries} indexed citation
                    {bibliography.totalEntries === 1 ? "" : "s"}
                  </div>
                  <div className="mt-1 text-[11px] leading-4.5 text-[var(--tf-text-soft)]">
                    {bibliography.totalFiles > 0
                      ? bibliography.files.map((file) => file.path).join(", ")
                      : "No .bib files detected yet."}
                  </div>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap gap-1">
                <span className="rounded-full border border-[rgba(104,184,132,0.22)] bg-[rgba(104,184,132,0.08)] px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-[#b9e6c6]">
                  {bibliography.totalEntries} keys
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] ${
                    bibliography.totalIssues > 0
                      ? "border-[rgba(235,96,91,0.22)] bg-[rgba(235,96,91,0.08)] text-[#f1a29d]"
                      : "border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text-muted)]"
                  }`}
                >
                  {bibliography.totalIssues} issue
                  {bibliography.totalIssues === 1 ? "" : "s"}
                </span>
              </div>
              <div className="mt-2 grid gap-1.5 md:grid-cols-[minmax(0,1fr)_auto_auto]">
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
                <label className="flex items-center gap-2 rounded-2xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.5)] px-2 py-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  Local
                  <select
                    value={citationPreviewLimit}
                    onChange={(event) => setCitationPreviewLimit(event.target.value)}
                    className="rounded-xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.82)] px-2 py-1 text-[10px] text-[var(--tf-text)] outline-none"
                  >
                    <option value="4">4</option>
                    <option value="6">6</option>
                    <option value="8">8</option>
                    <option value="12">12</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 rounded-2xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.5)] px-2 py-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  Live
                  <select
                    value={livePreviewLimit}
                    onChange={(event) => setLivePreviewLimit(event.target.value)}
                    className="rounded-xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.82)] px-2 py-1 text-[10px] text-[var(--tf-text)] outline-none"
                  >
                    <option value="3">3</option>
                    <option value="6">6</option>
                    <option value="8">8</option>
                    <option value="12">12</option>
                  </select>
                </label>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => void refreshBibliographyIndex()}
                  className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                >
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={promptForZoteroSettings}
                  className="rounded-full border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)]"
                >
                  Zotero
                </button>
              </div>
            </div>

            <div className="rounded-[16px] border border-[rgba(104,184,132,0.16)] bg-[rgba(104,184,132,0.05)] p-2">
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
                          className="rounded-2xl border border-[rgba(104,184,132,0.18)] bg-[rgba(104,184,132,0.06)] px-2 py-1.5"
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
                          <div className="mt-1 flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => void copyCitationReference(entry)}
                              className="text-[10px] text-[var(--tf-text-muted)] transition hover:text-[var(--tf-text)]"
                            >
                              Copy reference
                            </button>
                            {entry.attachments.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => void revealCitationAttachment(entry)}
                                className="text-[10px] text-[var(--tf-text-muted)] transition hover:text-[var(--tf-text)]"
                              >
                                Attachment
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-[var(--tf-border)] px-2 py-1.5 text-[11px] text-[var(--tf-text-soft)]">
                      No citations match the current search or collection filter.
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-2xl border border-dashed border-[var(--tf-border)] px-2 py-1.5 text-[11px] text-[var(--tf-text-soft)]">
                  Add a `.bib` file to index citation keys.
                </div>
              )}
            </div>

            {bibliographyStatusRows.length > 0 ||
            zotero.issues.length > 0 ||
            bibliography.issues.length > 0 ? (
              <div className="rounded-[16px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
                <div className="mb-1.5 text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
                  Warnings
                </div>
                <div className="space-y-1">
                  {bibliographyStatusRows.map((statusRow, index) => (
                    <div
                      key={`bibliography-status-${index}`}
                      className={`rounded-2xl border px-2 py-1.5 text-[11px] leading-4 ${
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
                      className={`rounded-2xl border px-2 py-1.5 text-[11px] leading-4 ${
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
                      className={`cursor-pointer rounded-2xl border px-2 py-1.5 text-[11px] leading-4 transition hover:border-[var(--tf-border-strong)] ${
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

            <div className="rounded-[16px] border border-[rgba(132,184,255,0.16)] bg-[rgba(132,184,255,0.05)] p-2">
              <button
                type="button"
                onClick={() => setIsZoteroPreviewOpen((currentValue) => !currentValue)}
                className="flex w-full items-start justify-between gap-3 text-left"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)]">
                    Zotero live
                  </div>
                  <div className="mt-0.5 text-[10px] leading-4 text-[var(--tf-text-muted)]">
                    {project.config.bibliography.zotero.libraryLabel ?? "No Zotero library selected"}
                    {zotero.lastSyncedAt
                      ? ` · ${zotero.status} ${new Intl.DateTimeFormat(undefined, {
                          hour: "2-digit",
                          minute: "2-digit",
                        }).format(new Date(zotero.lastSyncedAt))}`
                      : " · not synced yet"}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  <span>{zotero.items.length} live</span>
                  <span>{isZoteroPreviewOpen ? "Hide" : "Show"}</span>
                </div>
              </button>

              {isZoteroPreviewOpen ? (
                <div className="mt-2 space-y-2">
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => void promptForZoteroLibraryDiscovery()}
                      className="rounded-full border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)]"
                    >
                      Discover
                    </button>
                    <button
                      type="button"
                      onClick={() => void promptForZoteroCollections()}
                      className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                    >
                      Collections
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void refreshZoteroItems({
                          collectionKey: zotero.selectedCollectionKey,
                          limit: Number(livePreviewLimit),
                        })
                      }
                      className="rounded-full border border-[rgba(104,184,132,0.22)] bg-[rgba(104,184,132,0.08)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#b9e6c6] transition hover:bg-[rgba(104,184,132,0.14)]"
                    >
                      Refresh
                    </button>
                    {selectedZoteroCollection ? (
                      <button
                        type="button"
                        onClick={() =>
                          void refreshZoteroItems({
                            collectionKey: null,
                            limit: Number(livePreviewLimit),
                          })
                        }
                        className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                      >
                        Clear collection
                      </button>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                    <span className="rounded-full border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-2 py-0.5 text-[#b7d6ff]">
                      {project.config.bibliography.zotero.libraryLabel ?? "No Zotero label"}
                    </span>
                    <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5">
                      {project.config.bibliography.zotero.apiKey ? "API ready" : "API optional"}
                    </span>
                    <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5">
                      {bibliography.watch.enabled
                        ? `${bibliography.watch.availableExportPaths.length}/${bibliography.watch.exportPaths.length} watched`
                        : "Watch off"}
                    </span>
                    {selectedZoteroCollection ? (
                      <span className="rounded-full border border-[rgba(231,145,58,0.2)] bg-[rgba(231,145,58,0.1)] px-2 py-0.5 text-[#f3bf80]">
                        {selectedZoteroCollection.label}
                      </span>
                    ) : null}
                  </div>

                  {zotero.items.length > 0 ? (
                    <div className="space-y-1">
                      {visibleZoteroItems.map((item) => (
                        <div
                          key={item.itemKey}
                          className="rounded-2xl border border-[rgba(132,184,255,0.14)] bg-[rgba(255,255,255,0.02)] px-2 py-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-mono text-[10px] text-[#b7d6ff]">
                              {item.citationKey}
                            </span>
                            <button
                              type="button"
                              onClick={() => void importZoteroItemToBibliography(item)}
                              className="rounded-full border border-[rgba(104,184,132,0.18)] bg-[rgba(104,184,132,0.08)] px-2 py-0.5 text-[9px] font-medium uppercase tracking-[0.12em] text-[#b9e6c6] transition hover:bg-[rgba(104,184,132,0.14)]"
                            >
                              Add to .bib
                            </button>
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-[var(--tf-text)]">
                            {item.title ?? "Untitled Zotero item"}
                          </div>
                          <div className="mt-0.5 truncate text-[10px] text-[var(--tf-text-soft)]">
                            {formatZoteroItemSummary(item)}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-[var(--tf-border)] px-2 py-1.5 text-[11px] text-[var(--tf-text-soft)]">
                      No live Zotero items loaded yet.
                    </div>
                  )}
                </div>
              ) : null}
            </div>

          </div>
        </section>

        <section className={activeTab === "git" ? "shrink-0" : "hidden"}>
          <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
            <span>Git</span>
            <span>
              {!git.hasGit
                ? "Unavailable"
                : git.isRepository
                  ? "Tracked"
                  : "Not initialized"}
            </span>
          </div>

          <div className="rounded-[18px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
            <div className="text-[12px] leading-4.5 text-[var(--tf-text)]">
              {!git.hasGit
                ? "Git is not available in this environment."
                : git.isRepository
                  ? "Track changes, create commits, and sync this project without leaving TeXForge."
                  : "Set this project up for version control when you are ready to track snapshots and history."}
            </div>

            <div className="mt-2 text-[11px] leading-4.5 text-[var(--tf-text-soft)]">
              {git.isRepository
                ? git.rootPath && git.rootPath.length > 0
                  ? `Repository root: ${git.rootPath}`
                  : "Repository root: workspace root"
                : "A repository is optional, but it unlocks staging, commits, and remote sync."}
            </div>

            {git.isRepository ? (
              <>
                <div className="mt-2 flex flex-wrap gap-1 text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                  <span className="rounded-full border border-[var(--tf-border)] bg-[rgba(255,255,255,0.03)] px-1.5 py-0.5">
                    Branch {git.currentBranch ?? "detached"}
                  </span>
                  <span className="rounded-full border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.1)] px-1.5 py-0.5 text-[#f3bf80]">
                    {git.stagedChanges.length} staged
                  </span>
                  <span className="rounded-full border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-1.5 py-0.5 text-[#b7d6ff]">
                    {git.unstagedChanges.length} unstaged
                  </span>
                  {git.ahead > 0 ? (
                    <span className="rounded-full border border-[var(--tf-border)] bg-[rgba(255,255,255,0.03)] px-1.5 py-0.5">
                      Ahead {git.ahead}
                    </span>
                  ) : null}
                  {git.behind > 0 ? (
                    <span className="rounded-full border border-[var(--tf-border)] bg-[rgba(255,255,255,0.03)] px-1.5 py-0.5">
                      Behind {git.behind}
                    </span>
                  ) : null}
                  <span className="rounded-full border border-[var(--tf-border)] bg-[rgba(255,255,255,0.03)] px-1.5 py-0.5">
                    {git.remotes.length} remote{git.remotes.length === 1 ? "" : "s"}
                  </span>
                </div>

                <div
                  className={`mt-2 rounded-[16px] border px-2.5 py-2 ${
                    gitSyncState.tone === "success"
                      ? "border-[rgba(104,184,132,0.22)] bg-[rgba(104,184,132,0.08)]"
                      : gitSyncState.tone === "info"
                        ? "border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)]"
                        : gitSyncState.tone === "warning"
                          ? "border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.1)]"
                          : "border-[var(--tf-border)] bg-[rgba(255,255,255,0.02)]"
                  }`}
                >
                  <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                    Sync
                  </div>
                  <div className="mt-1 text-[11px] font-medium leading-4.5 text-[var(--tf-text)]">
                    {gitSyncState.label}
                  </div>
                  <div className="mt-1 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                    {gitSyncState.detail}
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-[10px] text-[var(--tf-text-soft)]">
                    <div className="rounded-[12px] border border-white/[0.04] bg-white/[0.02] px-2 py-1.5">
                      <div className="uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                        Local branch
                      </div>
                      <div className="mt-1 text-[11px] font-medium text-[var(--tf-text)]">
                        {git.currentBranch ?? "Detached HEAD"}
                      </div>
                    </div>
                    <div className="rounded-[12px] border border-white/[0.04] bg-white/[0.02] px-2 py-1.5">
                      <div className="uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                        Remote link
                      </div>
                      <div className="mt-1 text-[11px] font-medium text-[var(--tf-text)]">
                        {git.remotes.length > 0 ? `${git.remotes[0]} connected` : "No remote yet"}
                      </div>
                    </div>
                  </div>
                </div>

                {staleLocalWorkWarning ? (
                  <div className="mt-2 rounded-[16px] border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.1)] px-2.5 py-2">
                    <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                      Attention
                    </div>
                    <div className="mt-1 text-[11px] font-medium leading-4.5 text-[var(--tf-text)]">
                      Remote updates are waiting while local work is still in progress
                    </div>
                    <div className="mt-1 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                      {staleLocalWorkWarning}
                    </div>
                  </div>
                ) : null}

                {gitWorkflowGuidance ? (
                  <div
                    className={`mt-2 rounded-[16px] border px-2.5 py-2 ${
                      gitWorkflowGuidance.tone === "warning"
                        ? "border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.1)]"
                        : "border-[rgba(235,96,91,0.22)] bg-[rgba(235,96,91,0.1)]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                          Git guidance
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
                  <div className="mt-2 rounded-[16px] border border-[rgba(235,96,91,0.22)] bg-[rgba(235,96,91,0.08)] p-2">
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
                          className="rounded-2xl border border-[rgba(235,96,91,0.18)] bg-[rgba(17,21,28,0.32)] px-2 py-1.5 text-[11px] leading-4 text-[var(--tf-text)]"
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

                <div className="mt-2 rounded-[16px] border border-[var(--tf-border)] bg-[rgba(255,255,255,0.02)] p-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                        Identity
                      </div>
                      <div className="mt-1 text-[11px] leading-4.5 text-[var(--tf-text)]">
                        {git.identityConfigured
                          ? `${git.userName ?? "Git user"} <${git.userEmail ?? ""}>`
                          : "Git user.name and user.email are not configured yet."}
                      </div>
                      <div className="mt-1 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                        Local identity stays with this repo. Global identity stays with the
                        current container user profile and can reset after a rebuild.
                      </div>
                    </div>
                    {!git.identityConfigured ? (
                      <button
                        type="button"
                        onClick={promptForGitIdentity}
                        className="shrink-0 rounded-full border border-[rgba(235,96,91,0.22)] bg-[rgba(235,96,91,0.1)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#ffd2ce] transition hover:bg-[rgba(235,96,91,0.16)]"
                      >
                        Set identity
                      </button>
                    ) : null}
                  </div>
                </div>

                {gitActionLabel ? (
                  <div className="mt-2 rounded-[16px] border border-[rgba(132,184,255,0.18)] bg-[rgba(132,184,255,0.08)] px-2.5 py-2">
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

                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      setGitAdvancedModeMap((currentValue) => ({
                        ...currentValue,
                        [workspaceStorageKey]: !gitAdvancedMode,
                      }))
                    }
                    className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                  >
                    {gitAdvancedMode ? "Guided Git" : "Advanced Git"}
                  </button>
                </div>

                {!gitAdvancedMode ? (
                <div className="mt-3 rounded-[16px] border border-[var(--tf-border)] bg-[rgba(255,255,255,0.02)] p-2">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                    Collaboration flow
                  </div>
                  <div className="mt-1 text-[11px] leading-4.5 text-[var(--tf-text-soft)]">
                    Use these as the everyday project-sharing actions. The Git details stay
                    available below when you need them.
                  </div>

                  <div className="mt-2 grid gap-2">
                    <button
                      type="button"
                      onClick={() => void pullGitRepositoryAndReloadReviews()}
                      disabled={git.remotes.length === 0 || isGitBusy}
                      className="rounded-[14px] border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-3 py-2 text-left transition hover:bg-[rgba(132,184,255,0.14)] disabled:cursor-default disabled:opacity-45"
                    >
                      <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#b7d6ff]">
                        Get updates
                      </div>
                      <div className="mt-1 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                        Pull remote changes into this project. Git: `pull --ff-only`
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={promptForCommit}
                      disabled={isGitBusy}
                      className="rounded-[14px] border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] px-3 py-2 text-left transition hover:bg-[rgba(231,145,58,0.18)]"
                    >
                      <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#f3bf80]">
                        Save snapshot
                      </div>
                      <div className="mt-1 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                        Record the current project state before sharing. Git: `commit`
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void pushGitRepository()}
                      disabled={git.remotes.length === 0 || isGitBusy}
                      className="rounded-[14px] border border-[rgba(104,184,132,0.22)] bg-[rgba(104,184,132,0.08)] px-3 py-2 text-left transition hover:bg-[rgba(104,184,132,0.14)] disabled:cursor-default disabled:opacity-45"
                    >
                      <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#b9e6c6]">
                        Share changes
                      </div>
                      <div className="mt-1 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                        Publish local snapshots to the configured remote. Git: `push`
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void refreshGitAndReviewState()}
                      disabled={isGitBusy}
                      className="rounded-[14px] border border-[var(--tf-border)] bg-white/[0.03] px-3 py-2 text-left transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                    >
                      <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)]">
                        Refresh status
                      </div>
                      <div className="mt-1 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                        Re-read branch, remote, and working tree state from Git.
                      </div>
                    </button>
                  </div>
                </div>
                ) : null}

                <div className="mt-2 rounded-[16px] border border-[var(--tf-border)] bg-[rgba(255,255,255,0.02)] p-2">
                  {gitAdvancedMode ? (
                    <div className="min-w-0">
                      <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                        Advanced Git
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--tf-text-soft)]">
                        Direct branch, remote, commit, and sync controls.
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsGitSetupOpen((currentValue) => !currentValue)}
                      className="flex w-full items-center justify-between gap-3 text-left"
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                          Advanced Git
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--tf-text-soft)]">
                          Branch control, remote setup, identity scope, and manual fetch tools.
                        </div>
                      </div>
                      <div className="flex items-center gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                        <span>{isGitSetupOpen ? "Hide" : "Show"}</span>
                        {isGitSetupOpen ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </div>
                    </button>
                  )}

                  {showAdvancedGitContent ? (
                    <div className="mt-2 space-y-2">
                      {gitAdvancedMode ? (
                        <div className="rounded-[12px] border border-white/[0.04] bg-white/[0.02] px-2 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                                Branch
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--tf-text-soft)]">
                                Switch branches first, then use direct Git commands below.
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={promptForCheckout}
                              disabled={isGitBusy}
                              className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-45"
                            >
                              Checkout
                            </button>
                          </div>

                          <select
                            value={git.currentBranch ?? ""}
                            onChange={(event) => switchGitBranch(event.target.value)}
                            disabled={isGitBusy}
                            className="mt-2 w-full rounded-2xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.7)] px-2.5 py-1.5 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)] disabled:cursor-default disabled:opacity-45"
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
                      ) : null}

                      <div className="rounded-[12px] border border-white/[0.04] bg-white/[0.02] px-2 py-2">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={promptForAdvancedCommit}
                            disabled={isGitBusy}
                            className="rounded-full border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#f3bf80] transition hover:bg-[rgba(231,145,58,0.18)]"
                          >
                            Commit
                          </button>
                          <button
                            type="button"
                            onClick={() => void pullGitRepositoryAndReloadReviews()}
                            disabled={git.remotes.length === 0 || isGitBusy}
                            className="rounded-full border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)] disabled:cursor-default disabled:opacity-45"
                          >
                            Pull
                          </button>
                          <button
                            type="button"
                            onClick={() => void pushGitRepository()}
                            disabled={git.remotes.length === 0 || isGitBusy}
                            className="rounded-full border border-[rgba(104,184,132,0.22)] bg-[rgba(104,184,132,0.08)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#b9e6c6] transition hover:bg-[rgba(104,184,132,0.14)] disabled:cursor-default disabled:opacity-45"
                          >
                            Push
                          </button>
                          <button
                            type="button"
                            onClick={() => void fetchGitRepository()}
                            disabled={git.remotes.length === 0 || isGitBusy}
                            className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-45"
                          >
                            Fetch
                          </button>
                        </div>
                      </div>

                      <div className="grid gap-2">
                        {!gitAdvancedMode ? (
                        <div className="rounded-[12px] border border-white/[0.04] bg-white/[0.02] px-2 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                                Branch
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--tf-text-soft)]">
                                Switch branches or inspect the current upstream link.
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={promptForCheckout}
                              disabled={isGitBusy}
                              className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                            >
                              Checkout
                            </button>
                          </div>

                          <select
                            value={git.currentBranch ?? ""}
                            onChange={(event) => switchGitBranch(event.target.value)}
                            disabled={isGitBusy}
                            className="mt-2 w-full rounded-2xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.7)] px-2.5 py-1.5 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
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
                        ) : null}

                        <div className="rounded-[12px] border border-white/[0.04] bg-white/[0.02] px-2 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                                Remote
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--tf-text-soft)]">
                                Manage the remote target and fetch without merging.
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={promptForRemote}
                                disabled={isGitBusy}
                                className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                              >
                                Remote
                              </button>
                              <button
                                type="button"
                                onClick={() => void fetchGitRepository()}
                                disabled={git.remotes.length === 0 || isGitBusy}
                                className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-45"
                              >
                                Fetch
                              </button>
                            </div>
                          </div>
                          <div className="mt-2 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                            {git.remotes.length > 0
                              ? `Configured remotes: ${git.remotes.join(", ")}`
                              : "No remote is configured yet."}
                          </div>
                        </div>

                        <div className="rounded-[12px] border border-white/[0.04] bg-white/[0.02] px-2 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                                Identity scope
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--tf-text-soft)]">
                                Adjust whether author identity lives in this repo or the container.
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={promptForGitIdentity}
                              disabled={isGitBusy}
                              className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                            >
                              Identity
                            </button>
                          </div>

                          <div className="mt-2 rounded-[10px] border border-white/[0.04] bg-[rgba(9,12,18,0.24)] px-2 py-1.5 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                            `Local` identity is saved in `.git/config`. `Global` identity is saved
                            for the current container user and may need to be set again after
                            Docker rebuilds.
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="mt-3 grid gap-2">
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                          Unstaged
                        </div>
                        <div className="mt-0.5 text-[10px] text-[var(--tf-text-soft)]">
                          Review, diff, stage, or discard local edits.
                        </div>
                      </div>
                      <div className="text-[10px] text-[var(--tf-text-muted)]">
                        {git.unstagedChanges.length} file{git.unstagedChanges.length === 1 ? "" : "s"}
                      </div>
                    </div>
                    <div className="max-h-52 space-y-1 overflow-auto pr-1">
                      {git.unstagedChanges.length > 0 ? (
                        git.unstagedChanges.map((change) => (
                          <div
                            key={`unstaged:${change.path}:${change.kind}`}
                            className="rounded-2xl border border-[rgba(132,184,255,0.18)] bg-[rgba(132,184,255,0.06)] px-2 py-1.5 text-[11px] leading-4 text-[var(--tf-text)]"
                          >
                            <div>{formatGitChange(change)}</div>
                            <div className="mt-1 flex gap-1">
                              <button
                                type="button"
                                onClick={() => openDiff(change, "unstaged")}
                                className="rounded-full border border-[rgba(255,255,255,0.1)] px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:bg-white/[0.08]"
                              >
                                Diff
                              </button>
                              <button
                                type="button"
                                onClick={() => void stageGitPaths([change.path])}
                                className="rounded-full border border-[rgba(255,255,255,0.1)] px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:bg-white/[0.08]"
                              >
                                Stage
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  void requestConfirmation({
                                    confirmLabel: "Discard",
                                    danger: true,
                                    title: `Discard changes in ${change.path}?`,
                                  }).then((confirmed) => {
                                    if (!confirmed) {
                                      return;
                                    }

                                    void discardGitPaths([change.path]);
                                  });
                                }}
                                className="rounded-full border border-[rgba(235,96,91,0.18)] px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] text-[#f1a29d] transition hover:bg-[rgba(235,96,91,0.12)]"
                              >
                                Discard
                              </button>
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="rounded-2xl border border-dashed border-[var(--tf-border)] px-2 py-1.5 text-[11px] text-[var(--tf-text-soft)]">
                          Working tree is clean.
                        </div>
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                        Staged
                      </div>
                      <div className="text-[10px] text-[var(--tf-text-muted)]">
                        {git.stagedChanges.length} file{git.stagedChanges.length === 1 ? "" : "s"}
                      </div>
                    </div>
                    <div className="max-h-44 space-y-1 overflow-auto pr-1">
                      {git.stagedChanges.length > 0 ? (
                        git.stagedChanges.map((change) => (
                          <div
                            key={`staged:${change.path}:${change.kind}`}
                            className="rounded-2xl border border-[rgba(231,145,58,0.18)] bg-[rgba(231,145,58,0.08)] px-2 py-1.5 text-[11px] leading-4 text-[var(--tf-text)]"
                          >
                            <div>{formatGitChange(change)}</div>
                            <div className="mt-1 flex gap-1">
                              <button
                                type="button"
                                onClick={() => openDiff(change, "staged")}
                                className="rounded-full border border-[rgba(255,255,255,0.1)] px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:bg-white/[0.08]"
                              >
                                Diff
                              </button>
                              <button
                                type="button"
                                onClick={() => void unstageGitPaths([change.path])}
                                className="rounded-full border border-[rgba(255,255,255,0.1)] px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:bg-white/[0.08]"
                              >
                                Unstage
                              </button>
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="rounded-2xl border border-dashed border-[var(--tf-border)] px-2 py-1.5 text-[11px] text-[var(--tf-text-soft)]">
                          No staged changes.
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-3 rounded-[16px] border border-[var(--tf-border)] bg-[rgba(255,255,255,0.02)] p-2">
                  <button
                    type="button"
                    onClick={() => setIsGitHistoryOpen((currentValue) => !currentValue)}
                    className="flex w-full items-center justify-between gap-3 text-left"
                  >
                    <div className="min-w-0">
                      <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                        Recent history
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--tf-text-soft)]">
                        Compact commit context for reviewers and collaborators.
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

                  {isGitHistoryOpen ? (
                    <div className="mt-2 space-y-1">
                      {git.commits.length > 0 ? (
                        git.commits.slice(0, 5).map((commit) => (
                          <div
                            key={commit.hash}
                            className="rounded-2xl border border-[var(--tf-border)] bg-[rgba(255,255,255,0.025)] px-2 py-1.5"
                            title={commit.hash}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[11px] font-medium text-[var(--tf-text)]">
                                {commit.subject}
                              </span>
                              <span className="shrink-0 font-mono text-[10px] text-[#f3bf80]">
                                {commit.shortHash}
                              </span>
                            </div>
                            <div className="mt-0.5 truncate text-[10px] text-[var(--tf-text-soft)]">
                              {commit.authorName} - {commit.relativeDate}
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="rounded-2xl border border-dashed border-[var(--tf-border)] px-2 py-1.5 text-[11px] text-[var(--tf-text-soft)]">
                          No commits yet.
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="mt-3 space-y-2">
                {!git.identityConfigured && git.hasGit ? (
                  <div className="rounded-[16px] border border-[rgba(235,96,91,0.18)] bg-[rgba(235,96,91,0.08)] px-2.5 py-2 text-[11px] leading-4.5 text-[#ffd2ce]">
                    Set `user.name` and `user.email` before creating your first commit.
                  </div>
                ) : null}

                <div className="rounded-[16px] border border-[var(--tf-border)] bg-[rgba(255,255,255,0.02)] p-2">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                    Start collaboration
                  </div>
                  <div className="mt-1 text-[11px] leading-4.5 text-[var(--tf-text-soft)]">
                    Initialize version history for this project or bring in an existing
                    remote-backed repository.
                  </div>

                  <div className="mt-2 grid gap-2">
                    <button
                      type="button"
                      onClick={promptForGitInit}
                      className="rounded-[14px] border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] px-3 py-2 text-left transition hover:bg-[rgba(231,145,58,0.18)]"
                    >
                      <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#f3bf80]">
                        Start version history
                      </div>
                      <div className="mt-1 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                        Create a local Git repository for snapshots, history, and future sync.
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={promptForCloneFromRemote}
                      className="rounded-[14px] border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-3 py-2 text-left transition hover:bg-[rgba(132,184,255,0.14)]"
                    >
                      <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#b7d6ff]">
                        Import shared project
                      </div>
                      <div className="mt-1 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                        Clone an existing remote repository into TeXForge.
                      </div>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={promptForGitIdentity}
                    className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                  >
                    Identity setup
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className={activeTab === "review" ? "shrink-0" : "hidden"}>
          <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
            <span>Review</span>
            <span>{unresolvedReviewThreads.length} open</span>
          </div>

          <div className="rounded-[18px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
            <div className="text-[12px] leading-4.5 text-[var(--tf-text)]">
              Collect discussion points, passage-level feedback, and general project notes in
              one lightweight review stream.
            </div>
            <div className="mt-2 rounded-[12px] border border-[rgba(132,184,255,0.18)] bg-[rgba(132,184,255,0.08)] px-2 py-1.5 text-[10px] leading-4 text-[var(--tf-text-soft)]">
              Review notes are stored in `.texforge/reviews/threads.json`, so comments, replies,
              and status changes travel with the project through Git.
            </div>

            {conflictChanges.length > 0 ? (
              <div className="mt-2 rounded-[12px] border border-[rgba(235,96,91,0.22)] bg-[rgba(235,96,91,0.08)] px-2 py-1.5 text-[10px] leading-4 text-[var(--tf-text-soft)]">
                Git conflict files are still unresolved. Finish those before treating review feedback as settled, since the final source text may still change.
              </div>
            ) : null}

            <div className="mt-2 grid grid-cols-3 gap-2 text-[10px]">
              <div className="rounded-[12px] border border-white/[0.04] bg-white/[0.02] px-2 py-1.5">
                <div className="uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  Threads
                </div>
                <div className="mt-1 text-[12px] font-medium text-[var(--tf-text)]">
                  {reviewThreads.length}
                </div>
              </div>
              <div className="rounded-[12px] border border-white/[0.04] bg-white/[0.02] px-2 py-1.5">
                <div className="uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  Unresolved
                </div>
                <div className="mt-1 text-[12px] font-medium text-[#f3bf80]">
                  {unresolvedReviewThreads.length}
                </div>
              </div>
              <div className="rounded-[12px] border border-white/[0.04] bg-white/[0.02] px-2 py-1.5">
                <div className="uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  General
                </div>
                <div className="mt-1 text-[12px] font-medium text-[var(--tf-text)]">
                  {reviewThreads.filter((thread) => thread.path === null).length}
                </div>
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
                New file note
              </button>
            </div>

            {reviewComposerMode ? (
              <div className="mt-3 rounded-[16px] border border-[rgba(132,184,255,0.18)] bg-[rgba(132,184,255,0.06)] p-2.5">
                <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                  {editingReviewThreadId ? "Edit note" : reviewComposerMode === "source" ? "New file note" : "New note"}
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
                      <div className="grid grid-cols-[minmax(0,1fr)_164px] gap-2">
                        <select
                          value={reviewDraftPath}
                          onChange={(event) => setReviewDraftPath(event.target.value)}
                          className="w-full rounded-xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2.5 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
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
                        Use a line like `12`, or a source range like `12:5-14:8`. Notes
                        created from an editor selection fill this automatically.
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
                reviewThreads.map((thread) => (
                  <div
                    key={thread.id}
                    ref={(node) => {
                      reviewThreadRefs.current[thread.id] = node;
                    }}
                    className={`rounded-[16px] border px-2.5 py-2 transition ${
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
                            {thread.status}
                          </span>
                          <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-1.5 py-0.5">
                            {thread.path
                              ? `${thread.path}${formatReviewRangeValue(thread.range, thread.line) ? `:${formatReviewRangeValue(thread.range, thread.line)}` : ""}`
                              : "General note"}
                          </span>
                          <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-1.5 py-0.5">
                            {thread.author}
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
                            className="rounded-[14px] border border-white/[0.05] bg-white/[0.025] px-2 py-1.5"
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
                <div className="rounded-2xl border border-dashed border-[var(--tf-border)] px-2.5 py-3 text-[11px] leading-5 text-[var(--tf-text-soft)]">
                  No review threads yet. Start with a general note for project-wide feedback or
                  create a file-linked note that jumps back to a source line.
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
    </aside>
  );
}

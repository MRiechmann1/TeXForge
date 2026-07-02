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
  TriangleAlert,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import { useWorkspace } from "@/features/workspace/WorkspaceProvider";
import type {
  BibliographyEntry,
  CompileDiagnostic,
  GitDiffScope,
  GitFileChange,
  GitFileDiff,
  WorkspaceDirectory,
  WorkspaceFile,
  WorkspaceProject,
} from "@/lib/workspace/types";

const EXPANDED_DIRECTORIES_STORAGE_KEY = "texforge.expanded-directories";

type SidebarTab = "files" | "citations" | "git" | "output";

const SIDEBAR_TABS: Array<{ id: SidebarTab; label: string }> = [
  { id: "files", label: "Files" },
  { id: "citations", label: "Citations" },
  { id: "git", label: "Git" },
  { id: "output", label: "Output" },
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

function formatBytes(size: number) {
  if (size < 1024) {
    return `${size} B`;
  }

  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`;
  }

  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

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
    .filter((entry): entry is FileSystemEntryLike => entry !== null);

  if (itemEntries.length === 0) {
    return fileListToImportEntries(dataTransfer.files);
  }

  const droppedEntries = await Promise.all(
    itemEntries.map((entry) => readDroppedEntry(entry))
  );

  return droppedEntries.flat();
}

function normalizeWorkspaceStorageKey(workspacePath: string) {
  return workspacePath || "__root__";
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

function formatCitationEntry(entry: BibliographyEntry) {
  const author = entry.authors[0] ?? "Unknown author";
  const year = entry.year ?? "n.d.";

  return `${author}, ${year}`;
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
    git,
    gitDiff,
    generatedFiles,
    mountedProjectsRoot,
    sourceFiles,
    workspacePath,
    workspaces,
    actions: {
      checkoutGitReference,
      closeGitDiff,
      commitGitChanges,
      createDirectory,
      createFile,
      importWorkspaceEntries,
      openProjectSwitcher,
      discardGitPaths,
      deleteEntry,
      fetchGitRepository,
      openFile,
      pullGitRepository,
      pushGitRepository,
      requestConfirmation,
      requestTextInput,
      refreshBibliographyIndex,
      refreshGitRepository,
      refreshGitDiff,
      renameEntry,
      showGitDiff,
      stageGitPaths,
      switchWorkspace,
      unstageGitPaths,
    },
  } = useWorkspace();
  const [expandedDirectoryMap, setExpandedDirectoryMap] = useState<
    Record<string, string[]>
  >({});
  const [activeTab, setActiveTab] = useState<SidebarTab>("files");
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [isDraggingImport, setIsDraggingImport] = useState(false);
  const fileImportInputRef = useRef<HTMLInputElement | null>(null);
  const folderImportInputRef = useRef<HTMLInputElement | null>(null);
  const workspaceStorageKey = normalizeWorkspaceStorageKey(workspacePath);
  const expandedDirectories = useMemo(
    () => new Set(expandedDirectoryMap[workspaceStorageKey] ?? []),
    [expandedDirectoryMap, workspaceStorageKey]
  );

  const hydrateExpandedDirectories = useEffectEvent(() => {
    setExpandedDirectoryMap(readStoredExpandedDirectories());
  });

  useEffect(() => {
    queueMicrotask(() => {
      hydrateExpandedDirectories();
    });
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
  const visibleExpandedDirectories = useMemo(() => {
    const nextValue = new Set(expandedDirectories);
    collectAncestorPaths(activeFile).forEach((entryPath) =>
      nextValue.add(entryPath)
    );
    return nextValue;
  }, [activeFile, expandedDirectories]);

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

    void commitGitChanges(message).catch(() => {});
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

  return (
    <aside className="flex h-full flex-col overflow-hidden rounded-[14px] border border-[var(--tf-border)] bg-[var(--tf-panel)]">
      <div className="shrink-0 border-b border-[var(--tf-border)] px-2.5 py-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[9px] uppercase tracking-[0.2em] text-[var(--tf-text-muted)]">
              Explorer
            </div>
            <div className="mt-0.5 truncate text-[13px] font-medium text-[var(--tf-text)]">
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
            <button
              type="button"
              onClick={() => fileImportInputRef.current?.click()}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
              title="Import files"
            >
              <Upload className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => folderImportInputRef.current?.click()}
              className="flex h-7 items-center justify-center rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-2 text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
              title="Import folder"
            >
              Folder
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
        <label className="sr-only" htmlFor="workspace-select">
          Active workspace
        </label>
        <select
          id="workspace-select"
          value={workspacePath}
          onChange={(event) => void switchWorkspace(event.target.value)}
          className="mt-2 w-full rounded-md border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-xs text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
        >
          {workspaces.map((workspace) => (
            <option key={workspace.path || "__root__"} value={workspace.path}>
              {workspace.projectName}
              {workspace.path ? ` (${workspace.path})` : " (workspace root)"}
            </option>
          ))}
        </select>
        <div className="mt-2 space-y-1.5 rounded-[10px] border border-[var(--tf-border)] bg-white/[0.02] px-2 py-2">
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
          <div className="text-[10px] leading-4 text-[var(--tf-text-soft)]">
            Main file: {currentWorkspace?.mainFile ?? "not configured"}
          </div>
          <div className="truncate text-[10px] leading-4 text-[var(--tf-text-muted)]">
            Last opened: {formatProjectLastOpened(currentWorkspace?.lastOpenedAt ?? null)}
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col px-2 py-2">
        <div className="mb-2 grid grid-cols-2 gap-1">
          {SIDEBAR_TABS.map((tab) => {
            const selected = tab.id === activeTab;

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-w-0 rounded-md px-2 py-1.5 text-left text-xs font-medium transition ${
                  selected
                    ? "bg-white/[0.07] text-[var(--tf-text)]"
                    : "text-[var(--tf-text-muted)] hover:bg-white/[0.04] hover:text-[var(--tf-text)]"
                }`}
              >
                <span className="block truncate">{tab.label}</span>
              </button>
            );
          })}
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

          <div className="rounded-[18px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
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

            <div className="mt-2 flex flex-wrap gap-1.5">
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
              <button
                type="button"
                onClick={() => void refreshBibliographyIndex()}
                className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
              >
                Refresh
              </button>
            </div>

            {bibliography.issues.length > 0 ? (
              <div className="mt-2 space-y-1">
                {bibliography.issues.slice(0, 3).map((issue) => (
                  <div
                    key={`${issue.kind}:${issue.path}:${issue.line}:${issue.citationKey ?? ""}`}
                    className={`rounded-2xl border px-2 py-1.5 text-[11px] leading-4 ${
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
            ) : null}

            <div className="mt-2 space-y-1">
              {bibliography.entries.length > 0 ? (
                bibliography.entries.slice(0, 4).map((entry) => (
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
                  </div>
                ))
              ) : (
                <div className="rounded-2xl border border-dashed border-[var(--tf-border)] px-2 py-1.5 text-[11px] text-[var(--tf-text-soft)]">
                  Add a `.bib` file to index citation keys.
                </div>
              )}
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
                  ? "This workspace is connected to a Git repository."
                  : "This workspace is not inside a Git repository yet."}
            </div>

            <div className="mt-2 text-[11px] leading-4.5 text-[var(--tf-text-soft)]">
              {git.isRepository
                ? git.rootPath && git.rootPath.length > 0
                  ? `Repository root: ${git.rootPath}`
                  : "Repository root: workspace root"
                : "Git status, staging, and commits will appear here next."}
            </div>

            {git.isRepository ? (
              <>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => void refreshGitRepository()}
                    className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                  >
                    Refresh
                  </button>
                  <button
                    type="button"
                    onClick={promptForCommit}
                    className="rounded-full border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#f3bf80] transition hover:bg-[rgba(231,145,58,0.18)]"
                  >
                    Commit
                  </button>
                  <button
                    type="button"
                    onClick={promptForCheckout}
                    className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                  >
                    Checkout
                  </button>
                  <button
                    type="button"
                    onClick={() => void fetchGitRepository()}
                    disabled={git.remotes.length === 0}
                    className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-45"
                  >
                    Fetch
                  </button>
                  <button
                    type="button"
                    onClick={() => void pullGitRepository()}
                    disabled={git.remotes.length === 0}
                    className="rounded-full border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)] disabled:cursor-default disabled:opacity-45"
                  >
                    Pull
                  </button>
                  <button
                    type="button"
                    onClick={() => void pushGitRepository()}
                    disabled={git.remotes.length === 0}
                    className="rounded-full border border-[rgba(104,184,132,0.22)] bg-[rgba(104,184,132,0.08)] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[#b9e6c6] transition hover:bg-[rgba(104,184,132,0.14)] disabled:cursor-default disabled:opacity-45"
                  >
                    Push
                  </button>
                </div>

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

                <div className="mt-3 grid gap-1.5">
                  <label className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                    Branch switch
                  </label>
                  <select
                    value={git.currentBranch ?? ""}
                    onChange={(event) => switchGitBranch(event.target.value)}
                    className="w-full rounded-2xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.7)] px-2.5 py-1.5 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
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

                <div className="mt-3 grid gap-2">
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                      Staged
                    </div>
                    <div className="mt-1 space-y-1">
                      {git.stagedChanges.length > 0 ? (
                        git.stagedChanges.slice(0, 3).map((change) => (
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

                  <div>
                    <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                      Unstaged
                    </div>
                    <div className="mt-1 space-y-1">
                      {git.unstagedChanges.length > 0 ? (
                        git.unstagedChanges.slice(0, 3).map((change) => (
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
                </div>

                <div className="mt-3">
                  <div className="mb-1 text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                    History
                  </div>
                  <div className="space-y-1">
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
                </div>
              </>
            ) : null}
          </div>
        </section>

        <section className={activeTab === "output" ? "shrink-0" : "hidden"}>
          <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
            <span>Build outputs</span>
            <span>{generatedFiles.length} files</span>
          </div>

          <div className="space-y-2">
            {generatedFiles.slice(0, 4).map((file) => (
              <div
                key={file.path}
                className="rounded-2xl border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2.5 py-2"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px] text-[var(--tf-text)]">
                    {file.name}
                  </span>
                  <span className="text-[10px] text-[var(--tf-text-muted)]">
                    {formatBytes(file.size)}
                  </span>
                </div>
              </div>
            ))}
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

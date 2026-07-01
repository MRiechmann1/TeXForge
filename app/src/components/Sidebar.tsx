"use client";

import { useEffect, useEffectEvent, useMemo, useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderPlus,
  Pencil,
  Plus,
  TriangleAlert,
  Trash2,
} from "lucide-react";

import { useWorkspace } from "@/features/workspace/WorkspaceProvider";
import type {
  CompileDiagnostic,
  GitFileChange,
  WorkspaceDirectory,
  WorkspaceFile,
} from "@/lib/workspace/types";

const EXPANDED_DIRECTORIES_STORAGE_KEY = "texforge.expanded-directories";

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

function formatBytes(size: number) {
  if (size < 1024) {
    return `${size} B`;
  }

  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`;
  }

  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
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

function TreeRow({
  activeFile,
  diagnosticSummaryMap,
  expandedDirectories,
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
  expandedDirectories: Set<string>;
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
  const leftPadding = 10 + node.depth * 14;
  const diagnosticSummary = diagnosticSummaryMap.get(node.path) ?? {
    errors: 0,
    warnings: 0,
  };

  return (
    <div>
      <div
        className={`group flex items-center justify-between gap-2 rounded-[16px] border px-2 py-1 transition ${
          isActive
            ? "border-[var(--tf-border-strong)] bg-[linear-gradient(135deg,_rgba(231,145,58,0.18),_rgba(231,145,58,0.06))] shadow-[0_14px_28px_rgba(231,145,58,0.08)]"
            : "border-[rgba(255,255,255,0.03)] bg-[rgba(255,255,255,0.02)] hover:border-[var(--tf-border)] hover:bg-white/[0.05]"
        }`}
        style={{ paddingLeft: `${leftPadding}px` }}
      >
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
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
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

          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium text-[var(--tf-text)]">
              {node.label}
            </div>
            {isFile && node.file ? (
              <div className="truncate text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                {node.file.extension.replace(".", "") || "file"}
              </div>
            ) : isDirectory ? (
              <div className="text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                Folder
              </div>
            ) : null}
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {diagnosticSummary.errors > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-[rgba(235,96,91,0.24)] bg-[rgba(235,96,91,0.12)] px-1.5 py-0.5 text-[10px] font-medium text-[#f1a29d]">
              <AlertCircle className="h-3 w-3" />
              {diagnosticSummary.errors}
            </span>
          ) : null}
          {diagnosticSummary.warnings > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] px-1.5 py-0.5 text-[10px] font-medium text-[#f3bf80]">
              <TriangleAlert className="h-3 w-3" />
              {diagnosticSummary.warnings}
            </span>
          ) : null}

          <div className="flex shrink-0 items-center gap-0.5 rounded-full border border-[rgba(255,255,255,0.05)] bg-[rgba(12,16,22,0.72)] p-0.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
          {isDirectory ? (
            <>
              <button
                type="button"
                onClick={() => onCreateFile(node.path)}
                className="rounded-full border border-transparent p-1 text-[var(--tf-text-muted)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.05] hover:text-[var(--tf-text)]"
                title="New file in folder"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onCreateDirectory(node.path)}
                className="rounded-full border border-transparent p-1 text-[var(--tf-text-muted)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.05] hover:text-[var(--tf-text)]"
                title="New subfolder"
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
            </>
          ) : null}

          <button
            type="button"
            onClick={() => onRename(node.path)}
            className="rounded-full border border-transparent p-1 text-[var(--tf-text-muted)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.05] hover:text-[var(--tf-text)]"
            title="Rename"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onDelete(node.path)}
            className="rounded-full border border-transparent p-1 text-[var(--tf-text-muted)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.05] hover:text-[var(--tf-text)]"
            title="Delete"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          </div>
        </div>
      </div>

      {isDirectory && isExpanded ? (
        <div className="mt-1 space-y-1">
          {node.children.length > 0 ? (
            node.children.map((child) => (
              <TreeRow
                key={child.id}
                activeFile={activeFile}
                diagnosticSummaryMap={diagnosticSummaryMap}
                expandedDirectories={expandedDirectories}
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
    diagnostics,
    directories,
    git,
    generatedFiles,
    recentWorkspaces,
    sourceFiles,
    workspacePath,
    workspaces,
    actions: {
      checkoutGitReference,
      commitGitChanges,
      createDirectory,
      createFile,
      discardGitPaths,
      deleteEntry,
      openFile,
      refreshGitRepository,
      renameEntry,
      stageGitPaths,
      switchWorkspace,
      unstageGitPaths,
    },
  } = useWorkspace();
  const [expandedDirectoryMap, setExpandedDirectoryMap] = useState<
    Record<string, string[]>
  >({});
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

  function promptForFile(parentDirectory = "") {
    const defaultPath = parentDirectory
      ? `${parentDirectory}/untitled.tex`
      : "sections/introduction.tex";
    const filePath = window.prompt("New file path", defaultPath);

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

  function promptForDirectory(parentDirectory = "") {
    const defaultPath = parentDirectory
      ? `${parentDirectory}/new-folder`
      : "sections";
    const directoryPath = window.prompt("New folder path", defaultPath);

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
    const nextPath = window.prompt("Rename path", currentPath);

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

  function confirmDelete(entryPath: string) {
    if (!window.confirm(`Delete ${entryPath}?`)) {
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

  function promptForCommit() {
    const message = window.prompt("Commit message", "Update project");

    if (!message) {
      return;
    }

    void commitGitChanges(message).catch(() => {});
  }

  function promptForCheckout() {
    const reference = window.prompt(
      "Checkout branch or ref",
      git.currentBranch ?? ""
    );

    if (!reference || reference === git.currentBranch) {
      return;
    }

    void checkoutGitReference(reference).catch(() => {});
  }

  return (
    <aside className="flex h-full flex-col overflow-hidden rounded-[24px] border border-[var(--tf-border)] bg-[var(--tf-panel)]">
      <div className="flex min-h-[128px] flex-col justify-between border-b border-[var(--tf-border)] px-3 py-2.5">
        <div>
          <div className="text-[9px] uppercase tracking-[0.22em] text-[var(--tf-text-muted)]">
            Explorer
          </div>
          <h2 className="mt-0.5 font-serif text-[14px] text-[var(--tf-text)]">
            Project structure
          </h2>
          <p className="mt-1 text-[11px] leading-4.5 text-[var(--tf-text-soft)]">
            Browse, switch, and shape each project without losing your place.
          </p>
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => promptForFile()}
            className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
          >
            New file
          </button>
          <button
            type="button"
            onClick={() => promptForDirectory()}
            className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
          >
            New folder
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4 px-3 py-2.5">
        <section className="shrink-0">
          <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
            <span>Projects</span>
            <span>{workspaces.length} available</span>
          </div>

          <div className="rounded-[18px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
            <label className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
              Active workspace
            </label>
            <select
              value={workspacePath}
              onChange={(event) => void switchWorkspace(event.target.value)}
              className="mt-1.5 w-full rounded-2xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.7)] px-2.5 py-1.5 text-[13px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
            >
              {workspaces.map((workspace) => (
                <option key={workspace.path || "__root__"} value={workspace.path}>
                  {workspace.projectName}
                  {workspace.path ? ` (${workspace.path})` : " (workspace root)"}
                </option>
              ))}
            </select>

            <div className="mt-2 text-[12px] leading-4.5 text-[var(--tf-text-soft)]">
              {workspacePath
                ? `Current path: ${workspacePath}`
                : "Current path: workspace root"}
            </div>

            {recentWorkspaces.length > 0 ? (
              <div className="mt-3">
                <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                  Recent projects
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {recentWorkspaces.map((workspace) => (
                    <button
                      key={workspace.path || workspace.projectName}
                      type="button"
                      onClick={() => void switchWorkspace(workspace.path)}
                      className="rounded-full border border-[var(--tf-border)] px-2.5 py-1 text-[12px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                    >
                      {workspace.projectName}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </section>

        <section className="flex min-h-0 flex-1 flex-col">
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

          <div className="min-h-0 flex-1 space-y-1 overflow-auto pr-1">
            {tree.children.length > 0 ? (
              tree.children.map((node) => (
                <TreeRow
                  key={node.id}
                  activeFile={activeFile}
                  diagnosticSummaryMap={diagnosticSummaryMap}
                  expandedDirectories={visibleExpandedDirectories}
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
        </section>

        <section className="shrink-0">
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
                                onClick={() => void stageGitPaths([change.path])}
                                className="rounded-full border border-[rgba(255,255,255,0.1)] px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:bg-white/[0.08]"
                              >
                                Stage
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (window.confirm(`Discard changes in ${change.path}?`)) {
                                    void discardGitPaths([change.path]);
                                  }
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
              </>
            ) : null}
          </div>
        </section>

        <section className="shrink-0">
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
    </aside>
  );
}

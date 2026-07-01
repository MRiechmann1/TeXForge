"use client";

import {
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  type KeyboardEvent,
} from "react";

import { useWorkspace, type CommandPaletteMode } from "@/features/workspace/WorkspaceProvider";
import type { WorkspaceSearchMatch } from "@/lib/workspace/types";

type PaletteItem = {
  action: () => void;
  id: string;
  label: string;
  meta: string;
  section: string;
  shortcut: string;
};

const EMPTY_RESULTS_LABEL = "No matching files, content, or commands.";
const FILE_MODE_EMPTY_LABEL = "No matching files in this workspace.";

function normalizeQuery(value: string) {
  return value.trim().toLowerCase();
}

function fuzzyScore(candidate: string, query: string) {
  const normalizedCandidate = candidate.toLowerCase();
  const normalizedQuery = query.toLowerCase();

  if (!normalizedQuery) {
    return 0;
  }

  let score = 0;
  let lastMatchIndex = -1;
  let firstMatchIndex = -1;
  let consecutiveMatches = 0;

  for (const char of normalizedQuery) {
    const nextIndex = normalizedCandidate.indexOf(char, lastMatchIndex + 1);

    if (nextIndex === -1) {
      return null;
    }

    if (firstMatchIndex === -1) {
      firstMatchIndex = nextIndex;
    }

    const previousChar = normalizedCandidate[nextIndex - 1] ?? "/";
    const isBoundary =
      nextIndex === 0 || ["/", "-", "_", " ", "."].includes(previousChar);

    score += 8;

    if (isBoundary) {
      score += 10;
    }

    if (nextIndex === lastMatchIndex + 1) {
      consecutiveMatches += 1;
      score += 12 + consecutiveMatches * 3;
    } else {
      consecutiveMatches = 0;
      score -= Math.min(nextIndex - lastMatchIndex - 1, 8);
    }

    lastMatchIndex = nextIndex;
  }

  return score - firstMatchIndex - Math.floor(normalizedCandidate.length / 10);
}

function fuzzyMatchFiles(
  files: Array<{ name: string; path: string }>,
  query: string,
  limit: number
) {
  return files
    .map((file) => ({
      ...file,
      score: Math.max(
        fuzzyScore(file.name, query) ?? Number.NEGATIVE_INFINITY,
        fuzzyScore(file.path, query) ?? Number.NEGATIVE_INFINITY
      ),
    }))
    .filter((file) => Number.isFinite(file.score))
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }

      return left.path.localeCompare(right.path);
    })
    .slice(0, limit);
}

function includesQuery(value: string, query: string) {
  return value.toLowerCase().includes(query);
}

function createMatchLabel(match: WorkspaceSearchMatch) {
  return match.preview || `${match.name} line ${match.line}`;
}

function PaletteDialog({ mode }: { mode: CommandPaletteMode }) {
  const {
    autoCompileEnabled,
    openFiles,
    project,
    recentWorkspaces,
    sourceFiles,
    workspacePath,
    workspaces,
    actions: {
      cancelCompile,
      closeCommandPalette,
      compileProject,
      createDirectory,
      createFile,
      openCommandPalette,
      openFile,
      openFileAtPosition,
      refreshFiles,
      refreshProjectConfig,
      retryCompile,
      saveActiveFile,
      searchWorkspace,
      setAutoCompileEnabled,
      switchWorkspace,
    },
  } = useWorkspace();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [contentMatches, setContentMatches] = useState<WorkspaceSearchMatch[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const normalizedQuery = normalizeQuery(query);
  const showContentSearch = mode === "all" && normalizedQuery.length >= 2;

  const runWorkspaceSearch = useEffectEvent(async (nextQuery: string) => {
    return searchWorkspace(nextQuery);
  });

  useEffect(() => {
    if (!showContentSearch) {
      return;
    }

    let cancelled = false;
    const timeoutId = window.setTimeout(() => {
      setIsSearching(true);

      void runWorkspaceSearch(normalizedQuery)
        .then((matches) => {
          if (cancelled) {
            return;
          }

          setContentMatches(matches);
          setIsSearching(false);
        })
        .catch(() => {
          if (!cancelled) {
            setContentMatches([]);
            setIsSearching(false);
          }
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [normalizedQuery, showContentSearch]);

  const commandItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [
      {
        action: () => void saveActiveFile(),
        id: "command-save",
        label: "Save active file",
        meta: "Editor action",
        section: "Commands",
        shortcut: "Ctrl/Cmd+S",
      },
      {
        action: () => void compileProject(),
        id: "command-compile",
        label: "Compile project",
        meta: "Build action",
        section: "Commands",
        shortcut: "Ctrl/Cmd+Enter",
      },
      {
        action: () => void retryCompile(),
        id: "command-retry-compile",
        label: "Retry last compile",
        meta: "Run the selected compile target again",
        section: "Commands",
        shortcut: "Retry",
      },
      {
        action: () => void cancelCompile(),
        id: "command-cancel-compile",
        label: "Cancel active compile",
        meta: "Stop the currently running build",
        section: "Commands",
        shortcut: "Cancel",
      },
      {
        action: () => setAutoCompileEnabled(!autoCompileEnabled),
        id: "command-toggle-auto-compile",
        label: autoCompileEnabled
          ? "Disable auto compile"
          : "Enable auto compile",
        meta: "Toggle debounced compile-on-edit behavior",
        section: "Commands",
        shortcut: "Auto",
      },
      {
        action: () => void refreshFiles(),
        id: "command-refresh",
        label: "Refresh workspace",
        meta: "Workspace action",
        section: "Commands",
        shortcut: "R",
      },
      {
        action: () => {
          const filePath = window.prompt("New file path", "sections/results.tex");

          if (!filePath) {
            return;
          }

          void createFile(filePath);
        },
        id: "command-create-file",
        label: "Create file",
        meta: "Create a new workspace file",
        section: "Commands",
        shortcut: "New",
      },
      {
        action: () => {
          const directoryPath = window.prompt("New folder path", "sections");

          if (!directoryPath) {
            return;
          }

          void createDirectory(directoryPath);
        },
        id: "command-create-directory",
        label: "Create folder",
        meta: "Create a new workspace folder",
        section: "Commands",
        shortcut: "New",
      },
      {
        action: () => {
          if (project.exists) {
            void openFile(project.configPath);
            return;
          }

          void createFile(
            project.configPath,
            `${JSON.stringify(project.config, null, 2)}\n`
          )
            .then((created) => {
              if (created) {
                void refreshProjectConfig();
              }
            })
            .catch(() => {});
        },
        id: "command-project-config",
        label: project.exists ? "Open project config" : "Create project config",
        meta: project.configPath,
        section: "Commands",
        shortcut: "Config",
      },
      {
        action: () => openCommandPalette("files"),
        id: "command-open-file",
        label: "Open file by name",
        meta: "Switch to fuzzy file-open mode",
        section: "Commands",
        shortcut: "Ctrl/Cmd+P",
      },
    ];

    if (!normalizedQuery) {
      return items;
    }

    return items.filter(
      (item) =>
        includesQuery(item.label, normalizedQuery) ||
        includesQuery(item.meta, normalizedQuery)
    );
  }, [
    autoCompileEnabled,
    cancelCompile,
    compileProject,
    createDirectory,
    createFile,
    normalizedQuery,
    openCommandPalette,
    openFile,
    project.config,
    project.configPath,
    project.exists,
    refreshFiles,
    refreshProjectConfig,
    retryCompile,
    saveActiveFile,
    setAutoCompileEnabled,
  ]);

  const fileItems = useMemo<PaletteItem[]>(() => {
    const workspaceFiles = sourceFiles.map((file) => ({
      name: file.name,
      path: file.path,
    }));

    if (!normalizedQuery) {
      const openTabItems = openFiles
        .map((path) => workspaceFiles.find((file) => file.path === path))
        .filter((file) => file !== undefined)
        .map((file) => ({
          action: () => void openFile(file.path),
          id: `file-${file.path}`,
          label: file.name,
          meta: file.path,
          section: "Open tabs",
          shortcut: "Tab",
        }));
      const remainingFileItems = workspaceFiles
        .filter((file) => !openFiles.includes(file.path))
        .slice(0, 10)
        .map((file) => ({
          action: () => void openFile(file.path),
          id: `file-${file.path}`,
          label: file.name,
          meta: file.path,
          section: "Files",
          shortcut: "File",
        }));

      return [...openTabItems, ...remainingFileItems];
    }

    return fuzzyMatchFiles(workspaceFiles, normalizedQuery, 14).map((file) => ({
      action: () => void openFile(file.path),
      id: `file-${file.path}`,
      label: file.name,
      meta: file.path,
      section: "Files",
      shortcut: "File",
    }));
  }, [normalizedQuery, openFile, openFiles, sourceFiles]);

  const matchItems = useMemo<PaletteItem[]>(() => {
    if (!showContentSearch) {
      return [];
    }

    return contentMatches.map((match) => ({
      action: () =>
        void openFileAtPosition(match.path, {
          column: match.column,
          endColumn: match.endColumn,
          line: match.line,
        }),
      id: `match-${match.path}-${match.line}-${match.column}`,
      label: createMatchLabel(match),
      meta: `${match.path}:${match.line}`,
      section: "Matches",
      shortcut: "Jump",
    }));
  }, [contentMatches, openFileAtPosition, showContentSearch]);

  const workspaceItems = useMemo<PaletteItem[]>(() => {
    const availableWorkspaces = workspaces.filter(
      (workspace) => workspace.path !== workspacePath
    );
    const sourceCollection =
      normalizedQuery.length === 0 ? recentWorkspaces : availableWorkspaces;
    const filteredWorkspaces = sourceCollection.filter((workspace) => {
      if (!normalizedQuery) {
        return true;
      }

      return (
        includesQuery(workspace.projectName, normalizedQuery) ||
        includesQuery(workspace.path, normalizedQuery)
      );
    });

    return filteredWorkspaces.slice(0, 8).map((workspace) => ({
      action: () => void switchWorkspace(workspace.path),
      id: `workspace-${workspace.path || "__root__"}`,
      label: workspace.projectName,
      meta: workspace.path || "workspace root",
      section: "Projects",
      shortcut: "Switch",
    }));
  }, [
    normalizedQuery,
    recentWorkspaces,
    switchWorkspace,
    workspacePath,
    workspaces,
  ]);

  const items = useMemo(() => {
    if (mode === "files") {
      return fileItems;
    }

    if (!normalizedQuery) {
      return [...commandItems, ...workspaceItems, ...fileItems];
    }

    return [...fileItems, ...matchItems, ...workspaceItems, ...commandItems];
  }, [
    commandItems,
    fileItems,
    matchItems,
    mode,
    normalizedQuery,
    workspaceItems,
  ]);

  const resolvedActiveIndex =
    items.length === 0 ? 0 : Math.min(activeIndex, items.length - 1);

  function runItem(item: PaletteItem) {
    closeCommandPalette();
    item.action();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((currentIndex) =>
        items.length === 0 ? 0 : (currentIndex + 1) % items.length
      );
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((currentIndex) =>
        items.length === 0
          ? 0
          : (currentIndex - 1 + items.length) % items.length
      );
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      const activeItem = items[resolvedActiveIndex];

      if (activeItem) {
        runItem(activeItem);
      }
    }
  }

  const title = mode === "files" ? "Quick file open" : "Workspace search";
  const subtitle =
    mode === "files"
      ? "Jump between files with fuzzy matching"
      : "Search files, file contents, and editor commands";
  const placeholder =
    mode === "files"
      ? "Type a file name or path..."
      : "Search commands, file names, or text inside files...";
  const emptyLabel = mode === "files" ? FILE_MODE_EMPTY_LABEL : EMPTY_RESULTS_LABEL;
  const visibleSearchCount = showContentSearch ? matchItems.length : items.length;
  const visibleSearching = showContentSearch && isSearching;

  return (
    <div className="fixed inset-0 z-20 flex items-start justify-center bg-[rgba(11,15,20,0.56)] px-4 pt-24 backdrop-blur-sm">
      <div className="w-full max-w-3xl rounded-[24px] border border-[var(--tf-border-strong)] bg-[var(--tf-surface-strong)] p-4 shadow-[0_32px_80px_rgba(0,0,0,0.38)]">
        <div className="mb-4 flex items-center justify-between border-b border-[var(--tf-border)] pb-3">
          <div>
            <div className="text-xs uppercase tracking-[0.28em] text-[var(--tf-text-muted)]">
              {title}
            </div>
            <div className="mt-1 text-lg font-semibold text-[var(--tf-text)]">
              {subtitle}
            </div>
          </div>
          <button
            type="button"
            onClick={closeCommandPalette}
            className="rounded-full border border-[var(--tf-border)] px-3 py-1 text-sm text-[var(--tf-text-muted)] transition hover:border-[var(--tf-border-strong)] hover:text-[var(--tf-text)]"
          >
            Esc
          </button>
        </div>

        <div className="rounded-[20px] border border-[var(--tf-border)] bg-[var(--tf-surface)] px-4 py-3">
          <input
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            className="w-full bg-transparent text-base text-[var(--tf-text)] outline-none placeholder:text-[var(--tf-text-muted)]"
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
          <span className="rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2.5 py-1">
            {mode === "files" ? "Ctrl/Cmd+P" : "Ctrl/Cmd+K"}
          </span>
          <span>
            {visibleSearching
              ? "Searching file contents..."
              : `${visibleSearchCount} result${visibleSearchCount === 1 ? "" : "s"}`}
          </span>
        </div>

        <div className="mt-4 max-h-[26rem] space-y-2 overflow-y-auto pr-1">
          {items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--tf-border)] px-4 py-8 text-center text-sm text-[var(--tf-text-soft)]">
              {emptyLabel}
            </div>
          ) : (
            items.map((item, index) => {
              const previousItem = items[index - 1];
              const showSectionLabel =
                previousItem === undefined || previousItem.section !== item.section;
              const active = index === resolvedActiveIndex;

              return (
                <div key={item.id}>
                  {showSectionLabel ? (
                    <div className="mb-2 mt-1 px-1 text-[11px] uppercase tracking-[0.24em] text-[var(--tf-text-muted)]">
                      {item.section}
                    </div>
                  ) : null}

                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => runItem(item)}
                    className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left transition ${
                      active
                        ? "border-[var(--tf-border-strong)] bg-white/[0.08]"
                        : "border-[var(--tf-border)] bg-[var(--tf-surface)] hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-[var(--tf-text)]">
                        {item.label}
                      </div>
                      <div className="mt-1 truncate text-xs text-[var(--tf-text-soft)]">
                        {item.meta}
                      </div>
                    </div>
                    <span className="ml-4 shrink-0 text-xs uppercase tracking-[0.24em] text-[var(--tf-text-muted)]">
                      {item.shortcut}
                    </span>
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export default function CommandPalette() {
  const {
    ui: { commandPaletteMode, commandPaletteOpen },
  } = useWorkspace();

  if (!commandPaletteOpen) {
    return null;
  }

  return <PaletteDialog key={commandPaletteMode} mode={commandPaletteMode} />;
}

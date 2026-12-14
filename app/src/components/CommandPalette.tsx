"use client";

import {
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  type KeyboardEvent,
} from "react";
import { BookOpen, FileText, Folder, Search, X } from "lucide-react";

import {
  useWorkspace,
  type CommandPaletteMode,
} from "@/features/workspace/WorkspaceProvider";
import type { WorkspaceSearchMatch } from "@/lib/workspace/types";

type QuickOpenItem = {
  action: () => void;
  badge: string;
  id: string;
  kind: "citation" | "file" | "match" | "project";
  label: string;
  meta: string;
  score: number;
};

function normalizeQuery(value: string) {
  return value.trim().toLowerCase();
}

function scoreMatch(target: string, query: string) {
  if (!query) {
    return 1;
  }

  const lower = target.toLowerCase();

  if (lower === query) {
    return 120;
  }

  if (lower.startsWith(query)) {
    return 95;
  }

  const index = lower.indexOf(query);

  if (index >= 0) {
    return Math.max(40, 80 - index);
  }

  let cursor = 0;

  for (const ch of query) {
    const found = lower.indexOf(ch, cursor);

    if (found === -1) {
      return 0;
    }

    cursor = found + 1;
  }

  return 25;
}

function QuickOpenModal({ mode }: { mode: CommandPaletteMode }) {
  const {
    activeFile,
    bibliography,
    hasActiveProject,
    openFiles,
    sourceFiles,
    workspaces,
    actions: {
      closeCommandPalette,
      insertCitationKey,
      openCommandPalette,
      openFile,
      openFileAtPosition,
      openProjectSwitcher,
      searchWorkspace,
      switchWorkspace,
    },
  } = useWorkspace();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [contentMatches, setContentMatches] = useState<WorkspaceSearchMatch[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const normalizedQuery = normalizeQuery(query);
  const shouldSearchContent =
    hasActiveProject && mode !== "citations" && normalizedQuery.length >= 2;

  const runSearch = useEffectEvent(async (nextQuery: string) => {
    return searchWorkspace(nextQuery);
  });

  useEffect(() => {
    if (!shouldSearchContent) {
      queueMicrotask(() => {
        setContentMatches([]);
        setIsSearching(false);
      });
      return;
    }

    let cancelled = false;
    const timeoutId = window.setTimeout(() => {
      setIsSearching(true);
      void runSearch(normalizedQuery)
        .then((matches) => {
          if (!cancelled) {
            setContentMatches(matches);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setContentMatches([]);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setIsSearching(false);
          }
        });
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [normalizedQuery, shouldSearchContent]);

  const items = useMemo<QuickOpenItem[]>(() => {
    const nextItems: QuickOpenItem[] = [];

    if (!hasActiveProject) {
      for (const workspace of workspaces) {
        const nameScore = scoreMatch(workspace.projectName, normalizedQuery);
        const pathScore = scoreMatch(workspace.path, normalizedQuery);
        const baseScore = Math.max(nameScore * 1.2, pathScore);

        if (normalizedQuery && baseScore <= 0) {
          continue;
        }

        nextItems.push({
          action: () => void switchWorkspace(workspace.path),
          badge: workspace.entryFileState === "ready" ? "Project" : "Setup",
          id: `project:${workspace.path}`,
          kind: "project",
          label: workspace.projectName,
          meta: workspace.path || "workspace root",
          score: baseScore + 10,
        });
      }

      if (!normalizedQuery || scoreMatch("Open Projects create import clone", normalizedQuery) > 0) {
        nextItems.push({
          action: () => openProjectSwitcher(),
          badge: "Action",
          id: "action:open-projects",
          kind: "project",
          label: "Open Projects manager",
          meta: "Create, import, or clone a LaTeX project",
          score: 5,
        });
      }

      return nextItems
        .sort((left, right) => right.score - left.score || left.label.localeCompare(right.label))
        .slice(0, 30);
    }

    if (mode !== "citations") {
      const openSet = new Set(openFiles);

      for (const file of sourceFiles) {
        const nameScore = scoreMatch(file.name, normalizedQuery);
        const pathScore = scoreMatch(file.path, normalizedQuery);
        const baseScore = Math.max(nameScore * 1.2, pathScore);

        if (normalizedQuery && baseScore <= 0) {
          continue;
        }

        const bonus =
          file.path === activeFile ? 15 : openSet.has(file.path) ? 8 : 0;

        nextItems.push({
          action: () => void openFile(file.path),
          badge: file.path === activeFile ? "Active" : openSet.has(file.path) ? "Open" : "File",
          id: `file:${file.path}`,
          kind: "file",
          label: file.name,
          meta: file.path,
          score: baseScore + bonus,
        });
      }

      for (const match of contentMatches.slice(0, 12)) {
        nextItems.push({
          action: () =>
            void openFileAtPosition(match.path, {
              column: match.column,
              endColumn: match.endColumn,
              line: match.line,
            }),
          badge: `L${match.line}`,
          id: `match:${match.path}:${match.line}:${match.column}`,
          kind: "match",
          label: match.preview,
          meta: `${match.path}:${match.line}`,
          score: 35,
        });
      }
    }

    if (mode !== "files") {
      for (const entry of bibliography.entries) {
        const haystack = [
          entry.citationKey,
          entry.title ?? "",
          entry.authors.join(" "),
          entry.year ?? "",
        ].join(" ");
        const matchScore = scoreMatch(haystack, normalizedQuery);

        if (normalizedQuery && matchScore <= 0) {
          continue;
        }

        nextItems.push({
          action: () => {
            insertCitationKey(entry.citationKey);
          },
          badge: "Cite",
          id: `cite:${entry.citationKey}:${entry.path}:${entry.line}`,
          kind: "citation",
          label: entry.citationKey,
          meta: [entry.title, entry.authors[0], entry.year]
            .filter(Boolean)
            .join(" · ") || entry.path,
          score: mode === "citations" ? matchScore + 20 : matchScore,
        });
      }
    }

    return nextItems
      .sort((left, right) => right.score - left.score || left.label.localeCompare(right.label))
      .slice(0, 30);
  }, [
    activeFile,
    bibliography.entries,
    contentMatches,
    hasActiveProject,
    insertCitationKey,
    mode,
    normalizedQuery,
    openFile,
    openFileAtPosition,
    openFiles,
    openProjectSwitcher,
    sourceFiles,
    switchWorkspace,
    workspaces,
  ]);

  const resolvedActiveIndex =
    items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0;

  function runItem(item: QuickOpenItem) {
    closeCommandPalette();
    item.action();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeCommandPalette();
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) =>
        items.length > 0 ? (current + 1) % items.length : 0
      );
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) =>
        items.length > 0 ? (current - 1 + items.length) % items.length : 0
      );
      return;
    }

    if (event.key === "Enter" && items[resolvedActiveIndex]) {
      event.preventDefault();
      runItem(items[resolvedActiveIndex]);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick open"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          closeCommandPalette();
        }
      }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 px-4 pt-20 backdrop-blur-sm"
    >
      <div className="w-full max-w-xl overflow-hidden rounded-[16px] border border-[var(--tf-border-strong)] bg-[rgba(15,19,26,0.98)] shadow-[0_32px_90px_rgba(0,0,0,0.6)]">
        <div className="flex items-center gap-2 border-b border-[var(--tf-border)] px-3.5 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-[var(--tf-text-muted)]" />
          <input
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              !hasActiveProject
                ? "Open a project from this workspace…"
                : mode === "citations"
                  ? "Search citations to insert…"
                  : mode === "files"
                    ? "Jump to file or text in project…"
                    : "Quick open: files, text search, or citations…"
            }
            className="min-w-0 flex-1 bg-transparent text-sm text-[var(--tf-text)] outline-none placeholder:text-[var(--tf-text-muted)]"
          />
          <div className="flex items-center gap-1 rounded-lg border border-[var(--tf-border)] bg-white/[0.02] p-0.5 text-[10px]">
            {(
              [
                { id: "all", label: "All" },
                { id: "files", label: "Files" },
                { id: "citations", label: "Citations" },
              ] as const
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => {
                  openCommandPalette(option.id);
                  setActiveIndex(0);
                }}
                className={`rounded-md px-2 py-0.5 transition ${
                  mode === option.id
                    ? "bg-[rgba(231,145,58,0.16)] text-[var(--tf-accent)]"
                    : "text-[var(--tf-text-muted)] hover:text-[var(--tf-text)]"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={closeCommandPalette}
            aria-label="Close quick open"
            className="rounded-md p-1 text-[var(--tf-text-muted)] transition hover:bg-white/[0.06] hover:text-[var(--tf-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-[var(--tf-text-muted)]">
              {isSearching
                ? "Searching project files…"
                : "No matching files, text lines, or citations found."}
            </div>
          ) : (
            items.map((item, index) => {
              const isSelected = index === resolvedActiveIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => runItem(item)}
                  className={`flex w-full items-center justify-between gap-3 rounded-[10px] px-3 py-2 text-left transition ${
                    isSelected
                      ? "bg-[rgba(231,145,58,0.14)] text-white"
                      : "text-[var(--tf-text)] hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {item.kind === "project" ? (
                      <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--tf-accent)]" />
                    ) : item.kind === "citation" ? (
                      <BookOpen className="h-3.5 w-3.5 shrink-0 text-[var(--tf-accent)]" />
                    ) : item.kind === "match" ? (
                      <Search className="h-3.5 w-3.5 shrink-0 text-[var(--tf-text-muted)]" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--tf-text-muted)]" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium">{item.label}</div>
                      <div className="truncate text-[11px] text-[var(--tf-text-muted)]">
                        {item.meta}
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md border border-[var(--tf-border)] bg-white/[0.03] px-1.5 py-0.5 text-[10px] uppercase tracking-[0.12em] text-[var(--tf-text-soft)]">
                    {item.badge}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--tf-border)] px-3.5 py-1.5 text-[10px] text-[var(--tf-text-muted)]">
          <span>↑↓ navigate · Enter open/insert · Esc close</span>
          <span>Ctrl/Cmd+P files · Ctrl/Cmd+K quick open</span>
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

  return <QuickOpenModal key={commandPaletteMode} mode={commandPaletteMode} />;
}

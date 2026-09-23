"use client";

import {
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  type KeyboardEvent,
} from "react";

import {
  useWorkspace,
  type CommandPaletteMode,
} from "@/features/workspace/WorkspaceProvider";
import {
  createLlmLatexExport,
  createReadableLatexExport,
} from "@/lib/latex-export";
import type {
  BibliographyEntry,
  GitCommit,
  WorkspaceSearchMatch,
  WorkspaceProject,
} from "@/lib/workspace/types";

type PaletteItem = {
  action: () => void;
  id: string;
  label: string;
  meta: string;
  priority?: number;
  section: string;
  shortcut: string;
  searchText?: string;
};

type PaletteCommandGroup = {
  id: string;
  items: PaletteItem[];
  label: string;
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

const EMPTY_RESULTS_LABEL = "No matching files, content, or commands.";
const CITATION_MODE_EMPTY_LABEL = "No matching citations in this workspace.";
const FILE_MODE_EMPTY_LABEL = "No matching files in this workspace.";
const HISTORY_WORKFLOW_EVENT = "texforge:history-workflow";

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

function createPaletteItem(input: PaletteItem): PaletteItem {
  return input;
}

function createCommandGroup(
  id: string,
  label: string,
  items: PaletteItem[]
): PaletteCommandGroup {
  return {
    id,
    items,
    label,
  };
}

function scorePaletteItem(item: PaletteItem, query: string) {
  if (!query) {
    return item.priority ?? 0;
  }

  return Math.max(
    fuzzyScore(item.label, query) ?? Number.NEGATIVE_INFINITY,
    fuzzyScore(item.meta, query) ?? Number.NEGATIVE_INFINITY,
    fuzzyScore(item.section, query) ?? Number.NEGATIVE_INFINITY,
    fuzzyScore(item.searchText ?? "", query) ?? Number.NEGATIVE_INFINITY
  );
}

function rankPaletteItems(items: PaletteItem[], query: string, limit?: number) {
  const rankedItems = !query
    ? [...items].sort((left, right) => (right.priority ?? 0) - (left.priority ?? 0))
    : items
        .map((item) => ({
          ...item,
          score: scorePaletteItem(item, query),
        }))
        .filter((item) => Number.isFinite(item.score))
        .sort((left, right) => {
          if (right.score !== left.score) {
            return right.score - left.score;
          }

          return left.label.localeCompare(right.label);
        });

  return limit ? rankedItems.slice(0, limit) : rankedItems;
}

function rankCommandGroups(groups: PaletteCommandGroup[], query: string) {
  return groups.flatMap((group) =>
    rankPaletteItems(group.items, query).map((item) => ({
      ...item,
      section: group.label,
    }))
  );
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
    ...entry.attachments.map((attachment) => attachment.label ?? attachment.target),
  ]
    .filter(
      (value): value is string =>
        typeof value === "string" && value.length > 0
    )
    .join(" ");
}

function fuzzyMatchCitations(
  entries: BibliographyEntry[],
  query: string,
  limit: number
) {
  if (!query) {
    return entries
      .slice()
      .sort((left, right) => left.citationKey.localeCompare(right.citationKey))
      .slice(0, limit);
  }

  return entries
    .map((entry) => ({
      ...entry,
      score: Math.max(
        fuzzyScore(entry.citationKey, query) ?? Number.NEGATIVE_INFINITY,
        fuzzyScore(createCitationSearchText(entry), query) ??
          Number.NEGATIVE_INFINITY
      ),
    }))
    .filter((entry) => Number.isFinite(entry.score))
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }

      return left.citationKey.localeCompare(right.citationKey);
    })
    .slice(0, limit);
}

function createMatchLabel(match: WorkspaceSearchMatch) {
  return match.preview || `${match.name} line ${match.line}`;
}

function createCitationLabel(entry: BibliographyEntry) {
  return entry.title ? `${entry.citationKey} - ${entry.title}` : entry.citationKey;
}

function createCitationMeta(entry: BibliographyEntry) {
  const author = entry.authors[0] ?? "Unknown author";
  const year = entry.year ?? "n.d.";
  const publication = entry.publication ? `, ${entry.publication}` : "";
  const tags =
    entry.tags.length > 0 ? ` | tags: ${entry.tags.slice(0, 2).join(", ")}` : "";
  const collections =
    entry.collections.length > 0
      ? ` | collections: ${entry.collections.slice(0, 2).join(", ")}`
      : "";

  return `${author}, ${year}${publication}${tags}${collections} (${entry.path}:${entry.line})`;
}

function createWorkspaceMeta(workspace: WorkspaceProject) {
  const metadata = [
    workspace.path || "workspace root",
    workspace.mainFile ? `main ${workspace.mainFile}` : "no main file",
    workspace.hasGitRepository ? "git" : "no git",
    `${workspace.bibliographySources.length} bib`,
    workspace.entryFileState,
  ];

  if (workspace.lastOpenedAt) {
    metadata.push(
      `opened ${new Intl.DateTimeFormat(undefined, {
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        month: "short",
      }).format(new Date(workspace.lastOpenedAt))}`
    );
  }

  return metadata.join(" • ");
}

async function copyTextToClipboard(value: string) {
  if (typeof navigator === "undefined" || !navigator.clipboard) {
    return;
  }

  await navigator.clipboard.writeText(value);
}

function downloadBrowserAsset(url: string) {
  if (typeof document === "undefined") {
    return;
  }

  const link = document.createElement("a");
  link.href = url;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function createCommitChoiceLabel(commit: GitCommit) {
  return `${commit.shortHash} - ${commit.subject}`;
}

function dispatchHistoryWorkflowRequest(detail: HistoryWorkflowRequest) {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(new CustomEvent(HISTORY_WORKFLOW_EVENT, { detail }));
}

function PaletteDialog({ mode }: { mode: CommandPaletteMode }) {
  const {
    activeFile,
    autoCompileEnabled,
    bibliography,
    compileTarget,
    content,
    git,
    openFiles,
    project,
    recentWorkspaces,
    reviewThreads,
    sourceFiles,
    workspacePath,
    workspaces,
    actions: {
      cancelCompile,
      closeCommandPalette,
      checkoutGitReference,
      compileProject,
      commitGitChanges,
      createDirectory,
      createFile,
      createWorkspaceProject,
      importWorkspaceProject,
      fetchGitRepository,
      insertCitationKey,
      openCommandPalette,
      openProjectSwitcher,
      openSettings,
      openFile,
      openFileAtPosition,
      pullGitRepository,
      pushGitRepository,
      requestChoice,
      requestTextInput,
      refreshBibliographyIndex,
      refreshFiles,
      refreshGitRepository,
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

  async function pickHistoryCommit(title: string) {
    let commits = git.commits;

    if (!git.isRepository || git.commits.length === 0) {
      commits = (await refreshGitRepository()).commits;
    }

    const commitChoices = commits.slice(0, 12).map((commit) => ({
      label: createCommitChoiceLabel(commit),
      value: commit.hash,
    }));

    if (commitChoices.length === 0) {
      return null;
    }

    return requestChoice({
      choices: commitChoices,
      message: "Choose the history point to use.",
      title,
    });
  }

  const runHistoryWorkflow = useEffectEvent(
    async (action: HistoryWorkflowAction, path?: string) => {
      const reference = await pickHistoryCommit(
        action === "browse"
          ? "Browse past version"
          : action === "compare-file"
            ? "Compare current file with history"
            : action === "compare-project"
              ? "Compare project with history"
              : action === "restore-file"
                ? "Restore current file from history"
                : "Restore project from history"
      );

      if (!reference) {
        return;
      }

      dispatchHistoryWorkflowRequest({
        action,
        path,
        reference,
      });
    }
  );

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

  const commandGroups = useMemo<PaletteCommandGroup[]>(() => {
    const editorCommands = [
      createPaletteItem({
        action: () => void saveActiveFile(),
        id: "command-save",
        label: "Save active file",
        meta: activeFile || "Editor action",
        priority: 80,
        searchText: "editor write persist sync",
        section: "Editor",
        shortcut: "Ctrl/Cmd+S",
      }),
      createPaletteItem({
        action: () => openCommandPalette("files"),
        id: "command-open-file",
        label: "Open file by name",
        meta: "Switch to fuzzy file-open mode",
        priority: 72,
        searchText: "quick open goto navigation file",
        section: "Editor",
        shortcut: "Ctrl/Cmd+P",
      }),
      createPaletteItem({
        action: () => {
          void requestTextInput({
            confirmLabel: "Create",
            defaultValue: "sections/results.tex",
            title: "New file path",
          }).then((filePath) => {
            if (!filePath) {
              return;
            }

            void createFile(filePath);
          });
        },
        id: "command-create-file",
        label: "Create file",
        meta: "Create a new workspace file",
        priority: 30,
        searchText: "new source tex bib",
        section: "Editor",
        shortcut: "New",
      }),
      createPaletteItem({
        action: () => {
          void requestTextInput({
            confirmLabel: "Create",
            defaultValue: "sections",
            title: "New folder path",
          }).then((directoryPath) => {
            if (!directoryPath) {
              return;
            }

            void createDirectory(directoryPath);
          });
        },
        id: "command-create-directory",
        label: "Create folder",
        meta: "Create a new workspace folder",
        priority: 20,
        searchText: "new directory folder",
        section: "Editor",
        shortcut: "New",
      }),
      createPaletteItem({
        action: () => openProjectSwitcher(),
        id: "command-open-project-switcher",
        label: "Open project switcher",
        meta: "Browse and manage local TeXForge projects",
        priority: 52,
        searchText: "projects workspace switcher create import rename archive",
        section: "Workspace",
        shortcut: "Projects",
      }),
      createPaletteItem({
        action: () => {
          void (async () => {
            const projectPath = await requestTextInput({
              confirmLabel: "Next",
              defaultValue: "projects/new-paper",
              title: "New project path",
            });

            if (!projectPath) {
              return;
            }

            const projectName = await requestTextInput({
              confirmLabel: "Next",
              defaultValue: "New Paper",
              title: "Project name",
            });
            const template = await requestChoice({
              choices: [
                { label: "Article", value: "article" },
                { label: "Report", value: "report" },
                { label: "Beamer", value: "beamer" },
                { label: "Empty", value: "empty" },
              ],
              title: "Project template",
            });

            if (!template) {
              return;
            }

            void createWorkspaceProject({
              path: projectPath,
              projectName: projectName ?? undefined,
              template,
            });
          })();
        },
        id: "command-create-project",
        label: "Create project",
        meta: "Create a new workspace project from a starter template",
        priority: 36,
        searchText: "new project workspace article report beamer template",
        section: "Editor",
        shortcut: "Project",
      }),
      createPaletteItem({
        action: () => {
          void (async () => {
            const projectPath = await requestTextInput({
              confirmLabel: "Next",
              defaultValue: "projects/existing-paper",
              title: "Existing project path",
            });

            if (!projectPath) {
              return;
            }

            const projectName = await requestTextInput({
              confirmLabel: "Import",
              defaultValue: "",
              title: "Project name override",
            });

            void importWorkspaceProject({
              path: projectPath,
              projectName: projectName?.trim() ? projectName : undefined,
            });
          })();
        },
        id: "command-import-project",
        label: "Import project",
        meta: "Register an existing folder inside the mounted projects root",
        priority: 35,
        searchText: "import existing project folder workspace tex latex",
        section: "Editor",
        shortcut: "Import",
      }),
    ];

    const compileCommands = [
      createPaletteItem({
        action: () => void compileProject(),
        id: "command-compile",
        label: "Compile current target",
        meta: compileTarget,
        priority: 90,
        searchText: "compile latex latexmk pdf",
        section: "Compile",
        shortcut: "Ctrl/Cmd+Enter",
      }),
      createPaletteItem({
        action: () => void retryCompile(),
        id: "command-retry-compile",
        label: "Retry last compile",
        meta: "Run the selected compile target again",
        priority: 45,
        searchText: "compile rerun latex pdf",
        section: "Compile",
        shortcut: "Retry",
      }),
      createPaletteItem({
        action: () => void cancelCompile(),
        id: "command-cancel-compile",
        label: "Cancel active compile",
        meta: "Stop the currently running compile",
        priority: 40,
        searchText: "compile stop latexmk",
        section: "Compile",
        shortcut: "Cancel",
      }),
      createPaletteItem({
        action: () => setAutoCompileEnabled(!autoCompileEnabled),
        id: "command-toggle-auto-compile",
        label: autoCompileEnabled
          ? "Disable auto compile"
          : "Enable auto compile",
        meta: "Toggle debounced compile-on-edit behavior",
        priority: 38,
        searchText: "compile automatic debounce",
        section: "Compile",
        shortcut: "Auto",
      }),
    ];

    const workspaceCommands = [
      createPaletteItem({
        action: () => void refreshFiles(),
        id: "command-refresh",
        label: "Refresh workspace",
        meta: "Workspace action",
        priority: 55,
        searchText: "reload files tree",
        section: "Workspace",
        shortcut: "R",
      }),
      createPaletteItem({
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
        priority: 42,
        searchText: "texforge json settings configuration",
        section: "Workspace",
        shortcut: "Config",
      }),
    ];

    const exportCommands = [
      createPaletteItem({
        action: () => {
          if (!activeFile) {
            return;
          }

          void copyTextToClipboard(
            createReadableLatexExport(content, "markdown", {
              exportConfig: project.config.export,
              reviewThreads: reviewThreads.filter(
                (thread) => thread.path === activeFile && thread.line !== null
              ),
            })
          );
        },
        id: "command-export-copy-markdown",
        label: "Copy as Markdown",
        meta: activeFile || "No active file",
        priority: 62,
        searchText: "export copy markdown active file llm handoff",
        section: "Export",
        shortcut: "Copy",
      }),
      createPaletteItem({
        action: () => {
          if (!activeFile) {
            return;
          }

          void copyTextToClipboard(
            createReadableLatexExport(content, "plain", {
              exportConfig: project.config.export,
              reviewThreads: reviewThreads.filter(
                (thread) => thread.path === activeFile && thread.line !== null
              ),
            })
          );
        },
        id: "command-export-copy-plain",
        label: "Copy as plain text",
        meta: activeFile || "No active file",
        priority: 61,
        searchText: "export copy plain text active file llm handoff",
        section: "Export",
        shortcut: "Copy",
      }),
      createPaletteItem({
        action: () => {
          if (!activeFile) {
            return;
          }

          void copyTextToClipboard(
            createLlmLatexExport(content, {
              exportConfig: project.config.export,
              filePath: activeFile,
              projectName: project.config.projectName,
              reviewThreads: reviewThreads.filter(
                (thread) => thread.path === activeFile && thread.line !== null
              ),
            })
          );
        },
        id: "command-export-copy-llm-file",
        label: "Copy LLM export",
        meta: activeFile || "No active file",
        priority: 60,
        searchText: "export copy llm prompt handoff active file markdown",
        section: "Export",
        shortcut: "LLM",
      }),
      createPaletteItem({
        action: () => downloadBrowserAsset("/api/export?mode=llm-bundle"),
        id: "command-export-llm-bundle",
        label: "Export LLM bundle",
        meta: `${project.config.projectName} project bundle`,
        priority: 59,
        searchText: "export llm bundle project overview content citations handoff zip",
        section: "Export",
        shortcut: "ZIP",
      }),
      createPaletteItem({
        action: () =>
          downloadBrowserAsset("/api/export?mode=llm-bundle&includeRawSource=true"),
        id: "command-export-llm-source-bundle",
        label: "Export LLM bundle with source",
        meta: "Includes raw-source appendix",
        priority: 57,
        searchText: "export llm bundle raw source appendix project zip",
        section: "Export",
        shortcut: "Source",
      }),
    ];

    const settingsCommands = [
      createPaletteItem({
        action: () => openSettings(),
        id: "command-open-settings",
        label: "Open Settings",
        meta: "Project, editor, export, preview, bibliography, Git, and review settings",
        priority: 74,
        searchText: "preferences configuration options setup",
        section: "Settings",
        shortcut: "Settings",
      }),
      createPaletteItem({
        action: () => openSettings("git"),
        id: "command-settings-git-identity",
        label: "Open Git identity settings",
        meta: git.identityConfigured
          ? `${git.userName ?? "Git user"} <${git.userEmail ?? ""}>`
          : "Configure commit author identity",
        priority: 58,
        searchText: "settings git identity author user name email remote scm",
        section: "Settings",
        shortcut: "Git",
      }),
      createPaletteItem({
        action: () => openSettings("bibliography"),
        id: "command-settings-zotero",
        label: "Open Zotero settings",
        meta: project.config.bibliography.zotero.libraryLabel ?? "Configure Zotero library",
        priority: 56,
        searchText: "settings bibliography zotero citations library api collection preview",
        section: "Settings",
        shortcut: "Zotero",
      }),
      createPaletteItem({
        action: () => openSettings("preview"),
        id: "command-settings-compile-target",
        label: "Open compile target settings",
        meta: compileTarget || "Choose compile target and preview output",
        priority: 54,
        searchText: "settings preview compile target pdf latex output auto compile",
        section: "Settings",
        shortcut: "Compile",
      }),
      createPaletteItem({
        action: () => openSettings("editor"),
        id: "command-settings-editor",
        label: "Open editor preferences",
        meta: "Word suggestions and editing behavior",
        priority: 53,
        searchText: "settings editor preferences autocomplete suggestions writing word",
        section: "Settings",
        shortcut: "Editor",
      }),
      createPaletteItem({
        action: () => openSettings("export"),
        id: "command-settings-export",
        label: "Open export settings",
        meta: "Figures, tables, equations, comments, and code blocks",
        priority: 52,
        searchText: "settings export markdown plain text llm handoff figures tables equations comments code",
        section: "Settings",
        shortcut: "Export",
      }),
      createPaletteItem({
        action: () => openSettings("project"),
        id: "command-settings-project",
        label: "Open project settings",
        meta: workspacePath || "workspace root",
        priority: 50,
        searchText: "settings project workspace config persistence main file",
        section: "Settings",
        shortcut: "Project",
      }),
      createPaletteItem({
        action: () => openSettings("review"),
        id: "command-settings-review",
        label: "Open review settings",
        meta: "Review counts and thread storage",
        priority: 44,
        searchText: "settings review comments notes threads storage feedback",
        section: "Settings",
        shortcut: "Review",
      }),
    ];

    const bibliographyCommands = [
      createPaletteItem({
        action: () => openCommandPalette("citations"),
        id: "command-search-citations",
        label: "Search citations",
        meta: `${bibliography.totalEntries} indexed citation${
          bibliography.totalEntries === 1 ? "" : "s"
        }`,
        priority: 70,
        searchText: "bibliography references cite citation bibtex",
        shortcut: "Cite",
        section: "Bibliography",
      }),
      createPaletteItem({
        action: () => void refreshBibliographyIndex(),
        id: "command-refresh-bibliography",
        label: "Refresh bibliography index",
        meta: `${bibliography.totalIssues} issue${
          bibliography.totalIssues === 1 ? "" : "s"
        }`,
        priority: 32,
        searchText: "bibliography references cite citation bibtex validate",
        section: "Bibliography",
        shortcut: "Index",
      }),
    ];

    const gitCommands = [
      createPaletteItem({
        action: () => void refreshGitRepository(),
        id: "command-git-refresh",
        label: "Refresh Git status",
        meta: git.isRepository
          ? `${git.stagedChanges.length} staged, ${git.unstagedChanges.length} unstaged`
          : "No Git repository",
        priority: 35,
        searchText: "git scm changes branch",
        section: "Git",
        shortcut: "Git",
      }),
      createPaletteItem({
        action: () => {
          void requestTextInput({
            confirmLabel: "Commit",
            defaultValue: "Update project",
            title: "Commit message",
          }).then((message) => {
            if (!message) {
              return;
            }

            void commitGitChanges(message);
          });
        },
        id: "command-git-commit",
        label: "Commit staged changes",
        meta: `${git.stagedChanges.length} staged change${
          git.stagedChanges.length === 1 ? "" : "s"
        }`,
        priority: 34,
        searchText: "git scm save commit",
        section: "Git",
        shortcut: "Commit",
      }),
      createPaletteItem({
        action: () => {
          void requestTextInput({
            confirmLabel: "Checkout",
            defaultValue: git.currentBranch ?? "",
            title: "Checkout branch or ref",
          }).then((reference) => {
            if (!reference || reference === git.currentBranch) {
              return;
            }

            void checkoutGitReference(reference);
          });
        },
        id: "command-git-checkout",
        label: "Checkout branch or ref",
        meta: git.currentBranch ?? "Detached HEAD",
        priority: 33,
        searchText: "git scm branch switch checkout",
        section: "Git",
        shortcut: "Branch",
      }),
      createPaletteItem({
        action: () => void fetchGitRepository(),
        id: "command-git-fetch",
        label: "Fetch remote changes",
        meta: `${git.remotes.length} configured remote${
          git.remotes.length === 1 ? "" : "s"
        }`,
        priority: 28,
        searchText: "git scm remote network",
        section: "Git",
        shortcut: "Fetch",
      }),
      createPaletteItem({
        action: () => void pullGitRepository(),
        id: "command-git-pull",
        label: "Pull remote changes",
        meta: `${git.behind} commit${git.behind === 1 ? "" : "s"} behind`,
        priority: 27,
        searchText: "git scm remote sync",
        section: "Git",
        shortcut: "Pull",
      }),
      createPaletteItem({
        action: () => void pushGitRepository(),
        id: "command-git-push",
        label: "Push local commits",
        meta: `${git.ahead} commit${git.ahead === 1 ? "" : "s"} ahead`,
        priority: 26,
        searchText: "git scm remote publish",
        section: "Git",
        shortcut: "Push",
      }),
    ];

    const historyCommands = [
      createPaletteItem({
        action: () => void runHistoryWorkflow("browse"),
        id: "command-history-browse",
        label: "Browse past version",
        meta: git.isRepository
          ? `${git.commits.length} recent commit${git.commits.length === 1 ? "" : "s"}`
          : "No Git repository",
        priority: 47,
        searchText: "history git browse past version snapshot time travel",
        section: "History",
        shortcut: "Browse",
      }),
      createPaletteItem({
        action: () => {
          if (!activeFile) {
            return;
          }

          void runHistoryWorkflow("compare-file", activeFile);
        },
        id: "command-history-compare-file",
        label: "Compare current file with history",
        meta: activeFile || "No active file",
        priority: 46,
        searchText: "history git compare current file diff past version",
        section: "History",
        shortcut: "Diff",
      }),
      createPaletteItem({
        action: () => void runHistoryWorkflow("compare-project"),
        id: "command-history-compare-project",
        label: "Compare project with history",
        meta: "Compare all tracked files against a past commit",
        priority: 45,
        searchText: "history git compare project diff all files past version",
        section: "History",
        shortcut: "Diff",
      }),
      createPaletteItem({
        action: () => {
          if (!activeFile) {
            return;
          }

          void runHistoryWorkflow("restore-file", activeFile);
        },
        id: "command-history-restore-file",
        label: "Restore current file from history",
        meta: activeFile || "No active file",
        priority: 18,
        searchText: "history git restore current file recover past version",
        section: "History",
        shortcut: "Restore",
      }),
      createPaletteItem({
        action: () => void runHistoryWorkflow("restore-project"),
        id: "command-history-restore-project",
        label: "Restore project from history",
        meta: "Restore tracked files after creating a safety snapshot",
        priority: 12,
        searchText: "history git restore project recover snapshot safety",
        section: "History",
        shortcut: "Restore",
      }),
    ];

    const navigationCommands = [
      createPaletteItem({
        action: () => openCommandPalette("files"),
        id: "command-navigation-files",
        label: "Navigate to file",
        meta: "Open fuzzy file navigation",
        priority: 50,
        searchText: "go jump open quick",
        section: "Navigation",
        shortcut: "Files",
      }),
      createPaletteItem({
        action: () => openCommandPalette("citations"),
        id: "command-navigation-citations",
        label: "Navigate citations",
        meta: "Search bibliography entries",
        priority: 48,
        searchText: "go jump cite references",
        section: "Navigation",
        shortcut: "Cite",
      }),
      createPaletteItem({
        action: () => void openFile(compileTarget),
        id: "command-navigation-compile-target",
        label: "Open compile target",
        meta: compileTarget,
        priority: 16,
        searchText: "main root tex source",
        section: "Navigation",
        shortcut: "Target",
      }),
    ];

    return [
      createCommandGroup("editor", "Editor", editorCommands),
      createCommandGroup("compile", "Compile", compileCommands),
      createCommandGroup("workspace", "Workspace", workspaceCommands),
      createCommandGroup("export", "Export", exportCommands),
      createCommandGroup("settings", "Settings", settingsCommands),
      createCommandGroup("bibliography", "Bibliography", bibliographyCommands),
      createCommandGroup("git", "Git", gitCommands),
      createCommandGroup("history", "History", historyCommands),
      createCommandGroup("navigation", "Navigation", navigationCommands),
    ];
  }, [
    activeFile,
    autoCompileEnabled,
    bibliography.totalIssues,
    cancelCompile,
    checkoutGitReference,
    compileProject,
    compileTarget,
    commitGitChanges,
    content,
    createDirectory,
    createFile,
    createWorkspaceProject,
    importWorkspaceProject,
    bibliography.totalEntries,
    fetchGitRepository,
    git.ahead,
    git.behind,
    git.commits.length,
    git.currentBranch,
    git.identityConfigured,
    git.isRepository,
    git.remotes.length,
    git.stagedChanges.length,
    git.unstagedChanges.length,
    git.userEmail,
    git.userName,
    openCommandPalette,
    openProjectSwitcher,
    openSettings,
    openFile,
    project.config,
    project.configPath,
    project.exists,
    project.config.bibliography.zotero.libraryLabel,
    pullGitRepository,
    pushGitRepository,
    requestChoice,
    requestTextInput,
    reviewThreads,
    refreshBibliographyIndex,
    refreshFiles,
    refreshGitRepository,
    refreshProjectConfig,
    retryCompile,
    saveActiveFile,
    setAutoCompileEnabled,
    workspacePath,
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

  const citationItems = useMemo<PaletteItem[]>(() => {
    return fuzzyMatchCitations(
      bibliography.entries,
      normalizedQuery,
      mode === "citations" ? 24 : 8
    ).map((entry) => ({
      action: () => {
        insertCitationKey(entry.citationKey);
      },
      id: `citation-${entry.path}-${entry.citationKey}`,
      label: createCitationLabel(entry),
      meta: createCitationMeta(entry),
      section: "Citations",
      shortcut: "Insert",
    }));
  }, [bibliography.entries, insertCitationKey, mode, normalizedQuery]);

  const workspaceItems = useMemo<PaletteItem[]>(() => {
    const availableWorkspaces = workspaces.filter(
      (workspace) => workspace.path !== workspacePath
    );
    const sourceCollection =
      normalizedQuery.length === 0 ? recentWorkspaces : availableWorkspaces;

    return rankPaletteItems(
      sourceCollection.map((workspace) => ({
        action: () => void switchWorkspace(workspace.path),
        id: `workspace-${workspace.path || "__root__"}`,
        label: workspace.projectName,
        meta: createWorkspaceMeta(workspace),
        priority:
          (workspace.hasConfig ? 8 : 0) +
          (workspace.entryFileState === "ready" ? 4 : 0) +
          (workspace.hasGitRepository ? 2 : 0),
        searchText: `${workspace.projectName} ${workspace.path} ${
          workspace.mainFile ?? ""
        } ${workspace.bibliographySources.join(" ")} ${workspace.entryFileState} ${
          workspace.hasGitRepository ? "git repository" : "no git"
        }`,
        section: "Projects",
        shortcut: "Switch",
      })),
      normalizedQuery,
      8
    );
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

    if (mode === "citations") {
      return citationItems;
    }

    if (!normalizedQuery) {
      return [
        ...rankCommandGroups(commandGroups, ""),
        ...workspaceItems,
        ...fileItems,
      ];
    }

    return [
      ...citationItems,
      ...fileItems,
      ...matchItems,
      ...workspaceItems,
      ...rankCommandGroups(commandGroups, normalizedQuery),
    ];
  }, [
    citationItems,
    commandGroups,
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

  const title =
    mode === "files"
      ? "Quick file open"
      : mode === "citations"
        ? "Citation search"
        : "Workspace search";
  const subtitle =
    mode === "files"
      ? "Jump between files with fuzzy matching"
      : mode === "citations"
        ? "Search indexed bibliography entries"
      : "Search files, file contents, and editor commands";
  const placeholder =
    mode === "files"
      ? "Type a file name or path..."
      : mode === "citations"
        ? "Search citation keys, titles, authors, years, or venues..."
      : "Search commands, file names, or text inside files...";
  const emptyLabel =
    mode === "files"
      ? FILE_MODE_EMPTY_LABEL
      : mode === "citations"
        ? CITATION_MODE_EMPTY_LABEL
        : EMPTY_RESULTS_LABEL;
  const visibleSearchCount = items.length;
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
            {mode === "files"
              ? "Ctrl/Cmd+P"
              : mode === "citations"
                ? "Cite"
                : "Ctrl/Cmd+K"}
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

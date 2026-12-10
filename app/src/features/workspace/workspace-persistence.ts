export const AUTO_COMPILE_STORAGE_KEY = "texforge.auto-compile";
export const RECENT_WORKSPACES_STORAGE_KEY = "texforge.recent-workspaces";
export const EXPANDED_DIRECTORIES_STORAGE_KEY = "texforge.expanded-directories";
export const SIDEBAR_TAB_STORAGE_KEY = "texforge.sidebar-tab";
export const PDF_PREVIEW_STATE_STORAGE_KEY = "texforge.pdf-preview-state";
export const PANEL_COLLAPSE_STORAGE_KEY = "texforge.panel-collapse-state";
export const WORD_SUGGESTIONS_STORAGE_KEY = "texforge.editor.word-suggestions";
export const CITATION_PREVIEW_LIMIT_STORAGE_KEY = "texforge.citations.preview-limit";
export const ZOTERO_PREVIEW_LIMIT_STORAGE_KEY = "texforge.zotero.preview-limit";
export const EDITOR_SESSION_STORAGE_KEY = "texforge.editor-session-state";
export const EDITOR_VIEW_STATE_STORAGE_KEY = "texforge.editor-view-state";
export const SHOW_BUILD_FILES_STORAGE_KEY = "texforge.explorer.show-build-files";

export const PANEL_LAYOUT_STORAGE_KEYS = {
  horizontal: "texforge-shell-horizontal-v2",
  vertical: "texforge-shell-vertical",
  workbench: "texforge-shell-workbench-v4",
} as const;

export type PersistenceRule = {
  detail: string;
  label: string;
  scope: string;
};

export const PERSISTENCE_RULES: PersistenceRule[] = [
  {
    detail:
      "Main file, build defaults, and Zotero export/library settings are saved with the project and follow the repository.",
    label: "Project config",
    scope: "texforge.json inside the active project",
  },
  {
    detail:
      "The active project is remembered through a browser cookie, and TeXForge falls back to the most recently opened valid project when that selection is gone.",
    label: "Last-opened project",
    scope: "browser cookie + workspace registry on the server",
  },
  {
    detail:
      "Panel sizes, collapsed panels, explorer tab, expanded folders, open tabs, active file, editor cursor/scroll position, PDF view state, recent projects, auto compile, and editor word suggestions stay on this browser only.",
    label: "Workbench preferences",
    scope: "browser local storage",
  },
  {
    detail:
      "Local identity is written into the repository config. Global identity is stored in the current container user profile and may disappear after a rebuild unless that home directory is persisted.",
    label: "Git identity",
    scope: "repo-local or container-global Git config",
  },
];

export function describeGitIdentityPersistence(scope: "global" | "local") {
  return scope === "local"
    ? "Saved in this repository and carried with the project."
    : "Saved for the current container user and may reset after a rebuild.";
}

export function normalizeWorkspaceStorageKey(workspacePath: string) {
  return workspacePath || "__root__";
}

import type { TexforgeZoteroConfig } from "@/lib/project/config";
import type {
  BibliographyIndex,
  GitRepositoryState,
  MountedProjectsRoot,
  WorkspaceCatalog,
  WorkspaceProject,
  WorkspaceProjectCreateTemplate,
  ZoteroSyncState,
} from "@/lib/workspace/types";

import type {
  DocumentLifecycleState,
  ProjectConfigState,
} from "@/features/workspace/workspace-core";
import {
  AUTO_COMPILE_STORAGE_KEY,
  RECENT_WORKSPACES_STORAGE_KEY,
} from "@/features/workspace/workspace-persistence";

export const EDITABLE_EXTENSIONS = new Set([
  ".tex",
  ".bib",
  ".cls",
  ".json",
  ".sty",
  ".md",
  ".txt",
]);

export const GENERATED_EXTENSIONS = new Set([
  ".aux",
  ".bbl",
  ".bcf",
  ".blg",
  ".fdb_latexmk",
  ".fls",
  ".log",
  ".out",
  ".pdf",
  ".synctex.gz",
]);

export const AUTO_COMPILE_DEBOUNCE_MS = 1200;
export const BIBLIOGRAPHY_WATCH_POLL_MS = 5000;
export const DEFAULT_FILE = "main.tex";
export { AUTO_COMPILE_STORAGE_KEY, RECENT_WORKSPACES_STORAGE_KEY };

export const DEFAULT_PROJECT_CONFIG: ProjectConfigState = {
  config: {
    bibliography: {
      sources: [],
      zotero: {
        apiKey: null,
        betterBibtexExportPaths: [],
        libraryId: null,
        libraryLabel: null,
        libraryType: "user",
      },
    },
    build: {
      latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
      pdfFile: "main.pdf",
      timeoutMs: 30000,
    },
    mainFile: DEFAULT_FILE,
    projectName: "TeXForge Project",
    schemaVersion: 1,
  },
  compileTargets: [DEFAULT_FILE],
  configPath: "texforge.json",
  exists: false,
};

export const DEFAULT_MOUNTED_PROJECTS_ROOT: MountedProjectsRoot = {
  name: "workspace",
};

export const DEFAULT_DOCUMENT_LIFECYCLE_STATE: DocumentLifecycleState = {
  label: "Ready",
  phase: "idle",
  source: null,
};

export const DEFAULT_GIT_STATE: GitRepositoryState = {
  ahead: 0,
  behind: 0,
  branches: [],
  commits: [],
  currentBranch: null,
  hasGit: true,
  identityConfigured: false,
  isRepository: false,
  remotes: [],
  rootPath: null,
  stagedChanges: [],
  userEmail: null,
  userName: null,
  unstagedChanges: [],
};

export const DEFAULT_BIBLIOGRAPHY_INDEX: BibliographyIndex = {
  entries: [],
  files: [],
  generatedAt: "",
  issues: [],
  watch: {
    availableExportPaths: [],
    enabled: false,
    exportPaths: [],
    fingerprint: "",
    missingExportPaths: [],
    newestUpdateAt: null,
  },
  totalEntries: 0,
  totalFiles: 0,
  totalIssues: 0,
};

export const DEFAULT_ZOTERO_SYNC_STATE: ZoteroSyncState = {
  collections: [],
  error: null,
  issues: [],
  items: [],
  lastSyncedAt: null,
  libraries: [],
  selectedCollectionKey: null,
  status: "idle",
};

export function parseBibliographyWatch(
  value: unknown,
  fallback: BibliographyIndex["watch"]
) {
  if (
    typeof value !== "object" ||
    value === null ||
    typeof (value as Record<string, unknown>).enabled !== "boolean" ||
    !Array.isArray((value as Record<string, unknown>).exportPaths) ||
    !Array.isArray((value as Record<string, unknown>).availableExportPaths) ||
    !Array.isArray((value as Record<string, unknown>).missingExportPaths) ||
    typeof (value as Record<string, unknown>).fingerprint !== "string" ||
    !(
      typeof (value as Record<string, unknown>).newestUpdateAt === "string" ||
      (value as Record<string, unknown>).newestUpdateAt === null
    )
  ) {
    return fallback;
  }

  return {
    availableExportPaths: (value as Record<string, unknown>).availableExportPaths.filter(
      (entry): entry is string => typeof entry === "string"
    ),
    enabled: (value as Record<string, unknown>).enabled as boolean,
    exportPaths: (value as Record<string, unknown>).exportPaths.filter(
      (entry): entry is string => typeof entry === "string"
    ),
    fingerprint: (value as Record<string, unknown>).fingerprint as string,
    missingExportPaths: (value as Record<string, unknown>).missingExportPaths.filter(
      (entry): entry is string => typeof entry === "string"
    ),
    newestUpdateAt: (value as Record<string, unknown>).newestUpdateAt as string | null,
  };
}

export function deriveZoteroSyncIssues(
  config: TexforgeZoteroConfig,
  syncError: string | null
) {
  const issues: ZoteroSyncState["issues"] = [];

  if (config.apiKey && !config.libraryId) {
    issues.push({
      message: "A Zotero API key is configured, but no live Zotero library is selected yet.",
      severity: "warning",
    });
  }

  if (!config.apiKey && config.libraryId) {
    issues.push({
      message: "A Zotero library is selected, but the Zotero API key is missing.",
      severity: "warning",
    });
  }

  if (syncError) {
    issues.push({
      message: syncError,
      severity: "error",
    });
  }

  return issues;
}

export function parseWorkspaceProject(value: unknown): WorkspaceProject | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const entry = value as Record<string, unknown>;

  if (
    typeof entry.path !== "string" ||
    typeof entry.projectName !== "string" ||
    typeof entry.hasConfig !== "boolean"
  ) {
    return null;
  }

  return {
    bibliographySources: Array.isArray(entry.bibliographySources)
      ? entry.bibliographySources.filter(
          (source): source is string => typeof source === "string"
        )
      : [],
    entryFileState:
      entry.entryFileState === "invalid" ||
      entry.entryFileState === "missing" ||
      entry.entryFileState === "ready"
        ? entry.entryFileState
        : "missing",
    hasConfig: entry.hasConfig,
    hasGitRepository: entry.hasGitRepository === true,
    lastOpenedAt:
      typeof entry.lastOpenedAt === "string" ? entry.lastOpenedAt : null,
    mainFile: typeof entry.mainFile === "string" ? entry.mainFile : null,
    path: entry.path,
    projectName: entry.projectName,
  };
}

export function parseWorkspaceCatalog(value: unknown): WorkspaceCatalog {
  if (typeof value !== "object" || value === null) {
    return {
      activeWorkspace: { path: "" },
      mountedProjectsRoot: DEFAULT_MOUNTED_PROJECTS_ROOT,
      projects: [],
    };
  }

  const entry = value as Record<string, unknown>;
  const activeWorkspace =
    typeof entry.activeWorkspace === "object" && entry.activeWorkspace !== null
      ? (entry.activeWorkspace as Record<string, unknown>)
      : null;
  const mountedProjectsRoot =
    typeof entry.mountedProjectsRoot === "object" &&
    entry.mountedProjectsRoot !== null
      ? (entry.mountedProjectsRoot as Record<string, unknown>)
      : null;

  if (
    !activeWorkspace ||
    typeof activeWorkspace.path !== "string" ||
    !mountedProjectsRoot ||
    typeof mountedProjectsRoot.name !== "string" ||
    !Array.isArray(entry.projects)
  ) {
    return {
      activeWorkspace: { path: "" },
      mountedProjectsRoot: DEFAULT_MOUNTED_PROJECTS_ROOT,
      projects: [],
    };
  }

  return {
    activeWorkspace: {
      path: activeWorkspace.path,
    },
    mountedProjectsRoot: {
      name: mountedProjectsRoot.name,
    },
    projects: entry.projects
      .map((workspace) => parseWorkspaceProject(workspace))
      .filter((workspace): workspace is WorkspaceProject => workspace !== null),
  };
}

export function findWorkspaceProject(
  catalog: WorkspaceCatalog,
  workspacePath: string
) {
  return catalog.projects.find((workspace) => workspace.path === workspacePath) ?? null;
}

export function shouldAutoOpenProjectSwitcher(catalog: WorkspaceCatalog) {
  const activeWorkspace = findWorkspaceProject(
    catalog,
    catalog.activeWorkspace.path
  );

  if (!activeWorkspace) {
    return true;
  }

  return activeWorkspace.entryFileState !== "ready";
}

export function readStoredRecentWorkspaces() {
  if (typeof window === "undefined") {
    return [] as WorkspaceProject[];
  }

  try {
    const rawValue = window.localStorage.getItem(RECENT_WORKSPACES_STORAGE_KEY);

    if (!rawValue) {
      return [];
    }

    const parsedValue = JSON.parse(rawValue) as unknown;

    if (!Array.isArray(parsedValue)) {
      return [];
    }

    return parsedValue
      .map((entry) => parseWorkspaceProject(entry))
      .filter((entry): entry is WorkspaceProject => entry !== null);
  } catch {
    return [];
  }
}

export function readStoredAutoCompilePreference() {
  if (typeof window === "undefined") {
    return false;
  }

  try {
    return window.localStorage.getItem(AUTO_COMPILE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export const WORKSPACE_PROJECT_TEMPLATES: WorkspaceProjectCreateTemplate[] = [
  "article",
  "beamer",
  "empty",
  "report",
];

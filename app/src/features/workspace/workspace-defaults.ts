import {
  DEFAULT_TEXFORGE_CONFIG,
  type TexforgeZoteroConfig,
} from "@/lib/project/config";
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

export const LATEX_INTERMEDIATE_SUFFIXES = [
  ".aux",
  ".bbl",
  ".bbl-save-error",
  ".bcf",
  ".bcf-save-error",
  ".blg",
  ".brf",
  ".dvi",
  ".fdb_latexmk",
  ".fls",
  ".glg",
  ".glo",
  ".gls",
  ".glsdefs",
  ".acn",
  ".acr",
  ".alg",
  ".idx",
  ".ilg",
  ".ind",
  ".ist",
  ".loa",
  ".lof",
  ".log",
  ".lol",
  ".los",
  ".lot",
  ".nav",
  ".nlg",
  ".nlo",
  ".nls",
  ".out",
  ".run.xml",
  ".slg",
  ".slo",
  ".sls",
  ".snm",
  ".synctex(busy)",
  ".synctex.gz",
  ".tdo",
  ".thm",
  ".toc",
  ".vrb",
  ".xdv",
  ".xdy",
] as const;

export function isLatexIntermediateFile(filePath: string) {
  const normalized = filePath.toLowerCase();
  return LATEX_INTERMEDIATE_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

export const GENERATED_EXTENSIONS = new Set([
  ".pdf",
  ...LATEX_INTERMEDIATE_SUFFIXES,
]);

export const AUTO_COMPILE_DEBOUNCE_MS = 1200;
export const BIBLIOGRAPHY_WATCH_POLL_MS = 15000;
export const DEFAULT_FILE = "";
export { AUTO_COMPILE_STORAGE_KEY, RECENT_WORKSPACES_STORAGE_KEY };

export const DEFAULT_PROJECT_CONFIG: ProjectConfigState = {
  config: {
    bibliography: {
      sources: [],
      zotero: {
        apiKey: null,
        betterBibtexExportPaths: [],
        hasApiKey: false,
        libraryId: null,
        libraryLabel: null,
        libraryType: "user",
      },
    },
    build: {
      bibliography: "auto",
      engine: "pdflatex",
      glossaries: "auto",
      index: "auto",
      latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
      pdfFile: "main.pdf",
      timeoutMs: 30000,
    },
    export: { ...DEFAULT_TEXFORGE_CONFIG.export },
    mainFile: "main.tex",
    projectName: "TeXForge Project",
    schemaVersion: 1,
  },
  compileTargets: [],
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
  const watchValue = value as {
    availableExportPaths: unknown[];
    enabled: boolean;
    exportPaths: unknown[];
    fingerprint: string;
    missingExportPaths: unknown[];
    newestUpdateAt: string | null;
  };

  if (
    typeof value !== "object" ||
    value === null ||
    typeof watchValue.enabled !== "boolean" ||
    !Array.isArray(watchValue.exportPaths) ||
    !Array.isArray(watchValue.availableExportPaths) ||
    !Array.isArray(watchValue.missingExportPaths) ||
    typeof watchValue.fingerprint !== "string" ||
    !(typeof watchValue.newestUpdateAt === "string" || watchValue.newestUpdateAt === null)
  ) {
    return fallback;
  }

  return {
    availableExportPaths: watchValue.availableExportPaths.filter(
      (entry): entry is string => typeof entry === "string"
    ),
    enabled: watchValue.enabled,
    exportPaths: watchValue.exportPaths.filter(
      (entry): entry is string => typeof entry === "string"
    ),
    fingerprint: watchValue.fingerprint,
    missingExportPaths: watchValue.missingExportPaths.filter(
      (entry): entry is string => typeof entry === "string"
    ),
    newestUpdateAt: watchValue.newestUpdateAt,
  };
}

export function deriveZoteroSyncIssues(
  config: TexforgeZoteroConfig,
  syncError: string | null
) {
  const issues: ZoteroSyncState["issues"] = [];

  const hasApiKey = Boolean(config.hasApiKey || config.apiKey);

  if (hasApiKey && !config.libraryId) {
    issues.push({
      message: "A Zotero API key is configured, but no live Zotero library is selected yet.",
      severity: "warning",
    });
  }

  if (!hasApiKey && config.libraryId) {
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
      canRevealInFileManager: mountedProjectsRoot.canRevealInFileManager === true,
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

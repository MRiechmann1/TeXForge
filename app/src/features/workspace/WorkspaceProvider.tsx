"use client";

import {
  createContext,
  startTransition,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import {
  derivePdfPathForTarget,
  type ProjectConfigResponse,
  type TexforgeConfig,
  type TexforgeZoteroConfig,
} from "@/lib/project/config";
import type {
  MountedProjectsRoot,
  WorkspaceCatalog,
  BibliographyIndex,
  CompileDiagnostic,
  GitDiffScope,
  GitFileDiff,
  GitRepositoryState,
  WorkspaceDirectory,
  WorkspaceEntry,
  WorkspaceFile,
  WorkspaceProject,
  WorkspaceProjectCreateTemplate,
  WorkspaceSearchMatch,
  ZoteroRemoteCollection,
  ZoteroRemoteItem,
  ZoteroRemoteLibrary,
  ZoteroSyncState,
} from "@/lib/workspace/types";

export type CompileState = "idle" | "running" | "success" | "error";
export type CommandPaletteMode = "all" | "citations" | "files";

type FileSession = {
  content: string;
  isLoaded: boolean;
  lastSavedAt: string | null;
  savedContent: string;
};

type EditorJumpTarget = {
  column: number;
  endColumn: number;
  line: number;
  path: string;
};

type PreviewJumpTarget = {
  h: number | null;
  height: number | null;
  page: number;
  width: number | null;
  x: number;
  y: number;
};

type CitationInsertRequest = {
  citationKey: string;
  id: number;
};

type ProjectConfigState = {
  compileTargets: string[];
  config: TexforgeConfig;
  configPath: string;
  exists: boolean;
};

type WorkspaceContextValue = {
  activeFile: string;
  autoCompileEnabled: boolean;
  bibliography: BibliographyIndex;
  compileTarget: string;
  compileState: CompileState;
  content: string;
  diagnostics: CompileDiagnostic[];
  directories: WorkspaceDirectory[];
  dirtyOpenFiles: string[];
  entries: WorkspaceEntry[];
  files: WorkspaceFile[];
  generatedFiles: WorkspaceFile[];
  git: GitRepositoryState;
  gitDiff: {
    diff: GitFileDiff | null;
    error: string | null;
    isLoading: boolean;
  };
  isDirty: boolean;
  isLoading: boolean;
  isSaving: boolean;
  lastCompiledAt: string | null;
  lastCompiledLabel: string;
  lastSavedAt: string | null;
  lastSavedLabel: string;
  log: string;
  openFiles: string[];
  pdfVersion: number;
  project: ProjectConfigState;
  previewPdfFile: string;
  recentWorkspaces: WorkspaceProject[];
  sourceFiles: WorkspaceFile[];
  mountedProjectsRoot: MountedProjectsRoot;
  workspacePath: string;
  workspaces: WorkspaceProject[];
  zotero: ZoteroSyncState;
  ui: {
    commandPaletteOpen: boolean;
    commandPaletteMode: CommandPaletteMode;
    projectSwitcherOpen: boolean;
    pendingCitationInsert: CitationInsertRequest | null;
    editorJumpTarget: EditorJumpTarget | null;
    isCompactLayout: boolean;
    isAutoCompilePending: boolean;
    previewJumpTarget: PreviewJumpTarget | null;
  };
  actions: {
    cancelCompile: () => Promise<boolean>;
    clearPendingCitationInsert: (id: number) => void;
    closeGitDiff: () => void;
    clearEditorJumpTarget: () => void;
    clearPreviewJumpTarget: () => void;
    closeActiveFile: (filePath: string) => Promise<void>;
    closeCommandPalette: () => void;
    closeProjectSwitcher: () => void;
    compileProject: () => Promise<void>;
    commitGitChanges: (message: string) => Promise<boolean>;
    createDirectory: (directoryPath: string) => Promise<boolean>;
    createFile: (filePath: string, initialContent?: string) => Promise<boolean>;
    createWorkspaceProject: (input: {
      path: string;
      projectName?: string;
      template: WorkspaceProjectCreateTemplate;
      templateFile?: File | null;
    }) => Promise<boolean>;
    discoverZoteroLibraries: () => Promise<ZoteroRemoteLibrary[]>;
    importWorkspaceProject: (input: {
      path: string;
      projectName?: string;
    }) => Promise<boolean>;
    importWorkspaceEntries: (
      entries: Array<{ file: File; path: string }>,
      targetDirectory?: string
    ) => Promise<boolean>;
    archiveWorkspaceProject: (workspacePath: string) => Promise<boolean>;
    deleteWorkspaceProject: (
      workspacePath: string,
      confirmationPath: string
    ) => Promise<boolean>;
    checkoutGitReference: (reference: string) => Promise<boolean>;
    cloneWorkspaceProjectFromRemote: (input: {
      branch?: string;
      path: string;
      projectName?: string;
      remoteUrl: string;
    }) => Promise<boolean>;
    browseZoteroCollections: () => Promise<ZoteroRemoteCollection[]>;
    connectGitRemote: (input: {
      name?: string;
      replaceExisting?: boolean;
      url: string;
    }) => Promise<boolean>;
    configureGitIdentity: (input: {
      scope: "global" | "local";
      userEmail: string;
      userName: string;
    }) => Promise<boolean>;
    discardGitPaths: (paths: string[]) => Promise<boolean>;
    deleteEntry: (entryPath: string) => Promise<boolean>;
    fetchGitRepository: () => Promise<boolean>;
    initializeGitRepository: (options?: {
      includeLatexGitIgnore?: boolean;
    }) => Promise<boolean>;
    insertCitationKey: (citationKey: string) => boolean;
    openCommandPalette: (mode?: CommandPaletteMode) => void;
    openProjectSwitcher: () => void;
    openFile: (filePath: string) => Promise<void>;
    openFileAtPosition: (
      filePath: string,
      position: { column?: number; endColumn?: number; line?: number }
    ) => Promise<void>;
    requestChoice: <T extends string>(input: {
      choices: Array<{ label: string; value: T }>;
      message?: string;
      title: string;
    }) => Promise<T | null>;
    requestConfirmation: (input: {
      confirmLabel?: string;
      danger?: boolean;
      message?: string;
      title: string;
    }) => Promise<boolean>;
    requestTextInput: (input: {
      confirmLabel?: string;
      defaultValue?: string;
      message?: string;
      placeholder?: string;
      title: string;
    }) => Promise<string | null>;
    refreshZoteroItems: (
      options?: { collectionKey?: string | null; limit?: number }
    ) => Promise<ZoteroRemoteItem[]>;
    pullGitRepository: () => Promise<boolean>;
    pushGitRepository: () => Promise<boolean>;
    refreshFiles: () => Promise<WorkspaceEntry[]>;
    refreshBibliographyIndex: () => Promise<BibliographyIndex>;
    refreshGitDiff: () => Promise<boolean>;
    refreshGitRepository: () => Promise<GitRepositoryState>;
    refreshProjectConfig: () => Promise<ProjectConfigState>;
    refreshWorkspaces: () => Promise<WorkspaceCatalog>;
    renameWorkspaceProject: (
      workspacePath: string,
      nextWorkspacePath: string
    ) => Promise<boolean>;
    renameEntry: (entryPath: string, nextPath: string) => Promise<boolean>;
    revealPreviewPositionInSource: (location: {
      page: number;
      x: number;
      y: number;
    }) => Promise<boolean>;
    revealSourceInPreview: (location: {
      column: number;
      line: number;
      path: string;
    }) => Promise<boolean>;
    retryCompile: () => Promise<void>;
    saveActiveFile: (value?: string) => Promise<boolean>;
    searchWorkspace: (query: string) => Promise<WorkspaceSearchMatch[]>;
    showGitDiff: (path: string, scope: GitDiffScope) => Promise<boolean>;
    stageGitPaths: (paths: string[]) => Promise<boolean>;
    setAutoCompileEnabled: (enabled: boolean) => void;
    setCompileTarget: (target: string) => void;
    switchWorkspace: (workspacePath: string) => Promise<boolean>;
    setContent: (value: string) => void;
    toggleCommandPalette: () => void;
    toggleProjectSwitcher: () => void;
    unstageGitPaths: (paths: string[]) => Promise<boolean>;
    updateProjectZoteroSettings: (
      input: TexforgeZoteroConfig
    ) => Promise<boolean>;
  };
};

type EntryListResponse = {
  entries?: WorkspaceEntry[];
};

type FileContentResponse = {
  content?: string;
};

type CompileResponse = {
  cancelled?: boolean;
  diagnostics?: CompileDiagnostic[];
  log?: string;
  ok?: boolean;
  pdfFile?: string;
  target?: string;
};

type SearchResponse = {
  matches?: WorkspaceSearchMatch[];
};

type GitRepositoryResponse = {
  diff?: GitFileDiff;
  git?: GitRepositoryState;
  message?: string;
};

type BibliographyResponse = {
  bibliography?: BibliographyIndex;
  watch?: BibliographyIndex["watch"];
};

type ZoteroResponse = {
  collections?: ZoteroRemoteCollection[];
  items?: ZoteroRemoteItem[];
  libraries?: ZoteroRemoteLibrary[];
};

type WorkspaceCatalogResponse = {
  catalog?: WorkspaceCatalog;
};

type MutationResponse = {
  nextPath?: string;
  ok?: boolean;
  path?: string;
};

type AppDialogRequest =
  | {
      confirmLabel?: string;
      danger?: boolean;
      id: number;
      kind: "confirm";
      message?: string;
      resolve: (value: boolean) => void;
      title: string;
    }
  | {
      confirmLabel?: string;
      defaultValue?: string;
      id: number;
      kind: "input";
      message?: string;
      placeholder?: string;
      resolve: (value: string | null) => void;
      title: string;
    }
  | {
      choices: Array<{ label: string; value: string }>;
      id: number;
      kind: "choice";
      message?: string;
      resolve: (value: string | null) => void;
      title: string;
    };

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

const EDITABLE_EXTENSIONS = new Set([
  ".tex",
  ".bib",
  ".cls",
  ".json",
  ".sty",
  ".md",
  ".txt",
]);

const GENERATED_EXTENSIONS = new Set([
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

const AUTO_COMPILE_STORAGE_KEY = "texforge.auto-compile";
const AUTO_COMPILE_DEBOUNCE_MS = 1200;
const BIBLIOGRAPHY_WATCH_POLL_MS = 5000;
const DEFAULT_FILE = "main.tex";
const RECENT_WORKSPACES_STORAGE_KEY = "texforge.recent-workspaces";
const DEFAULT_PROJECT_CONFIG: ProjectConfigState = {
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
const DEFAULT_MOUNTED_PROJECTS_ROOT: MountedProjectsRoot = {
  name: "workspace",
};
const DEFAULT_GIT_STATE: GitRepositoryState = {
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
const DEFAULT_BIBLIOGRAPHY_INDEX: BibliographyIndex = {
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
const DEFAULT_ZOTERO_SYNC_STATE: ZoteroSyncState = {
  collections: [],
  error: null,
  issues: [],
  items: [],
  lastSyncedAt: null,
  libraries: [],
  selectedCollectionKey: null,
  status: "idle",
};

function parseBibliographyWatch(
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

function deriveZoteroSyncIssues(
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

function parseWorkspaceProject(value: unknown): WorkspaceProject | null {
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

function parseWorkspaceCatalog(value: unknown): WorkspaceCatalog {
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

function findWorkspaceProject(
  catalog: WorkspaceCatalog,
  workspacePath: string
) {
  return catalog.projects.find((workspace) => workspace.path === workspacePath) ?? null;
}

function shouldAutoOpenProjectSwitcher(catalog: WorkspaceCatalog) {
  const activeWorkspace = findWorkspaceProject(
    catalog,
    catalog.activeWorkspace.path
  );

  if (!activeWorkspace) {
    return true;
  }

  return activeWorkspace.entryFileState !== "ready";
}

function readStoredRecentWorkspaces() {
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

function readStoredAutoCompilePreference() {
  if (typeof window === "undefined") {
    return false;
  }

  try {
    return window.localStorage.getItem(AUTO_COMPILE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function createLoadedSession(
  content: string,
  lastSavedAt: string | null = null
): FileSession {
  return {
    content,
    isLoaded: true,
    lastSavedAt,
    savedContent: content,
  };
}

function formatTimestamp(value: string | null) {
  if (!value) {
    return "Not yet";
  }

  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value));
}

function normalizeClientPath(inputPath: string) {
  return inputPath.trim().replaceAll("\\", "/").replace(/^\/+/, "");
}

function pickCompileTarget(
  compileTargets: string[],
  preferredTarget: string | null | undefined,
  fallbackTarget: string
) {
  if (preferredTarget && compileTargets.includes(preferredTarget)) {
    return preferredTarget;
  }

  if (compileTargets.includes(fallbackTarget)) {
    return fallbackTarget;
  }

  return compileTargets[0] ?? fallbackTarget;
}

function isEditableFile(file: WorkspaceFile) {
  return EDITABLE_EXTENSIONS.has(file.extension.toLowerCase());
}

function isGeneratedFile(file: WorkspaceFile) {
  return GENERATED_EXTENSIONS.has(file.extension.toLowerCase());
}

function remapNestedPath(currentPath: string, fromPath: string, toPath: string) {
  if (currentPath === fromPath) {
    return toPath;
  }

  if (!currentPath.startsWith(`${fromPath}/`)) {
    return currentPath;
  }

  return `${toPath}${currentPath.slice(fromPath.length)}`;
}

function pickNextOpenFile(openFiles: string[], removedPath: string) {
  const remainingFiles = openFiles.filter(
    (currentPath) =>
      currentPath !== removedPath && !currentPath.startsWith(`${removedPath}/`)
  );

  return remainingFiles[0] ?? "";
}

function formatUnknownClientError(error: unknown) {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  if (typeof error === "string" && error.trim().length > 0) {
    return error;
  }

  if (typeof error === "object" && error !== null) {
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }

  return "An unknown error occurred.";
}

async function readJsonOrThrow<T extends Record<string, unknown>>(
  response: Response
): Promise<T> {
  const data = (await response.json().catch(() => null)) as
    | (T & { error?: unknown })
    | null;

  if (!response.ok) {
    const message =
      typeof data?.error === "string"
        ? data.error
        : data?.error !== undefined
          ? formatUnknownClientError(data.error)
        : `Request failed with status ${response.status}.`;
    throw new Error(message);
  }

  return (data ?? {}) as T;
}

function AppDialog({
  request,
  onClose,
}: {
  onClose: () => void;
  request: AppDialogRequest | null;
}) {
  const [inputValue, setInputValue] = useState(
    request?.kind === "input" ? request.defaultValue ?? "" : ""
  );
  const [choiceValue, setChoiceValue] = useState(
    request?.kind === "choice" ? request.choices[0]?.value ?? "" : ""
  );

  if (!request) {
    return null;
  }

  function resolve(value: boolean | string | null) {
    if (request.kind === "confirm") {
      request.resolve(value === true);
    } else {
      request.resolve(typeof value === "string" ? value : null);
    }

    onClose();
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (request.kind === "confirm") {
      resolve(true);
      return;
    }

    if (request.kind === "choice") {
      resolve(choiceValue || null);
      return;
    }

    const trimmedValue = inputValue.trim();
    resolve(trimmedValue.length > 0 ? trimmedValue : null);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 py-6 backdrop-blur-sm">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-md overflow-hidden rounded-[14px] border border-[var(--tf-border-strong)] bg-[var(--tf-panel)] shadow-2xl"
      >
        <div className="border-b border-[var(--tf-border)] px-4 py-3">
          <h2 className="text-base font-semibold text-[var(--tf-text)]">
            {request.title}
          </h2>
          {request.message ? (
            <p className="mt-1 text-sm leading-5 text-[var(--tf-text-soft)]">
              {request.message}
            </p>
          ) : null}
        </div>

        {request.kind === "input" ? (
          <div className="px-4 py-3">
            <input
              autoFocus
              value={inputValue}
              onChange={(event) => setInputValue(event.target.value)}
              placeholder={request.placeholder}
              className="w-full rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-sm text-[var(--tf-text)] outline-none transition placeholder:text-[var(--tf-text-muted)] focus:border-[var(--tf-border-strong)]"
            />
          </div>
        ) : null}

        {request.kind === "choice" ? (
          <div className="px-4 py-3">
            <select
              autoFocus
              value={choiceValue}
              onChange={(event) => setChoiceValue(event.target.value)}
              className="w-full rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-sm text-[var(--tf-text)] outline-none transition focus:border-[var(--tf-border-strong)]"
            >
              {request.choices.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="flex justify-end gap-2 border-t border-[var(--tf-border)] px-4 py-3">
          <button
            type="button"
            onClick={() => resolve(null)}
            className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
          >
            Cancel
          </button>
          <button
            type="submit"
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              request.kind === "confirm" && request.danger
                ? "border border-[rgba(235,96,91,0.24)] bg-[rgba(235,96,91,0.14)] text-[#ffd2ce] hover:bg-[rgba(235,96,91,0.2)]"
                : "bg-[var(--tf-accent)] text-[var(--tf-accent-ink)] hover:brightness-105"
            }`}
          >
            {request.kind === "confirm"
              ? request.confirmLabel ?? "Continue"
              : request.kind === "input"
                ? request.confirmLabel ?? "Submit"
                : "Select"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<WorkspaceEntry[]>([]);
  const [workspacePath, setWorkspacePath] = useState("");
  const [workspaces, setWorkspaces] = useState<WorkspaceProject[]>([]);
  const [recentWorkspacesState, setRecentWorkspacesState] = useState<
    WorkspaceProject[]
  >([]);
  const [autoCompileEnabled, setAutoCompileEnabledState] = useState(false);
  const [activeFile, setActiveFile] = useState(DEFAULT_FILE);
  const [openFiles, setOpenFiles] = useState<string[]>([DEFAULT_FILE]);
  const [fileSessions, setFileSessions] = useState<Record<string, FileSession>>(
    {}
  );
  const [loadingFilePath, setLoadingFilePath] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [compileState, setCompileState] = useState<CompileState>("idle");
  const [compileTarget, setCompileTargetState] = useState(DEFAULT_FILE);
  const [diagnostics, setDiagnostics] = useState<CompileDiagnostic[]>([]);
  const [log, setLog] = useState("Compiler log will appear here.");
  const [pdfVersion, setPdfVersion] = useState(0);
  const [previewPdfFile, setPreviewPdfFile] = useState(
    DEFAULT_PROJECT_CONFIG.config.build.pdfFile
  );
  const [mountedProjectsRoot, setMountedProjectsRoot] = useState<MountedProjectsRoot>(
    DEFAULT_MOUNTED_PROJECTS_ROOT
  );
  const [project, setProject] = useState<ProjectConfigState>(
    DEFAULT_PROJECT_CONFIG
  );
  const [bibliography, setBibliography] = useState<BibliographyIndex>(
    DEFAULT_BIBLIOGRAPHY_INDEX
  );
  const [zotero, setZotero] = useState<ZoteroSyncState>(DEFAULT_ZOTERO_SYNC_STATE);
  const [git, setGit] = useState<GitRepositoryState>(DEFAULT_GIT_STATE);
  const [gitDiff, setGitDiff] = useState<{
    diff: GitFileDiff | null;
    error: string | null;
    isLoading: boolean;
  }>({
    diff: null,
    error: null,
    isLoading: false,
  });
  const [lastCompiledAt, setLastCompiledAt] = useState<string | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [commandPaletteMode, setCommandPaletteMode] =
    useState<CommandPaletteMode>("all");
  const [projectSwitcherOpen, setProjectSwitcherOpen] = useState(false);
  const [pendingCitationInsert, setPendingCitationInsert] =
    useState<CitationInsertRequest | null>(null);
  const [editorJumpTarget, setEditorJumpTarget] =
    useState<EditorJumpTarget | null>(null);
  const [isCompactLayout, setIsCompactLayout] = useState(false);
  const [previewJumpTarget, setPreviewJumpTarget] =
    useState<PreviewJumpTarget | null>(null);
  const [appDialogRequest, setAppDialogRequest] =
    useState<AppDialogRequest | null>(null);

  const activeSession = activeFile ? fileSessions[activeFile] : undefined;
  const content = activeSession?.content ?? "";
  const savedContent = activeSession?.savedContent ?? "";
  const isDirty = activeSession ? content !== savedContent : false;
  const lastSavedAt = activeSession?.lastSavedAt ?? null;
  const isLoading = activeFile
    ? loadingFilePath === activeFile || !(activeSession?.isLoaded ?? false)
    : false;

  const files = useMemo(
    () => entries.filter((entry): entry is WorkspaceFile => entry.kind === "file"),
    [entries]
  );

  const directories = useMemo(
    () =>
      entries.filter(
        (entry): entry is WorkspaceDirectory => entry.kind === "directory"
      ),
    [entries]
  );

  const sourceFiles = useMemo(
    () => files.filter((file) => isEditableFile(file)),
    [files]
  );

  const generatedFiles = useMemo(
    () => files.filter((file) => isGeneratedFile(file)),
    [files]
  );

  const recentWorkspaces = useMemo(() => {
    const workspaceMap = new Map(workspaces.map((workspace) => [workspace.path, workspace]));

    return recentWorkspacesState
      .map((workspace) => workspaceMap.get(workspace.path) ?? workspace)
      .filter((workspace, index, collection) => {
        return (
          workspace.path !== workspacePath &&
          collection.findIndex((entry) => entry.path === workspace.path) === index
        );
      })
      .slice(0, 6);
  }, [recentWorkspacesState, workspacePath, workspaces]);

  const dirtyOpenFiles = useMemo(
    () =>
      openFiles.filter((filePath) => {
        const session = fileSessions[filePath];
        return session?.isLoaded && session.content !== session.savedContent;
      }),
    [fileSessions, openFiles]
  );
  const isAutoCompilePending =
    autoCompileEnabled &&
    compileState !== "running" &&
    !isSaving &&
    dirtyOpenFiles.length > 0;

  function requestConfirmation(input: {
    confirmLabel?: string;
    danger?: boolean;
    message?: string;
    title: string;
  }) {
    return new Promise<boolean>((resolve) => {
      setAppDialogRequest({
        ...input,
        id: Date.now(),
        kind: "confirm",
        resolve,
      });
    });
  }

  function requestTextInput(input: {
    confirmLabel?: string;
    defaultValue?: string;
    message?: string;
    placeholder?: string;
    title: string;
  }) {
    return new Promise<string | null>((resolve) => {
      setAppDialogRequest({
        ...input,
        id: Date.now(),
        kind: "input",
        resolve,
      });
    });
  }

  function requestChoice<T extends string>(input: {
    choices: Array<{ label: string; value: T }>;
    message?: string;
    title: string;
  }) {
    return new Promise<T | null>((resolve) => {
      setAppDialogRequest({
        ...input,
        choices: input.choices,
        id: Date.now(),
        kind: "choice",
        resolve: (value) => resolve(value as T | null),
      });
    });
  }

  function rememberRecentWorkspace(nextWorkspace: WorkspaceProject) {
    setRecentWorkspacesState((currentValue) => {
      const nextValue = [
        nextWorkspace,
        ...currentValue.filter((workspace) => workspace.path !== nextWorkspace.path),
      ].slice(0, 8);

      try {
        window.localStorage.setItem(
          RECENT_WORKSPACES_STORAGE_KEY,
          JSON.stringify(nextValue)
        );
      } catch {
        return nextValue;
      }

      return nextValue;
    });
  }

  async function refreshWorkspaces() {
    try {
      const response = await fetch("/api/workspace", { cache: "no-store" });
      const data = await readJsonOrThrow<WorkspaceCatalogResponse>(response);
      const nextCatalog = parseWorkspaceCatalog(data.catalog);

      setWorkspacePath(nextCatalog.activeWorkspace.path);
      setMountedProjectsRoot(nextCatalog.mountedProjectsRoot);
      setWorkspaces(nextCatalog.projects);

      return nextCatalog;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to read available workspaces."
      );

      return {
        activeWorkspace: {
          path: workspacePath,
        },
        mountedProjectsRoot,
        projects: workspaces,
      };
    }
  }

  async function refreshFiles() {
    try {
      const response = await fetch("/api/file?mode=list", { cache: "no-store" });
      const data = await readJsonOrThrow<EntryListResponse>(response);
      const nextEntries = Array.isArray(data.entries) ? data.entries : [];
      setEntries(nextEntries);
      return nextEntries;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to read the workspace file list."
      );
      return entries;
    }
  }

  async function refreshBibliographyIndex() {
    try {
      const response = await fetch("/api/bibliography", { cache: "no-store" });
      const data = await readJsonOrThrow<BibliographyResponse>(response);
      const nextBibliography =
        data.bibliography &&
        typeof data.bibliography === "object" &&
        Array.isArray(data.bibliography.entries) &&
        Array.isArray(data.bibliography.files) &&
        typeof data.bibliography.generatedAt === "string" &&
        Array.isArray(data.bibliography.issues) &&
        typeof data.bibliography.totalEntries === "number" &&
        typeof data.bibliography.totalFiles === "number" &&
        typeof data.bibliography.totalIssues === "number"
          ? {
              ...data.bibliography,
              watch: parseBibliographyWatch(
                data.bibliography.watch,
                DEFAULT_BIBLIOGRAPHY_INDEX.watch
              ),
            }
          : DEFAULT_BIBLIOGRAPHY_INDEX;

      setBibliography(nextBibliography);
      setZotero((currentValue) => ({
        ...currentValue,
        issues: deriveZoteroSyncIssues(
          project.config.bibliography.zotero,
          currentValue.error
        ),
      }));
      return nextBibliography;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to index bibliography sources."
      );
      return bibliography;
    }
  }

  async function refreshBibliographyWatchStatus() {
    try {
      const response = await fetch("/api/bibliography?mode=status", {
        cache: "no-store",
      });
      const data = await readJsonOrThrow<BibliographyResponse>(response);
      const nextWatch = parseBibliographyWatch(
        data.watch,
        DEFAULT_BIBLIOGRAPHY_INDEX.watch
      );

      return nextWatch;
    } catch {
      return bibliography.watch;
    }
  }

  async function refreshGitRepository() {
    try {
      const response = await fetch("/api/git", { cache: "no-store" });
      const data = await readJsonOrThrow<GitRepositoryResponse>(response);
      const nextGitState =
        data.git &&
        typeof data.git === "object" &&
        typeof data.git.ahead === "number" &&
        typeof data.git.behind === "number" &&
        (typeof data.git.currentBranch === "string" ||
          data.git.currentBranch === null) &&
        Array.isArray(data.git.branches) &&
        Array.isArray(data.git.commits) &&
        typeof data.git.hasGit === "boolean" &&
        typeof data.git.identityConfigured === "boolean" &&
        typeof data.git.isRepository === "boolean" &&
        Array.isArray(data.git.remotes) &&
        (typeof data.git.rootPath === "string" || data.git.rootPath === null) &&
        Array.isArray(data.git.stagedChanges) &&
        (typeof data.git.userEmail === "string" || data.git.userEmail === null) &&
        (typeof data.git.userName === "string" || data.git.userName === null) &&
        Array.isArray(data.git.unstagedChanges)
          ? data.git
          : DEFAULT_GIT_STATE;

      setGit(nextGitState);
      return nextGitState;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to inspect the Git repository."
      );
      return git;
    }
  }

  async function showGitDiff(path: string, scope: GitDiffScope) {
    const normalizedPath = normalizeClientPath(path);

    if (!normalizedPath) {
      setGitDiff({
        diff: null,
        error: "A Git path is required.",
        isLoading: false,
      });
      return false;
    }

    setGitDiff({
      diff: {
        isBinary: false,
        path: normalizedPath,
        previousPath: null,
        rawDiff: "",
        scope,
      },
      error: null,
      isLoading: true,
    });

    try {
      const params = new URLSearchParams({
        mode: "diff",
        path: normalizedPath,
        scope,
      });
      const response = await fetch(`/api/git?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await readJsonOrThrow<GitRepositoryResponse>(response);

      if (!data.diff || typeof data.diff.rawDiff !== "string") {
        throw new Error("Git did not return a usable diff.");
      }

      if (data.git) {
        setGit(data.git);
      }

      setGitDiff({
        diff: data.diff,
        error: null,
        isLoading: false,
      });
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to load the Git diff.";

      setGitDiff({
        diff: null,
        error: message,
        isLoading: false,
      });
      setLog(message);
      return false;
    }
  }

  async function refreshGitDiff() {
    if (!gitDiff.diff) {
      return false;
    }

    return showGitDiff(gitDiff.diff.path, gitDiff.diff.scope);
  }

  async function refreshProjectConfig() {
    try {
      const response = await fetch("/api/project", { cache: "no-store" });
      const data = await readJsonOrThrow<ProjectConfigResponse>(response);
      const discoveredCompileTargets = Array.isArray(data.compileTargets)
        ? data.compileTargets.filter(
            (target): target is string => typeof target === "string"
          )
        : [];
      const nextProject = {
        compileTargets:
          discoveredCompileTargets.length > 0
            ? discoveredCompileTargets
            : [data.config.mainFile],
        config: data.config,
        configPath: data.configPath,
        exists: data.exists,
      };
      const nextCompileTarget = pickCompileTarget(
        nextProject.compileTargets,
        compileTarget,
        nextProject.config.mainFile
      );

      setProject(nextProject);
      setCompileTargetState(nextCompileTarget);
      setPreviewPdfFile(
        derivePdfPathForTarget(nextProject.config, nextCompileTarget)
      );
      setZotero((currentValue) => ({
        ...currentValue,
        issues: deriveZoteroSyncIssues(
          nextProject.config.bibliography.zotero,
          currentValue.error
        ),
      }));
      return nextProject;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to read texforge.json."
      );
      return project;
    }
  }

  async function updateProjectZoteroSettings(input: TexforgeZoteroConfig) {
    try {
      const response = await fetch("/api/project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-zotero-settings",
          ...input,
        }),
      });
      const data = await readJsonOrThrow<ProjectConfigResponse & { message?: string }>(
        response
      );
      const discoveredCompileTargets = Array.isArray(data.compileTargets)
        ? data.compileTargets.filter(
            (target): target is string => typeof target === "string"
          )
        : [];
      const nextProject = {
        compileTargets:
          discoveredCompileTargets.length > 0
            ? discoveredCompileTargets
            : [data.config.mainFile],
        config: data.config,
        configPath: data.configPath,
        exists: data.exists,
      };
      const nextCompileTarget = pickCompileTarget(
        nextProject.compileTargets,
        compileTarget,
        nextProject.config.mainFile
      );

      setProject(nextProject);
      setCompileTargetState(nextCompileTarget);
      setPreviewPdfFile(
        derivePdfPathForTarget(nextProject.config, nextCompileTarget)
      );
      setZotero(DEFAULT_ZOTERO_SYNC_STATE);
      await refreshBibliographyIndex();
      setZotero((currentValue) => ({
        ...currentValue,
        issues: deriveZoteroSyncIssues(
          nextProject.config.bibliography.zotero,
          null
        ),
      }));
      await refreshWorkspaces();
      setLog(data.message ?? "Updated Zotero settings.");
      return true;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to update Zotero settings."
      );
      return false;
    }
  }

  async function discoverZoteroLibraries() {
    setZotero((currentValue) => ({
      ...currentValue,
      error: null,
      status: "loading",
    }));

    try {
      const response = await fetch("/api/zotero", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "discover-libraries" }),
      });
      const data = await readJsonOrThrow<ZoteroResponse>(response);
      const libraries = Array.isArray(data.libraries) ? data.libraries : [];

      setZotero((currentValue) => ({
        ...currentValue,
        error: null,
        issues: deriveZoteroSyncIssues(
          project.config.bibliography.zotero,
          null
        ),
        lastSyncedAt: new Date().toISOString(),
        libraries,
        status: "ready",
      }));
      return libraries;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to discover Zotero libraries.";

      setZotero((currentValue) => ({
        ...currentValue,
        error: message,
        issues: deriveZoteroSyncIssues(
          project.config.bibliography.zotero,
          message
        ),
        status: "error",
      }));
      setLog(message);
      return [] as ZoteroRemoteLibrary[];
    }
  }

  async function browseZoteroCollections() {
    setZotero((currentValue) => ({
      ...currentValue,
      error: null,
      status: "loading",
    }));

    try {
      const response = await fetch("/api/zotero", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "browse-collections" }),
      });
      const data = await readJsonOrThrow<ZoteroResponse>(response);
      const collections = Array.isArray(data.collections) ? data.collections : [];

      setZotero((currentValue) => ({
        ...currentValue,
        collections,
        error: null,
        issues: deriveZoteroSyncIssues(
          project.config.bibliography.zotero,
          null
        ),
        lastSyncedAt: new Date().toISOString(),
        status: "ready",
      }));
      return collections;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to browse Zotero collections.";

      setZotero((currentValue) => ({
        ...currentValue,
        error: message,
        issues: deriveZoteroSyncIssues(
          project.config.bibliography.zotero,
          message
        ),
        status: "error",
      }));
      setLog(message);
      return [] as ZoteroRemoteCollection[];
    }
  }

  async function refreshZoteroItems(options?: {
    collectionKey?: string | null;
    limit?: number;
  }) {
    setZotero((currentValue) => ({
      ...currentValue,
      error: null,
      status: "loading",
    }));

    try {
      const response = await fetch("/api/zotero", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "preview-items",
          collectionKey: options?.collectionKey ?? null,
          limit: options?.limit ?? null,
        }),
      });
      const data = await readJsonOrThrow<ZoteroResponse>(response);
      const items = Array.isArray(data.items) ? data.items : [];

      setZotero((currentValue) => ({
        ...currentValue,
        error: null,
        items,
        issues: deriveZoteroSyncIssues(
          project.config.bibliography.zotero,
          null
        ),
        lastSyncedAt: new Date().toISOString(),
        selectedCollectionKey: options?.collectionKey ?? null,
        status: "ready",
      }));
      setLog(
        items.length > 0
          ? `Loaded ${items.length} live Zotero item${items.length === 1 ? "" : "s"}.`
          : "No live Zotero items matched that scope."
      );
      return items;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to refresh live Zotero items.";

      setZotero((currentValue) => ({
        ...currentValue,
        error: message,
        issues: deriveZoteroSyncIssues(
          project.config.bibliography.zotero,
          message
        ),
        status: "error",
      }));
      setLog(message);
      return [] as ZoteroRemoteItem[];
    }
  }

  async function syncWorkspaceAfterGitMutation(options?: {
    rehydrateActiveFile?: boolean;
  }) {
    const nextEntries = await refreshFiles();
    await refreshProjectConfig();
    await refreshGitRepository();

    const nextFileSet = new Set(
      nextEntries
        .filter((entry): entry is WorkspaceFile => entry.kind === "file")
        .map((entry) => entry.path)
    );
    const nextOpenFiles = openFiles.filter((filePath) => nextFileSet.has(filePath));
    const nextActiveFile = nextFileSet.has(activeFile)
      ? activeFile
      : nextOpenFiles[0] ?? "";

    setOpenFiles(nextOpenFiles);
    setFileSessions((currentSessions) =>
      Object.fromEntries(
        Object.entries(currentSessions).filter(([filePath]) => nextFileSet.has(filePath))
      )
    );
    setActiveFile(nextActiveFile);

    if (options?.rehydrateActiveFile !== false && nextActiveFile) {
      await ensureFileLoaded(nextActiveFile, true);
    }
  }

  async function runGitMutation(
    body: Record<string, unknown>,
    successMessage: string,
    options?: { rehydrateActiveFile?: boolean }
  ) {
    try {
      const response = await fetch("/api/git", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await readJsonOrThrow<GitRepositoryResponse>(response);

      if (typeof data.message === "string" && data.message.trim().length > 0) {
        setLog(data.message);
      } else {
        setLog(successMessage);
      }

      await syncWorkspaceAfterGitMutation(options);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to complete the Git action."
      );
      return false;
    }
  }

  async function fetchFileContent(filePath: string) {
    const response = await fetch(
      `/api/file?path=${encodeURIComponent(filePath)}`,
      { cache: "no-store" }
    );
    const data = await readJsonOrThrow<FileContentResponse>(response);
    return typeof data.content === "string" ? data.content : "";
  }

  async function ensureFileLoaded(filePath: string, forceReload = false) {
    const normalizedPath = normalizeClientPath(filePath);

    if (!normalizedPath) {
      return false;
    }

    if (!forceReload && fileSessions[normalizedPath]?.isLoaded) {
      return true;
    }

    setLoadingFilePath(normalizedPath);

    try {
      const nextContent = await fetchFileContent(normalizedPath);

      setFileSessions((currentSessions) => {
        if (!forceReload && currentSessions[normalizedPath]?.isLoaded) {
          return currentSessions;
        }

        return {
          ...currentSessions,
          [normalizedPath]: createLoadedSession(nextContent),
        };
      });

      return true;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : `Unable to load ${normalizedPath}.`
      );
      return false;
    } finally {
      setLoadingFilePath((currentPath) =>
        currentPath === normalizedPath ? null : currentPath
      );
    }
  }

  async function saveFileSession(filePath: string, nextContent?: string) {
    const normalizedPath = normalizeClientPath(filePath);
    const session = fileSessions[normalizedPath];

    if (!normalizedPath || !session?.isLoaded) {
      return true;
    }

    const contentToSave = nextContent ?? session.content;
    setIsSaving(true);

    try {
      const response = await fetch("/api/file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: contentToSave, path: normalizedPath }),
      });

      await readJsonOrThrow<MutationResponse>(response);
      const savedAt = new Date().toISOString();

      setFileSessions((currentSessions) => {
        const currentSession = currentSessions[normalizedPath];

        if (!currentSession) {
          return currentSessions;
        }

        return {
          ...currentSessions,
          [normalizedPath]: {
            ...currentSession,
            lastSavedAt: savedAt,
            savedContent: contentToSave,
          },
        };
      });

      if (normalizedPath === project.configPath) {
        await refreshProjectConfig();
      }

      await refreshFiles();
      if (
        normalizedPath === project.configPath ||
        normalizedPath.toLowerCase().endsWith(".bib")
      ) {
        await refreshBibliographyIndex();
      }
      await refreshGitRepository();
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "An unknown save error occurred."
      );
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  async function saveActiveFile(value = content) {
    if (!activeFile) {
      return true;
    }

    const saved = await saveFileSession(activeFile, value);

    if (!saved) {
      return false;
    }

    await compileProject();
    return true;
  }

  async function saveDirtyOpenFiles() {
    const dirtyFiles = openFiles.filter((filePath) => {
      const session = fileSessions[filePath];
      return session?.isLoaded && session.content !== session.savedContent;
    });

    for (const filePath of dirtyFiles) {
      const session = fileSessions[filePath];
      const saved = await saveFileSession(filePath, session?.content);

      if (!saved) {
        return false;
      }
    }

    return true;
  }

  async function searchWorkspace(query: string) {
    const trimmedQuery = query.trim();

    if (!trimmedQuery) {
      return [];
    }

    try {
      const response = await fetch(
        `/api/file?mode=search&query=${encodeURIComponent(trimmedQuery)}&limit=24`,
        { cache: "no-store" }
      );
      const data = await readJsonOrThrow<SearchResponse>(response);
      return Array.isArray(data.matches) ? data.matches : [];
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to search workspace files."
      );
      return [];
    }
  }

  function insertCitationKey(citationKey: string) {
    const trimmedKey = citationKey.trim();

    if (!trimmedKey) {
      setLog("A citation key is required.");
      return false;
    }

    if (!activeFile) {
      setLog("Open a source file before inserting a citation.");
      return false;
    }

    setPendingCitationInsert({
      citationKey: trimmedKey,
      id: Date.now(),
    });
    return true;
  }

  function resetWorkspaceView() {
    setEntries([]);
    setActiveFile("");
    setOpenFiles([]);
    setFileSessions({});
    setCompileState("idle");
    setCompileTargetState(DEFAULT_FILE);
    setDiagnostics([]);
    setBibliography(DEFAULT_BIBLIOGRAPHY_INDEX);
    setZotero(DEFAULT_ZOTERO_SYNC_STATE);
    setGit(DEFAULT_GIT_STATE);
    setGitDiff({ diff: null, error: null, isLoading: false });
    setPendingCitationInsert(null);
    setLog("Compiler log will appear here.");
    setLastCompiledAt(null);
    setPdfVersion(Date.now());
    setPreviewPdfFile(DEFAULT_PROJECT_CONFIG.config.build.pdfFile);
    setPreviewJumpTarget(null);
  }

  async function loadCurrentWorkspace(
    workspaceCatalog?: WorkspaceCatalog
  ) {
    const nextProject = await refreshProjectConfig();
    const nextEntries = await refreshFiles();
    const currentWorkspace =
      workspaceCatalog?.projects.find(
        (workspace) => workspace.path === workspaceCatalog.activeWorkspace.path
      ) ??
      workspaces.find((workspace) => workspace.path === workspacePath) ??
      null;
    const preferredCompileTarget = pickCompileTarget(
      nextProject.compileTargets,
      currentWorkspace?.mainFile ?? nextProject.config.mainFile,
      nextProject.config.mainFile
    );
    const preferredFile = currentWorkspace?.mainFile ?? preferredCompileTarget;
    const initialFile = nextEntries.find(
      (entry) => entry.kind === "file" && entry.path === preferredFile
    );

    setCompileTargetState(preferredCompileTarget);
    setPreviewPdfFile(
      derivePdfPathForTarget(nextProject.config, preferredCompileTarget)
    );
    await refreshGitRepository();
    await refreshBibliographyIndex();

    if (currentWorkspace) {
      rememberRecentWorkspace(currentWorkspace);
    }

    if (initialFile?.kind === "file") {
      setActiveFile(initialFile.path);
      setOpenFiles([initialFile.path]);
      await ensureFileLoaded(initialFile.path, true);
      return;
    }

    setActiveFile("");
    setOpenFiles([]);
  }

  async function switchWorkspace(nextWorkspacePath: string) {
    const normalizedWorkspacePath = normalizeClientPath(nextWorkspacePath);

    if (normalizedWorkspacePath === workspacePath) {
      return true;
    }

    if (
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Switch",
        message: "Unsaved tab changes will be discarded.",
        title: "Switch workspaces?",
      }))
    ) {
      return false;
    }

    try {
      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: normalizedWorkspacePath }),
      });
      const data = await readJsonOrThrow<WorkspaceCatalogResponse>(response);
      const workspaceCatalog = parseWorkspaceCatalog(data.catalog);

      setWorkspacePath(workspaceCatalog.activeWorkspace.path);
      setMountedProjectsRoot(workspaceCatalog.mountedProjectsRoot);
      setWorkspaces(workspaceCatalog.projects);
      setProjectSwitcherOpen(false);
      resetWorkspaceView();
      await loadCurrentWorkspace(workspaceCatalog);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to switch workspace."
      );
      return false;
    }
  }

  async function createWorkspaceProject(input: {
    path: string;
    projectName?: string;
    template: WorkspaceProjectCreateTemplate;
    templateFile?: File | null;
  }) {
    const normalizedWorkspacePath = normalizeClientPath(input.path);

    if (!normalizedWorkspacePath) {
      setLog("A project path is required.");
      return false;
    }

    if (
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Create",
        message: "Unsaved tab changes will be discarded.",
        title: "Create and switch projects?",
      }))
    ) {
      return false;
    }

    if (input.template === "custom" && !input.templateFile) {
      setLog("Select a ZIP file for the custom template.");
      return false;
    }

    try {
      const response =
        input.template === "custom"
          ? await fetch("/api/workspace", {
              method: "POST",
              body: (() => {
                const formData = new FormData();
                formData.set("action", "create");
                formData.set("path", normalizedWorkspacePath);
                formData.set("projectName", input.projectName ?? "");
                formData.set("template", input.template);
                formData.set("templateFile", input.templateFile as File);
                return formData;
              })(),
            })
          : await fetch("/api/workspace", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "create",
                path: normalizedWorkspacePath,
                projectName: input.projectName,
                template: input.template,
              }),
            });
      const data = await readJsonOrThrow<WorkspaceCatalogResponse>(response);
      const workspaceCatalog = parseWorkspaceCatalog(data.catalog);

      setWorkspacePath(workspaceCatalog.activeWorkspace.path);
      setMountedProjectsRoot(workspaceCatalog.mountedProjectsRoot);
      setWorkspaces(workspaceCatalog.projects);
      setProjectSwitcherOpen(false);
      resetWorkspaceView();
      await loadCurrentWorkspace(workspaceCatalog);
      setLog(`Created project ${workspaceCatalog.activeWorkspace.path}.`);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to create the project."
      );
      return false;
    }
  }

  async function importWorkspaceProject(input: {
    path: string;
    projectName?: string;
  }) {
    const normalizedWorkspacePath = normalizeClientPath(input.path);

    if (!normalizedWorkspacePath) {
      setLog("A project path is required.");
      return false;
    }

    if (
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Import",
        message: "Unsaved tab changes will be discarded.",
        title: "Import and switch projects?",
      }))
    ) {
      return false;
    }

    try {
      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "import",
          path: normalizedWorkspacePath,
          projectName: input.projectName,
        }),
      });
      const data = await readJsonOrThrow<WorkspaceCatalogResponse>(response);
      const workspaceCatalog = parseWorkspaceCatalog(data.catalog);

      setWorkspacePath(workspaceCatalog.activeWorkspace.path);
      setMountedProjectsRoot(workspaceCatalog.mountedProjectsRoot);
      setWorkspaces(workspaceCatalog.projects);
      setProjectSwitcherOpen(false);
      resetWorkspaceView();
      await loadCurrentWorkspace(workspaceCatalog);
      setLog(`Imported project ${workspaceCatalog.activeWorkspace.path}.`);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to import the project."
      );
      return false;
    }
  }

  async function configureGitIdentity(input: {
    scope: "global" | "local";
    userEmail: string;
    userName: string;
  }) {
    const userName = input.userName.trim();
    const userEmail = input.userEmail.trim();

    if (!userName || !userEmail) {
      setLog("Both Git user name and email are required.");
      return false;
    }

    return runGitMutation(
      {
        action: "set-identity",
        scope: input.scope,
        userEmail,
        userName,
      },
      "Git identity saved.",
      { rehydrateActiveFile: false }
    );
  }

  async function promptForGitIdentity(options?: {
    initialScope?: "global" | "local";
    title?: string;
  }) {
    const userName = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: git.userName ?? "",
      title: options?.title ?? "Git user.name",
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
      choices:
        options?.initialScope === "global"
          ? [
              {
                label: "Global",
                value: "global",
              },
              {
                label: "Local",
                value: "local",
              },
            ]
          : [
              {
                label: "Local",
                value: "local",
              },
              {
                label: "Global",
                value: "global",
              },
            ],
      message:
        "Local saves the identity for just this repository. Global reuses it across TeXForge projects.",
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

  async function ensureGitIdentityForCommit() {
    if (git.identityConfigured) {
      return true;
    }

    return promptForGitIdentity({
      initialScope: git.isRepository ? "local" : "global",
      title: "Git user.name is required before committing",
    });
  }

  async function initializeGitRepository(options?: {
    includeLatexGitIgnore?: boolean;
  }) {
    if (git.isRepository) {
      setLog("This workspace is already inside a Git repository.");
      return false;
    }

    return runGitMutation(
      {
        action: "init",
        includeLatexGitIgnore: options?.includeLatexGitIgnore === true,
      },
      "Git repository initialized.",
      { rehydrateActiveFile: false }
    );
  }

  async function connectGitRemote(input: {
    name?: string;
    replaceExisting?: boolean;
    url: string;
  }) {
    const remoteName = (input.name ?? "origin").trim() || "origin";
    const remoteUrl = input.url.trim();

    if (!remoteUrl) {
      setLog("A remote repository URL is required.");
      return false;
    }

    if (!git.isRepository) {
      setLog("Initialize a Git repository before connecting a remote.");
      return false;
    }

    const shouldReplace =
      input.replaceExisting ??
      (git.remotes.includes(remoteName) &&
        (await requestConfirmation({
          confirmLabel: "Replace",
          title: `Replace remote ${remoteName}?`,
        })));

    if (git.remotes.includes(remoteName) && !shouldReplace) {
      return false;
    }

    return runGitMutation(
      {
        action: "add-remote",
        name: remoteName,
        replaceExisting: shouldReplace,
        url: remoteUrl,
      },
      "Remote connected.",
      { rehydrateActiveFile: false }
    );
  }

  async function cloneWorkspaceProjectFromRemote(input: {
    branch?: string;
    path: string;
    projectName?: string;
    remoteUrl: string;
  }) {
    const normalizedWorkspacePath = normalizeClientPath(input.path);

    if (!normalizedWorkspacePath) {
      setLog("A project path is required.");
      return false;
    }

    if (!input.remoteUrl.trim()) {
      setLog("A remote repository URL is required.");
      return false;
    }

    if (
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Clone",
        message: "Unsaved tab changes will be discarded.",
        title: "Clone and switch projects?",
      }))
    ) {
      return false;
    }

    try {
      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "clone-remote",
          branch: input.branch,
          path: normalizedWorkspacePath,
          projectName: input.projectName,
          remoteUrl: input.remoteUrl,
        }),
      });
      const data = await readJsonOrThrow<WorkspaceCatalogResponse>(response);
      const workspaceCatalog = parseWorkspaceCatalog(data.catalog);

      setWorkspacePath(workspaceCatalog.activeWorkspace.path);
      setMountedProjectsRoot(workspaceCatalog.mountedProjectsRoot);
      setWorkspaces(workspaceCatalog.projects);
      setProjectSwitcherOpen(false);
      resetWorkspaceView();
      await loadCurrentWorkspace(workspaceCatalog);
      setLog(`Cloned project ${workspaceCatalog.activeWorkspace.path}.`);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to clone the remote repository."
      );
      return false;
    }
  }

  async function importWorkspaceEntries(
    importEntries: Array<{ file: File; path: string }>,
    targetDirectory = ""
  ) {
    const normalizedTargetDirectory = normalizeClientPath(targetDirectory);
    const validEntries = importEntries.filter(
      (entry) => entry.path.trim().length > 0 && entry.file.size >= 0
    );

    if (validEntries.length === 0) {
      setLog("Select at least one file to import.");
      return false;
    }

    const formData = new FormData();
    formData.set("path", normalizedTargetDirectory);
    validEntries.forEach((entry) => {
      formData.append("files", entry.file, entry.file.name);
      formData.append("paths", normalizeClientPath(entry.path));
    });

    try {
      const response = await fetch("/api/file", {
        method: "POST",
        body: formData,
      });
      await readJsonOrThrow<MutationResponse & { paths?: string[] }>(response);
      await refreshFiles();
      await refreshBibliographyIndex();
      await refreshGitRepository();
      setLog(`Imported ${validEntries.length} file${validEntries.length === 1 ? "" : "s"}.`);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to import selected files."
      );
      return false;
    }
  }

  async function renameWorkspaceProject(
    currentWorkspacePath: string,
    nextWorkspacePath: string
  ) {
    const normalizedCurrentPath = normalizeClientPath(currentWorkspacePath);
    const normalizedNextPath = normalizeClientPath(nextWorkspacePath);

    if (!normalizedCurrentPath || !normalizedNextPath) {
      setLog("Both the current project path and the new project path are required.");
      return false;
    }

    if (
      normalizedCurrentPath === workspacePath &&
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Rename",
        message: "Unsaved tab changes will be discarded.",
        title: "Rename the active project?",
      }))
    ) {
      return false;
    }

    try {
      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rename",
          nextPath: normalizedNextPath,
          path: normalizedCurrentPath,
        }),
      });
      const data = await readJsonOrThrow<WorkspaceCatalogResponse>(response);
      const workspaceCatalog = parseWorkspaceCatalog(data.catalog);

      setWorkspacePath(workspaceCatalog.activeWorkspace.path);
      setMountedProjectsRoot(workspaceCatalog.mountedProjectsRoot);
      setWorkspaces(workspaceCatalog.projects);

      if (normalizedCurrentPath === workspacePath) {
        resetWorkspaceView();
        await loadCurrentWorkspace(workspaceCatalog);
      }

      setLog(`Renamed project to ${normalizedNextPath}.`);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to rename the project."
      );
      return false;
    }
  }

  async function archiveWorkspaceProject(targetWorkspacePath: string) {
    const normalizedWorkspacePath = normalizeClientPath(targetWorkspacePath);

    if (!normalizedWorkspacePath) {
      setLog("A project path is required.");
      return false;
    }

    if (
      normalizedWorkspacePath === workspacePath &&
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Archive",
        message: "Unsaved tab changes will be discarded.",
        title: "Archive the active project?",
      }))
    ) {
      return false;
    }

    try {
      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "archive",
          path: normalizedWorkspacePath,
        }),
      });
      const data = await readJsonOrThrow<WorkspaceCatalogResponse>(response);
      const workspaceCatalog = parseWorkspaceCatalog(data.catalog);

      setWorkspacePath(workspaceCatalog.activeWorkspace.path);
      setMountedProjectsRoot(workspaceCatalog.mountedProjectsRoot);
      setWorkspaces(workspaceCatalog.projects);

      if (normalizedWorkspacePath === workspacePath) {
        resetWorkspaceView();
        await loadCurrentWorkspace(workspaceCatalog);
      }

      setLog(`Archived project ${normalizedWorkspacePath}.`);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to archive the project."
      );
      return false;
    }
  }

  async function deleteWorkspaceProject(
    targetWorkspacePath: string,
    confirmationPath: string
  ) {
    const normalizedWorkspacePath = normalizeClientPath(targetWorkspacePath);
    const normalizedConfirmationPath = normalizeClientPath(confirmationPath);

    if (!normalizedWorkspacePath || !normalizedConfirmationPath) {
      setLog("A project path and confirmation path are required.");
      return false;
    }

    if (
      normalizedWorkspacePath === workspacePath &&
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Delete",
        danger: true,
        message: "Unsaved tab changes will be discarded.",
        title: "Delete the active project?",
      }))
    ) {
      return false;
    }

    try {
      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete",
          confirmationPath: normalizedConfirmationPath,
          path: normalizedWorkspacePath,
        }),
      });
      const data = await readJsonOrThrow<WorkspaceCatalogResponse>(response);
      const workspaceCatalog = parseWorkspaceCatalog(data.catalog);

      setWorkspacePath(workspaceCatalog.activeWorkspace.path);
      setMountedProjectsRoot(workspaceCatalog.mountedProjectsRoot);
      setWorkspaces(workspaceCatalog.projects);

      if (normalizedWorkspacePath === workspacePath) {
        resetWorkspaceView();
        await loadCurrentWorkspace(workspaceCatalog);
      }

      setLog(`Deleted project ${normalizedWorkspacePath}.`);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to delete the project."
      );
      return false;
    }
  }

  async function compileProject() {
    if (compileState === "running") {
      return;
    }

    setCompileState("running");
    setDiagnostics([]);
    setLog("Compiling project...");

    const savedAllDirtyFiles = await saveDirtyOpenFiles();

    if (!savedAllDirtyFiles) {
      setCompileState("error");
      return;
    }

    try {
      const response = await fetch("/api/compile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: compileTarget }),
      });
      const data = await readJsonOrThrow<CompileResponse>(response);
      const ok = data.ok === true;
      const cancelled = data.cancelled === true;
      const nextTarget =
        typeof data.target === "string" && data.target.length > 0
          ? data.target
          : compileTarget;
      const nextPdfFile =
        typeof data.pdfFile === "string" && data.pdfFile.length > 0
          ? data.pdfFile
          : derivePdfPathForTarget(project.config, nextTarget);
      const nextDiagnostics = Array.isArray(data.diagnostics)
        ? data.diagnostics.filter(
            (diagnostic): diagnostic is CompileDiagnostic => {
              return (
                typeof diagnostic === "object" &&
                diagnostic !== null &&
                (diagnostic.severity === "error" ||
                  diagnostic.severity === "warning") &&
                typeof diagnostic.message === "string" &&
                typeof diagnostic.raw === "string" &&
                typeof diagnostic.source === "string" &&
                (typeof diagnostic.path === "string" ||
                  diagnostic.path === null) &&
                (typeof diagnostic.line === "number" ||
                  diagnostic.line === null)
              );
            }
          )
        : [];
      const nextLog =
        typeof data.log === "string" && data.log.length > 0
          ? data.log
          : cancelled
            ? "Compilation cancelled."
          : ok
            ? "Compiled successfully."
            : "Compilation failed.";

      setCompileTargetState(nextTarget);
      setDiagnostics(nextDiagnostics);
      setPreviewPdfFile(nextPdfFile);
      setLog(nextLog);
      setCompileState(cancelled ? "idle" : ok ? "success" : "error");
      setPdfVersion(Date.now());

      if (ok) {
        setLastCompiledAt(new Date().toISOString());
      }

      await refreshFiles();
      await refreshBibliographyIndex();
      await refreshGitRepository();
    } catch (error) {
      setCompileState("error");
      setDiagnostics([]);
      setLog(
        error instanceof Error
          ? error.message
          : "An unknown compile error occurred."
      );
    }
  }

  async function cancelCompile() {
    if (compileState !== "running") {
      return false;
    }

    setLog("Cancelling compile...");

    try {
      const response = await fetch("/api/compile", { method: "DELETE" });
      await readJsonOrThrow<Record<string, unknown>>(response);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to cancel the active compile."
      );
      return false;
    }
  }

  async function stageGitPaths(paths: string[]) {
    const targetPaths = paths.map((path) => normalizeClientPath(path)).filter(Boolean);

    for (const path of targetPaths) {
      const session = fileSessions[path];

      if (session?.isLoaded && session.content !== session.savedContent) {
        const saved = await saveFileSession(path, session.content);

        if (!saved) {
          return false;
        }
      }
    }

    return runGitMutation(
      { action: "stage", paths: targetPaths },
      "Changes staged.",
      { rehydrateActiveFile: true }
    );
  }

  async function unstageGitPaths(paths: string[]) {
    return runGitMutation(
      {
        action: "unstage",
        paths: paths.map((path) => normalizeClientPath(path)).filter(Boolean),
      },
      "Changes unstaged.",
      { rehydrateActiveFile: false }
    );
  }

  async function discardGitPaths(paths: string[]) {
    const targetPaths = paths.map((path) => normalizeClientPath(path)).filter(Boolean);
    const hasDirtySession = targetPaths.some((path) => {
      const session = fileSessions[path];
      return session?.isLoaded && session.content !== session.savedContent;
    });

    if (
      hasDirtySession &&
      !(await requestConfirmation({
        confirmLabel: "Discard",
        danger: true,
        message: "Unsaved editor content for the selected paths will be lost.",
        title: "Discard changes?",
      }))
    ) {
      return false;
    }

    return runGitMutation(
      { action: "discard", paths: targetPaths },
      "Changes discarded.",
      { rehydrateActiveFile: true }
    );
  }

  async function commitGitChanges(message: string) {
    const identityReady = await ensureGitIdentityForCommit();

    if (!identityReady) {
      return false;
    }

    const savedAllDirtyFiles = await saveDirtyOpenFiles();

    if (!savedAllDirtyFiles) {
      return false;
    }

    return runGitMutation(
      { action: "commit", message },
      "Commit created.",
      { rehydrateActiveFile: true }
    );
  }

  async function checkoutGitReference(reference: string) {
    if (
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Checkout",
        message: "Dirty open tabs will be saved before switching refs.",
        title: `Checkout ${reference}?`,
      }))
    ) {
      return false;
    }

    const savedAllDirtyFiles = await saveDirtyOpenFiles();

    if (!savedAllDirtyFiles) {
      return false;
    }

    return runGitMutation(
      { action: "checkout", reference },
      "Checkout completed.",
      { rehydrateActiveFile: true }
    );
  }

  async function fetchGitRepository() {
    if (
      git.remotes.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Fetch",
        title: "Fetch updates from the configured remote?",
      }))
    ) {
      return false;
    }

    return runGitMutation(
      { action: "fetch" },
      "Fetch completed.",
      { rehydrateActiveFile: false }
    );
  }

  async function pullGitRepository() {
    if (
      dirtyOpenFiles.length > 0 &&
      !(await requestConfirmation({
        confirmLabel: "Pull",
        message: "Dirty open tabs will be saved before pulling.",
        title: "Pull remote changes?",
      }))
    ) {
      return false;
    }

    const savedAllDirtyFiles = await saveDirtyOpenFiles();

    if (!savedAllDirtyFiles) {
      return false;
    }

    if (
      !(await requestConfirmation({
        confirmLabel: "Pull",
        title: "Pull remote changes with fast-forward only?",
      }))
    ) {
      return false;
    }

    return runGitMutation(
      { action: "pull" },
      "Pull completed.",
      { rehydrateActiveFile: true }
    );
  }

  async function pushGitRepository() {
    if (
      !(await requestConfirmation({
        confirmLabel: "Push",
        title: "Push local commits to the configured remote?",
      }))
    ) {
      return false;
    }

    return runGitMutation(
      { action: "push" },
      "Push completed.",
      { rehydrateActiveFile: false }
    );
  }

  async function retryCompile() {
    await compileProject();
  }

  async function revealSourceInPreview(location: {
    column: number;
    line: number;
    path: string;
  }) {
    try {
      const response = await fetch("/api/synctex", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          column: location.column,
          direction: "forward",
          inputPath: normalizeClientPath(location.path),
          line: location.line,
          pdfPath: previewPdfFile,
        }),
      });
      const data = await readJsonOrThrow<{
        h?: number | null;
        height?: number | null;
        page?: number;
        width?: number | null;
        x?: number;
        y?: number;
      }>(response);

      if (
        typeof data.page !== "number" ||
        typeof data.x !== "number" ||
        typeof data.y !== "number"
      ) {
        throw new Error("SyncTeX did not return a usable preview position.");
      }

      setPreviewJumpTarget({
        h: typeof data.h === "number" ? data.h : null,
        height: typeof data.height === "number" ? data.height : null,
        page: data.page,
        width: typeof data.width === "number" ? data.width : null,
        x: data.x,
        y: data.y,
      });
      return true;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to reveal this source location in the preview."
      );
      return false;
    }
  }

  async function revealPreviewPositionInSource(location: {
    page: number;
    x: number;
    y: number;
  }) {
    try {
      const response = await fetch("/api/synctex", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          direction: "backward",
          page: location.page,
          pdfPath: previewPdfFile,
          x: location.x,
          y: location.y,
        }),
      });
      const data = await readJsonOrThrow<{
        column?: number;
        line?: number;
        path?: string;
      }>(response);

      if (
        typeof data.path !== "string" ||
        typeof data.line !== "number"
      ) {
        throw new Error("SyncTeX did not return a usable source location.");
      }

      await openFileAtPosition(data.path, {
        column: typeof data.column === "number" ? data.column : 1,
        line: data.line,
      });
      return true;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to reveal this preview position in the source."
      );
      return false;
    }
  }

  function setAutoCompileEnabled(enabled: boolean) {
    setAutoCompileEnabledState(enabled);

    try {
      window.localStorage.setItem(AUTO_COMPILE_STORAGE_KEY, String(enabled));
    } catch {}
  }

  function setCompileTarget(target: string) {
    const normalizedTarget = normalizeClientPath(target);
    const nextTarget = pickCompileTarget(
      project.compileTargets,
      normalizedTarget,
      project.config.mainFile
    );

    setCompileTargetState(nextTarget);
    setPreviewPdfFile(derivePdfPathForTarget(project.config, nextTarget));
  }

  async function openFile(filePath: string) {
    const normalizedPath = normalizeClientPath(filePath);

    if (!normalizedPath || loadingFilePath) {
      return;
    }

    setOpenFiles((currentFiles) =>
      currentFiles.includes(normalizedPath)
        ? currentFiles
        : [...currentFiles, normalizedPath]
    );
    setActiveFile(normalizedPath);

    if (fileSessions[normalizedPath]?.isLoaded) {
      return;
    }

    await ensureFileLoaded(normalizedPath);
  }

  async function openFileAtPosition(
    filePath: string,
    position: { column?: number; endColumn?: number; line?: number }
  ) {
    const normalizedPath = normalizeClientPath(filePath);

    if (!normalizedPath) {
      return;
    }

    const column = Math.max(1, position.column ?? 1);
    const endColumn = Math.max(column, position.endColumn ?? column + 1);
    const line = Math.max(1, position.line ?? 1);

    setEditorJumpTarget({
      column,
      endColumn,
      line,
      path: normalizedPath,
    });

    await openFile(normalizedPath);
  }

  async function createFile(filePath: string, initialContent = "") {
    const normalizedPath = normalizeClientPath(filePath);

    if (!normalizedPath) {
      setLog("A file path is required.");
      return false;
    }

    try {
      const response = await fetch("/api/file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create-file",
          content: initialContent,
          path: normalizedPath,
        }),
      });

      await readJsonOrThrow<MutationResponse>(response);
      const savedAt = new Date().toISOString();

      setFileSessions((currentSessions) => ({
        ...currentSessions,
        [normalizedPath]: createLoadedSession(initialContent, savedAt),
      }));

      if (normalizedPath === project.configPath) {
        await refreshProjectConfig();
      }

      await refreshFiles();
      if (
        normalizedPath === project.configPath ||
        normalizedPath.toLowerCase().endsWith(".bib")
      ) {
        await refreshBibliographyIndex();
      }
      await refreshGitRepository();
      await openFile(normalizedPath);
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to create the file."
      );
      return false;
    }
  }

  async function createDirectory(directoryPath: string) {
    const normalizedPath = normalizeClientPath(directoryPath);

    if (!normalizedPath) {
      setLog("A directory path is required.");
      return false;
    }

    try {
      const response = await fetch("/api/file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create-directory",
          path: normalizedPath,
        }),
      });

      await readJsonOrThrow<MutationResponse>(response);
      await refreshFiles();
      await refreshGitRepository();
      return true;
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : "Unable to create the directory."
      );
      return false;
    }
  }

  async function renameEntry(entryPath: string, nextPath: string) {
    const currentPath = normalizeClientPath(entryPath);
    const normalizedNextPath = normalizeClientPath(nextPath);

    if (!currentPath || !normalizedNextPath) {
      setLog("Both the current path and the new path are required.");
      return false;
    }

    try {
      const response = await fetch("/api/file", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nextPath: normalizedNextPath,
          path: currentPath,
        }),
      });

      await readJsonOrThrow<MutationResponse>(response);

      setOpenFiles((currentFiles) =>
        currentFiles.map((currentFile) =>
          remapNestedPath(currentFile, currentPath, normalizedNextPath)
        )
      );
      setActiveFile((currentFile) =>
        remapNestedPath(currentFile, currentPath, normalizedNextPath)
      );
      setFileSessions((currentSessions) => {
        const nextSessions: Record<string, FileSession> = {};

        Object.entries(currentSessions).forEach(([filePath, session]) => {
          nextSessions[
            remapNestedPath(filePath, currentPath, normalizedNextPath)
          ] = session;
        });

        return nextSessions;
      });

      if (
        currentPath === project.configPath ||
        normalizedNextPath === project.configPath
      ) {
        await refreshProjectConfig();
      } else if (
        compileTarget === currentPath ||
        compileTarget.startsWith(`${currentPath}/`)
      ) {
        setCompileTarget(
          remapNestedPath(compileTarget, currentPath, normalizedNextPath)
        );
      }

      await refreshFiles();
      if (
        currentPath === project.configPath ||
        normalizedNextPath === project.configPath ||
        currentPath.toLowerCase().endsWith(".bib") ||
        normalizedNextPath.toLowerCase().endsWith(".bib")
      ) {
        await refreshBibliographyIndex();
      }
      await refreshGitRepository();
      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to rename that entry."
      );
      return false;
    }
  }

  async function deleteEntry(entryPath: string) {
    const normalizedPath = normalizeClientPath(entryPath);

    if (!normalizedPath) {
      setLog("A workspace path is required.");
      return false;
    }

    try {
      const response = await fetch("/api/file", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: normalizedPath }),
      });

      await readJsonOrThrow<MutationResponse>(response);

      const nextOpenFiles = openFiles.filter(
        (currentFile) =>
          currentFile !== normalizedPath &&
          !currentFile.startsWith(`${normalizedPath}/`)
      );
      const fallbackPath =
        activeFile === normalizedPath ||
        activeFile.startsWith(`${normalizedPath}/`)
          ? pickNextOpenFile(openFiles, normalizedPath)
          : activeFile;

      setFileSessions((currentSessions) => {
        const nextSessions: Record<string, FileSession> = {};

        Object.entries(currentSessions).forEach(([filePath, session]) => {
          if (
            filePath !== normalizedPath &&
            !filePath.startsWith(`${normalizedPath}/`)
          ) {
            nextSessions[filePath] = session;
          }
        });

        return nextSessions;
      });

      if (nextOpenFiles.length > 0) {
        setOpenFiles(nextOpenFiles);
      } else if (files.some((file) => file.path === project.config.mainFile)) {
        setOpenFiles([project.config.mainFile]);
      } else {
        setOpenFiles([]);
      }

      if (fallbackPath) {
        setActiveFile(fallbackPath);

        if (!fileSessions[fallbackPath]?.isLoaded) {
          await ensureFileLoaded(fallbackPath);
        }
      } else {
        setActiveFile("");
      }

      await refreshFiles();
      if (
        normalizedPath === project.configPath ||
        normalizedPath.toLowerCase().endsWith(".bib")
      ) {
        await refreshBibliographyIndex();
      }

      if (
        normalizedPath === project.configPath ||
        compileTarget === normalizedPath ||
        compileTarget.startsWith(`${normalizedPath}/`)
      ) {
        await refreshProjectConfig();
      }

      await refreshGitRepository();

      return true;
    } catch (error) {
      setLog(
        error instanceof Error ? error.message : "Unable to delete that entry."
      );
      return false;
    }
  }

  async function closeActiveFile(filePath: string) {
    const normalizedPath = normalizeClientPath(filePath);
    const session = fileSessions[normalizedPath];

    if (!normalizedPath || openFiles.length <= 1) {
      return;
    }

    if (
      session?.isLoaded &&
      session.content !== session.savedContent &&
      !(await requestConfirmation({
        confirmLabel: "Close",
        danger: true,
        message: "Unsaved changes in this tab will be lost.",
        title: `Close ${normalizedPath}?`,
      }))
    ) {
      return;
    }

    const nextActivePath =
      activeFile === normalizedPath
        ? pickNextOpenFile(openFiles, normalizedPath)
        : activeFile;
    const nextOpenFiles = openFiles.filter(
      (currentFile) => currentFile !== normalizedPath
    );

    setOpenFiles(nextOpenFiles);
    setFileSessions((currentSessions) => {
      const nextSessions = { ...currentSessions };
      delete nextSessions[normalizedPath];
      return nextSessions;
    });

    if (activeFile === normalizedPath && nextActivePath) {
      setActiveFile(nextActivePath);

      if (!fileSessions[nextActivePath]?.isLoaded) {
        await ensureFileLoaded(nextActivePath);
      }
    }
  }

  function updateContent(value: string) {
    if (!activeFile) {
      return;
    }

    startTransition(() => {
      setFileSessions((currentSessions) => {
        const currentSession = currentSessions[activeFile];

        if (!currentSession) {
          return currentSessions;
        }

        return {
          ...currentSessions,
          [activeFile]: {
            ...currentSession,
            content: value,
          },
        };
      });
    });
  }

  const bootstrapWorkspace = useEffectEvent(() => {
    void (async () => {
      setAutoCompileEnabledState(readStoredAutoCompilePreference());
      setRecentWorkspacesState(readStoredRecentWorkspaces());
      const workspaceCatalog = await refreshWorkspaces();
      setProjectSwitcherOpen(shouldAutoOpenProjectSwitcher(workspaceCatalog));
      await loadCurrentWorkspace(workspaceCatalog);
    })();
  });
  const runAutoCompile = useEffectEvent(() => {
    void compileProject();
  });
  const pollBibliographyWatch = useEffectEvent(() => {
    void (async () => {
      const nextWatch = await refreshBibliographyWatchStatus();

      if (!nextWatch.enabled) {
        if (bibliography.watch.enabled) {
          setBibliography((currentValue) => ({
            ...currentValue,
            watch: nextWatch,
          }));
        }

        return;
      }

      if (nextWatch.fingerprint === bibliography.watch.fingerprint) {
        if (
          nextWatch.availableExportPaths.join("|") !==
            bibliography.watch.availableExportPaths.join("|") ||
          nextWatch.exportPaths.join("|") !== bibliography.watch.exportPaths.join("|") ||
          nextWatch.newestUpdateAt !== bibliography.watch.newestUpdateAt
        ) {
          setBibliography((currentValue) => ({
            ...currentValue,
            watch: nextWatch,
          }));
        }

        return;
      }

      const nextBibliography = await refreshBibliographyIndex();

      if (nextBibliography.watch.fingerprint !== bibliography.watch.fingerprint) {
        setLog(
          nextBibliography.watch.availableExportPaths.length > 0
            ? "Detected a Better BibTeX export change and refreshed the bibliography index."
            : "Zotero export watch updated."
        );
      }
    })();
  });

  useEffect(() => {
    queueMicrotask(() => {
      bootstrapWorkspace();
    });
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 1024px)");
    const syncLayout = () => setIsCompactLayout(mediaQuery.matches);

    syncLayout();
    mediaQuery.addEventListener("change", syncLayout);

    return () => mediaQuery.removeEventListener("change", syncLayout);
  }, []);

  useEffect(() => {
    if (!isAutoCompilePending) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      runAutoCompile();
    }, AUTO_COMPILE_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [
    compileTarget,
    isAutoCompilePending,
    dirtyOpenFiles,
  ]);

  useEffect(() => {
    if (!bibliography.watch.enabled) {
      return;
    }

    pollBibliographyWatch();
    const intervalId = window.setInterval(() => {
      pollBibliographyWatch();
    }, BIBLIOGRAPHY_WATCH_POLL_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [bibliography.watch.enabled]);

  const value: WorkspaceContextValue = {
    activeFile,
    autoCompileEnabled,
    bibliography,
    compileTarget,
    compileState,
    content,
    diagnostics,
    directories,
    dirtyOpenFiles,
    entries,
    files,
    generatedFiles,
    git,
    gitDiff,
    isDirty,
    isLoading,
    isSaving,
    lastCompiledAt,
    lastCompiledLabel: formatTimestamp(lastCompiledAt),
    lastSavedAt,
    lastSavedLabel: formatTimestamp(lastSavedAt),
    log,
    mountedProjectsRoot,
    openFiles,
    pdfVersion,
    project,
    previewPdfFile,
    recentWorkspaces,
    sourceFiles,
    workspacePath,
    workspaces,
    zotero,
    ui: {
    commandPaletteOpen,
    commandPaletteMode,
    projectSwitcherOpen,
    pendingCitationInsert,
    editorJumpTarget,
      isCompactLayout,
      isAutoCompilePending,
      previewJumpTarget,
    },
    actions: {
      cancelCompile,
      clearPendingCitationInsert: (id) =>
        setPendingCitationInsert((currentRequest) =>
          currentRequest?.id === id ? null : currentRequest
        ),
      clearEditorJumpTarget: () => setEditorJumpTarget(null),
      clearPreviewJumpTarget: () => setPreviewJumpTarget(null),
      checkoutGitReference,
      cloneWorkspaceProjectFromRemote,
      browseZoteroCollections,
      closeGitDiff: () =>
        setGitDiff({ diff: null, error: null, isLoading: false }),
      closeActiveFile,
      closeCommandPalette: () => {
        setCommandPaletteOpen(false);
        setCommandPaletteMode("all");
      },
      closeProjectSwitcher: () => setProjectSwitcherOpen(false),
      compileProject,
      commitGitChanges,
      configureGitIdentity,
      connectGitRemote,
      createDirectory,
      createFile,
      createWorkspaceProject,
      discoverZoteroLibraries,
      initializeGitRepository,
      importWorkspaceEntries,
      importWorkspaceProject,
      archiveWorkspaceProject,
      deleteWorkspaceProject,
      discardGitPaths,
      deleteEntry,
      fetchGitRepository,
      insertCitationKey,
      openCommandPalette: (mode = "all") => {
        setCommandPaletteMode(mode);
        setCommandPaletteOpen(true);
      },
      openProjectSwitcher: () => setProjectSwitcherOpen(true),
      openFile,
      openFileAtPosition,
      pullGitRepository,
      pushGitRepository,
      requestChoice,
      requestConfirmation,
      requestTextInput,
      refreshBibliographyIndex,
      refreshFiles,
      refreshGitDiff,
      refreshGitRepository,
      refreshProjectConfig,
      refreshZoteroItems,
      refreshWorkspaces,
      renameWorkspaceProject,
      renameEntry,
      revealPreviewPositionInSource,
      revealSourceInPreview,
      retryCompile,
      saveActiveFile,
      searchWorkspace,
      showGitDiff,
      stageGitPaths,
      setAutoCompileEnabled,
      setCompileTarget,
      setContent: updateContent,
      switchWorkspace,
      toggleCommandPalette: () => {
        setCommandPaletteMode("all");
        setCommandPaletteOpen((currentValue) => !currentValue);
      },
      toggleProjectSwitcher: () =>
        setProjectSwitcherOpen((currentValue) => !currentValue),
      unstageGitPaths,
      updateProjectZoteroSettings,
    },
  };

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
      <AppDialog
        key={appDialogRequest?.id ?? "empty"}
        request={appDialogRequest}
        onClose={() => setAppDialogRequest(null)}
      />
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext);

  if (!context) {
    throw new Error("useWorkspace must be used inside a WorkspaceProvider.");
  }

  return context;
}

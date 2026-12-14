"use client";

import { createContext, useContext } from "react";
import type { GitRemoteAuthMode } from "@/features/workspace/git-remote-auth";

import type {
  TexforgeBuildConfig,
  TexforgeConfig,
  TexforgeExportConfig,
  TexforgeZoteroConfig,
} from "@/lib/project/config";
import type {
  BibliographyIndex,
  CompileDiagnostic,
  GitDiffScope,
  GitFileDiff,
  GitRepositoryState,
  MountedProjectsRoot,
  WorkspaceCatalog,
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
export type DocumentLifecyclePhase =
  | "idle"
  | "saving"
  | "compiling"
  | "refreshing"
  | "ready"
  | "error";
export type DocumentLifecycleSource =
  | "auto-compile"
  | "manual-compile"
  | "rebuild-compile"
  | "retry-compile"
  | "save";
export type CommandPaletteMode = "all" | "citations" | "files";
export type ProjectSwitcherActionMode = "clone" | "create" | "import" | null;
export type SettingsSection =
  | "project"
  | "editor"
  | "bibliography"
  | "git";

export type FileSession = {
  content: string;
  isLoaded: boolean;
  lastSavedAt: string | null;
  savedContent: string;
};

export type EditorJumpTarget = {
  column: number;
  endColumn: number;
  line: number;
  path: string;
};

export type PreviewJumpTarget = {
  h: number | null;
  height: number | null;
  page: number;
  width: number | null;
  x: number;
  y: number;
};

export type CitationInsertRequest = {
  citationKey: string;
  id: number;
};

export type ReviewThreadStatus = "open" | "resolved" | "working";

export type ReviewThreadRange = {
  endColumn: number;
  endLine: number;
  startColumn: number;
  startLine: number;
};

export type EditorContentChange = {
  range: {
    endColumn: number;
    endLineNumber: number;
    startColumn: number;
    startLineNumber: number;
  };
  text: string;
};

export type ReviewComment = {
  author: string;
  body: string;
  createdAt: string;
  id: string;
};

export type ReviewThreadAnchor = {
  contextAfter: string | null;
  contextBefore: string | null;
  excerpt: string | null;
};

export type ReviewThread = {
  anchor: ReviewThreadAnchor | null;
  author: string;
  body: string;
  comments: ReviewComment[];
  createdAt: string;
  id: string;
  line: number | null;
  path: string | null;
  range: ReviewThreadRange | null;
  status: ReviewThreadStatus;
  title: string;
  updatedAt: string;
};

export type StoredReviewThreads = {
  schemaVersion: 4;
  threads: ReviewThread[];
};

export type GitWorkflowNotice = {
  action: string | null;
  code: string | null;
  message: string | null;
};

export type ProjectConfigState = {
  compileTargets: string[];
  config: TexforgeConfig;
  configPath: string;
  exists: boolean;
};

export type DocumentLifecycleState = {
  label: string;
  phase: DocumentLifecyclePhase;
  source: DocumentLifecycleSource | null;
};

export type WorkspaceContextValue = {
  activeFile: string;
  autoCompileEnabled: boolean;
  bibliography: BibliographyIndex;
  compileTarget: string;
  compileState: CompileState;
  content: string;
  citationPreviewLimit: number;
  documentLifecycle: DocumentLifecycleState;
  diagnostics: CompileDiagnostic[];
  directories: WorkspaceDirectory[];
  dirtyOpenFiles: string[];
  entries: WorkspaceEntry[];
  files: WorkspaceFile[];
  generatedFiles: WorkspaceFile[];
  git: GitRepositoryState;
  gitWorkflowNotice: GitWorkflowNotice;
  gitDiff: {
    diff: GitFileDiff | null;
    error: string | null;
    isLoading: boolean;
  };
  hasActiveProject: boolean;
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
  reviewThreads: ReviewThread[];
  showBuildFiles: boolean;
  sourceFiles: WorkspaceFile[];
  mountedProjectsRoot: MountedProjectsRoot;
  workspacePath: string;
  workspaces: WorkspaceProject[];
  wordSuggestionsEnabled: boolean;
  zoteroPreviewLimit: number;
  zotero: ZoteroSyncState;
  ui: {
    commandPaletteOpen: boolean;
    commandPaletteMode: CommandPaletteMode;
    projectSwitcherMode: ProjectSwitcherActionMode;
    projectSwitcherOpen: boolean;
    settingsOpen: boolean;
    settingsSection: SettingsSection;
    pendingCitationInsert: CitationInsertRequest | null;
    editorJumpTarget: EditorJumpTarget | null;
    gitPendingAction: string | null;
    highlightedReviewThreadId: string | null;
    isCompactLayout: boolean;
    isAutoCompilePending: boolean;
    previewJumpTarget: PreviewJumpTarget | null;
  };
  actions: {
    abortGitMerge: () => Promise<boolean>;
    cancelCompile: () => Promise<boolean>;
    clearPendingCitationInsert: (id: number) => void;
    closeGitDiff: () => void;
    clearEditorJumpTarget: () => void;
    clearPreviewJumpTarget: () => void;
    clearGitWorkflowNotice: () => void;
    clearHighlightedReviewThread: () => void;
    closeActiveFile: (filePath: string) => Promise<void>;
    closeOpenFiles: (filePaths: string[]) => Promise<boolean>;
    closeCommandPalette: () => void;
    closeProjectSwitcher: () => void;
    closeSettings: () => void;
    compileProject: (options?: { clean?: boolean }) => Promise<void>;
    rebuildProject: () => Promise<void>;
    commitGitChanges: (message: string) => Promise<boolean>;
    createReviewThread: (input: {
      body: string;
      line?: number | null;
      path?: string | null;
      range?: ReviewThreadRange | null;
      title: string;
    }) => Promise<boolean>;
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
      archiveFile?: File | null;
      folderEntries?: Array<{ file: File; path: string }>;
      mode?: "folder" | "workspace" | "zip";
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
    checkoutTrackingGitBranch: (input: {
      localName?: string;
      remoteReference: string;
    }) => Promise<boolean>;
    cloneWorkspaceProjectFromRemote: (input: {
      authMode?: GitRemoteAuthMode;
      authToken?: string;
      authUserName?: string;
      branch?: string;
      path: string;
      projectName?: string;
      remoteUrl: string;
    }) => Promise<boolean>;
    browseZoteroCollections: () => Promise<ZoteroRemoteCollection[]>;
    connectGitRemote: (input: {
      authMode?: GitRemoteAuthMode;
      authToken?: string;
      authUserName?: string;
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
    createGitBranch: (input: {
      name: string;
      startPoint?: string;
    }) => Promise<boolean>;
    fetchGitRepository: () => Promise<boolean>;
    initializeGitRepository: (options?: {
      includeLatexGitIgnore?: boolean;
    }) => Promise<boolean>;
    mergeGitReference: (reference: string) => Promise<boolean>;
    insertCitationKey: (citationKey: string) => boolean;
    openCommandPalette: (mode?: CommandPaletteMode) => void;
    openProjectSwitcher: (mode?: ProjectSwitcherActionMode) => void;
    openSettings: (section?: SettingsSection) => void;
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
      inputType?: "password" | "text";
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
    refreshReviewThreads: () => Promise<ReviewThread[]>;
    refreshWorkspaces: () => Promise<WorkspaceCatalog>;
    renameWorkspaceProject: (
      workspacePath: string,
      nextWorkspacePath: string
    ) => Promise<boolean>;
    renameEntry: (entryPath: string, nextPath: string) => Promise<boolean>;
    revealFolderInFileManager: (projectPath?: string) => Promise<boolean>;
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
    restoreGitFileFromHistory: (input: {
      path: string;
      reference: string;
    }) => Promise<boolean>;
    restoreGitProjectFromHistory: (reference: string) => Promise<boolean>;
    retryCompile: () => Promise<void>;
    saveActiveFile: (value?: string) => Promise<boolean>;
    searchWorkspace: (query: string) => Promise<WorkspaceSearchMatch[]>;
    showGitDiff: (path: string, scope: GitDiffScope) => Promise<boolean>;
    addReviewThreadReply: (input: {
      body: string;
      threadId: string;
    }) => Promise<boolean>;
    deleteReviewThread: (threadId: string) => Promise<boolean>;
    updateReviewReply: (input: {
      body: string;
      commentId: string;
      threadId: string;
    }) => Promise<boolean>;
    highlightReviewThread: (threadId: string) => void;
    stageGitPaths: (paths: string[]) => Promise<boolean>;
    setAutoCompileEnabled: (enabled: boolean) => void;
    setCitationPreviewLimit: (limit: number) => void;
    setCompileTarget: (target: string) => void;
    switchWorkspace: (workspacePath: string) => Promise<boolean>;
    setContent: (value: string, changes?: EditorContentChange[]) => void;
    setSettingsSection: (section: SettingsSection) => void;
    setShowBuildFiles: (enabled: boolean) => void;
    setWordSuggestionsEnabled: (enabled: boolean) => void;
    setZoteroPreviewLimit: (limit: number) => void;
    toggleCommandPalette: () => void;
    toggleProjectSwitcher: () => void;
    unstageGitPaths: (paths: string[]) => Promise<boolean>;
    updateReviewThreadStatus: (
      threadId: string,
      status: ReviewThreadStatus
    ) => Promise<boolean>;
    updateReviewThread: (input: {
      body: string;
      line?: number | null;
      range?: ReviewThreadRange | null;
      threadId: string;
      title: string;
    }) => Promise<boolean>;
    updateProjectSettings: (input: {
      build?: Partial<
        Pick<
          TexforgeBuildConfig,
          "bibliography" | "engine" | "glossaries" | "index" | "timeoutMs"
        >
      >;
      export?: Partial<TexforgeExportConfig>;
      mainFile?: string;
      pdfFile?: string;
      projectName?: string;
    }) => Promise<boolean>;
    updateProjectZoteroSettings: (
      input: TexforgeZoteroConfig & { preserveExistingApiKey?: boolean }
    ) => Promise<boolean>;
  };
};

export type EntryListResponse = {
  entries?: WorkspaceEntry[];
};

export type FileContentResponse = {
  content?: string;
};

export type CompileResponse = {
  cancelled?: boolean;
  diagnostics?: CompileDiagnostic[];
  log?: string;
  ok?: boolean;
  pdfFile?: string;
  target?: string;
};

export type SearchResponse = {
  matches?: WorkspaceSearchMatch[];
};

export type GitRepositoryResponse = {
  diff?: GitFileDiff;
  git?: GitRepositoryState;
  message?: string;
};

export type BibliographyResponse = {
  bibliography?: BibliographyIndex;
  watch?: BibliographyIndex["watch"];
};

export type ZoteroResponse = {
  collections?: ZoteroRemoteCollection[];
  items?: ZoteroRemoteItem[];
  libraries?: ZoteroRemoteLibrary[];
};

export type WorkspaceCatalogResponse = {
  catalog?: WorkspaceCatalog;
};

export type MutationResponse = {
  nextPath?: string;
  ok?: boolean;
  path?: string;
};

export type AppDialogRequest =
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
      inputType?: "password" | "text";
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

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useWorkspace() {
  const context = useContext(WorkspaceContext);

  if (!context) {
    throw new Error("useWorkspace must be used inside a WorkspaceProvider.");
  }

  return context;
}

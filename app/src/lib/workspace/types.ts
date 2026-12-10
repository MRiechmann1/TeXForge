export type WorkspaceEntry = {
  extension: string;
  kind: "directory" | "file";
  name: string;
  path: string;
  size: number;
};

export type WorkspaceFile = WorkspaceEntry & {
  kind: "file";
};

export type WorkspaceDirectory = WorkspaceEntry & {
  kind: "directory";
};

export type WorkspaceSearchMatch = {
  column: number;
  endColumn: number;
  line: number;
  name: string;
  path: string;
  preview: string;
};

export type CompileDiagnosticSeverity = "error" | "warning";

export type CompileDiagnostic = {
  detail?: string | null;
  hint?: string | null;
  line: number | null;
  message: string;
  path: string | null;
  raw: string;
  severity: CompileDiagnosticSeverity;
  source: string;
};

export type BibliographyEntry = {
  attachments: BibliographyAttachment[];
  authors: string[];
  collections: string[];
  citationKey: string;
  doi: string | null;
  entryType: string;
  fields: Record<string, string>;
  line: number;
  path: string;
  publication: string | null;
  tags: string[];
  title: string | null;
  venue: string | null;
  year: string | null;
};

export type BibliographyAttachment = {
  kind: "file" | "url";
  label: string | null;
  mimeType: string | null;
  target: string;
};

export type BibliographyFile = {
  entries: number;
  path: string;
};

export type BibliographyIssueKind =
  | "duplicate-key"
  | "malformed-entry"
  | "missing-key";

export type BibliographyIssue = {
  citationKey: string | null;
  kind: BibliographyIssueKind;
  line: number;
  message: string;
  path: string;
  severity: "error" | "warning";
};

export type BibliographyIndex = {
  entries: BibliographyEntry[];
  files: BibliographyFile[];
  generatedAt: string;
  issues: BibliographyIssue[];
  watch: {
    availableExportPaths: string[];
    enabled: boolean;
    exportPaths: string[];
    fingerprint: string;
    missingExportPaths: string[];
    newestUpdateAt: string | null;
  };
  totalEntries: number;
  totalFiles: number;
  totalIssues: number;
};

export type ZoteroSyncIssue = {
  message: string;
  severity: "error" | "warning";
};

export type ZoteroRemoteLibrary = {
  id: string;
  label: string;
  type: "group" | "user";
};

export type ZoteroRemoteCollection = {
  itemCount: number | null;
  key: string;
  label: string;
  parentKey: string | null;
};

export type ZoteroRemoteItem = {
  abstractNote: string | null;
  authors: string[];
  containerTitle: string | null;
  citationKey: string;
  date: string | null;
  doi: string | null;
  formattedReference: string | null;
  isbn: string | null;
  issue: string | null;
  itemKey: string;
  itemType: string;
  pages: string | null;
  place: string | null;
  publication: string | null;
  publisher: string | null;
  tags: string[];
  title: string | null;
  url: string | null;
  volume: string | null;
  year: string | null;
};

export type ZoteroSyncState = {
  collections: ZoteroRemoteCollection[];
  error: string | null;
  issues: ZoteroSyncIssue[];
  items: ZoteroRemoteItem[];
  lastSyncedAt: string | null;
  libraries: ZoteroRemoteLibrary[];
  selectedCollectionKey: string | null;
  status: "error" | "idle" | "loading" | "ready";
};

export type WorkspaceEntryFileState = "invalid" | "missing" | "ready";

export type WorkspaceProject = {
  bibliographySources: string[];
  entryFileState: WorkspaceEntryFileState;
  hasConfig: boolean;
  hasGitRepository: boolean;
  lastOpenedAt: string | null;
  mainFile: string | null;
  path: string;
  projectName: string;
};

export type MountedProjectsRoot = {
  canRevealInFileManager?: boolean;
  name: string;
};

export type ActiveWorkspace = {
  path: string;
};

export type WorkspaceCatalog = {
  activeWorkspace: ActiveWorkspace;
  mountedProjectsRoot: MountedProjectsRoot;
  projects: WorkspaceProject[];
};

export type WorkspaceProjectTemplate =
  | "article"
  | "beamer"
  | "empty"
  | "report";

export type WorkspaceProjectCreateTemplate = WorkspaceProjectTemplate | "custom";

export type GitChangeKind =
  | "added"
  | "copied"
  | "deleted"
  | "modified"
  | "renamed"
  | "type-changed"
  | "unmerged"
  | "untracked";

export type GitFileChange = {
  kind: GitChangeKind;
  path: string;
  previousPath: string | null;
};

export type GitBranch = {
  current: boolean;
  name: string;
  remote: boolean;
  upstream: string | null;
};

export type GitCommit = {
  authoredAt: string | null;
  authorName: string;
  hash: string;
  relativeDate: string;
  shortHash: string;
  subject: string;
};

export type GitRepositoryState = {
  ahead: number;
  behind: number;
  branches: GitBranch[];
  commits: GitCommit[];
  hasGit: boolean;
  hasMergeConflict?: boolean;
  identityConfigured: boolean;
  isMerging?: boolean;
  isRepository: boolean;
  remotes: string[];
  stagedChanges: GitFileChange[];
  currentBranch: string | null;
  rootPath: string | null;
  userEmail: string | null;
  userName: string | null;
  unstagedChanges: GitFileChange[];
};

export type GitDiffScope = "staged" | "unstaged";

export type GitFileDiff = {
  isBinary: boolean;
  path: string;
  previousPath: string | null;
  rawDiff: string;
  scope: GitDiffScope;
};

export type GitComparisonTarget = "current" | "commit";

export type GitComparison = {
  baseReference: string;
  changes: GitFileChange[];
  isBinary: boolean;
  path: string | null;
  rawDiff: string;
  targetReference: string;
  targetType: GitComparisonTarget;
};

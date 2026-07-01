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
  line: number | null;
  message: string;
  path: string | null;
  raw: string;
  severity: CompileDiagnosticSeverity;
  source: string;
};

export type BibliographyEntry = {
  authors: string[];
  citationKey: string;
  doi: string | null;
  entryType: string;
  fields: Record<string, string>;
  line: number;
  path: string;
  title: string | null;
  venue: string | null;
  year: string | null;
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
  totalEntries: number;
  totalFiles: number;
  totalIssues: number;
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
  isRepository: boolean;
  remotes: string[];
  stagedChanges: GitFileChange[];
  currentBranch: string | null;
  rootPath: string | null;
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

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

export type WorkspaceProject = {
  hasConfig: boolean;
  mainFile: string | null;
  path: string;
  projectName: string;
};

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

export type GitRepositoryState = {
  ahead: number;
  behind: number;
  hasGit: boolean;
  isRepository: boolean;
  stagedChanges: GitFileChange[];
  currentBranch: string | null;
  rootPath: string | null;
  unstagedChanges: GitFileChange[];
};

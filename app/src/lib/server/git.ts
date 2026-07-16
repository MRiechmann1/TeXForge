import path from "path";
import { spawn } from "child_process";
import { readFile, rm, stat, writeFile } from "fs/promises";

import { RouteError } from "@/lib/server/api";
import { redactGitRemoteSecrets } from "@/features/workspace/git-remote-auth";
import { normalizeWorkspacePath, resolveWorkspacePath } from "@/lib/server/workspace";
import type {
  GitBranch,
  GitChangeKind,
  GitCommit,
  GitDiffScope,
  GitFileDiff,
  GitFileChange,
  GitRepositoryState,
} from "@/lib/workspace/types";

type GitCommandResult = {
  code: number | null;
  stderr: string;
  stdout: string;
};

type GitExecError = Error & {
  code?: string;
};

type GitStatusSnapshot = {
  ahead: number;
  behind: number;
  currentBranch: string | null;
  stagedChanges: GitFileChange[];
  unstagedChanges: GitFileChange[];
};

type GitIdentity = {
  identityConfigured: boolean;
  userEmail: string | null;
  userName: string | null;
};

export async function detectGitRepository(options: {
  mountedWorkspaceRoot: string;
  workspaceRoot: string;
}): Promise<GitRepositoryState> {
  const identity = await readGitIdentity(options.workspaceRoot);
  const insideWorkTree = await runGitCommand(
    ["rev-parse", "--is-inside-work-tree"],
    options.workspaceRoot
  );

  if (insideWorkTree.kind === "missing-binary") {
    return {
      ahead: 0,
      behind: 0,
      branches: [],
      commits: [],
      currentBranch: null,
      hasGit: false,
      identityConfigured: false,
      isRepository: false,
      remotes: [],
      rootPath: null,
      stagedChanges: [],
      userEmail: null,
      userName: null,
      unstagedChanges: [],
    };
  }

  if (
    insideWorkTree.result.code !== 0 ||
    insideWorkTree.result.stdout.trim().toLowerCase() !== "true"
  ) {
    return {
      ahead: 0,
      behind: 0,
      branches: [],
      commits: [],
      currentBranch: null,
      hasGit: true,
      identityConfigured: identity.identityConfigured,
      isRepository: false,
      remotes: [],
      rootPath: null,
      stagedChanges: [],
      userEmail: identity.userEmail,
      userName: identity.userName,
      unstagedChanges: [],
    };
  }

  const topLevel = await runGitCommand(
    ["rev-parse", "--show-toplevel"],
    options.workspaceRoot
  );

  if (topLevel.kind === "missing-binary" || topLevel.result.code !== 0) {
    return {
      ahead: 0,
      behind: 0,
      branches: [],
      commits: [],
      currentBranch: null,
      hasGit: true,
      identityConfigured: identity.identityConfigured,
      isRepository: true,
      remotes: [],
      rootPath: null,
      stagedChanges: [],
      userEmail: identity.userEmail,
      userName: identity.userName,
      unstagedChanges: [],
    };
  }

  const status = await runGitCommand(
    ["status", "--porcelain=v1", "-z", "--branch", "--renames"],
    options.workspaceRoot
  );

  const statusResult =
    status.kind === "result"
      ? parseGitStatus(status.result.stdout)
      : {
          ahead: 0,
          behind: 0,
          currentBranch: null,
          stagedChanges: [] as GitFileChange[],
          unstagedChanges: [] as GitFileChange[],
        };
  const [branches, commits, remotes] = await Promise.all([
    listGitBranches(options.workspaceRoot),
    listGitHistory(options.workspaceRoot),
    listGitRemotes(options.workspaceRoot),
  ]);

  return {
    ahead: statusResult.ahead,
    behind: statusResult.behind,
    branches,
    commits,
    currentBranch: statusResult.currentBranch,
    hasGit: true,
    identityConfigured: identity.identityConfigured,
    isRepository: true,
    remotes,
    rootPath: toWorkspaceRelativePath(
      options.mountedWorkspaceRoot,
      topLevel.result.stdout.trim()
    ),
    stagedChanges: statusResult.stagedChanges,
    userEmail: identity.userEmail,
    userName: identity.userName,
    unstagedChanges: statusResult.unstagedChanges,
  };
}

export async function initializeGitRepository(options: {
  includeLatexGitIgnore?: boolean;
  mountedWorkspaceRoot: string;
  workspaceRoot: string;
}) {
  const gitState = await detectGitRepository(options);

  if (!gitState.hasGit) {
    throw new RouteError("Git is not available in this environment.", {
      code: "GIT_UNAVAILABLE",
      status: 503,
    });
  }

  if (gitState.isRepository) {
    throw new RouteError("This workspace is already inside a Git repository.", {
      code: "GIT_REPOSITORY_EXISTS",
      status: 409,
    });
  }

  await runGitCommandOrThrow(
    ["init", "--initial-branch=main"],
    options.workspaceRoot
  );

  if (options.includeLatexGitIgnore) {
    await ensureLatexGitIgnore(options.workspaceRoot);
    await commitInitialGitIgnoreIfIdentityExists(options.workspaceRoot);
  }

  return detectGitRepository(options);
}

export async function configureGitIdentity(options: {
  mountedWorkspaceRoot: string;
  scope: "global" | "local";
  userEmail: string;
  userName: string;
  workspaceRoot: string;
}) {
  const userName = options.userName.trim();
  const userEmail = options.userEmail.trim();

  if (!userName) {
    throw new RouteError("A Git user name is required.", {
      code: "MISSING_GIT_USER_NAME",
      status: 400,
    });
  }

  if (!userEmail) {
    throw new RouteError("A Git user email is required.", {
      code: "MISSING_GIT_USER_EMAIL",
      status: 400,
    });
  }

  if (options.scope === "local") {
    await ensureGitRepositoryAvailable(options);
  } else {
    const gitState = await detectGitRepository(options);

    if (!gitState.hasGit) {
      throw new RouteError("Git is not available in this environment.", {
        code: "GIT_UNAVAILABLE",
        status: 503,
      });
    }
  }

  const scopeArgs = options.scope === "global" ? ["--global"] : [];
  await runGitCommandOrThrow(
    ["config", ...scopeArgs, "user.name", userName],
    options.workspaceRoot
  );
  await runGitCommandOrThrow(
    ["config", ...scopeArgs, "user.email", userEmail],
    options.workspaceRoot
  );
  return detectGitRepository(options);
}

export async function connectGitRemote(options: {
  mountedWorkspaceRoot: string;
  name: string;
  replaceExisting?: boolean;
  url: string;
  workspaceRoot: string;
}) {
  const name = options.name.trim();
  const url = options.url.trim();

  if (!name) {
    throw new RouteError("A remote name is required.", {
      code: "MISSING_GIT_REMOTE_NAME",
      status: 400,
    });
  }

  if (!url) {
    throw new RouteError("A remote URL is required.", {
      code: "MISSING_GIT_REMOTE_URL",
      status: 400,
    });
  }

  const repositoryState = await ensureGitRepositoryAvailable(options);
  const hasRemote = repositoryState.remotes.includes(name);

  await runGitCommandOrThrow(
    hasRemote
      ? options.replaceExisting
        ? ["remote", "set-url", name, url]
        : ["remote", "add", name, url]
      : ["remote", "add", name, url],
    options.workspaceRoot
  );
  return detectGitRepository(options);
}

export async function stageGitPaths(options: {
  mountedWorkspaceRoot: string;
  paths: string[];
  workspaceRoot: string;
}) {
  const paths = normalizeGitPaths(options.paths);
  await ensureGitRepositoryAvailable(options);
  await runGitCommandOrThrow(["add", "--", ...paths], options.workspaceRoot);
  return detectGitRepository(options);
}

export async function unstageGitPaths(options: {
  mountedWorkspaceRoot: string;
  paths: string[];
  workspaceRoot: string;
}) {
  const paths = normalizeGitPaths(options.paths);
  await ensureGitRepositoryAvailable(options);
  await runGitCommandOrThrow(
    ["restore", "--staged", "--", ...paths],
    options.workspaceRoot
  );
  return detectGitRepository(options);
}

export async function discardGitPaths(options: {
  mountedWorkspaceRoot: string;
  paths: string[];
  workspaceRoot: string;
}) {
  const paths = normalizeGitPaths(options.paths);
  const repositoryState = await ensureGitRepositoryAvailable(options);

  for (const path of paths) {
    const matchingChange = repositoryState.unstagedChanges.find(
      (change) => change.path === path
    );

    if (matchingChange?.kind === "untracked") {
      const { resolvedPath } = resolveWorkspacePath(path, {
        workspaceRoot: options.workspaceRoot,
      });
      await rm(resolvedPath, { force: true, recursive: true });
      continue;
    }

    await runGitCommandOrThrow(
      ["restore", "--worktree", "--source=HEAD", "--", path],
      options.workspaceRoot
    );
  }

  return detectGitRepository(options);
}

export async function commitGitChanges(options: {
  message: string;
  mountedWorkspaceRoot: string;
  workspaceRoot: string;
}) {
  const message = options.message.trim();

  if (!message) {
    throw new RouteError("A commit message is required.", {
      code: "MISSING_COMMIT_MESSAGE",
      status: 400,
    });
  }

  const gitState = await ensureGitRepositoryAvailable(options);
  ensureGitIdentityConfigured(gitState);
  await runGitCommandOrThrow(["commit", "-m", message], options.workspaceRoot);
  return detectGitRepository(options);
}

export async function fetchGitRepository(options: {
  mountedWorkspaceRoot: string;
  workspaceRoot: string;
}) {
  await ensureGitRepositoryAvailable(options);
  await runGitCommandOrThrow(["fetch", "--prune"], options.workspaceRoot);
  return detectGitRepository(options);
}

export async function pullGitRepository(options: {
  mountedWorkspaceRoot: string;
  workspaceRoot: string;
}) {
  const repositoryState = await ensureGitRepositoryAvailable(options);

  if (
    repositoryState.stagedChanges.length > 0 ||
    repositoryState.unstagedChanges.length > 0
  ) {
    throw new RouteError("Commit, discard, or stash local changes before pulling.", {
      code: "GIT_DIRTY_WORKTREE",
      status: 409,
    });
  }

  await runGitCommandOrThrow(["pull", "--ff-only"], options.workspaceRoot);
  return detectGitRepository(options);
}

export async function pushGitRepository(options: {
  mountedWorkspaceRoot: string;
  workspaceRoot: string;
}) {
  const gitState = await ensureGitRepositoryAvailable(options);
  const currentBranch = gitState.currentBranch
    ? gitState.branches.find(
        (branch) => !branch.remote && branch.name === gitState.currentBranch
      ) ?? null
    : null;
  const hasUpstream = !!currentBranch?.upstream;

  await runGitCommandOrThrow(
    hasUpstream || !gitState.currentBranch
      ? ["push"]
      : ["push", "-u", gitState.remotes[0] ?? "origin", gitState.currentBranch],
    options.workspaceRoot
  );
  return detectGitRepository(options);
}

export async function checkoutGitReference(options: {
  mountedWorkspaceRoot: string;
  reference: string;
  workspaceRoot: string;
}) {
  const reference = options.reference.trim();

  if (!reference) {
    throw new RouteError("A branch or ref is required for checkout.", {
      code: "MISSING_GIT_REFERENCE",
      status: 400,
    });
  }

  await ensureGitRepositoryAvailable(options);
  await runGitCommandOrThrow(["checkout", reference], options.workspaceRoot);
  return detectGitRepository(options);
}

export async function createGitBranch(options: {
  mountedWorkspaceRoot: string;
  name: string;
  startPoint?: string;
  workspaceRoot: string;
}) {
  const name = options.name.trim();
  const startPoint = options.startPoint?.trim();

  if (!name) {
    throw new RouteError("A local branch name is required.", {
      code: "MISSING_GIT_BRANCH_NAME",
      status: 400,
    });
  }

  await ensureGitRepositoryAvailable(options);
  await runGitCommandOrThrow(
    ["checkout", "-b", name, ...(startPoint ? [startPoint] : [])],
    options.workspaceRoot
  );
  return detectGitRepository(options);
}

export async function checkoutTrackingGitBranch(options: {
  mountedWorkspaceRoot: string;
  localName?: string;
  remoteReference: string;
  workspaceRoot: string;
}) {
  const remoteReference = normalizeRemoteBranchReference(options.remoteReference);
  const localName = options.localName?.trim() || deriveLocalBranchName(remoteReference);

  if (!localName) {
    throw new RouteError("A local branch name is required.", {
      code: "MISSING_GIT_BRANCH_NAME",
      status: 400,
    });
  }

  await ensureGitRepositoryAvailable(options);
  await runGitCommandOrThrow(
    ["checkout", "--track", "-b", localName, remoteReference],
    options.workspaceRoot
  );
  return detectGitRepository(options);
}

export async function mergeGitReference(options: {
  mountedWorkspaceRoot: string;
  reference: string;
  workspaceRoot: string;
}) {
  const reference = options.reference.trim();

  if (!reference) {
    throw new RouteError("A branch or ref is required.", {
      code: "INVALID_GIT_REFERENCE",
      status: 400,
    });
  }

  await ensureGitRepositoryAvailable(options);
  await runGitCommandOrThrow(["merge", reference], options.workspaceRoot);
  return detectGitRepository(options);
}

export async function readGitFileDiff(options: {
  mountedWorkspaceRoot: string;
  path: string;
  scope: GitDiffScope;
  workspaceRoot: string;
}): Promise<GitFileDiff> {
  const normalizedPath = normalizeWorkspacePath(options.path);
  const repositoryState = await ensureGitRepositoryAvailable(options);
  const change =
    options.scope === "staged"
      ? repositoryState.stagedChanges.find((entry) => entry.path === normalizedPath)
      : repositoryState.unstagedChanges.find((entry) => entry.path === normalizedPath);

  if (!change) {
    throw new RouteError("That Git change is not available in this workspace.", {
      code: "GIT_CHANGE_NOT_FOUND",
      status: 404,
    });
  }

  if (options.scope === "unstaged" && change.kind === "untracked") {
    return {
      isBinary: false,
      path: normalizedPath,
      previousPath: change.previousPath,
      rawDiff: await createUntrackedFileDiff(normalizedPath, options.workspaceRoot),
      scope: options.scope,
    };
  }

  const diffResult = await runGitCommandOrThrow(
    [
      "diff",
      "--no-ext-diff",
      "--no-color",
      "--unified=3",
      ...(options.scope === "staged" ? ["--cached"] : []),
      "--",
      normalizedPath,
    ],
    options.workspaceRoot
  );

  const rawDiff = diffResult.stdout.trimEnd();

  return {
    isBinary: isBinaryDiff(rawDiff),
    path: normalizedPath,
    previousPath: change.previousPath,
    rawDiff,
    scope: options.scope,
  };
}

async function runGitCommand(
  args: string[],
  cwd: string
): Promise<
  | { kind: "missing-binary" }
  | { kind: "result"; result: GitCommandResult }
> {
  try {
    const result = await new Promise<GitCommandResult>((resolve, reject) => {
      const child = spawn("git", args, {
        cwd,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
      let stdout = "";
      let stderr = "";

      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        stdout += chunk;
      });
      child.stderr.on("data", (chunk: string) => {
        stderr += chunk;
      });

      child.on("error", reject);
      child.on("close", (code) => {
        resolve({
          code,
          stderr,
          stdout,
        });
      });
    });

    return { kind: "result", result };
  } catch (error) {
    const execError = error as GitExecError;

    if (execError?.code === "ENOENT") {
      return { kind: "missing-binary" };
    }

    throw error;
  }
}

async function runGitCommandOrThrow(args: string[], cwd: string) {
  const result = await runGitCommand(args, cwd);

  if (result.kind === "missing-binary") {
    throw new RouteError("Git is not available in this environment.", {
      code: "GIT_UNAVAILABLE",
      status: 503,
    });
  }

  if (result.result.code !== 0) {
    throw new RouteError(readGitErrorMessage(result.result.stderr), {
      code: "GIT_COMMAND_FAILED",
      status: 409,
    });
  }

  return result.result;
}

async function ensureGitRepositoryAvailable(options: {
  mountedWorkspaceRoot: string;
  workspaceRoot: string;
}) {
  const gitState = await detectGitRepository(options);

  if (!gitState.hasGit) {
    throw new RouteError("Git is not available in this environment.", {
      code: "GIT_UNAVAILABLE",
      status: 503,
    });
  }

  if (!gitState.isRepository) {
    throw new RouteError("This workspace is not inside a Git repository.", {
      code: "GIT_REPOSITORY_NOT_FOUND",
      status: 409,
    });
  }

  return gitState;
}

async function readGitIdentity(workspaceRoot: string): Promise<GitIdentity> {
  const [userName, userEmail] = await Promise.all([
    readGitConfigValue(["config", "user.name"], workspaceRoot),
    readGitConfigValue(["config", "user.email"], workspaceRoot),
  ]);

  return {
    identityConfigured: !!userName && !!userEmail,
    userEmail,
    userName,
  };
}

async function readGitConfigValue(args: string[], cwd: string) {
  const result = await runGitCommand(args, cwd);

  if (result.kind === "missing-binary") {
    return null;
  }

  if (result.result.code !== 0) {
    return null;
  }

  const value = result.result.stdout.trim();
  return value.length > 0 ? value : null;
}

function ensureGitIdentityConfigured(gitState: GitRepositoryState) {
  if (gitState.identityConfigured) {
    return;
  }

  throw new RouteError(
    "Git user.name and user.email are not configured. Set them before creating commits.",
    {
      code: "GIT_IDENTITY_MISSING",
      status: 409,
    }
  );
}

async function ensureLatexGitIgnore(workspaceRoot: string) {
  const gitIgnorePath = path.join(workspaceRoot, ".gitignore");

  try {
    await stat(gitIgnorePath);
    return;
  } catch {}

  await writeFile(
    gitIgnorePath,
    [
      "*.aux",
      "*.bbl",
      "*.bcf",
      "*.blg",
      "*.fdb_latexmk",
      "*.fls",
      "*.lof",
      "*.log",
      "*.lot",
      "*.out",
      "*.pdf",
      "*.run.xml",
      "*.synctex.gz",
      "*.toc",
      "",
    ].join("\n"),
    "utf8"
  );
}

async function commitInitialGitIgnoreIfIdentityExists(workspaceRoot: string) {
  const identity = await readGitIdentity(workspaceRoot);

  if (!identity.identityConfigured) {
    return;
  }

  await runGitCommandOrThrow(["add", "--", ".gitignore"], workspaceRoot);
  const stagedGitIgnore = await runGitCommandOrThrow(
    ["diff", "--cached", "--name-only", "--", ".gitignore"],
    workspaceRoot
  );

  if (!stagedGitIgnore.stdout.trim()) {
    return;
  }

  await runGitCommandOrThrow(
    ["commit", "-m", "Initial LaTeX gitignore"],
    workspaceRoot
  );
}

async function listGitBranches(workspaceRoot: string): Promise<GitBranch[]> {
  const result = await runGitCommand(
    [
      "branch",
      "--all",
      "--no-color",
      "--format=%(refname:short)%1f%(HEAD)%1f%(upstream:short)",
    ],
    workspaceRoot
  );

  if (result.kind === "missing-binary" || result.result.code !== 0) {
    return [];
  }

  return result.result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = "", head = "", upstream = ""] = line.split("\x1f");

      return {
        current: head === "*",
        name: normalizeGitPath(name),
        remote: name.startsWith("remotes/"),
        upstream: upstream.trim().length > 0 ? normalizeGitPath(upstream) : null,
      };
    })
    .filter((branch) => branch.name.length > 0 && !branch.name.endsWith("/HEAD"));
}

async function listGitHistory(
  workspaceRoot: string,
  options?: { limit?: number; reference?: string }
): Promise<GitCommit[]> {
  const result = await runGitCommand(
    [
      "log",
      `--max-count=${options?.limit ?? 12}`,
      "--date=relative",
      "--pretty=format:%H%x1f%h%x1f%an%x1f%ar%x1f%s",
      ...(options?.reference ? [options.reference] : []),
    ],
    workspaceRoot
  );

  if (result.kind === "missing-binary" || result.result.code !== 0) {
    return [];
  }

  return result.result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [
        hash = "",
        shortHash = "",
        authorName = "",
        relativeDate = "",
        subject = "",
      ] = line.split("\x1f");

      return {
        authorName,
        hash,
        relativeDate,
        shortHash,
        subject,
      };
    })
    .filter((commit) => commit.hash.length > 0);
}

async function listGitRemotes(workspaceRoot: string) {
  const result = await runGitCommand(["remote"], workspaceRoot);

  if (result.kind === "missing-binary" || result.result.code !== 0) {
    return [];
  }

  return result.result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function toWorkspaceRelativePath(workspaceRoot: string, repositoryRoot: string) {
  const relativePath = path.relative(workspaceRoot, repositoryRoot);

  if (!relativePath) {
    return "";
  }

  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    return null;
  }

  return relativePath.replaceAll("\\", "/");
}

function parseGitStatus(stdout: string): GitStatusSnapshot {
  const entries = stdout.split("\0").filter((entry) => entry.length > 0);
  let currentBranch: string | null = null;
  let ahead = 0;
  let behind = 0;
  const stagedChanges: GitFileChange[] = [];
  const unstagedChanges: GitFileChange[] = [];

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];

    if (entry.startsWith("## ")) {
      const branchLine = entry.slice(3).trim();
      const aheadMatch = branchLine.match(/ahead (\d+)/);
      const behindMatch = branchLine.match(/behind (\d+)/);
      ahead = aheadMatch ? Number(aheadMatch[1]) : 0;
      behind = behindMatch ? Number(behindMatch[1]) : 0;

      if (branchLine.startsWith("HEAD (no branch)")) {
        currentBranch = null;
      } else if (branchLine.startsWith("No commits yet on ")) {
        currentBranch = branchLine.slice("No commits yet on ".length).trim() || null;
      } else if (branchLine.startsWith("Initial commit on ")) {
        currentBranch = branchLine.slice("Initial commit on ".length).trim() || null;
      } else {
        const branchName = branchLine
          .split("...")[0]
          .split(" [")[0]
          .trim();
        currentBranch = branchName.length > 0 ? branchName : null;
      }

      continue;
    }

    if (entry.length < 3) {
      continue;
    }

    const stagedCode = entry[0];
    const unstagedCode = entry[1];
    const firstPath = entry.slice(3);
    const isRenameLike =
      stagedCode === "R" ||
      stagedCode === "C" ||
      unstagedCode === "R" ||
      unstagedCode === "C";
    const previousPath = isRenameLike ? firstPath : null;
    const nextPath = isRenameLike ? entries[index + 1] ?? firstPath : firstPath;

    if (isRenameLike) {
      index += 1;
    }

    const stagedKind = mapGitStatusCode(stagedCode, true);
    const unstagedKind = mapGitStatusCode(unstagedCode, false);

    if (stagedKind) {
      stagedChanges.push({
        kind: stagedKind,
        path: normalizeGitPath(nextPath),
        previousPath: previousPath ? normalizeGitPath(previousPath) : null,
      });
    }

    if (unstagedKind) {
      unstagedChanges.push({
        kind: unstagedKind,
        path: normalizeGitPath(nextPath),
        previousPath: previousPath ? normalizeGitPath(previousPath) : null,
      });
    }
  }

  return {
    ahead,
    behind,
    currentBranch,
    stagedChanges,
    unstagedChanges,
  };
}

export async function readGitHistory(options: {
  limit?: number;
  mountedWorkspaceRoot: string;
  reference: string;
  workspaceRoot: string;
}) {
  await ensureGitRepositoryAvailable(options);

  const reference = options.reference.trim();

  if (!reference) {
    throw new RouteError("A branch or ref is required.", {
      code: "MISSING_GIT_REFERENCE",
      status: 400,
    });
  }

  return listGitHistory(options.workspaceRoot, {
    limit: options.limit ?? 6,
    reference,
  });
}

function normalizeGitPaths(paths: string[]) {
  const normalizedPaths = paths
    .map((path) => normalizeWorkspacePath(path))
    .filter((path, index, collection) => collection.indexOf(path) === index);

  if (normalizedPaths.length === 0) {
    throw new RouteError("At least one Git path is required.", {
      code: "MISSING_GIT_PATH",
      status: 400,
    });
  }

  return normalizedPaths;
}

function readGitErrorMessage(stderr: string) {
  const message = redactGitRemoteSecrets(stderr.trim());
  return message.length > 0 ? message : "The Git command failed.";
}

function mapGitStatusCode(
  code: string,
  isStagedColumn: boolean
): GitChangeKind | null {
  switch (code) {
    case "A":
      return "added";
    case "C":
      return "copied";
    case "D":
      return "deleted";
    case "M":
      return "modified";
    case "R":
      return "renamed";
    case "T":
      return "type-changed";
    case "U":
      return "unmerged";
    case "?":
      return isStagedColumn ? null : "untracked";
    case " ":
      return null;
    default:
      return null;
  }
}

function normalizeGitPath(value: string) {
  return value.trim().replaceAll("\\", "/");
}

function normalizeRemoteBranchReference(reference: string) {
  const normalized = normalizeGitPath(reference);

  if (!normalized) {
    throw new RouteError("A remote branch is required.", {
      code: "MISSING_GIT_REFERENCE",
      status: 400,
    });
  }

  return normalized.startsWith("remotes/") ? normalized.slice("remotes/".length) : normalized;
}

function deriveLocalBranchName(remoteReference: string) {
  const normalized = normalizeRemoteBranchReference(remoteReference);
  const segments = normalized.split("/");
  return segments.length > 1 ? segments.slice(1).join("/") : normalized;
}

async function createUntrackedFileDiff(filePath: string, workspaceRoot: string) {
  const { resolvedPath } = resolveWorkspacePath(filePath, { workspaceRoot });
  const fileStat = await stat(resolvedPath);

  if (!fileStat.isFile()) {
    throw new RouteError("Only file diffs can be displayed.", {
      code: "EXPECTED_FILE",
      status: 409,
    });
  }

  const content = await readFile(resolvedPath, "utf8");
  const lines = content.split(/\r?\n/);
  const contentLines =
    lines.at(-1) === "" ? lines.slice(0, -1) : lines;

  return [
    `diff --git a/${filePath} b/${filePath}`,
    "new file mode 100644",
    "index 0000000..0000000",
    "--- /dev/null",
    `+++ b/${filePath}`,
    `@@ -0,0 +1,${contentLines.length} @@`,
    ...contentLines.map((line) => `+${line}`),
  ].join("\n");
}

function isBinaryDiff(rawDiff: string) {
  return rawDiff.includes("Binary files ") || rawDiff.includes("GIT binary patch");
}

import path from "path";
import { spawn } from "child_process";
import { mkdir, readFile, rm, stat, writeFile } from "fs/promises";

import { RouteError } from "@/lib/server/api";
import { redactGitRemoteSecrets } from "@/features/workspace/git-remote-auth";
import {
  assertSafeGitRemoteUrl,
  normalizeWorkspacePath,
  resolveWorkspacePath,
} from "@/lib/server/workspace";

const DEFAULT_GIT_TIMEOUT_MS = 30000;
const NETWORK_GIT_TIMEOUT_MS = 60000;

function assertSafeGitName(value: string, label: string, code: string) {
  const trimmed = value.trim();

  if (!trimmed) {
    throw new RouteError(`${label} is required.`, {
      code,
      status: 400,
    });
  }

  if (trimmed.startsWith("-") || /[\r\n\0]/.test(trimmed)) {
    throw new RouteError(`${label} is invalid.`, {
      code,
      status: 400,
    });
  }

  return trimmed;
}
import type {
  GitBranch,
  GitChangeKind,
  GitComparison,
  GitCommit,
  GitDiffScope,
  GitFileDiff,
  GitFileChange,
  GitRepositoryState,
  WorkspaceEntry,
  WorkspaceFile,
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
  const [branches, commits, remotes, isMerging] = await Promise.all([
    listGitBranches(options.workspaceRoot),
    listGitHistory(options.workspaceRoot),
    listGitRemotes(options.workspaceRoot),
    detectGitMergeInProgress(options.workspaceRoot),
  ]);
  const hasMergeConflict =
    statusResult.stagedChanges.some((change) => change.kind === "unmerged") ||
    statusResult.unstagedChanges.some((change) => change.kind === "unmerged");

  return {
    ahead: statusResult.ahead,
    behind: statusResult.behind,
    branches,
    commits,
    currentBranch: statusResult.currentBranch,
    hasGit: true,
    hasMergeConflict,
    identityConfigured: identity.identityConfigured,
    isMerging,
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
  const name = assertSafeGitName(
    options.name,
    "A remote name",
    "MISSING_GIT_REMOTE_NAME"
  );
  const url = assertSafeGitRemoteUrl(options.url);

  const repositoryState = await ensureGitRepositoryAvailable(options);
  const hasRemote = repositoryState.remotes.includes(name);

  await runGitCommandOrThrow(
    hasRemote
      ? options.replaceExisting
        ? ["remote", "set-url", "--", name, url]
        : ["remote", "add", "--", name, url]
      : ["remote", "add", "--", name, url],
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

export async function restoreGitFileFromHistory(options: {
  mountedWorkspaceRoot: string;
  path: string;
  reference: string;
  workspaceRoot: string;
}) {
  const reference = normalizeRequiredGitReference(
    options.reference,
    "A commit ref is required."
  );
  const normalizedPath = normalizeWorkspacePath(options.path);

  await ensureGitRepositoryAvailable(options);
  await runGitCommandOrThrow(
    ["cat-file", "-e", `${reference}:${normalizedPath}`],
    options.workspaceRoot
  );
  const safetySnapshotPath = await createFileRestoreSafetySnapshot(
    normalizedPath,
    options.workspaceRoot
  );
  await runGitCommandOrThrow(
    ["restore", `--source=${reference}`, "--worktree", "--", normalizedPath],
    options.workspaceRoot
  );

  return {
    git: await detectGitRepository(options),
    safetySnapshotPath,
  };
}

export async function restoreGitProjectFromHistory(options: {
  mountedWorkspaceRoot: string;
  reference: string;
  workspaceRoot: string;
}) {
  const reference = normalizeRequiredGitReference(
    options.reference,
    "A commit ref is required."
  );

  await ensureGitRepositoryAvailable(options);
  await runGitCommandOrThrow(
    ["cat-file", "-e", `${reference}^{tree}`],
    options.workspaceRoot
  );
  const safetySnapshotRef = await createProjectRestoreSafetySnapshot(
    options.workspaceRoot
  );
  await runGitCommandOrThrow(
    ["restore", `--source=${reference}`, "--worktree", ":/"],
    options.workspaceRoot
  );

  return {
    git: await detectGitRepository(options),
    safetySnapshotRef,
  };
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
  await runGitCommandOrThrow(["fetch", "--prune"], options.workspaceRoot, {
    timeoutMs: NETWORK_GIT_TIMEOUT_MS,
  });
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

  await runGitCommandOrThrow(["pull", "--ff-only"], options.workspaceRoot, {
    timeoutMs: NETWORK_GIT_TIMEOUT_MS,
  });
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
    options.workspaceRoot,
    { timeoutMs: NETWORK_GIT_TIMEOUT_MS }
  );
  return detectGitRepository(options);
}

export async function checkoutGitReference(options: {
  mountedWorkspaceRoot: string;
  reference: string;
  workspaceRoot: string;
}) {
  const reference = assertSafeGitName(
    options.reference,
    "A branch or ref",
    "MISSING_GIT_REFERENCE"
  );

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
  const name = assertSafeGitName(
    options.name,
    "A local branch name",
    "MISSING_GIT_BRANCH_NAME"
  );
  const startPoint = options.startPoint?.trim()
    ? assertSafeGitName(options.startPoint, "Start point", "INVALID_GIT_REFERENCE")
    : undefined;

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
  const remoteReference = assertSafeGitName(
    normalizeRemoteBranchReference(options.remoteReference),
    "A remote branch reference",
    "INVALID_GIT_REFERENCE"
  );
  const localName = assertSafeGitName(
    options.localName?.trim() || deriveLocalBranchName(remoteReference),
    "A local branch name",
    "MISSING_GIT_BRANCH_NAME"
  );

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
  const reference = assertSafeGitName(
    options.reference,
    "A branch or ref",
    "INVALID_GIT_REFERENCE"
  );

  await ensureGitRepositoryAvailable(options);
  await runGitCommandOrThrow(["merge", reference], options.workspaceRoot);
  return detectGitRepository(options);
}

export async function abortGitMerge(options: {
  mountedWorkspaceRoot: string;
  workspaceRoot: string;
}) {
  await ensureGitRepositoryAvailable(options);
  await runGitCommandOrThrow(["merge", "--abort"], options.workspaceRoot);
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

export async function readGitComparison(options: {
  baseReference: string;
  mountedWorkspaceRoot: string;
  path?: string | null;
  targetReference?: string | null;
  workspaceRoot: string;
}): Promise<GitComparison> {
  await ensureGitRepositoryAvailable(options);

  const baseReference = normalizeRequiredGitReference(
    options.baseReference,
    "A base commit ref is required."
  );
  const targetReference = options.targetReference
    ? normalizeRequiredGitReference(
        options.targetReference,
        "A target commit ref is required."
      )
    : "";
  const normalizedPath = options.path
    ? normalizeWorkspacePath(options.path, { allowEmpty: true })
    : "";
  const targetArgs = targetReference ? [targetReference] : [];
  const pathArgs = normalizedPath ? ["--", normalizedPath] : [];
  const [summaryResult, diffResult] = await Promise.all([
    runGitCommandOrThrow(
      [
        "diff",
        "--name-status",
        "-z",
        "--find-renames",
        baseReference,
        ...targetArgs,
        ...pathArgs,
      ],
      options.workspaceRoot
    ),
    runGitCommandOrThrow(
      [
        "diff",
        "--no-ext-diff",
        "--no-color",
        "--unified=3",
        baseReference,
        ...targetArgs,
        ...pathArgs,
      ],
      options.workspaceRoot
    ),
  ]);
  const rawDiff = diffResult.stdout.trimEnd();

  return {
    baseReference,
    changes: parseGitNameStatus(summaryResult.stdout),
    isBinary: normalizedPath ? isBinaryDiff(rawDiff) : false,
    path: normalizedPath || null,
    rawDiff,
    targetReference: targetReference || "Current workspace",
    targetType: targetReference ? "commit" : "current",
  };
}

async function detectGitMergeInProgress(workspaceRoot: string) {
  const result = await runGitCommand(
    ["rev-parse", "-q", "--verify", "MERGE_HEAD"],
    workspaceRoot
  );

  return result.kind === "result" && result.result.code === 0;
}

async function runGitCommand(
  args: string[],
  cwd: string,
  options?: { timeoutMs?: number }
): Promise<
  | { kind: "missing-binary" }
  | { kind: "result"; result: GitCommandResult }
> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_GIT_TIMEOUT_MS;

  try {
    const result = await new Promise<GitCommandResult>((resolve, reject) => {
      let settled = false;
      let timedOut = false;
      const child = spawn("git", args, {
        cwd,
        env: {
          ...process.env,
          GIT_ALLOW_PROTOCOL: "http:https:ssh:git:file",
          GIT_ASKPASS: "",
          GIT_TERMINAL_PROMPT: "0",
        },
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
      let stdout = "";
      let stderr = "";

      const timeoutId = setTimeout(() => {
        timedOut = true;
        child.kill("SIGTERM");
        setTimeout(() => {
          if (!settled) {
            child.kill("SIGKILL");
          }
        }, 2000).unref();
      }, timeoutMs);

      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        stdout += chunk;
      });
      child.stderr.on("data", (chunk: string) => {
        stderr += chunk;
      });

      child.on("error", (error) => {
        if (settled) {
          return;
        }

        settled = true;
        clearTimeout(timeoutId);
        reject(error);
      });
      child.on("close", (code) => {
        if (settled) {
          return;
        }

        settled = true;
        clearTimeout(timeoutId);

        if (timedOut) {
          reject(
            new RouteError("The Git command timed out. Check remote connectivity or credentials.", {
              code: "GIT_TIMEOUT",
              status: 504,
            })
          );
          return;
        }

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

async function runGitCommandOrThrow(
  args: string[],
  cwd: string,
  options?: { timeoutMs?: number }
) {
  const result = await runGitCommand(args, cwd, options);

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
      "--pretty=format:%H%x1f%h%x1f%an%x1f%aI%x1f%ar%x1f%s",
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
        authoredAt = "",
        relativeDate = "",
        subject = "",
      ] = line.split("\x1f");

      return {
        authoredAt: authoredAt.trim() || null,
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

export async function readGitSnapshot(options: {
  mountedWorkspaceRoot: string;
  path?: string | null;
  reference: string;
  workspaceRoot: string;
}) {
  await ensureGitRepositoryAvailable(options);

  const reference = options.reference.trim();

  if (!reference) {
    throw new RouteError("A commit ref is required.", {
      code: "MISSING_GIT_REFERENCE",
      status: 400,
    });
  }

  const entries = await listGitSnapshotEntries(reference, options.workspaceRoot);
  const normalizedPath = options.path
    ? normalizeWorkspacePath(options.path, { allowEmpty: true })
    : "";
  const selectedPath =
    normalizedPath ||
    entries.find(
      (entry): entry is WorkspaceFile =>
        entry.kind === "file" &&
        [".tex", ".bib", ".md", ".txt"].includes(entry.extension.toLowerCase())
    )?.path ||
    entries.find((entry): entry is WorkspaceFile => entry.kind === "file")?.path ||
    "";
  const selectedEntry = selectedPath
    ? entries.find((entry) => entry.kind === "file" && entry.path === selectedPath)
    : null;
  const content = selectedEntry
    ? await readGitSnapshotFile(reference, selectedEntry.path, options.workspaceRoot)
    : "";

  return {
    content,
    entries,
    path: selectedEntry?.path ?? "",
    reference,
  };
}

async function listGitSnapshotEntries(reference: string, workspaceRoot: string) {
  const result = await runGitCommandOrThrow(
    ["ls-tree", "-r", "-z", "--long", reference],
    workspaceRoot
  );
  const files = result.stdout
    .split("\0")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry): WorkspaceEntry | null => {
      const match = entry.match(/^\d+\s+\w+\s+[a-f0-9]+\s+(-|\d+)\t(.+)$/);

      if (!match) {
        return null;
      }

      const entryPath = normalizeGitPath(match[2]);
      const size = match[1] === "-" ? 0 : Number.parseInt(match[1], 10);

      return {
        extension: path.extname(entryPath),
        kind: "file",
        name: path.posix.basename(entryPath),
        path: entryPath,
        size: Number.isFinite(size) ? size : 0,
      };
    })
    .filter((entry): entry is WorkspaceEntry => entry !== null);
  const directories = new Map<string, WorkspaceEntry>();

  for (const file of files) {
    const segments = file.path.split("/");

    for (let index = 1; index < segments.length; index += 1) {
      const directoryPath = segments.slice(0, index).join("/");

      directories.set(directoryPath, {
        extension: "",
        kind: "directory",
        name: segments[index - 1],
        path: directoryPath,
        size: 0,
      });
    }
  }

  return [...directories.values(), ...files].sort((left, right) =>
    left.path.localeCompare(right.path)
  );
}

async function readGitSnapshotFile(
  reference: string,
  filePath: string,
  workspaceRoot: string
) {
  const normalizedPath = normalizeWorkspacePath(filePath);
  const result = await runGitCommandOrThrow(
    ["show", `${reference}:${normalizedPath}`],
    workspaceRoot
  );

  return result.stdout;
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

async function createFileRestoreSafetySnapshot(
  filePath: string,
  workspaceRoot: string
) {
  const { resolvedPath } = resolveWorkspacePath(filePath, { workspaceRoot });

  try {
    const fileStat = await stat(resolvedPath);

    if (!fileStat.isFile()) {
      throw new RouteError("Only files can be restored from history.", {
        code: "EXPECTED_FILE",
        status: 409,
      });
    }
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return null;
    }

    throw error;
  }

  const timestamp = new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
  const blobResult = await runGitCommandOrThrow(
    ["hash-object", "-w", "--", filePath],
    workspaceRoot
  );
  const gitDirResult = await runGitCommandOrThrow(
    ["rev-parse", "--git-dir"],
    workspaceRoot
  );
  const gitDirectory = gitDirResult.stdout.trim();
  const resolvedGitDirectory = path.isAbsolute(gitDirectory)
    ? gitDirectory
    : path.join(workspaceRoot, gitDirectory);
  const safetySnapshotPath = `texforge-safety/${timestamp}.json`;
  const safetySnapshotFullPath = path.join(resolvedGitDirectory, safetySnapshotPath);
  const metadata = {
    blobHash: blobResult.stdout.trim(),
    createdAt: new Date().toISOString(),
    path: filePath,
    reason: "restore-file",
  };

  await mkdir(path.dirname(safetySnapshotFullPath), { recursive: true });
  await writeFile(safetySnapshotFullPath, `${JSON.stringify(metadata, null, 2)}\n`);
  return `.git/${safetySnapshotPath}`;
}

async function createProjectRestoreSafetySnapshot(workspaceRoot: string) {
  const timestamp = new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
  const message = `TeXForge safety snapshot before project restore ${timestamp}`;

  await runGitCommandOrThrow(["stash", "push", "-m", message], workspaceRoot);

  const stashResult = await runGitCommandOrThrow(
    ["stash", "list", "--format=%gd%x1f%s", "-n", "1"],
    workspaceRoot
  );
  const [stashRef, subject] = stashResult.stdout.trim().split("\x1f");

  if (!stashRef || !subject?.includes(message)) {
    return null;
  }

  return stashRef;
}

function normalizeRequiredGitReference(reference: string, message: string) {
  const normalized = normalizeGitPath(reference);

  if (!normalized || normalized.startsWith("-") || /[\r\n\0]/.test(normalized)) {
    throw new RouteError(message, {
      code: "MISSING_GIT_REFERENCE",
      status: 400,
    });
  }

  return normalized;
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

function parseGitNameStatus(stdout: string): GitFileChange[] {
  const tokens = stdout.split("\0").filter(Boolean);
  const changes: GitFileChange[] = [];

  for (let index = 0; index < tokens.length; index += 1) {
    const status = tokens[index] ?? "";
    const statusCode = status[0] ?? "";
    const kind = mapGitStatusCode(statusCode, true);

    if (!kind) {
      continue;
    }

    if (statusCode === "R" || statusCode === "C") {
      const previousPath = tokens[index + 1];
      const nextPath = tokens[index + 2];
      index += 2;

      if (previousPath && nextPath) {
        changes.push({
          kind,
          path: normalizeGitPath(nextPath),
          previousPath: normalizeGitPath(previousPath),
        });
      }

      continue;
    }

    const nextPath = tokens[index + 1];
    index += 1;

    if (nextPath) {
      changes.push({
        kind,
        path: normalizeGitPath(nextPath),
        previousPath: null,
      });
    }
  }

  return changes;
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

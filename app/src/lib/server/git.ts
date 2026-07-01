import path from "path";
import { spawn } from "child_process";
import { rm } from "fs/promises";

import { RouteError } from "@/lib/server/api";
import { normalizeWorkspacePath, resolveWorkspacePath } from "@/lib/server/workspace";
import type {
  GitChangeKind,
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

export async function detectGitRepository(options: {
  mountedWorkspaceRoot: string;
  workspaceRoot: string;
}): Promise<GitRepositoryState> {
  const insideWorkTree = await runGitCommand(
    ["rev-parse", "--is-inside-work-tree"],
    options.workspaceRoot
  );

  if (insideWorkTree.kind === "missing-binary") {
    return {
      ahead: 0,
      behind: 0,
      currentBranch: null,
      hasGit: false,
      isRepository: false,
      rootPath: null,
      stagedChanges: [],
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
      currentBranch: null,
      hasGit: true,
      isRepository: false,
      rootPath: null,
      stagedChanges: [],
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
      currentBranch: null,
      hasGit: true,
      isRepository: true,
      rootPath: null,
      stagedChanges: [],
      unstagedChanges: [],
    };
  }

  const status = await runGitCommand(
    ["status", "--short", "--branch", "--renames"],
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

  return {
    ahead: statusResult.ahead,
    behind: statusResult.behind,
    currentBranch: statusResult.currentBranch,
    hasGit: true,
    isRepository: true,
    rootPath: toWorkspaceRelativePath(
      options.mountedWorkspaceRoot,
      topLevel.result.stdout.trim()
    ),
    stagedChanges: statusResult.stagedChanges,
    unstagedChanges: statusResult.unstagedChanges,
  };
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

  await ensureGitRepositoryAvailable(options);
  await runGitCommandOrThrow(["commit", "-m", message], options.workspaceRoot);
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
  const lines = stdout.split(/\r?\n/).filter((line) => line.trim().length > 0);
  let currentBranch: string | null = null;
  let ahead = 0;
  let behind = 0;
  const stagedChanges: GitFileChange[] = [];
  const unstagedChanges: GitFileChange[] = [];

  lines.forEach((line, index) => {
    if (index === 0 && line.startsWith("## ")) {
      const branchLine = line.slice(3).trim();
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

      return;
    }

    if (line.length < 3) {
      return;
    }

    const stagedCode = line[0];
    const unstagedCode = line[1];
    const remainder = line.slice(3);
    const renameParts = remainder.split(" -> ");
    const previousPath = renameParts.length === 2 ? renameParts[0] : null;
    const nextPath = renameParts.length === 2 ? renameParts[1] : remainder;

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
  });

  return {
    ahead,
    behind,
    currentBranch,
    stagedChanges,
    unstagedChanges,
  };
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
  const message = stderr.trim();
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

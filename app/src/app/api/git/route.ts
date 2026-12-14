import { NextRequest, NextResponse } from "next/server";

import {
  handleRouteError,
  parseJsonBody,
  readLiteral,
  readOptionalString,
  requireString,
  RouteError,
} from "@/lib/server/api";
import {
  abortGitMerge,
  checkoutGitReference,
  checkoutTrackingGitBranch,
  configureGitIdentity,
  connectGitRemote,
  commitGitChanges,
  createGitBranch,
  detectGitRepository,
  discardGitPaths,
  fetchGitRepository,
  initializeGitRepository,
  mergeGitReference,
  pullGitRepository,
  pushGitRepository,
  readGitComparison,
  readGitHistory,
  readGitSnapshot,
  readGitFileDiff,
  restoreGitFileFromHistory,
  restoreGitProjectFromHistory,
  stageGitPaths,
  unstageGitPaths,
} from "@/lib/server/git";
import {
  assertActiveWorkspaceProject,
  resolvePreferredActiveWorkspaceRoot,
  WORKSPACE_ROOT,
} from "@/lib/server/workspace";
import type {
  GitCommit,
  GitComparison,
  GitDiffScope,
  GitFileDiff,
  GitRepositoryState,
  WorkspaceEntry,
} from "@/lib/workspace/types";

type GitRouteResponse = {
  comparison?: GitComparison;
  commits?: GitCommit[];
  diff?: GitFileDiff;
  git: GitRepositoryState;
  message?: string;
  ok: true;
  safetySnapshotRef?: string | null;
  safetySnapshotPath?: string | null;
  snapshot?: {
    content: string;
    entries: WorkspaceEntry[];
    path: string;
    reference: string;
  };
};

const GIT_GET_MODES = ["compare", "diff", "history", "snapshot", "status"] as const;
const GIT_ACTIONS = [
  "abort-merge",
  "add-remote",
  "checkout",
  "checkout-tracking-branch",
  "commit",
  "create-branch",
  "discard",
  "fetch",
  "init",
  "merge",
  "pull",
  "push",
  "restore-file",
  "restore-project",
  "set-identity",
  "stage",
  "unstage",
] as const;
const GIT_DIFF_SCOPES = ["staged", "unstaged"] as const;

export async function GET(req: NextRequest) {
  try {
    const { workspaceRoot } = await resolvePreferredActiveWorkspaceRoot(req.cookies);
    const mode = req.nextUrl.searchParams.get("mode") ?? "status";
    const mountedWorkspaceRoot = WORKSPACE_ROOT;
    const git = await detectGitRepository({
      mountedWorkspaceRoot,
      workspaceRoot,
    });

    if (!GIT_GET_MODES.includes(mode as (typeof GIT_GET_MODES)[number])) {
      throw new RouteError(
        "mode must be one of: status, diff, history, snapshot, compare.",
        {
          code: "INVALID_QUERY",
          status: 400,
        }
      );
    }

    if (mode === "diff") {
      const scope = readGitDiffScope(req.nextUrl.searchParams.get("scope"));
      const path = req.nextUrl.searchParams.get("path");

      if (!path) {
        throw new RouteError("path is required.", {
          code: "MISSING_PATH",
          status: 400,
        });
      }

      const diff = await readGitFileDiff({
        mountedWorkspaceRoot,
        path,
        scope,
        workspaceRoot,
      });

      return NextResponse.json<GitRouteResponse>({
        diff,
        git,
        ok: true,
      });
    }

    if (mode === "history") {
      const reference = req.nextUrl.searchParams.get("reference");

      if (!reference) {
        throw new RouteError("reference is required.", {
          code: "MISSING_REFERENCE",
          status: 400,
        });
      }

      const commits = await readGitHistory({
        limit: 6,
        mountedWorkspaceRoot,
        reference,
        workspaceRoot,
      });

      return NextResponse.json<GitRouteResponse>({
        commits,
        git,
        ok: true,
      });
    }

    if (mode === "snapshot") {
      const reference = req.nextUrl.searchParams.get("reference");

      if (!reference) {
        throw new RouteError("reference is required.", {
          code: "MISSING_REFERENCE",
          status: 400,
        });
      }

      const snapshot = await readGitSnapshot({
        mountedWorkspaceRoot,
        path: req.nextUrl.searchParams.get("path"),
        reference,
        workspaceRoot,
      });

      return NextResponse.json<GitRouteResponse>({
        git,
        ok: true,
        snapshot,
      });
    }

    if (mode === "compare") {
      const baseReference = req.nextUrl.searchParams.get("base");

      if (!baseReference) {
        throw new RouteError("base is required.", {
          code: "MISSING_REFERENCE",
          status: 400,
        });
      }

      const comparison = await readGitComparison({
        baseReference,
        mountedWorkspaceRoot,
        path: req.nextUrl.searchParams.get("path"),
        targetReference: req.nextUrl.searchParams.get("target"),
        workspaceRoot,
      });

      return NextResponse.json<GitRouteResponse>({
        comparison,
        git,
        ok: true,
      });
    }

    return NextResponse.json<GitRouteResponse>({
      git,
      ok: true,
    });
  } catch (error) {
    return handleRouteError(error, "Unable to inspect the Git repository.");
  }
}

export async function POST(req: NextRequest) {
  try {
    const { projects, workspacePath, workspaceRoot } =
      await resolvePreferredActiveWorkspaceRoot(req.cookies);
    const body = await parseJsonBody(req);
    const action = readLiteral(body, "action", GIT_ACTIONS);
    const isGlobalIdentityUpdate =
      action === "set-identity" && body.scope === "global";

    if (!isGlobalIdentityUpdate) {
      assertActiveWorkspaceProject(workspacePath, projects);
    }

    const mountedWorkspaceRoot = WORKSPACE_ROOT;
    let git: GitRepositoryState;
    let message: string | undefined;
    let safetySnapshotRef: string | null | undefined;
    let safetySnapshotPath: string | null | undefined;

    if (action === "init") {
      git = await initializeGitRepository({
        includeLatexGitIgnore: body.includeLatexGitIgnore === true,
        mountedWorkspaceRoot,
        workspaceRoot,
      });
      message = "Git repository initialized.";
    } else if (action === "set-identity") {
      git = await configureGitIdentity({
        mountedWorkspaceRoot,
        scope: readLiteral(body, "scope", ["global", "local"], "local"),
        userEmail: requireString(body, "userEmail"),
        userName: requireString(body, "userName"),
        workspaceRoot,
      });
      message = "Git identity saved.";
    } else if (action === "add-remote") {
      git = await connectGitRemote({
        mountedWorkspaceRoot,
        name: requireString(body, "name"),
        replaceExisting: body.replaceExisting === true,
        url: requireString(body, "url"),
        workspaceRoot,
      });
      message = "Remote connected.";
    } else if (action === "commit") {
      git = await commitGitChanges({
        message: requireString(body, "message"),
        mountedWorkspaceRoot,
        workspaceRoot,
      });
      message = "Commit created.";
    } else if (action === "checkout") {
      git = await checkoutGitReference({
        mountedWorkspaceRoot,
        reference: requireString(body, "reference"),
        workspaceRoot,
      });
      message = "Checkout completed.";
    } else if (action === "create-branch") {
      git = await createGitBranch({
        mountedWorkspaceRoot,
        name: requireString(body, "name"),
        startPoint: readOptionalString(body, "startPoint"),
        workspaceRoot,
      });
      message = "Branch created and checked out.";
    } else if (action === "checkout-tracking-branch") {
      git = await checkoutTrackingGitBranch({
        localName: readOptionalString(body, "localName"),
        mountedWorkspaceRoot,
        remoteReference: requireString(body, "remoteReference"),
        workspaceRoot,
      });
      message = "Tracking branch created and checked out.";
    } else if (action === "merge") {
      git = await mergeGitReference({
        mountedWorkspaceRoot,
        reference: requireString(body, "reference"),
        workspaceRoot,
      });
      message = "Merge completed.";
    } else if (action === "abort-merge") {
      git = await abortGitMerge({
        mountedWorkspaceRoot,
        workspaceRoot,
      });
      message = "Merge aborted.";
    } else if (action === "fetch") {
      git = await fetchGitRepository({
        mountedWorkspaceRoot,
        workspaceRoot,
      });
      message = "Fetch completed.";
    } else if (action === "pull") {
      git = await pullGitRepository({
        mountedWorkspaceRoot,
        workspaceRoot,
      });
      message = "Pull completed.";
    } else if (action === "push") {
      git = await pushGitRepository({
        mountedWorkspaceRoot,
        workspaceRoot,
      });
      message = "Push completed.";
    } else if (action === "restore-file") {
      const restoreResult = await restoreGitFileFromHistory({
        mountedWorkspaceRoot,
        path: requireString(body, "path"),
        reference: requireString(body, "reference"),
        workspaceRoot,
      });

      git = restoreResult.git;
      safetySnapshotPath = restoreResult.safetySnapshotPath;
      message = restoreResult.safetySnapshotPath
        ? `File restored. Safety snapshot: ${restoreResult.safetySnapshotPath}`
        : "File restored.";
    } else if (action === "restore-project") {
      const restoreResult = await restoreGitProjectFromHistory({
        mountedWorkspaceRoot,
        reference: requireString(body, "reference"),
        workspaceRoot,
      });

      git = restoreResult.git;
      safetySnapshotRef = restoreResult.safetySnapshotRef;
      message = restoreResult.safetySnapshotRef
        ? `Project restored. Safety snapshot: ${restoreResult.safetySnapshotRef}`
        : "Project restored.";
    } else {
      const paths = readGitPathArray(body);

      git =
        action === "stage"
          ? await stageGitPaths({
              mountedWorkspaceRoot,
              paths,
              workspaceRoot,
            })
          : action === "unstage"
            ? await unstageGitPaths({
                mountedWorkspaceRoot,
                paths,
                workspaceRoot,
              })
            : await discardGitPaths({
                mountedWorkspaceRoot,
                paths,
                workspaceRoot,
              });
      message =
        action === "stage"
          ? "Changes staged."
          : action === "unstage"
            ? "Changes unstaged."
            : "Changes discarded.";
    }

    return NextResponse.json<GitRouteResponse>({
      git,
      message,
      ok: true,
      safetySnapshotRef,
      safetySnapshotPath,
    });
  } catch (error) {
    return handleRouteError(error, "Unable to run the Git action.");
  }
}

function readGitPathArray(body: Record<string, unknown>) {
  const value = body.paths;

  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
    throw new RouteError("paths must be an array of strings.", {
      code: "INVALID_FIELD",
      status: 400,
    });
  }

  return value as string[];
}

function readGitDiffScope(value: string | null): GitDiffScope {
  if (!value || !GIT_DIFF_SCOPES.includes(value as GitDiffScope)) {
    throw new RouteError("scope must be one of: staged, unstaged.", {
      code: "INVALID_QUERY",
      status: 400,
    });
  }

  return value as GitDiffScope;
}

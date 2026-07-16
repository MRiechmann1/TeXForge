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
  readGitHistory,
  readGitFileDiff,
  stageGitPaths,
  unstageGitPaths,
} from "@/lib/server/git";
import {
  resolvePreferredActiveWorkspaceRoot,
  WORKSPACE_ROOT,
} from "@/lib/server/workspace";
import type {
  GitCommit,
  GitDiffScope,
  GitFileDiff,
  GitRepositoryState,
} from "@/lib/workspace/types";

type GitRouteResponse = {
  commits?: GitCommit[];
  diff?: GitFileDiff;
  git: GitRepositoryState;
  message?: string;
  ok: true;
};

const GIT_GET_MODES = ["diff", "history", "status"] as const;
const GIT_ACTIONS = [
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
      throw new RouteError("mode must be one of: status, diff.", {
        code: "INVALID_QUERY",
        status: 400,
      });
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
    const { workspaceRoot } = await resolvePreferredActiveWorkspaceRoot(req.cookies);
    const body = await parseJsonBody(req);
    const action = readLiteral(body, "action", GIT_ACTIONS);
    const mountedWorkspaceRoot = WORKSPACE_ROOT;
    let git: GitRepositoryState;
    let message: string | undefined;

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

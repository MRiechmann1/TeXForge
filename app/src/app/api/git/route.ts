import { NextRequest, NextResponse } from "next/server";

import {
  handleRouteError,
  parseJsonBody,
  readLiteral,
  requireString,
  RouteError,
} from "@/lib/server/api";
import {
  checkoutGitReference,
  commitGitChanges,
  detectGitRepository,
  discardGitPaths,
  stageGitPaths,
  unstageGitPaths,
} from "@/lib/server/git";
import { resolveActiveWorkspaceRoot, WORKSPACE_ROOT } from "@/lib/server/workspace";
import type { GitRepositoryState } from "@/lib/workspace/types";

type GitRouteResponse = {
  git: GitRepositoryState;
  message?: string;
  ok: true;
};

const GIT_ACTIONS = [
  "checkout",
  "commit",
  "discard",
  "stage",
  "unstage",
] as const;

export async function GET(req: NextRequest) {
  try {
    const { workspaceRoot } = resolveActiveWorkspaceRoot(req.cookies);
    const git = await detectGitRepository({
      mountedWorkspaceRoot: WORKSPACE_ROOT,
      workspaceRoot,
    });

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
    const { workspaceRoot } = resolveActiveWorkspaceRoot(req.cookies);
    const body = await parseJsonBody(req);
    const action = readLiteral(body, "action", GIT_ACTIONS);
    const mountedWorkspaceRoot = WORKSPACE_ROOT;
    let git: GitRepositoryState;
    let message: string | undefined;

    if (action === "commit") {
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

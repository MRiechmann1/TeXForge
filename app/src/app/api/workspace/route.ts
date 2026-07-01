import { NextRequest, NextResponse } from "next/server";

import {
  handleRouteError,
  parseJsonBody,
  readOptionalString,
} from "@/lib/server/api";
import {
  ACTIVE_WORKSPACE_COOKIE,
  assertWorkspaceEntry,
  listWorkspaceProjects,
  normalizeWorkspacePath,
  resolveActiveWorkspaceRoot,
  resolveWorkspacePath,
} from "@/lib/server/workspace";
import type { WorkspaceProject } from "@/lib/workspace/types";

type WorkspaceResponse = {
  currentWorkspacePath: string;
  ok: true;
  workspaces: WorkspaceProject[];
};

export async function GET(req: NextRequest) {
  try {
    const { workspacePath } = resolveActiveWorkspaceRoot(req.cookies);
    const workspaces = await listWorkspaceProjects(workspacePath);

    return NextResponse.json<WorkspaceResponse>({
      currentWorkspacePath: workspacePath,
      ok: true,
      workspaces,
    });
  } catch (error) {
    return handleRouteError(error, "Unable to read available workspaces.");
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await parseJsonBody(req);
    const requestedWorkspacePath = normalizeWorkspacePath(
      readOptionalString(body, "path") ?? "",
      { allowEmpty: true }
    );
    const { resolvedPath } = resolveWorkspacePath(requestedWorkspacePath, {
      allowEmpty: true,
    });
    await assertWorkspaceEntry("", "directory", {
      allowEmpty: true,
      workspaceRoot: resolvedPath,
    });

    const workspaces = await listWorkspaceProjects(requestedWorkspacePath);
    const response = NextResponse.json<WorkspaceResponse>({
      currentWorkspacePath: requestedWorkspacePath,
      ok: true,
      workspaces,
    });

    response.cookies.set({
      httpOnly: false,
      maxAge: 60 * 60 * 24 * 365,
      name: ACTIVE_WORKSPACE_COOKIE,
      path: "/",
      sameSite: "lax",
      value: requestedWorkspacePath,
    });

    return response;
  } catch (error) {
    return handleRouteError(error, "Unable to switch workspace.");
  }
}

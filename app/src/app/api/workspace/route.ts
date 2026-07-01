import { NextRequest, NextResponse } from "next/server";

import {
  handleRouteError,
  parseJsonBody,
  readLiteral,
  readOptionalString,
  requireString,
} from "@/lib/server/api";
import {
  ACTIVE_WORKSPACE_COOKIE,
  archiveWorkspaceProject,
  assertWorkspaceEntry,
  createWorkspaceProject,
  createWorkspaceCatalog,
  deleteWorkspaceProject,
  importWorkspaceProject,
  listWorkspaceProjects,
  normalizeWorkspacePath,
  resolvePreferredActiveWorkspacePath,
  renameWorkspaceProject,
  resolveActiveWorkspaceRoot,
  resolveWorkspacePath,
  touchWorkspaceLastOpened,
} from "@/lib/server/workspace";
import type { WorkspaceCatalog, WorkspaceProjectTemplate } from "@/lib/workspace/types";

type WorkspaceResponse = {
  catalog: WorkspaceCatalog;
  ok: true;
};

const WORKSPACE_ACTIONS = ["archive", "create", "delete", "import", "rename", "switch"] as const;
const PROJECT_TEMPLATES = ["article", "beamer", "empty", "report"] as const;

export async function GET(req: NextRequest) {
  try {
    const { workspacePath } = resolveActiveWorkspaceRoot(req.cookies);
    const discoveredProjects = await listWorkspaceProjects(workspacePath);
    const activeWorkspacePath = resolvePreferredActiveWorkspacePath(
      workspacePath,
      discoveredProjects
    );

    await touchWorkspaceLastOpened(activeWorkspacePath);
    const projects = await listWorkspaceProjects(activeWorkspacePath);

    return NextResponse.json<WorkspaceResponse>({
      catalog: createWorkspaceCatalog({
        activeWorkspacePath,
        projects,
      }),
      ok: true,
    });
  } catch (error) {
    return handleRouteError(error, "Unable to read available workspaces.");
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await parseJsonBody(req);
    const action = readLiteral(body, "action", WORKSPACE_ACTIONS, "switch");
    const currentActiveWorkspacePath =
      resolveActiveWorkspaceRoot(req.cookies).workspacePath;
    let requestedWorkspacePath = "";

    if (action === "create") {
      const createdProject = await createWorkspaceProject({
        projectName: readOptionalString(body, "projectName"),
        projectPath: requireString(body, "path"),
        template: readLiteral(
          body,
          "template",
          PROJECT_TEMPLATES
        ) as WorkspaceProjectTemplate,
      });
      requestedWorkspacePath = createdProject.path;
    } else if (action === "import") {
      const importedProject = await importWorkspaceProject({
        projectName: readOptionalString(body, "projectName"),
        projectPath: requireString(body, "path"),
      });
      requestedWorkspacePath = importedProject.path;
    } else if (action === "rename") {
      const currentWorkspacePath = normalizeWorkspacePath(requireString(body, "path"));
      const renamedProject = await renameWorkspaceProject({
        nextProjectPath: requireString(body, "nextPath"),
        projectPath: currentWorkspacePath,
      });
      requestedWorkspacePath =
        currentWorkspacePath === currentActiveWorkspacePath
          ? renamedProject.nextPath
          : currentActiveWorkspacePath;
    } else if (action === "archive") {
      const currentWorkspacePath = normalizeWorkspacePath(requireString(body, "path"));
      await archiveWorkspaceProject(currentWorkspacePath);
      requestedWorkspacePath =
        currentWorkspacePath === currentActiveWorkspacePath
          ? ""
          : currentActiveWorkspacePath;
    } else if (action === "delete") {
      const currentWorkspacePath = normalizeWorkspacePath(requireString(body, "path"));
      await deleteWorkspaceProject({
        confirmationPath: requireString(body, "confirmationPath"),
        projectPath: currentWorkspacePath,
      });
      requestedWorkspacePath =
        currentWorkspacePath === currentActiveWorkspacePath
          ? ""
          : currentActiveWorkspacePath;
    } else {
      requestedWorkspacePath = normalizeWorkspacePath(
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
    }

    const discoveredProjects = await listWorkspaceProjects(requestedWorkspacePath);
    const activeWorkspacePath = resolvePreferredActiveWorkspacePath(
      requestedWorkspacePath,
      discoveredProjects
    );
    await touchWorkspaceLastOpened(activeWorkspacePath);
    const projects = await listWorkspaceProjects(activeWorkspacePath);
    const response = NextResponse.json<WorkspaceResponse>({
      catalog: createWorkspaceCatalog({
        activeWorkspacePath,
        projects,
      }),
      ok: true,
    });

    response.cookies.set({
      httpOnly: false,
      maxAge: 60 * 60 * 24 * 365,
      name: ACTIVE_WORKSPACE_COOKIE,
      path: "/",
      sameSite: "lax",
      value: activeWorkspacePath,
    });

    return response;
  } catch (error) {
    return handleRouteError(error, "Unable to update the active workspace.");
  }
}

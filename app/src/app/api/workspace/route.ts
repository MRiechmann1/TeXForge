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
  ACTIVE_WORKSPACE_COOKIE,
  archiveWorkspaceProject,
  assertWorkspaceEntry,
  cloneWorkspaceProjectFromRemote,
  createWorkspaceProject,
  createWorkspaceProjectFromArchive,
  createWorkspaceCatalog,
  deleteWorkspaceProject,
  importWorkspaceProject,
  listWorkspaceDirectories,
  listWorkspaceProjects,
  normalizeWorkspacePath,
  renameWorkspaceProject,
  resolveActiveWorkspaceRoot,
  resolvePreferredActiveWorkspaceRoot,
  resolvePreferredActiveWorkspacePath,
  resolveWorkspacePath,
  touchWorkspaceLastOpened,
} from "@/lib/server/workspace";
import type {
  WorkspaceCatalog,
  WorkspaceProjectCreateTemplate,
  WorkspaceProjectTemplate,
} from "@/lib/workspace/types";

type WorkspaceResponse = {
  catalog: WorkspaceCatalog;
  ok: true;
};

const WORKSPACE_ACTIONS = [
  "archive",
  "clone-remote",
  "create",
  "delete",
  "import",
  "rename",
  "switch",
] as const;
const PROJECT_TEMPLATES = ["article", "beamer", "empty", "report"] as const;

function isUploadedFile(value: FormDataEntryValue): value is File {
  return (
    typeof value === "object" &&
    value !== null &&
    "arrayBuffer" in value &&
    typeof value.arrayBuffer === "function" &&
    "name" in value &&
    typeof value.name === "string"
  );
}

export async function GET(req: NextRequest) {
  try {
    const mode = req.nextUrl.searchParams.get("mode");

    if (mode === "browse") {
      const requestedPath = req.nextUrl.searchParams.get("path") ?? "";
      const browser = await listWorkspaceDirectories(requestedPath);
      return NextResponse.json({
        directories: browser.directories,
        ok: true,
        path: browser.path,
      });
    }

    const requestedWorkspacePath = resolveActiveWorkspaceRoot(req.cookies).workspacePath;
    const {
      workspacePath: activeWorkspacePath,
    } = await resolvePreferredActiveWorkspaceRoot(req.cookies);

    await touchWorkspaceLastOpened(activeWorkspacePath);
    const projects = await listWorkspaceProjects(activeWorkspacePath);
    const response = NextResponse.json<WorkspaceResponse>({
      catalog: createWorkspaceCatalog({
        activeWorkspacePath,
        projects,
      }),
      ok: true,
    });

    if (requestedWorkspacePath !== activeWorkspacePath) {
      response.cookies.set({
        httpOnly: false,
        maxAge: 60 * 60 * 24 * 365,
        name: ACTIVE_WORKSPACE_COOKIE,
        path: "/",
        sameSite: "lax",
        value: activeWorkspacePath,
      });
    }

    return response;
  } catch (error) {
    return handleRouteError(error, "Unable to read available workspaces.");
  }
}

export async function POST(req: NextRequest) {
  try {
    const currentActiveWorkspacePath =
      resolveActiveWorkspaceRoot(req.cookies).workspacePath;
    const contentType = req.headers.get("content-type") ?? "";
    let requestedWorkspacePath = "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const body = Object.fromEntries(formData.entries());
      const action = readLiteral(body, "action", WORKSPACE_ACTIONS, "switch");

      if (action !== "create") {
        throw new RouteError("Multipart workspace requests only support project creation.", {
          code: "INVALID_ACTION",
          status: 400,
        });
      }

      const template = readOptionalString(body, "template") as
        | WorkspaceProjectCreateTemplate
        | undefined;

      if (template !== "custom") {
        throw new RouteError("Multipart project creation requires the custom template mode.", {
          code: "INVALID_TEMPLATE",
          status: 400,
        });
      }

      const uploadedFile = formData.get("templateFile");

      if (uploadedFile === null || !isUploadedFile(uploadedFile)) {
        throw new RouteError("Select a ZIP file to use as the custom template.", {
          code: "MISSING_FILE",
          status: 400,
        });
      }

      const createdProject = await createWorkspaceProjectFromArchive({
        archiveBuffer: Buffer.from(await uploadedFile.arrayBuffer()),
        archiveName: uploadedFile.name,
        projectName: readOptionalString(body, "projectName"),
        projectPath: requireString(body, "path"),
      });
      requestedWorkspacePath = createdProject.path;
    } else {
      const body = await parseJsonBody(req);
      const action = readLiteral(body, "action", WORKSPACE_ACTIONS, "switch");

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
      } else if (action === "clone-remote") {
        const clonedProject = await cloneWorkspaceProjectFromRemote({
          branch: readOptionalString(body, "branch"),
          projectName: readOptionalString(body, "projectName"),
          projectPath: requireString(body, "path"),
          remoteUrl: requireString(body, "remoteUrl"),
        });
        requestedWorkspacePath = clonedProject.path;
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

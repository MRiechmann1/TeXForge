import { NextRequest, NextResponse } from "next/server";

import {
  handleRouteError,
  parseOptionalJsonBody,
  readOptionalString,
} from "@/lib/server/api";
import {
  cancelWorkspaceCompilation,
  compileWorkspaceProject,
} from "@/lib/server/compile";
import {
  assertActiveWorkspaceProject,
  resolvePreferredActiveWorkspaceRoot,
} from "@/lib/server/workspace";

export async function POST(req: NextRequest) {
  try {
    const { projects, workspacePath, workspaceRoot } =
      await resolvePreferredActiveWorkspaceRoot(req.cookies);
    assertActiveWorkspaceProject(workspacePath, projects);
    const body = await parseOptionalJsonBody(req);
    const target = readOptionalString(body, "target");
    const clean = body.clean === true;
    const result = await compileWorkspaceProject({ clean, target, workspaceRoot });
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error, "Unable to start the compilation process.");
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { workspaceRoot } = await resolvePreferredActiveWorkspaceRoot(req.cookies);
    const cancelled = cancelWorkspaceCompilation({ workspaceRoot });

    if (!cancelled) {
      return NextResponse.json(
        {
          code: "COMPILE_NOT_RUNNING",
          error: "No compilation is currently running for this workspace.",
          ok: false,
        },
        { status: 409 }
      );
    }

    return NextResponse.json({ cancelled: true, ok: true });
  } catch (error) {
    return handleRouteError(error, "Unable to cancel the compilation process.");
  }
}

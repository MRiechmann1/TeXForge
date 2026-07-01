import { NextRequest, NextResponse } from "next/server";

import { handleRouteError } from "@/lib/server/api";
import { discoverCompileTargets } from "@/lib/server/compile-targets";
import { loadProjectConfig } from "@/lib/server/project-config";
import { resolveActiveWorkspaceRoot } from "@/lib/server/workspace";

export async function GET(req: NextRequest) {
  try {
    const { workspaceRoot } = resolveActiveWorkspaceRoot(req.cookies);
    const project = await loadProjectConfig(workspaceRoot);
    const compileTargets = await discoverCompileTargets({
      preferredTarget: project.config.mainFile,
      workspaceRoot,
    });

    return NextResponse.json({
      ...project,
      compileTargets,
    });
  } catch (error) {
    return handleRouteError(error, "Unable to load the project configuration.");
  }
}

import { readFile } from "fs/promises";
import { NextRequest, NextResponse } from "next/server";

import { handleRouteError, mapFsError } from "@/lib/server/api";
import { derivePdfPathForTarget } from "@/lib/project/config";
import { loadProjectConfig } from "@/lib/server/project-config";
import {
  assertWorkspaceEntry,
  normalizeWorkspacePath,
  resolvePreferredActiveWorkspaceRoot,
} from "@/lib/server/workspace";

export async function GET(req: NextRequest) {
  try {
    const { workspaceRoot } = await resolvePreferredActiveWorkspaceRoot(req.cookies);
    const project = await loadProjectConfig(workspaceRoot);
    const requestedTarget = req.nextUrl.searchParams.get("target");
    const requestedPdfPath = req.nextUrl.searchParams.get("path");
    const pdfPath = requestedPdfPath
      ? normalizeWorkspacePath(requestedPdfPath)
      : requestedTarget
        ? derivePdfPathForTarget(
            project.config,
            normalizeWorkspacePath(requestedTarget)
          )
        : project.config.build.pdfFile;
    const pdfEntry = await assertWorkspaceEntry(pdfPath, "file", { workspaceRoot });
    const pdf = await readFile(pdfEntry.resolvedPath);

    return new NextResponse(pdf, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "application/pdf",
      },
    });
  } catch (error) {
    const response = handleRouteError(
      mapFsError(error, "PDF output is not available yet."),
      "PDF output is not available yet."
    );

    if (response.status === 404) {
      return new NextResponse("PDF not available yet.", {
        status: 404,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    return response;
  }
}

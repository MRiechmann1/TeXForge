import { readFile } from "fs/promises";
import { NextRequest, NextResponse } from "next/server";

import { handleRouteError, mapFsError, RouteError } from "@/lib/server/api";
import { createDownloadName, createWorkspaceZip } from "@/lib/server/export";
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
    const mode = req.nextUrl.searchParams.get("mode") ?? "project";
    const projectLabel = project.config.projectName;

    if (mode === "pdf") {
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
          "Content-Disposition": `attachment; filename="${createDownloadName(projectLabel, "pdf")}"`,
          "Content-Type": "application/pdf",
        },
      });
    }

    if (mode !== "project") {
      throw new RouteError("Unsupported export mode.", {
        code: "INVALID_QUERY",
        status: 400,
      });
    }

    const includeBuildOutputs =
      req.nextUrl.searchParams.get("includeBuildOutputs") === "true";
    const zip = await createWorkspaceZip({
      includeBuildOutputs,
      projectLabel,
      workspaceRoot,
    });

    return new NextResponse(zip, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="${createDownloadName(projectLabel, "zip")}"`,
        "Content-Type": "application/zip",
      },
    });
  } catch (error) {
    return handleRouteError(
      mapFsError(error, "Unable to export the requested asset."),
      "Unable to export the requested asset."
    );
  }
}

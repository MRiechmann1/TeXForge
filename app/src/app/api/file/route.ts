import { mkdir, readFile, rename, rm, stat, writeFile } from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";

import {
  handleRouteError,
  mapFsError,
  parseJsonBody,
  readLiteral,
  readOptionalString,
  requireString,
  RouteError,
} from "@/lib/server/api";
import { loadProjectConfig, saveProjectConfig } from "@/lib/server/project-config";
import {
  assertActiveWorkspaceProject,
  assertEditableWorkspacePath,
  assertRenameTarget,
  assertSafeRealPathWithinRoot,
  assertWorkspaceEntry,
  DEFAULT_MAIN_TEX,
  hasActiveWorkspaceProject,
  listWorkspaceEntries,
  resolvePreferredActiveWorkspaceRoot,
  resolveWorkspacePath,
  searchWorkspaceContent,
} from "@/lib/server/workspace";
import type { WorkspaceSearchMatch } from "@/lib/workspace/types";

const WRITE_ACTIONS = ["create-directory", "create-file", "write"] as const;
const MAX_SINGLE_UPLOAD_BYTES = 50 * 1024 * 1024;
const MAX_TOTAL_UPLOAD_BYTES = 100 * 1024 * 1024;

function sanitizeHeaderFilename(filePath: string) {
  return path
    .basename(filePath)
    .replaceAll(/["\\\r\n]/g, "_")
    .trim() || "file";
}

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

type SearchResponse = {
  matches: WorkspaceSearchMatch[];
  ok: true;
  query: string;
};

function remapConfigPath(currentPath: string, fromPath: string, toPath: string) {
  if (currentPath === fromPath) {
    return toPath;
  }

  if (!currentPath.startsWith(`${fromPath}/`)) {
    return currentPath;
  }

  return `${toPath}${currentPath.slice(fromPath.length)}`;
}

async function removeDeletedBibliographyReferences(
  deletedPath: string,
  workspaceRoot: string
) {
  const project = await loadProjectConfig({
    reconcileBibliographySources: false,
    workspaceRoot,
  });

  if (!project.exists) {
    return;
  }

  const shouldKeepPath = (candidate: string) =>
    candidate !== deletedPath && !candidate.startsWith(`${deletedPath}/`);
  const nextSources = project.config.bibliography.sources.filter(shouldKeepPath);
  const nextExportPaths =
    project.config.bibliography.zotero.betterBibtexExportPaths.filter(shouldKeepPath);

  if (
    nextSources.length === project.config.bibliography.sources.length &&
    nextExportPaths.length ===
      project.config.bibliography.zotero.betterBibtexExportPaths.length
  ) {
    return;
  }

  await saveProjectConfig(
    {
      ...project.config,
      bibliography: {
        ...project.config.bibliography,
        sources: nextSources,
        zotero: {
          ...project.config.bibliography.zotero,
          betterBibtexExportPaths: nextExportPaths,
        },
      },
    },
    workspaceRoot
  );
}

async function remapBibliographyReferences(
  fromPath: string,
  toPath: string,
  workspaceRoot: string
) {
  const project = await loadProjectConfig({
    reconcileBibliographySources: false,
    workspaceRoot,
  });

  if (!project.exists) {
    return;
  }

  const nextSources = project.config.bibliography.sources.map((candidate) =>
    remapConfigPath(candidate, fromPath, toPath)
  );
  const nextExportPaths =
    project.config.bibliography.zotero.betterBibtexExportPaths.map((candidate) =>
      remapConfigPath(candidate, fromPath, toPath)
    );
  const sourcesChanged = nextSources.some(
    (candidate, index) => candidate !== project.config.bibliography.sources[index]
  );
  const exportPathsChanged = nextExportPaths.some(
    (candidate, index) =>
      candidate !== project.config.bibliography.zotero.betterBibtexExportPaths[index]
  );

  if (!sourcesChanged && !exportPathsChanged) {
    return;
  }

  await saveProjectConfig(
    {
      ...project.config,
      bibliography: {
        ...project.config.bibliography,
        sources: nextSources,
        zotero: {
          ...project.config.bibliography.zotero,
          betterBibtexExportPaths: nextExportPaths,
        },
      },
    },
    workspaceRoot
  );
}

export async function GET(req: NextRequest) {
  try {
    const { projects, workspacePath, workspaceRoot } =
      await resolvePreferredActiveWorkspaceRoot(req.cookies);
    const mode = req.nextUrl.searchParams.get("mode");

    if (mode === "list") {
      if (!hasActiveWorkspaceProject(workspacePath, projects)) {
        return NextResponse.json({ entries: [], ok: true });
      }

      const entries = await listWorkspaceEntries(workspaceRoot);
      return NextResponse.json({ entries, ok: true });
    }

    if (mode === "search") {
      const query = req.nextUrl.searchParams.get("query") ?? "";
      const limitParam = req.nextUrl.searchParams.get("limit");
      let limit: number | undefined;

      if (limitParam) {
        limit = Number(limitParam);

        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
          throw new RouteError("limit must be an integer between 1 and 100.", {
            code: "INVALID_QUERY",
            status: 400,
          });
        }
      }

      if (!hasActiveWorkspaceProject(workspacePath, projects)) {
        return NextResponse.json<SearchResponse>({
          matches: [],
          ok: true,
          query,
        });
      }

      const matches = await searchWorkspaceContent(query, {
        limit,
        workspaceRoot,
      });

      return NextResponse.json<SearchResponse>({
        matches,
        ok: true,
        query,
      });
    }

    const filePath = assertEditableWorkspacePath(
      req.nextUrl.searchParams.get("path") ?? DEFAULT_MAIN_TEX
    );
    const resolvedFile = await assertWorkspaceEntry(filePath, "file", {
      workspaceRoot,
    });

    if (mode === "raw") {
      const buffer = await readFile(resolvedFile.resolvedPath);
      const metadata = await stat(resolvedFile.resolvedPath);
      const mimeType = inferMimeTypeFromPath(resolvedFile.normalizedPath);
      const safeFileName = sanitizeHeaderFilename(resolvedFile.normalizedPath);
      const headers: Record<string, string> = {
        "Cache-Control": "no-store",
        "Content-Disposition": `inline; filename="${safeFileName}"`,
        "Content-Length": String(metadata.size),
        "Content-Type": mimeType,
        "X-Content-Type-Options": "nosniff",
      };

      if (mimeType === "image/svg+xml") {
        headers["Content-Security-Policy"] = "sandbox";
      }

      return new NextResponse(buffer, { headers });
    }

    const content = await readFile(resolvedFile.resolvedPath, "utf8");

    return NextResponse.json({
      content,
      ok: true,
      path: resolvedFile.normalizedPath,
    });
  } catch (error) {
    return handleRouteError(error, "Unable to read workspace entry.");
  }
}

function inferMimeTypeFromPath(filePath: string) {
  const extension = path.extname(filePath).toLowerCase();

  switch (extension) {
    case ".pdf":
      return "application/pdf";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".gif":
      return "image/gif";
    case ".svg":
      return "image/svg+xml";
    case ".webp":
      return "image/webp";
    case ".txt":
    case ".bib":
    case ".tex":
    case ".cls":
    case ".sty":
    case ".log":
      return "text/plain; charset=utf-8";
    default:
      return "application/octet-stream";
  }
}

export async function POST(req: NextRequest) {
  try {
    const { projects, workspacePath, workspaceRoot } =
      await resolvePreferredActiveWorkspaceRoot(req.cookies);
    assertActiveWorkspaceProject(workspacePath, projects);
    const contentType = req.headers.get("content-type") ?? "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const basePath = readOptionalString(
        Object.fromEntries(formData.entries()),
        "path"
      ) ?? "";
      const uploadedFiles = formData.getAll("files");
      const uploadedPaths = formData.getAll("paths");

      if (uploadedFiles.length === 0) {
        throw new RouteError("Select at least one file to import.", {
          code: "MISSING_FILE",
          status: 400,
        });
      }

      let totalUploadedBytes = 0;

      for (let index = 0; index < uploadedFiles.length; index += 1) {
        const uploadedFile = uploadedFiles[index];
        const uploadedPath = uploadedPaths[index];

        if (!isUploadedFile(uploadedFile)) {
          throw new RouteError("Invalid upload payload.", {
            code: "INVALID_UPLOAD",
            status: 400,
          });
        }

        if (uploadedFile.size > MAX_SINGLE_UPLOAD_BYTES) {
          throw new RouteError("Uploaded file exceeds the 50 MB single-file limit.", {
            code: "FILE_TOO_LARGE",
            status: 413,
          });
        }

        totalUploadedBytes += uploadedFile.size;

        if (totalUploadedBytes > MAX_TOTAL_UPLOAD_BYTES) {
          throw new RouteError("Upload batch exceeds the 100 MB total size limit.", {
            code: "UPLOAD_TOO_LARGE",
            status: 413,
          });
        }

        const relativePath =
          typeof uploadedPath === "string" && uploadedPath.trim().length > 0
            ? uploadedPath
            : uploadedFile.name;
        const requestedPath = assertEditableWorkspacePath(
          basePath ? `${basePath}/${relativePath}` : relativePath
        );
        const { normalizedPath, resolvedPath } = resolveWorkspacePath(requestedPath, {
          workspaceRoot,
        });
        await assertSafeRealPathWithinRoot(resolvedPath, workspaceRoot);

        await mkdir(path.dirname(resolvedPath), { recursive: true });
        await writeFile(resolvedPath, Buffer.from(await uploadedFile.arrayBuffer()), {
          flag: "wx",
        });
        uploadedPaths[index] = normalizedPath;
      }

      return NextResponse.json({
        ok: true,
        paths: uploadedPaths.filter((value): value is string => typeof value === "string"),
      });
    }

    const body = await parseJsonBody(req);
    const action = readLiteral(body, "action", WRITE_ACTIONS, "write");
    const requestedPath = assertEditableWorkspacePath(
      readOptionalString(body, "path") ?? DEFAULT_MAIN_TEX
    );
    const { normalizedPath, resolvedPath } = resolveWorkspacePath(requestedPath, {
      workspaceRoot,
    });
    await assertSafeRealPathWithinRoot(resolvedPath, workspaceRoot);
    const nextContent = readOptionalString(body, "content") ?? "";

    if (action === "create-directory") {
      try {
        await assertWorkspaceEntry(normalizedPath, undefined, { workspaceRoot });
        throw new RouteError("That destination already exists.", {
          code: "PATH_EXISTS",
          status: 409,
        });
      } catch (error) {
        if (!(error instanceof RouteError) || error.code !== "PATH_NOT_FOUND") {
          throw error;
        }
      }

      await mkdir(resolvedPath, { recursive: true });
      return NextResponse.json({ ok: true, path: normalizedPath });
    }

    await mkdir(path.dirname(resolvedPath), { recursive: true });

    if (action === "create-file") {
      try {
        await assertWorkspaceEntry(normalizedPath, undefined, { workspaceRoot });
        throw new RouteError("That destination already exists.", {
          code: "PATH_EXISTS",
          status: 409,
        });
      } catch (error) {
        if (!(error instanceof RouteError) || error.code !== "PATH_NOT_FOUND") {
          throw error;
        }
      }

      await writeFile(resolvedPath, nextContent, {
        encoding: "utf8",
        flag: "wx",
      });

      return NextResponse.json({ ok: true, path: normalizedPath });
    }

    try {
      const existingEntry = await assertWorkspaceEntry(
        normalizedPath,
        undefined,
        { workspaceRoot }
      );

      if (existingEntry.kind !== "file") {
        throw new RouteError("Expected a file but found a directory.", {
          code: "EXPECTED_FILE",
          status: 409,
        });
      }
    } catch (error) {
      if (!(error instanceof RouteError) || error.code !== "PATH_NOT_FOUND") {
        throw error;
      }
    }

    await writeFile(resolvedPath, nextContent, "utf8");
    return NextResponse.json({ ok: true, path: normalizedPath });
  } catch (error) {
    return handleRouteError(
      mapFsError(error, "Unable to write workspace entry."),
      "Unable to write workspace entry."
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { projects, workspacePath, workspaceRoot } =
      await resolvePreferredActiveWorkspaceRoot(req.cookies);
    assertActiveWorkspaceProject(workspacePath, projects);
    const body = await parseJsonBody(req);
    const currentPath = assertEditableWorkspacePath(requireString(body, "path"));
    const nextPath = assertEditableWorkspacePath(requireString(body, "nextPath"));

    assertRenameTarget(currentPath, nextPath);

    const currentEntry = await assertWorkspaceEntry(currentPath, undefined, {
      workspaceRoot,
    });
    const nextResolvedPath = resolveWorkspacePath(nextPath, { workspaceRoot });
    await assertSafeRealPathWithinRoot(nextResolvedPath.resolvedPath, workspaceRoot);

    try {
      await assertWorkspaceEntry(nextResolvedPath.normalizedPath, undefined, {
        workspaceRoot,
      });
      throw new RouteError("That destination already exists.", {
        code: "PATH_EXISTS",
        status: 409,
      });
    } catch (error) {
      if (!(error instanceof RouteError) || error.code !== "PATH_NOT_FOUND") {
        throw error;
      }
    }

    await mkdir(path.dirname(nextResolvedPath.resolvedPath), { recursive: true });
    await rename(currentEntry.resolvedPath, nextResolvedPath.resolvedPath);
    await remapBibliographyReferences(
      currentEntry.normalizedPath,
      nextResolvedPath.normalizedPath,
      workspaceRoot
    );

    return NextResponse.json({
      nextPath: nextResolvedPath.normalizedPath,
      ok: true,
      path: currentEntry.normalizedPath,
    });
  } catch (error) {
    return handleRouteError(
      mapFsError(error, "Unable to rename workspace entry."),
      "Unable to rename workspace entry."
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { projects, workspacePath, workspaceRoot } =
      await resolvePreferredActiveWorkspaceRoot(req.cookies);
    assertActiveWorkspaceProject(workspacePath, projects);
    const body = await parseJsonBody(req);
    const requestedPath = assertEditableWorkspacePath(requireString(body, "path"));
    const existingEntry = await assertWorkspaceEntry(requestedPath, undefined, {
      workspaceRoot,
    });

    await rm(existingEntry.resolvedPath, { force: false, recursive: true });
    await removeDeletedBibliographyReferences(
      existingEntry.normalizedPath,
      workspaceRoot
    );

    return NextResponse.json({
      ok: true,
      path: existingEntry.normalizedPath,
    });
  } catch (error) {
    return handleRouteError(
      mapFsError(error, "Unable to delete workspace entry."),
      "Unable to delete workspace entry."
    );
  }
}

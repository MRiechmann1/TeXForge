import { readFile, readdir, stat } from "fs/promises";
import path from "path";
import type { NextRequest } from "next/server";

import { RouteError } from "@/lib/server/api";
import type {
  WorkspaceEntry,
  WorkspaceFile,
  WorkspaceProject,
  WorkspaceSearchMatch,
} from "@/lib/workspace/types";

export const WORKSPACE_ROOT = process.env.WORKSPACE_DIR ?? "/workspace";
export const DEFAULT_MAIN_TEX = "main.tex";
export const DEFAULT_PDF = "main.pdf";
export const ACTIVE_WORKSPACE_COOKIE = "texforge-workspace";
const SEARCHABLE_EXTENSIONS = new Set([
  ".bib",
  ".cls",
  ".json",
  ".md",
  ".sty",
  ".tex",
  ".txt",
]);
const DEFAULT_SEARCH_LIMIT = 24;
const MAX_SEARCH_FILE_SIZE = 512 * 1024;
const MAX_MATCHES_PER_FILE = 5;
const MAX_WORKSPACE_DISCOVERY_DEPTH = 3;
const IGNORED_DISCOVERY_DIRECTORIES = new Set([
  ".git",
  ".next",
  "build",
  "dist",
  "node_modules",
  "out",
]);

type PathKind = WorkspaceEntry["kind"];
type CookieReader = Pick<NextRequest["cookies"], "get">;
type WorkspacePathOptions = {
  allowEmpty?: boolean;
  workspaceRoot?: string;
};

type PartialTexforgeConfig = {
  mainFile?: unknown;
  projectName?: unknown;
};

export function normalizeWorkspacePath(
  inputPath: string | null | undefined,
  options?: { allowEmpty?: boolean }
) {
  const trimmed = inputPath?.trim().replaceAll("\\", "/") ?? "";
  const normalized = trimmed.replace(/^\/+/, "").replace(/\/+/g, "/");

  if (!normalized && !options?.allowEmpty) {
    throw new RouteError("A workspace path is required.", {
      code: "MISSING_PATH",
      status: 400,
    });
  }

  const segments = normalized.split("/").filter(Boolean);

  if (segments.some((segment) => segment === "." || segment === "..")) {
    throw new RouteError("Workspace paths cannot contain '.' or '..'.", {
      code: "INVALID_PATH",
      status: 400,
    });
  }

  return normalized;
}

export function resolveWorkspacePath(
  inputPath: string | null | undefined,
  options?: WorkspacePathOptions
) {
  const normalizedPath = normalizeWorkspacePath(inputPath, options);
  const workspaceRoot = options?.workspaceRoot ?? WORKSPACE_ROOT;
  const resolvedPath = path.resolve(workspaceRoot, normalizedPath);
  const relativePath = path.relative(workspaceRoot, resolvedPath);

  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    throw new RouteError("Workspace path escapes the mounted workspace.", {
      code: "INVALID_PATH",
      status: 400,
    });
  }

  return {
    normalizedPath,
    resolvedPath,
  };
}

export function readActiveWorkspacePath(cookies?: CookieReader) {
  const cookieValue = cookies?.get(ACTIVE_WORKSPACE_COOKIE)?.value ?? "";
  return normalizeWorkspacePath(cookieValue, { allowEmpty: true });
}

export function resolveActiveWorkspaceRoot(cookies?: CookieReader) {
  const workspacePath = readActiveWorkspacePath(cookies);
  const { resolvedPath } = resolveWorkspacePath(workspacePath, {
    allowEmpty: true,
    workspaceRoot: WORKSPACE_ROOT,
  });

  return {
    workspacePath,
    workspaceRoot: resolvedPath,
  };
}

export async function assertWorkspaceEntry(
  inputPath: string,
  expectedKind?: PathKind,
  options?: WorkspacePathOptions
) {
  const resolvedPath = resolveWorkspacePath(inputPath, options);

  try {
    const entryStat = await stat(resolvedPath.resolvedPath);
    const actualKind: PathKind = entryStat.isDirectory() ? "directory" : "file";

    if (expectedKind && actualKind !== expectedKind) {
      throw new RouteError(
        expectedKind === "file"
          ? "Expected a file but found a directory."
          : "Expected a directory but found a file.",
        {
          code:
            expectedKind === "file" ? "EXPECTED_FILE" : "EXPECTED_DIRECTORY",
          status: 409,
        }
      );
    }

    return {
      ...resolvedPath,
      kind: actualKind,
      size: entryStat.isDirectory() ? 0 : entryStat.size,
    };
  } catch (error) {
    if (error instanceof RouteError) {
      throw error;
    }

    throw new RouteError("That workspace path does not exist.", {
      code: "PATH_NOT_FOUND",
      status: 404,
    });
  }
}

export async function listWorkspaceEntries(
  directory = WORKSPACE_ROOT,
  prefix = ""
): Promise<WorkspaceEntry[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nestedEntries = await Promise.all(
    entries.map(async (entry) => {
      const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
      const fullPath = path.join(directory, entry.name);
      const entryStat = await stat(fullPath);

      if (entry.isDirectory()) {
        const children = await listWorkspaceEntries(fullPath, relativePath);

        return [
          {
            extension: "",
            kind: "directory" as const,
            name: entry.name,
            path: relativePath,
            size: 0,
          },
          ...children,
        ];
      }

      return {
        extension: path.extname(entry.name),
        kind: "file" as const,
        name: entry.name,
        path: relativePath,
        size: entryStat.size,
      };
    })
  );

  return nestedEntries
    .flat()
    .sort((left, right) => left.path.localeCompare(right.path));
}

export function assertRenameTarget(currentPath: string, nextPath: string) {
  const normalizedCurrentPath = normalizeWorkspacePath(currentPath);
  const normalizedNextPath = normalizeWorkspacePath(nextPath);

  if (normalizedCurrentPath === normalizedNextPath) {
    throw new RouteError("The new path must differ from the current path.", {
      code: "UNCHANGED_PATH",
      status: 400,
    });
  }

  if (normalizedNextPath.startsWith(`${normalizedCurrentPath}/`)) {
    throw new RouteError(
      "A workspace entry cannot be moved into one of its own descendants.",
      {
        code: "INVALID_RENAME_TARGET",
        status: 400,
      }
    );
  }
}

export async function searchWorkspaceContent(
  query: string,
  options?: { limit?: number; workspaceRoot?: string }
): Promise<WorkspaceSearchMatch[]> {
  const normalizedQuery = query.trim().toLowerCase();

  if (!normalizedQuery) {
    return [];
  }

  const limit = Math.max(1, options?.limit ?? DEFAULT_SEARCH_LIMIT);
  const workspaceRoot = options?.workspaceRoot ?? WORKSPACE_ROOT;
  const matches: WorkspaceSearchMatch[] = [];
  const entries = await listWorkspaceEntries(workspaceRoot);
  const searchableFiles = entries.filter(
    (entry): entry is WorkspaceFile =>
      entry.kind === "file" &&
      entry.size <= MAX_SEARCH_FILE_SIZE &&
      SEARCHABLE_EXTENSIONS.has(entry.extension.toLowerCase())
  );

  for (const file of searchableFiles) {
    if (matches.length >= limit) {
      break;
    }

    const { resolvedPath } = resolveWorkspacePath(file.path, { workspaceRoot });
    const content = await readFile(resolvedPath, "utf8");
    const lines = content.split(/\r?\n/);
    let fileMatches = 0;

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      if (matches.length >= limit || fileMatches >= MAX_MATCHES_PER_FILE) {
        break;
      }

      const line = lines[lineIndex];
      const normalizedLine = line.toLowerCase();
      let searchOffset = 0;

      while (matches.length < limit && fileMatches < MAX_MATCHES_PER_FILE) {
        const matchIndex = normalizedLine.indexOf(normalizedQuery, searchOffset);

        if (matchIndex === -1) {
          break;
        }

        matches.push({
          column: matchIndex + 1,
          endColumn: matchIndex + normalizedQuery.length + 1,
          line: lineIndex + 1,
          name: file.name,
          path: file.path,
          preview: line.trim(),
        });

        fileMatches += 1;
        searchOffset = matchIndex + normalizedQuery.length;
      }
    }
  }

  return matches;
}

export async function listWorkspaceProjects(
  currentWorkspacePath = ""
): Promise<WorkspaceProject[]> {
  const discoveredProjects = new Map<string, WorkspaceProject>();

  await visitWorkspaceProjects("", WORKSPACE_ROOT, 0, discoveredProjects);

  if (!discoveredProjects.has("")) {
    discoveredProjects.set("", {
      hasConfig: false,
      mainFile: null,
      path: "",
      projectName: path.basename(WORKSPACE_ROOT) || "Workspace root",
    });
  }

  return [...discoveredProjects.values()].sort((left, right) => {
    if (left.path === currentWorkspacePath) {
      return -1;
    }

    if (right.path === currentWorkspacePath) {
      return 1;
    }

    return left.path.localeCompare(right.path);
  });
}

async function visitWorkspaceProjects(
  workspacePath: string,
  directoryPath: string,
  depth: number,
  discoveredProjects: Map<string, WorkspaceProject>
) {
  const directoryEntries = await readdir(directoryPath, { withFileTypes: true });
  const fileEntries = directoryEntries.filter((entry) => entry.isFile());
  const childDirectories = directoryEntries.filter((entry) => entry.isDirectory());
  const configEntry = fileEntries.find((entry) => entry.name === "texforge.json");
  const texEntry =
    fileEntries.find((entry) => entry.name === DEFAULT_MAIN_TEX) ??
    fileEntries.find((entry) => path.extname(entry.name).toLowerCase() === ".tex");

  if (configEntry || texEntry) {
    const projectInfo = await readWorkspaceProjectInfo(
      workspacePath,
      directoryPath,
      Boolean(configEntry),
      texEntry?.name ?? null
    );
    discoveredProjects.set(workspacePath, projectInfo);
  }

  if (depth >= MAX_WORKSPACE_DISCOVERY_DEPTH) {
    return;
  }

  await Promise.all(
    childDirectories
      .filter(
        (entry) =>
          !entry.name.startsWith(".") &&
          !IGNORED_DISCOVERY_DIRECTORIES.has(entry.name)
      )
      .map(async (entry) => {
        const nextWorkspacePath = workspacePath
          ? `${workspacePath}/${entry.name}`
          : entry.name;
        const nextDirectoryPath = path.join(directoryPath, entry.name);

        await visitWorkspaceProjects(
          nextWorkspacePath,
          nextDirectoryPath,
          depth + 1,
          discoveredProjects
        );
      })
  );
}

async function readWorkspaceProjectInfo(
  workspacePath: string,
  workspaceRoot: string,
  hasConfig: boolean,
  mainFileHint: string | null
): Promise<WorkspaceProject> {
  const defaultProjectName =
    workspacePath.split("/").at(-1) || path.basename(WORKSPACE_ROOT) || "Workspace root";

  if (!hasConfig) {
    return {
      hasConfig: false,
      mainFile: mainFileHint ?? DEFAULT_MAIN_TEX,
      path: workspacePath,
      projectName: defaultProjectName,
    };
  }

  try {
    const rawConfig = await readFile(path.join(workspaceRoot, "texforge.json"), "utf8");
    const parsedConfig = JSON.parse(rawConfig) as PartialTexforgeConfig;
    const projectName =
      typeof parsedConfig.projectName === "string" &&
      parsedConfig.projectName.trim().length > 0
        ? parsedConfig.projectName.trim()
        : defaultProjectName;
    const mainFile =
      typeof parsedConfig.mainFile === "string" &&
      parsedConfig.mainFile.trim().length > 0
        ? normalizeWorkspacePath(parsedConfig.mainFile)
        : DEFAULT_MAIN_TEX;

    return {
      hasConfig: true,
      mainFile,
      path: workspacePath,
      projectName,
    };
  } catch {
    return {
      hasConfig: true,
      mainFile: DEFAULT_MAIN_TEX,
      path: workspacePath,
      projectName: defaultProjectName,
    };
  }
}

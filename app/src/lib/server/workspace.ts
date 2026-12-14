import { execFile as execFileCallback, spawn } from "child_process";
import { existsSync } from "fs";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "fs/promises";
import path from "path";
import type { NextRequest } from "next/server";
import os from "os";
import { promisify } from "util";

import { RouteError } from "@/lib/server/api";
import { redactGitRemoteSecrets } from "@/features/workspace/git-remote-auth";
import {
  DEFAULT_TEXFORGE_CONFIG,
  TEXFORGE_CONFIG_PATH,
} from "@/lib/project/config";
import type {
  MountedProjectsRoot,
  WorkspaceEntry,
  WorkspaceEntryFileState,
  WorkspaceFile,
  WorkspaceCatalog,
  WorkspaceProject,
  WorkspaceProjectTemplate,
  WorkspaceSearchMatch,
} from "@/lib/workspace/types";

function resolveDefaultWorkspaceRoot() {
  if (process.env.WORKSPACE_DIR) {
    return process.env.WORKSPACE_DIR;
  }

  if (process.platform !== "win32" && existsSync("/workspace")) {
    return "/workspace";
  }

  return path.join(os.homedir(), "TeXForge", "workspace");
}

export const WORKSPACE_ROOT = resolveDefaultWorkspaceRoot();
export const DEFAULT_MAIN_TEX = "main.tex";
export const DEFAULT_PDF = "main.pdf";
export const ACTIVE_WORKSPACE_COOKIE = "texforge-workspace";
export const MAX_ARCHIVE_UPLOAD_BYTES = 100 * 1024 * 1024;
export const MAX_ARCHIVE_ENTRIES = 5000;
export const MAX_ARCHIVE_UNCOMPRESSED_BYTES = 250 * 1024 * 1024;
const GIT_CLONE_TIMEOUT_MS = 60000;
const FORBIDDEN_GIT_PROTOCOLS = /^(?:ext|fd)::/i;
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
const INTERNAL_WORKSPACE_DIRECTORY = ".texforge";
const WORKSPACE_ARCHIVE_DIRECTORY = ".texforge-archive";
const WORKSPACE_REGISTRY_FILE = "workspaces.json";
const IGNORED_DISCOVERY_DIRECTORIES = new Set([
  INTERNAL_WORKSPACE_DIRECTORY,
  WORKSPACE_ARCHIVE_DIRECTORY,
  ".git",
  ".next",
  "build",
  "dist",
  "node_modules",
  "out",
]);
const execFile = promisify(execFileCallback);

type PathKind = WorkspaceEntry["kind"];
type CookieReader = Pick<NextRequest["cookies"], "get">;
type WorkspacePathOptions = {
  allowEmpty?: boolean;
  workspaceRoot?: string;
};

type PartialTexforgeConfig = {
  bibliography?: unknown;
  mainFile?: unknown;
  projectName?: unknown;
};

type WorkspaceProjectScaffold = {
  files: Record<string, string>;
  projectName: string;
};

type PartialBibliographyConfig = {
  sources?: unknown;
  zotero?: {
    betterBibtexExportPaths?: unknown;
  };
};

type WorkspaceRegistry = {
  lastOpenedAtByPath: Record<string, string>;
  schemaVersion: 1;
};

function formatGitCloneFailure(error: unknown) {
  const stderr =
    typeof error === "object" &&
    error !== null &&
    "stderr" in error &&
    typeof (error as { stderr?: unknown }).stderr === "string"
      ? (error as { stderr: string }).stderr.trim()
      : "";
  const stdout =
    typeof error === "object" &&
    error !== null &&
    "stdout" in error &&
    typeof (error as { stdout?: unknown }).stdout === "string"
      ? (error as { stdout: string }).stdout.trim()
      : "";
  const message =
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof (error as { message?: unknown }).message === "string"
      ? (error as { message: string }).message.trim()
      : "";

  if (stderr) {
    return redactGitRemoteSecrets(stderr);
  }

  if (stdout) {
    return redactGitRemoteSecrets(stdout);
  }

  if (message) {
    return redactGitRemoteSecrets(message);
  }

  return "Unable to clone the remote repository into this workspace.";
}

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

export function assertEditableWorkspacePath(inputPath: string) {
  const normalizedPath = normalizeWorkspacePath(inputPath);
  const segments = normalizedPath.split("/").filter(Boolean);

  if (
    segments.some((segment) => segment === ".git") ||
    segments[0] === WORKSPACE_ARCHIVE_DIRECTORY ||
    normalizedPath === `${INTERNAL_WORKSPACE_DIRECTORY}/secrets.json` ||
    normalizedPath === `${INTERNAL_WORKSPACE_DIRECTORY}/${WORKSPACE_REGISTRY_FILE}`
  ) {
    throw new RouteError(
      "Direct access to internal repository or TeXForge system files is not allowed.",
      {
        code: "PROTECTED_PATH",
        status: 403,
      }
    );
  }

  return normalizedPath;
}

export async function assertSafeRealPathWithinRoot(
  targetPath: string,
  workspaceRoot = WORKSPACE_ROOT
) {
  let realRoot: string;

  try {
    realRoot = await realpath(workspaceRoot);
  } catch {
    realRoot = path.resolve(workspaceRoot);
  }

  let candidate = path.resolve(targetPath);

  while (true) {
    try {
      const realCandidate = await realpath(candidate);
      const relative = path.relative(realRoot, realCandidate);

      if (relative.startsWith("..") || path.isAbsolute(relative)) {
        throw new RouteError(
          "Workspace path escapes the mounted workspace via a symbolic link.",
          {
            code: "INVALID_PATH",
            status: 403,
          }
        );
      }

      return realCandidate;
    } catch (error) {
      if (error instanceof RouteError) {
        throw error;
      }

      const parent = path.dirname(candidate);

      if (parent === candidate) {
        return targetPath;
      }

      candidate = parent;
    }
  }
}

export function assertSafeGitRemoteUrl(remoteUrl: string) {
  const trimmed = remoteUrl.trim();

  if (!trimmed) {
    throw new RouteError("A remote repository URL is required.", {
      code: "MISSING_REMOTE_URL",
      status: 400,
    });
  }

  if (
    trimmed.startsWith("-") ||
    /[\r\n\0]/.test(trimmed) ||
    FORBIDDEN_GIT_PROTOCOLS.test(trimmed)
  ) {
    throw new RouteError("The remote repository URL is invalid or uses a blocked protocol.", {
      code: "INVALID_REMOTE_URL",
      status: 400,
    });
  }

  return trimmed;
}

export function assertSafeGitBranchName(branch: string | undefined) {
  const trimmed = branch?.trim();

  if (!trimmed) {
    return undefined;
  }

  if (trimmed.startsWith("-") || /[\s\r\n\0]/.test(trimmed)) {
    throw new RouteError("The Git branch name is invalid.", {
      code: "INVALID_GIT_BRANCH",
      status: 400,
    });
  }

  return trimmed;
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

export async function resolvePreferredActiveWorkspaceRoot(cookies?: CookieReader) {
  const { workspacePath } = resolveActiveWorkspaceRoot(cookies);
  const projects = await listWorkspaceProjects(workspacePath);
  const activeWorkspacePath = resolvePreferredActiveWorkspacePath(
    workspacePath,
    projects
  );
  const { resolvedPath } = resolveWorkspacePath(activeWorkspacePath, {
    allowEmpty: true,
    workspaceRoot: WORKSPACE_ROOT,
  });

  return {
    projects,
    workspacePath: activeWorkspacePath,
    workspaceRoot: resolvedPath,
  };
}

export function hasActiveWorkspaceProject(
  workspacePath: string,
  projects: WorkspaceProject[]
) {
  if (workspacePath.length > 0) {
    return true;
  }

  return projects.some((project) => project.path === "");
}

export function assertActiveWorkspaceProject(
  workspacePath: string,
  projects: WorkspaceProject[]
) {
  if (!hasActiveWorkspaceProject(workspacePath, projects)) {
    throw new RouteError(
      "No active project is open. Create, import, or open a project first.",
      {
        code: "NO_ACTIVE_PROJECT",
        status: 409,
      }
    );
  }
}

export function isRunningInContainer() {
  if (process.env.TEXFORGE_IN_DOCKER === "1") {
    return true;
  }

  return process.platform !== "win32" && existsSync("/.dockerenv");
}

export function readMountedProjectsRoot(): MountedProjectsRoot {
  return {
    canRevealInFileManager: !isRunningInContainer(),
    name: path.basename(WORKSPACE_ROOT) || "workspace",
  };
}

export async function revealWorkspaceDirectory(projectPath?: string) {
  if (isRunningInContainer()) {
    throw new RouteError(
      "Opening folders in the host file manager is only available in the desktop or native standalone build.",
      {
        code: "NOT_SUPPORTED_IN_CONTAINER",
        status: 501,
      }
    );
  }

  const normalizedPath = normalizeWorkspacePath(projectPath ?? "", {
    allowEmpty: true,
  });
  const { resolvedPath } = await assertWorkspaceEntry(
    normalizedPath,
    "directory",
    { allowEmpty: true }
  );

  const command =
    process.platform === "win32"
      ? path.join(process.env.SystemRoot || "C:\\Windows", "explorer.exe")
      : process.platform === "darwin"
        ? "open"
        : "xdg-open";

  const child = spawn(command, [resolvedPath], {
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  });
  child.unref();

  return { path: normalizedPath };
}

export function createWorkspaceCatalog(options: {
  activeWorkspacePath: string;
  projects: WorkspaceProject[];
}): WorkspaceCatalog {
  return {
    activeWorkspace: {
      path: options.activeWorkspacePath,
    },
    mountedProjectsRoot: readMountedProjectsRoot(),
    projects: options.projects,
  };
}

export function resolvePreferredActiveWorkspacePath(
  preferredWorkspacePath: string,
  projects: WorkspaceProject[]
) {
  const normalizedPreferredPath = normalizeWorkspacePath(preferredWorkspacePath, {
    allowEmpty: true,
  });
  const preferredProject = projects.find(
    (project) => project.path === normalizedPreferredPath
  );

  if (preferredProject) {
    return preferredProject.path;
  }

  const openableProjects = projects
    .filter((project) => project.entryFileState === "ready")
    .sort((left, right) => {
      if (left.lastOpenedAt && right.lastOpenedAt) {
        return right.lastOpenedAt.localeCompare(left.lastOpenedAt);
      }

      if (left.lastOpenedAt) {
        return -1;
      }

      if (right.lastOpenedAt) {
        return 1;
      }

      return left.path.localeCompare(right.path);
    });

  return openableProjects[0]?.path ?? "";
}

export async function touchWorkspaceLastOpened(workspacePath: string) {
  const registry = await readWorkspaceRegistry();

  registry.lastOpenedAtByPath[normalizeWorkspacePath(workspacePath, { allowEmpty: true })] =
    new Date().toISOString();

  await writeWorkspaceRegistry(registry);
  return registry;
}

export async function renameWorkspaceRegistryEntry(
  currentWorkspacePath: string,
  nextWorkspacePath: string
) {
  const registry = await readWorkspaceRegistry();
  const normalizedCurrentPath = normalizeWorkspacePath(currentWorkspacePath, {
    allowEmpty: true,
  });
  const normalizedNextPath = normalizeWorkspacePath(nextWorkspacePath, {
    allowEmpty: true,
  });
  const lastOpenedAt = registry.lastOpenedAtByPath[normalizedCurrentPath];

  if (lastOpenedAt) {
    registry.lastOpenedAtByPath[normalizedNextPath] = lastOpenedAt;
    delete registry.lastOpenedAtByPath[normalizedCurrentPath];
    await writeWorkspaceRegistry(registry);
  }
}

export async function removeWorkspaceRegistryEntry(workspacePath: string) {
  const registry = await readWorkspaceRegistry();
  const normalizedWorkspacePath = normalizeWorkspacePath(workspacePath, {
    allowEmpty: true,
  });

  if (normalizedWorkspacePath in registry.lastOpenedAtByPath) {
    delete registry.lastOpenedAtByPath[normalizedWorkspacePath];
    await writeWorkspaceRegistry(registry);
  }
}

export async function createWorkspaceProject(options: {
  projectName?: string;
  projectPath: string;
  template: WorkspaceProjectTemplate;
}) {
  const normalizedProjectPath = normalizeWorkspacePath(options.projectPath);
  const { resolvedPath } = resolveWorkspacePath(normalizedProjectPath);

  try {
    await assertWorkspaceEntry(normalizedProjectPath);
    throw new RouteError("That project path already exists.", {
      code: "PATH_EXISTS",
      status: 409,
    });
  } catch (error) {
    if (!(error instanceof RouteError) || error.code !== "PATH_NOT_FOUND") {
      throw error;
    }
  }

  const scaffold = createWorkspaceProjectScaffold({
    projectName:
      options.projectName?.trim() ||
      normalizedProjectPath.split("/").at(-1) ||
      DEFAULT_TEXFORGE_CONFIG.projectName,
    template: options.template,
  });

  await mkdir(resolvedPath, { recursive: true });

  await Promise.all(
    Object.entries(scaffold.files).map(async ([relativePath, content]) => {
      const filePath = path.join(resolvedPath, relativePath);
      await mkdir(path.dirname(filePath), { recursive: true });
      await writeFile(filePath, content, "utf8");
    })
  );

  return {
    path: normalizedProjectPath,
    projectName: scaffold.projectName,
  };
}

export async function createWorkspaceProjectFromArchive(options: {
  archiveBuffer: Buffer;
  archiveName?: string;
  projectName?: string;
  projectPath: string;
}) {
  const normalizedProjectPath = normalizeWorkspacePath(options.projectPath);
  const { resolvedPath } = resolveWorkspacePath(normalizedProjectPath);

  try {
    await assertWorkspaceEntry(normalizedProjectPath);
    throw new RouteError("That project path already exists.", {
      code: "PATH_EXISTS",
      status: 409,
    });
  } catch (error) {
    if (!(error instanceof RouteError) || error.code !== "PATH_NOT_FOUND") {
      throw error;
    }
  }

  await mkdir(resolvedPath, { recursive: true });

  try {
    await extractTemplateArchiveIntoProject(
      options.archiveBuffer,
      resolvedPath,
      options.archiveName
    );
    await collapseSingleRootDirectory(resolvedPath);
    const importedProject = await importWorkspaceProject({
      projectName: options.projectName,
      projectPath: normalizedProjectPath,
    });

    return importedProject;
  } catch (error) {
    await rm(resolvedPath, { force: true, recursive: true });
    throw error;
  }
}

export async function createWorkspaceProjectFromFiles(options: {
  entries: Array<{ buffer: Buffer; relativePath: string }>;
  projectName?: string;
  projectPath: string;
}) {
  const normalizedProjectPath = normalizeWorkspacePath(options.projectPath);
  const { resolvedPath } = resolveWorkspacePath(normalizedProjectPath);

  if (options.entries.length === 0) {
    throw new RouteError("Select a folder containing at least one LaTeX file to import.", {
      code: "EMPTY_IMPORT",
      status: 400,
    });
  }

  if (options.entries.length > MAX_ARCHIVE_ENTRIES) {
    throw new RouteError(
      `Imported folder exceeds the maximum limit of ${MAX_ARCHIVE_ENTRIES} files.`,
      {
        code: "IMPORT_TOO_MANY_FILES",
        status: 413,
      }
    );
  }

  let totalBytes = 0;
  for (const entry of options.entries) {
    totalBytes += entry.buffer.length;
    if (totalBytes > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
      throw new RouteError("Imported folder exceeds the maximum allowed total size.", {
        code: "IMPORT_TOO_LARGE",
        status: 413,
      });
    }
  }

  try {
    await assertWorkspaceEntry(normalizedProjectPath);
    throw new RouteError("That project path already exists.", {
      code: "PATH_EXISTS",
      status: 409,
    });
  } catch (error) {
    if (!(error instanceof RouteError) || error.code !== "PATH_NOT_FOUND") {
      throw error;
    }
  }

  await mkdir(resolvedPath, { recursive: true });

  try {
    let writtenCount = 0;

    for (const entry of options.entries) {
      const cleanedPath = entry.relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
      if (!cleanedPath) {
        continue;
      }

      const segments = cleanedPath.split("/").filter(Boolean);
      if (
        segments.length === 0 ||
        segments.some(
          (segment) =>
            segment === "." ||
            segment === ".." ||
            segment === ".git" ||
            segment === "__MACOSX" ||
            segment === ".DS_Store" ||
            segment.includes("\0")
        )
      ) {
        continue;
      }

      const safeRelative = segments.join("/");
      const { resolvedPath: targetFilePath } = resolveWorkspacePath(safeRelative, {
        workspaceRoot: resolvedPath,
      });

      await mkdir(path.dirname(targetFilePath), { recursive: true });
      await writeFile(targetFilePath, entry.buffer);
      writtenCount += 1;
    }

    if (writtenCount === 0) {
      throw new RouteError("No importable files were found in the selected folder.", {
        code: "EMPTY_IMPORT",
        status: 400,
      });
    }

    await collapseSingleRootDirectory(resolvedPath);
    return await importWorkspaceProject({
      projectName: options.projectName,
      projectPath: normalizedProjectPath,
    });
  } catch (error) {
    await rm(resolvedPath, { force: true, recursive: true });
    throw error;
  }
}

export async function cloneWorkspaceProjectFromRemote(options: {
  branch?: string;
  projectName?: string;
  projectPath: string;
  remoteUrl: string;
}) {
  const normalizedProjectPath = normalizeWorkspacePath(options.projectPath);
  const remoteUrl = assertSafeGitRemoteUrl(options.remoteUrl);
  const branch = assertSafeGitBranchName(options.branch);
  const { resolvedPath } = resolveWorkspacePath(normalizedProjectPath);

  try {
    await assertWorkspaceEntry(normalizedProjectPath);
    throw new RouteError("That project path already exists.", {
      code: "PATH_EXISTS",
      status: 409,
    });
  } catch (error) {
    if (!(error instanceof RouteError) || error.code !== "PATH_NOT_FOUND") {
      throw error;
    }
  }

  await mkdir(path.dirname(resolvedPath), { recursive: true });

  try {
    await execFile(
      "git",
      [
        "clone",
        ...(branch ? ["--branch", branch] : []),
        "--",
        remoteUrl,
        resolvedPath,
      ],
      {
        env: {
          ...process.env,
          GIT_ALLOW_PROTOCOL: "http:https:ssh:git:file",
          GIT_ASKPASS: "",
          GIT_TERMINAL_PROMPT: "0",
        },
        timeout: GIT_CLONE_TIMEOUT_MS,
        windowsHide: true,
      }
    );

    return importWorkspaceProject({
      projectName: options.projectName,
      projectPath: normalizedProjectPath,
    });
  } catch (error) {
    await rm(resolvedPath, { force: true, recursive: true });

    throw new RouteError(formatGitCloneFailure(error), {
      code: "GIT_CLONE_FAILED",
      status: 409,
    });
  }
}

export async function importWorkspaceProject(options: {
  projectName?: string;
  projectPath: string;
}) {
  const normalizedProjectPath = normalizeWorkspacePath(options.projectPath);
  const { resolvedPath } = await assertWorkspaceEntry(
    normalizedProjectPath,
    "directory"
  );
  const directoryEntries = await readdir(resolvedPath, { withFileTypes: true });
  const fileEntries = directoryEntries.filter((entry) => entry.isFile());
  const configExists = fileEntries.some((entry) => entry.name === TEXFORGE_CONFIG_PATH);
  const texFiles = fileEntries
    .filter((entry) => path.extname(entry.name).toLowerCase() === ".tex")
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));

  if (texFiles.length === 0 && !configExists) {
    throw new RouteError(
      "The selected folder does not contain a LaTeX entry file to import.",
      {
        code: "MISSING_TEX_ENTRY",
        status: 400,
      }
    );
  }

  if (!configExists) {
    const mainFile = texFiles.includes(DEFAULT_MAIN_TEX)
      ? DEFAULT_MAIN_TEX
      : texFiles[0];
    const bibliographySources = fileEntries
      .filter((entry) => path.extname(entry.name).toLowerCase() === ".bib")
      .map((entry) => entry.name)
      .sort((left, right) => left.localeCompare(right));
    const config = {
      ...DEFAULT_TEXFORGE_CONFIG,
      bibliography: {
        sources: bibliographySources,
      },
      mainFile,
      projectName:
        options.projectName?.trim() ||
        normalizedProjectPath.split("/").at(-1) ||
        DEFAULT_TEXFORGE_CONFIG.projectName,
    };

    await writeFile(
      path.join(resolvedPath, TEXFORGE_CONFIG_PATH),
      `${JSON.stringify(config, null, 2)}\n`,
      "utf8"
    );
  }

  const projectInfo = await readWorkspaceProjectInfo(
    normalizedProjectPath,
    resolvedPath,
    true,
    texFiles[0] ?? null,
    await readWorkspaceRegistry()
  );

  return {
    path: normalizedProjectPath,
    projectName: projectInfo.projectName,
  };
}

export async function renameWorkspaceProject(options: {
  nextProjectPath: string;
  projectPath: string;
}) {
  const normalizedProjectPath = normalizeWorkspacePath(options.projectPath);
  const normalizedNextProjectPath = normalizeWorkspacePath(options.nextProjectPath);
  assertMutableProjectPath(normalizedProjectPath, "renamed");
  assertMutableProjectPath(normalizedNextProjectPath, "used as a destination");

  assertRenameTarget(normalizedProjectPath, normalizedNextProjectPath);

  const currentProject = await assertWorkspaceEntry(
    normalizedProjectPath,
    "directory"
  );
  const nextProject = resolveWorkspacePath(normalizedNextProjectPath);

  try {
    await assertWorkspaceEntry(normalizedNextProjectPath, undefined);
    throw new RouteError("That destination already exists.", {
      code: "PATH_EXISTS",
      status: 409,
    });
  } catch (error) {
    if (!(error instanceof RouteError) || error.code !== "PATH_NOT_FOUND") {
      throw error;
    }
  }

  await mkdir(path.dirname(nextProject.resolvedPath), { recursive: true });
  await rename(currentProject.resolvedPath, nextProject.resolvedPath);
  await renameWorkspaceRegistryEntry(
    normalizedProjectPath,
    normalizedNextProjectPath
  );

  return {
    nextPath: normalizedNextProjectPath,
    path: normalizedProjectPath,
  };
}

export async function archiveWorkspaceProject(projectPath: string) {
  const normalizedProjectPath = normalizeWorkspacePath(projectPath);
  assertMutableProjectPath(normalizedProjectPath, "archived");

  const currentProject = await assertWorkspaceEntry(normalizedProjectPath, "directory");
  const archiveDirectory = path.join(WORKSPACE_ROOT, WORKSPACE_ARCHIVE_DIRECTORY);
  const archiveBaseName = normalizedProjectPath.split("/").at(-1) ?? "project";
  const archiveTargetName = `${new Date()
    .toISOString()
    .replace(/[:.]/g, "-")}-${archiveBaseName}`;
  const archiveTarget = path.join(archiveDirectory, archiveTargetName);

  await mkdir(archiveDirectory, { recursive: true });
  await rename(currentProject.resolvedPath, archiveTarget);
  await removeWorkspaceRegistryEntry(normalizedProjectPath);

  return {
    archivedPath: normalizedProjectPath,
    archivePath: `${WORKSPACE_ARCHIVE_DIRECTORY}/${archiveTargetName}`,
  };
}

export async function deleteWorkspaceProject(options: {
  confirmationPath: string;
  projectPath: string;
}) {
  const normalizedProjectPath = normalizeWorkspacePath(options.projectPath);
  const normalizedConfirmationPath = normalizeWorkspacePath(options.confirmationPath);

  assertMutableProjectPath(normalizedProjectPath, "deleted");

  if (normalizedProjectPath !== normalizedConfirmationPath) {
    throw new RouteError("Project deletion confirmation did not match the target path.", {
      code: "CONFIRMATION_MISMATCH",
      status: 400,
    });
  }

  const currentProject = await assertWorkspaceEntry(normalizedProjectPath, "directory");
  await rm(currentProject.resolvedPath, { force: false, recursive: true });
  await removeWorkspaceRegistryEntry(normalizedProjectPath);

  return {
    deletedPath: normalizedProjectPath,
  };
}

export async function assertWorkspaceEntry(
  inputPath: string,
  expectedKind?: PathKind,
  options?: WorkspacePathOptions
) {
  const resolvedPath = resolveWorkspacePath(inputPath, options);
  const workspaceRoot = options?.workspaceRoot ?? WORKSPACE_ROOT;

  try {
    const entryStat = await stat(resolvedPath.resolvedPath);
    await assertSafeRealPathWithinRoot(resolvedPath.resolvedPath, workspaceRoot);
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
  const entries = (await readdir(directory, { withFileTypes: true })).filter((entry) => {
    if (
      entry.isDirectory() &&
      (entry.name === INTERNAL_WORKSPACE_DIRECTORY || entry.name === ".git")
    ) {
      return false;
    }

    return true;
  });
  const nestedEntries = await Promise.all(
    entries.map(async (entry) => {
      const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
      const fullPath = path.join(directory, entry.name);
      let entryStat;

      try {
        entryStat = await stat(fullPath);
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "ENOENT"
        ) {
          return [];
        }

        throw error;
      }

      if (entry.isDirectory()) {
        try {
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
        } catch (error) {
          if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "ENOENT"
          ) {
            return [];
          }

          throw error;
        }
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

export async function listWorkspaceDirectories(directoryPath = "") {
  const { normalizedPath } = resolveWorkspacePath(directoryPath, {
    allowEmpty: true,
    workspaceRoot: WORKSPACE_ROOT,
  });
  const directory = await assertWorkspaceEntry(normalizedPath, "directory", {
    allowEmpty: true,
    workspaceRoot: WORKSPACE_ROOT,
  });
  const entries = await readdir(directory.resolvedPath, { withFileTypes: true });

  const directories = entries
    .filter((entry) => {
      if (!entry.isDirectory()) {
        return false;
      }

      return (
        entry.name !== INTERNAL_WORKSPACE_DIRECTORY &&
        entry.name !== WORKSPACE_ARCHIVE_DIRECTORY &&
        entry.name !== ".git"
      );
    })
    .map((entry) => {
      const nextPath = normalizedPath ? `${normalizedPath}/${entry.name}` : entry.name;

      return {
        name: entry.name,
        path: nextPath,
      };
    })
    .sort((left, right) => left.path.localeCompare(right.path));

  return {
    directories,
    path: normalizedPath,
  };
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
  const registry = await readWorkspaceRegistry();

  await visitWorkspaceProjects("", WORKSPACE_ROOT, 0, discoveredProjects, registry);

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
  discoveredProjects: Map<string, WorkspaceProject>,
  registry: WorkspaceRegistry
) {
  const directoryEntries = await readdir(directoryPath, { withFileTypes: true });
  const fileEntries = directoryEntries.filter((entry) => entry.isFile());
  const childDirectories = directoryEntries.filter((entry) => entry.isDirectory());
  const configEntry = fileEntries.find((entry) => entry.name === TEXFORGE_CONFIG_PATH);
  const mainTexEntry = fileEntries.find((entry) => entry.name === DEFAULT_MAIN_TEX);
  let texEntry = mainTexEntry;

  if (!configEntry && !texEntry) {
    const candidateTexFiles = fileEntries.filter(
      (entry) => path.extname(entry.name).toLowerCase() === ".tex"
    );

    for (const candidate of candidateTexFiles) {
      try {
        const snippet = (
          await readFile(path.join(directoryPath, candidate.name), "utf8")
        ).slice(0, 4096);

        if (/\\documentclass\b/.test(snippet)) {
          texEntry = candidate;
          break;
        }
      } catch {}
    }
  }

  if (configEntry || texEntry) {
    const projectInfo = await readWorkspaceProjectInfo(
      workspacePath,
      directoryPath,
      Boolean(configEntry),
      texEntry?.name ?? null,
      registry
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
          discoveredProjects,
          registry
        );
      })
  );
}

async function readWorkspaceProjectInfo(
  workspacePath: string,
  workspaceRoot: string,
  hasConfig: boolean,
  mainFileHint: string | null,
  registry: WorkspaceRegistry
): Promise<WorkspaceProject> {
  const defaultProjectName =
    workspacePath.split("/").at(-1) || path.basename(WORKSPACE_ROOT) || "Workspace root";
  const directoryEntries = await readdir(workspaceRoot, { withFileTypes: true });
  const fileEntries = directoryEntries.filter((entry) => entry.isFile());
  const inferredBibliographySources = fileEntries
    .filter((entry) => path.extname(entry.name).toLowerCase() === ".bib")
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));
  const hasGitRepository = await detectGitRepository(workspaceRoot);
  const lastOpenedAt = registry.lastOpenedAtByPath[workspacePath] ?? null;

  if (!hasConfig) {
    return {
      bibliographySources: inferredBibliographySources,
      entryFileState: mainFileHint ? "ready" : "missing",
      hasConfig: false,
      hasGitRepository,
      lastOpenedAt,
      mainFile: mainFileHint ?? DEFAULT_MAIN_TEX,
      path: workspacePath,
      projectName: defaultProjectName,
    };
  }

  try {
    const rawConfig = await readFile(
      path.join(workspaceRoot, TEXFORGE_CONFIG_PATH),
      "utf8"
    );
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
    const configuredBibliographySources = readBibliographySources(
      parsedConfig.bibliography,
      inferredBibliographySources
    );
    const bibliographySources = await filterExistingWorkspacePaths(
      configuredBibliographySources,
      workspaceRoot
    );
    const entryFileState = await readEntryFileState(workspaceRoot, mainFile);

    return {
      bibliographySources:
        bibliographySources.length > 0 ? bibliographySources : inferredBibliographySources,
      entryFileState,
      hasConfig: true,
      hasGitRepository,
      lastOpenedAt,
      mainFile,
      path: workspacePath,
      projectName,
    };
  } catch {
    return {
      bibliographySources: inferredBibliographySources,
      entryFileState: "invalid",
      hasConfig: true,
      hasGitRepository,
      lastOpenedAt,
      mainFile: DEFAULT_MAIN_TEX,
      path: workspacePath,
      projectName: defaultProjectName,
    };
  }
}

function createWorkspaceProjectScaffold(options: {
  projectName: string;
  template: WorkspaceProjectTemplate;
}): WorkspaceProjectScaffold {
  const bibliographyEnabled = options.template !== "empty";
  const bibliographySources = bibliographyEnabled ? ["references.bib"] : [];
  const config = {
    ...DEFAULT_TEXFORGE_CONFIG,
    bibliography: {
      sources: bibliographySources,
    },
    projectName: options.projectName,
  };
  const files: Record<string, string> = {
    "main.tex": createTemplateMainFile(options.template, bibliographyEnabled),
    [TEXFORGE_CONFIG_PATH]: `${JSON.stringify(config, null, 2)}\n`,
  };

  if (bibliographyEnabled) {
    files["references.bib"] = `% Add bibliography entries here for ${options.projectName}.\n`;
  }

  return {
    files,
    projectName: options.projectName,
  };
}

async function extractTemplateArchiveIntoProject(
  archiveBuffer: Buffer,
  destinationPath: string,
  _archiveName = "template.zip"
) {
  void _archiveName;

  if (archiveBuffer.byteLength > MAX_ARCHIVE_UPLOAD_BYTES) {
    throw new RouteError("The uploaded ZIP template exceeds the 100 MB size limit.", {
      code: "ARCHIVE_TOO_LARGE",
      status: 413,
    });
  }

  const tempDirectory = await mkdtemp(path.join(os.tmpdir(), "texforge-template-"));
  const archivePath = path.join(tempDirectory, "template.zip");

  try {
    await writeFile(archivePath, archiveBuffer);
    await validateArchiveEntries(archivePath);
    await extractArchive(archivePath, destinationPath);
    await assertNoSymlinksInDirectory(destinationPath);
    await normalizeExtractedArchivePaths(destinationPath);
  } finally {
    await rm(tempDirectory, { force: true, recursive: true });
  }
}

async function assertNoSymlinksInDirectory(directoryPath: string) {
  const entries = await readdir(directoryPath, { withFileTypes: true });

  for (const entry of entries) {
    const entryPath = path.join(directoryPath, entry.name);
    const entryLstat = await lstat(entryPath);

    if (entryLstat.isSymbolicLink()) {
      throw new RouteError("The uploaded ZIP contains unsupported symbolic links.", {
        code: "INVALID_ARCHIVE",
        status: 400,
      });
    }

    if (entryLstat.isDirectory()) {
      await assertNoSymlinksInDirectory(entryPath);
    }
  }
}

async function validateArchiveEntries(archivePath: string) {
  const rawEntries = await listArchiveEntries(archivePath);

  if (rawEntries.length === 0) {
    throw new RouteError("The uploaded ZIP template is empty.", {
      code: "EMPTY_ARCHIVE",
      status: 400,
    });
  }

  if (rawEntries.length > MAX_ARCHIVE_ENTRIES) {
    throw new RouteError(
      `The uploaded ZIP contains too many entries (maximum ${MAX_ARCHIVE_ENTRIES}).`,
      {
        code: "ARCHIVE_TOO_MANY_ENTRIES",
        status: 400,
      }
    );
  }

  const hasInvalidEntry = rawEntries.some((entry) => {
    const normalizedEntry = entry.replaceAll("\\", "/").trim();

    if (!normalizedEntry || normalizedEntry.endsWith("/")) {
      return false;
    }

    if (normalizedEntry.startsWith("/") || /^[A-Za-z]:/.test(normalizedEntry)) {
      return true;
    }

    return normalizedEntry
      .split("/")
      .filter(Boolean)
      .some((segment) => segment === "." || segment === "..");
  });

  if (hasInvalidEntry) {
    throw new RouteError("The uploaded ZIP contains an unsafe file path.", {
      code: "INVALID_ARCHIVE",
      status: 400,
    });
  }
}

async function listArchiveEntries(archivePath: string) {
  if (process.platform === "win32") {
    const { stdout } = await execFile(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        [
          "Add-Type -AssemblyName System.IO.Compression.FileSystem",
          `$zip = [System.IO.Compression.ZipFile]::OpenRead('${escapePowerShellString(
            archivePath
          )}')`,
          "$zip.Entries | ForEach-Object { $_.FullName }",
          "$zip.Dispose()",
        ].join("; "),
      ],
      { windowsHide: true }
    );

    return stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  const { stdout } = await execFile("unzip", ["-Z1", archivePath]);
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

async function extractArchive(archivePath: string, destinationPath: string) {
  if (process.platform === "win32") {
    await execFile(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        `Expand-Archive -LiteralPath '${escapePowerShellString(
          archivePath
        )}' -DestinationPath '${escapePowerShellString(destinationPath)}' -Force`,
      ],
      { windowsHide: true }
    );
    return;
  }

  try {
    await execFile("unzip", ["-q", archivePath, "-d", destinationPath]);
  } catch (error) {
    const execError = error as { code?: number; stderr?: string };

    if (
      execError.code === 1 &&
      execError.stderr?.includes("appears to use backslashes as path separators")
    ) {
      return;
    }

    throw error;
  }
}

async function normalizeExtractedArchivePaths(directoryPath: string) {
  const entries = await readdir(directoryPath, { withFileTypes: true });

  await Promise.all(
    entries.map(async (entry) => {
      const entryPath = path.join(directoryPath, entry.name);

      if (entry.isDirectory()) {
        await normalizeExtractedArchivePaths(entryPath);
      }

      if (!entry.name.includes("\\")) {
        return;
      }

      const normalizedSegments = entry.name
        .split("\\")
        .map((segment) => segment.trim())
        .filter(Boolean);

      if (normalizedSegments.length === 0) {
        await rm(entryPath, { force: true, recursive: true });
        return;
      }

      const normalizedPath = path.join(directoryPath, ...normalizedSegments);
      await mkdir(path.dirname(normalizedPath), { recursive: true });
      await rename(entryPath, normalizedPath);
    })
  );
}

async function collapseSingleRootDirectory(projectPath: string) {
  while (true) {
    const entries = await readdir(projectPath, { withFileTypes: true });
    const visibleEntries = entries.filter((entry) => entry.name !== "__MACOSX");
    const rootFiles = visibleEntries.filter((entry) => entry.isFile());
    const rootDirectories = visibleEntries.filter((entry) => entry.isDirectory());

    if (rootFiles.length > 0 || rootDirectories.length !== 1) {
      return;
    }

    const nestedDirectory = rootDirectories[0];
    const nestedDirectoryPath = path.join(projectPath, nestedDirectory.name);
    const nestedEntries = await readdir(nestedDirectoryPath, { withFileTypes: true });

    await Promise.all(
      nestedEntries.map(async (entry) => {
        await rename(
          path.join(nestedDirectoryPath, entry.name),
          path.join(projectPath, entry.name)
        );
      })
    );
    await rm(nestedDirectoryPath, { force: true, recursive: true });
  }
}

function escapePowerShellString(value: string) {
  return value.replaceAll("'", "''");
}

async function readWorkspaceRegistry(): Promise<WorkspaceRegistry> {
  const registryPath = path.join(
    WORKSPACE_ROOT,
    INTERNAL_WORKSPACE_DIRECTORY,
    WORKSPACE_REGISTRY_FILE
  );

  try {
    const rawRegistry = await readFile(registryPath, "utf8");
    const parsedRegistry = JSON.parse(rawRegistry) as {
      lastOpenedAtByPath?: unknown;
      schemaVersion?: unknown;
    };

    return {
      lastOpenedAtByPath:
        parsedRegistry.lastOpenedAtByPath &&
        typeof parsedRegistry.lastOpenedAtByPath === "object"
          ? Object.fromEntries(
              Object.entries(parsedRegistry.lastOpenedAtByPath).filter(
                ([entryPath, value]) =>
                  typeof entryPath === "string" && typeof value === "string"
              )
            )
          : {},
      schemaVersion: 1,
    };
  } catch {
    return {
      lastOpenedAtByPath: {},
      schemaVersion: 1,
    };
  }
}

async function writeWorkspaceRegistry(registry: WorkspaceRegistry) {
  const registryDirectory = path.join(WORKSPACE_ROOT, INTERNAL_WORKSPACE_DIRECTORY);
  await mkdir(registryDirectory, { recursive: true });
  await writeFile(
    path.join(registryDirectory, WORKSPACE_REGISTRY_FILE),
    `${JSON.stringify(registry, null, 2)}\n`,
    "utf8"
  );
}

function readBibliographySources(
  rawBibliography: unknown,
  fallbackSources: string[]
) {
  if (typeof rawBibliography !== "object" || rawBibliography === null) {
    return fallbackSources;
  }

  const bibliography = rawBibliography as PartialBibliographyConfig;

  if (!Array.isArray(bibliography.sources)) {
    return fallbackSources;
  }

  const normalizedSources = bibliography.sources
    .filter((source): source is string => typeof source === "string")
    .map((source) => source.trim())
    .filter(Boolean)
    .map((source) => normalizeWorkspacePath(source));
  const normalizedExportPaths = Array.isArray(
    bibliography.zotero?.betterBibtexExportPaths
  )
    ? bibliography.zotero.betterBibtexExportPaths
        .filter((source): source is string => typeof source === "string")
        .map((source) => source.trim())
        .filter(Boolean)
        .map((source) => normalizeWorkspacePath(source))
    : [];
  const mergedSources = [...new Set([...normalizedSources, ...normalizedExportPaths])];

  return mergedSources.length > 0 ? mergedSources : fallbackSources;
}

async function filterExistingWorkspacePaths(
  candidatePaths: string[],
  workspaceRoot: string
) {
  const nextPaths = (
    await Promise.all(
      candidatePaths.map(async (candidatePath) => {
        try {
          const { resolvedPath } = resolveWorkspacePath(candidatePath, {
            workspaceRoot,
          });
          const candidateStats = await stat(resolvedPath);
          return candidateStats.isFile() ? candidatePath : null;
        } catch {
          return null;
        }
      })
    )
  ).filter((candidatePath): candidatePath is string => candidatePath !== null);

  return [...new Set(nextPaths)];
}

async function readEntryFileState(
  workspaceRoot: string,
  mainFile: string | null
): Promise<WorkspaceEntryFileState> {
  if (!mainFile) {
    return "missing";
  }

  try {
    const { resolvedPath } = resolveWorkspacePath(mainFile, { workspaceRoot });
    const mainFileStats = await stat(resolvedPath);
    return mainFileStats.isFile() ? "ready" : "invalid";
  } catch {
    return "missing";
  }
}

async function detectGitRepository(directoryPath: string) {
  let currentPath = directoryPath;

  while (true) {
    try {
      const gitDirectoryStats = await stat(path.join(currentPath, ".git"));

      if (gitDirectoryStats.isDirectory() || gitDirectoryStats.isFile()) {
        return true;
      }
    } catch {}

    if (currentPath === WORKSPACE_ROOT) {
      return false;
    }

    const nextPath = path.dirname(currentPath);

    if (
      nextPath === currentPath ||
      path.relative(WORKSPACE_ROOT, nextPath).startsWith("..")
    ) {
      return false;
    }

    currentPath = nextPath;
  }
}

function assertMutableProjectPath(projectPath: string, action: string) {
  if (!projectPath) {
    throw new RouteError(`The workspace root cannot be ${action}.`, {
      code: "INVALID_PATH",
      status: 400,
    });
  }

  const topLevelSegment = projectPath.split("/")[0] ?? "";

  if (
    topLevelSegment === INTERNAL_WORKSPACE_DIRECTORY ||
    topLevelSegment === WORKSPACE_ARCHIVE_DIRECTORY
  ) {
    throw new RouteError(`Internal TeXForge directories cannot be ${action}.`, {
      code: "PROTECTED_PATH",
      status: 403,
    });
  }
}

function createTemplateMainFile(
  template: WorkspaceProjectTemplate,
  bibliographyEnabled: boolean
) {
  const bibliographyLines = bibliographyEnabled
    ? ["", "\\printbibliography"]
    : [];

  if (template === "beamer") {
    return [
      "\\documentclass{beamer}",
      "\\usetheme{Madrid}",
      bibliographyEnabled ? "\\usepackage[backend=biber]{biblatex}" : "",
      bibliographyEnabled ? "\\addbibresource{references.bib}" : "",
      "",
      "\\title{TeXForge Presentation}",
      "\\author{Author Name}",
      "\\date{\\today}",
      "",
      "\\begin{document}",
      "",
      "\\begin{frame}",
      "  \\titlepage",
      "\\end{frame}",
      "",
      "\\begin{frame}{Introduction}",
      "  Welcome to your new TeXForge project.",
      "\\end{frame}",
      ...bibliographyLines.map((line) =>
        line.length > 0 ? `\\begin{frame}{References}\n  ${line}\n\\end{frame}` : line
      ),
      "",
      "\\end{document}",
      "",
    ]
      .filter((line, index, collection) => {
        if (line !== "") {
          return true;
        }

        return collection[index - 1] !== "";
      })
      .join("\n");
  }

  const documentClass = template === "report" ? "report" : "article";

  return [
    `\\documentclass{${documentClass}}`,
    bibliographyEnabled ? "\\usepackage[backend=biber]{biblatex}" : "",
    bibliographyEnabled ? "\\addbibresource{references.bib}" : "",
    "",
    "\\title{TeXForge Project}",
    "\\author{Author Name}",
    "\\date{\\today}",
    "",
    "\\begin{document}",
    "\\maketitle",
    "",
    "Welcome to your new TeXForge project.",
    ...bibliographyLines,
    "",
    "\\end{document}",
    "",
  ]
    .filter((line, index, collection) => {
      if (line !== "") {
        return true;
      }

      return collection[index - 1] !== "";
    })
    .join("\n");
}

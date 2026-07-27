import type { WorkspaceProject, WorkspaceFile } from "@/lib/workspace/types";

import type { FileSession } from "@/features/workspace/workspace-core";

export function createLoadedSession(
  content: string,
  lastSavedAt: string | null = null
): FileSession {
  return {
    content,
    isLoaded: true,
    lastSavedAt,
    savedContent: content,
  };
}

export function formatTimestamp(value: string | null) {
  if (!value) {
    return "Not yet";
  }

  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value));
}

export function normalizeClientPath(inputPath: string) {
  return inputPath.trim().replaceAll("\\", "/").replace(/^\/+/, "");
}

const PREVIEWABLE_FILE_EXTENSIONS = new Set([
  ".gif",
  ".jpeg",
  ".jpg",
  ".pdf",
  ".png",
  ".svg",
  ".webp",
]);

export function isPreviewableWorkspacePath(filePath: string) {
  const normalizedPath = normalizeClientPath(filePath).toLowerCase();
  const extension =
    normalizedPath.lastIndexOf(".") >= 0
      ? normalizedPath.slice(normalizedPath.lastIndexOf("."))
      : "";

  return PREVIEWABLE_FILE_EXTENSIONS.has(extension);
}

export function getWorkspacePreviewKind(filePath: string) {
  const normalizedPath = normalizeClientPath(filePath).toLowerCase();

  if (normalizedPath.endsWith(".pdf")) {
    return "pdf" as const;
  }

  if (isPreviewableWorkspacePath(normalizedPath)) {
    return "image" as const;
  }

  return "text" as const;
}

export function pickCompileTarget(
  compileTargets: string[],
  preferredTarget: string | null | undefined,
  fallbackTarget: string
) {
  if (preferredTarget && compileTargets.includes(preferredTarget)) {
    return preferredTarget;
  }

  if (compileTargets.includes(fallbackTarget)) {
    return fallbackTarget;
  }

  return compileTargets[0] ?? fallbackTarget;
}

export function isEditableFile(file: WorkspaceFile, editableExtensions: Set<string>) {
  return editableExtensions.has(file.extension.toLowerCase());
}

export function isGeneratedFile(file: WorkspaceFile, generatedExtensions: Set<string>) {
  return generatedExtensions.has(file.extension.toLowerCase());
}

export function remapNestedPath(currentPath: string, fromPath: string, toPath: string) {
  if (currentPath === fromPath) {
    return toPath;
  }

  if (!currentPath.startsWith(`${fromPath}/`)) {
    return currentPath;
  }

  return `${toPath}${currentPath.slice(fromPath.length)}`;
}

export function pickNextOpenFile(openFiles: string[], removedPath: string) {
  const remainingFiles = openFiles.filter(
    (currentPath) =>
      currentPath !== removedPath && !currentPath.startsWith(`${removedPath}/`)
  );

  return remainingFiles[0] ?? "";
}

export function formatUnknownClientError(error: unknown) {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  if (typeof error === "string" && error.trim().length > 0) {
    return error;
  }

  if (typeof error === "object" && error !== null) {
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }

  return "An unknown error occurred.";
}

export async function readJsonOrThrow<T extends Record<string, unknown>>(
  response: Response
): Promise<T> {
  const data = (await response.json().catch(() => null)) as
    | (T & { error?: unknown })
    | null;

  if (!response.ok) {
    const message =
      typeof data?.error === "string"
        ? data.error
        : data?.error !== undefined
          ? formatUnknownClientError(data.error)
          : `Request failed with status ${response.status}.`;
    throw new Error(message);
  }

  return (data ?? {}) as T;
}

export function buildRecentWorkspaces(
  workspacePath: string,
  workspaces: WorkspaceProject[],
  recentWorkspacesState: WorkspaceProject[]
) {
  const workspaceMap = new Map(workspaces.map((workspace) => [workspace.path, workspace]));

  return recentWorkspacesState
    .map((workspace) => workspaceMap.get(workspace.path) ?? workspace)
    .filter((workspace, index, collection) => {
      return (
        workspace.path !== workspacePath &&
        collection.findIndex((entry) => entry.path === workspace.path) === index
      );
    })
    .slice(0, 6);
}

export function buildDirtyOpenFiles(
  openFiles: string[],
  fileSessions: Record<string, FileSession>
) {
  return openFiles.filter((filePath) => {
    const session = fileSessions[filePath];
    return session?.isLoaded && session.content !== session.savedContent;
  });
}

export function isAutoCompilePendingState(input: {
  autoCompileEnabled: boolean;
  compileState: "idle" | "running" | "success" | "error";
  dirtyOpenFiles: string[];
  isSaving: boolean;
}) {
  return (
    input.autoCompileEnabled &&
    input.compileState !== "running" &&
    !input.isSaving &&
    input.dirtyOpenFiles.length > 0
  );
}

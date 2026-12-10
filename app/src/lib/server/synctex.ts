import { execFile } from "child_process";
import path from "path";
import { promisify } from "util";

import { RouteError } from "@/lib/server/api";
import { assertWorkspaceEntry, normalizeWorkspacePath } from "@/lib/server/workspace";

const execFileAsync = promisify(execFile);

type SyncTeXForwardResult = {
  h: number | null;
  height: number | null;
  page: number;
  width: number | null;
  x: number;
  y: number;
};

type SyncTeXBackwardResult = {
  column: number;
  line: number;
  path: string;
};

type ParsedRecord = Record<string, string>;

export async function resolveSourceToPreviewSync(options: {
  column: number;
  inputPath: string;
  line: number;
  pdfPath: string;
  workspaceRoot: string;
}) {
  const inputPath = normalizeWorkspacePath(options.inputPath);
  const pdfPath = normalizeWorkspacePath(options.pdfPath);

  await assertWorkspaceEntry(inputPath, "file", {
    workspaceRoot: options.workspaceRoot,
  });
  await assertWorkspaceEntry(pdfPath, "file", {
    workspaceRoot: options.workspaceRoot,
  });

  const output = await runSyncTeXCommand(
    [
      "view",
      "-i",
      `${Math.max(1, options.line)}:${Math.max(1, options.column)}:${inputPath}`,
      "-o",
      pdfPath,
    ],
    options.workspaceRoot
  );
  const record = parseFirstSyncTeXRecord(output);

  return {
    h: readOptionalNumber(record.h),
    height: readOptionalNumber(record.H),
    page: readRequiredPositiveNumber(record.Page, "SyncTeX page"),
    width: readOptionalNumber(record.W),
    x: readRequiredNumber(record.x, "SyncTeX x"),
    y: readRequiredNumber(record.y, "SyncTeX y"),
  } satisfies SyncTeXForwardResult;
}

export async function resolvePreviewToSourceSync(options: {
  page: number;
  pdfPath: string;
  workspaceRoot: string;
  x: number;
  y: number;
}) {
  const pdfPath = normalizeWorkspacePath(options.pdfPath);

  await assertWorkspaceEntry(pdfPath, "file", {
    workspaceRoot: options.workspaceRoot,
  });

  const output = await runSyncTeXCommand(
    [
      "edit",
      "-o",
      `${Math.max(1, Math.floor(options.page))}:${options.x}:${options.y}:${pdfPath}`,
    ],
    options.workspaceRoot
  );
  const record = parseFirstSyncTeXRecord(output);
  const inputPath = record.Input ?? record.input;

  if (!inputPath) {
    throw new RouteError("SyncTeX did not return a source file.", {
      code: "SYNCTEX_NO_INPUT",
      status: 404,
    });
  }

  return {
    column: Math.max(1, readOptionalNumber(record.Column) ?? 1),
    line: Math.max(1, readRequiredPositiveNumber(record.Line, "SyncTeX line")),
    path: normalizeSyncTeXInputPath(inputPath, options.workspaceRoot),
  } satisfies SyncTeXBackwardResult;
}

export function ensureSyncTeXArgs(latexmkArgs: string[]) {
  if (latexmkArgs.some((argument) => argument === "-synctex=1")) {
    return [...latexmkArgs];
  }

  return [...latexmkArgs, "-synctex=1"];
}

export function parseFirstSyncTeXRecord(rawOutput: string) {
  const records = parseSyncTeXRecords(rawOutput);

  if (records.length === 0) {
    throw new RouteError("No SyncTeX match was found for that location.", {
      code: "SYNCTEX_NOT_FOUND",
      status: 404,
    });
  }

  return records[0];
}

export function parseSyncTeXRecords(rawOutput: string) {
  const lines = rawOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const records: ParsedRecord[] = [];
  let currentRecord: ParsedRecord | null = null;

  lines.forEach((line) => {
    if (line === "SyncTeX result begin") {
      currentRecord = {};
      return;
    }

    if (line === "SyncTeX result end") {
      if (currentRecord && Object.keys(currentRecord).length > 0) {
        records.push(currentRecord);
      }

      currentRecord = null;
      return;
    }

    if (!currentRecord) {
      return;
    }

    const separatorIndex = line.indexOf(":");

    if (separatorIndex === -1) {
      return;
    }

    const key = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trim();

    if (!key) {
      return;
    }

    currentRecord[key] = value;
  });

  return records;
}

async function runSyncTeXCommand(args: string[], workspaceRoot: string) {
  try {
    const { stdout } = await execFileAsync("synctex", args, {
      cwd: workspaceRoot,
      windowsHide: true,
    });

    return stdout;
  } catch (error) {
    throw mapSyncTeXError(error);
  }
}

function mapSyncTeXError(error: unknown): RouteError {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  ) {
    return new RouteError("synctex is not available in the runtime environment.", {
      code: "SYNCTEX_NOT_AVAILABLE",
      status: 500,
    });
  }

  return new RouteError("SyncTeX synchronization failed.", {
    code: "SYNCTEX_FAILED",
    status: 500,
  });
}

function readOptionalNumber(value: string | undefined) {
  if (!value) {
    return null;
  }

  const parsedValue = Number(value);
  return Number.isFinite(parsedValue) ? parsedValue : null;
}

function readRequiredNumber(value: string | undefined, label: string) {
  const parsedValue = readOptionalNumber(value);

  if (parsedValue === null) {
    throw new RouteError(`${label} is missing from the SyncTeX response.`, {
      code: "SYNCTEX_INVALID_RESPONSE",
      status: 500,
    });
  }

  return parsedValue;
}

function readRequiredPositiveNumber(value: string | undefined, label: string) {
  return Math.max(1, Math.floor(readRequiredNumber(value, label)));
}

const WINDOWS_ABSOLUTE_PATH = /^[a-zA-Z]:\//;

export function normalizeSyncTeXInputPath(inputPath: string, workspaceRoot: string) {
  const normalizedInputPath = path.posix.normalize(inputPath.replaceAll("\\", "/"));
  const normalizedWorkspaceRoot = path.posix
    .normalize(workspaceRoot.replaceAll("\\", "/"))
    .replace(/\/+$/, "");

  const isWindowsAbsolute = WINDOWS_ABSOLUTE_PATH.test(normalizedInputPath);
  const isPosixAbsolute = normalizedInputPath.startsWith("/");

  if (isWindowsAbsolute || isPosixAbsolute) {
    const compareInput = isWindowsAbsolute
      ? normalizedInputPath.toLowerCase()
      : normalizedInputPath;
    const compareRoot = isWindowsAbsolute
      ? normalizedWorkspaceRoot.toLowerCase()
      : normalizedWorkspaceRoot;

    if (compareInput === compareRoot) {
      return "";
    }

    if (compareInput.startsWith(`${compareRoot}/`)) {
      const relativePath = normalizedInputPath
        .slice(normalizedWorkspaceRoot.length + 1)
        .replace(/^\/+/, "");

      return normalizeWorkspacePath(relativePath);
    }
  }

  return normalizeWorkspacePath(normalizedInputPath);
}

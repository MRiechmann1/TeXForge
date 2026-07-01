import { readFile } from "fs/promises";
import path from "path";

import { RouteError } from "@/lib/server/api";
import {
  DEFAULT_TEXFORGE_CONFIG,
  TEXFORGE_CONFIG_PATH,
  TEXFORGE_SCHEMA_VERSION,
  type ProjectConfigResponse,
  type TexforgeConfig,
} from "@/lib/project/config";
import { normalizeWorkspacePath, WORKSPACE_ROOT } from "@/lib/server/workspace";

type PartialConfig = {
  bibliography?: {
    sources?: unknown;
  };
  build?: {
    latexmkArgs?: unknown;
    pdfFile?: unknown;
    timeoutMs?: unknown;
  };
  mainFile?: unknown;
  projectName?: unknown;
  schemaVersion?: unknown;
};

export async function loadProjectConfig(
  workspaceRoot = WORKSPACE_ROOT
): Promise<ProjectConfigResponse> {
  const configFilePath = path.join(workspaceRoot, TEXFORGE_CONFIG_PATH);

  try {
    const rawConfig = await readFile(configFilePath, "utf8");
    const parsedConfig = parseProjectConfig(rawConfig);

    return {
      config: parsedConfig,
      configPath: TEXFORGE_CONFIG_PATH,
      exists: true,
      ok: true,
    };
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      return {
        config: DEFAULT_TEXFORGE_CONFIG,
        configPath: TEXFORGE_CONFIG_PATH,
        exists: false,
        ok: true,
      };
    }

    if (error instanceof RouteError) {
      throw error;
    }

    throw new RouteError("Unable to read texforge.json.", {
      code: "CONFIG_READ_ERROR",
      status: 500,
    });
  }
}

function parseProjectConfig(rawConfig: string): TexforgeConfig {
  let parsed: unknown;

  try {
    parsed = JSON.parse(rawConfig) as unknown;
  } catch {
    throw new RouteError("texforge.json must contain valid JSON.", {
      code: "INVALID_CONFIG_JSON",
      status: 400,
    });
  }

  if (!isRecord(parsed)) {
    throw new RouteError("texforge.json must contain a JSON object.", {
      code: "INVALID_CONFIG_SHAPE",
      status: 400,
    });
  }

  const partialConfig = parsed as PartialConfig;
  const schemaVersion = readOptionalNumber(
    partialConfig.schemaVersion,
    "schemaVersion"
  );

  if (
    schemaVersion !== undefined &&
    schemaVersion !== TEXFORGE_SCHEMA_VERSION
  ) {
    throw new RouteError(
      `Unsupported texforge.json schemaVersion ${schemaVersion}. Expected ${TEXFORGE_SCHEMA_VERSION}.`,
      {
        code: "UNSUPPORTED_CONFIG_VERSION",
        status: 400,
      }
    );
  }

  const projectName =
    readOptionalString(partialConfig.projectName, "projectName") ??
    DEFAULT_TEXFORGE_CONFIG.projectName;
  const mainFile = normalizeConfigPath(
    readOptionalString(partialConfig.mainFile, "mainFile") ??
      DEFAULT_TEXFORGE_CONFIG.mainFile,
    "mainFile"
  );

  const bibliographyObject = ensureOptionalRecord(
    partialConfig.bibliography,
    "bibliography"
  );
  const buildObject = ensureOptionalRecord(partialConfig.build, "build");

  const bibliographySources = readOptionalStringArray(
    bibliographyObject?.sources,
    "bibliography.sources"
  )?.map((entryPath) => normalizeConfigPath(entryPath, "bibliography.sources")) ??
    DEFAULT_TEXFORGE_CONFIG.bibliography.sources;

  const latexmkArgs =
    readOptionalStringArray(buildObject?.latexmkArgs, "build.latexmkArgs") ??
    DEFAULT_TEXFORGE_CONFIG.build.latexmkArgs;
  const timeoutMs =
    readOptionalNumber(buildObject?.timeoutMs, "build.timeoutMs") ??
    DEFAULT_TEXFORGE_CONFIG.build.timeoutMs;
  const pdfFile = normalizeConfigPath(
    readOptionalString(buildObject?.pdfFile, "build.pdfFile") ??
      derivePdfPath(mainFile),
    "build.pdfFile"
  );

  if (!mainFile.endsWith(".tex")) {
    throw new RouteError("mainFile must point to a .tex file.", {
      code: "INVALID_MAIN_FILE",
      status: 400,
    });
  }

  if (!pdfFile.endsWith(".pdf")) {
    throw new RouteError("build.pdfFile must point to a .pdf file.", {
      code: "INVALID_PDF_FILE",
      status: 400,
    });
  }

  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000) {
    throw new RouteError("build.timeoutMs must be an integer between 1000 and 120000.", {
      code: "INVALID_BUILD_TIMEOUT",
      status: 400,
    });
  }

  if (latexmkArgs.length === 0) {
    throw new RouteError("build.latexmkArgs must contain at least one argument.", {
      code: "INVALID_LATEXMK_ARGS",
      status: 400,
    });
  }

  return {
    bibliography: {
      sources: bibliographySources,
    },
    build: {
      latexmkArgs,
      pdfFile,
      timeoutMs,
    },
    mainFile,
    projectName,
    schemaVersion: TEXFORGE_SCHEMA_VERSION,
  };
}

function derivePdfPath(mainFile: string) {
  return mainFile.replace(/\.tex$/i, ".pdf");
}

function normalizeConfigPath(inputPath: string, fieldName: string) {
  try {
    return normalizeWorkspacePath(inputPath);
  } catch {
    throw new RouteError(`${fieldName} must be a valid workspace-relative path.`, {
      code: "INVALID_CONFIG_PATH",
      status: 400,
    });
  }
}

function ensureOptionalRecord(value: unknown, fieldName: string) {
  if (value === undefined) {
    return undefined;
  }

  if (!isRecord(value)) {
    throw new RouteError(`${fieldName} must be a JSON object.`, {
      code: "INVALID_CONFIG_SHAPE",
      status: 400,
    });
  }

  return value;
}

function readOptionalString(value: unknown, fieldName: string) {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string" || value.trim().length === 0) {
    throw new RouteError(`${fieldName} must be a non-empty string.`, {
      code: "INVALID_CONFIG_FIELD",
      status: 400,
    });
  }

  return value.trim();
}

function readOptionalNumber(value: unknown, fieldName: string) {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new RouteError(`${fieldName} must be a finite number.`, {
      code: "INVALID_CONFIG_FIELD",
      status: 400,
    });
  }

  return value;
}

function readOptionalStringArray(value: unknown, fieldName: string) {
  if (value === undefined) {
    return undefined;
  }

  if (!Array.isArray(value)) {
    throw new RouteError(`${fieldName} must be an array of strings.`, {
      code: "INVALID_CONFIG_FIELD",
      status: 400,
    });
  }

  return value.map((entry, index) => {
    if (typeof entry !== "string" || entry.trim().length === 0) {
      throw new RouteError(
        `${fieldName}[${index}] must be a non-empty string.`,
        {
          code: "INVALID_CONFIG_FIELD",
          status: 400,
        }
      );
    }

    return entry.trim();
  });
}

function isNodeError(error: unknown): error is Error & { code?: string } {
  return typeof error === "object" && error !== null && "code" in error;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

import { readFile, stat, writeFile } from "fs/promises";
import path from "path";

import { RouteError } from "@/lib/server/api";
import {
  DEFAULT_TEXFORGE_CONFIG,
  TEXFORGE_CONFIG_PATH,
  TEXFORGE_SCHEMA_VERSION,
  type LatexExportHandlingMode,
  type ProjectConfigResponse,
  type TexforgeExportConfig,
  type TexforgeConfig,
  type TexforgeZoteroConfig,
  type ZoteroLibraryType,
} from "@/lib/project/config";
import { normalizeWorkspacePath, WORKSPACE_ROOT } from "@/lib/server/workspace";

type PartialConfig = {
  bibliography?: {
    sources?: unknown;
    zotero?: unknown;
  };
  build?: {
    latexmkArgs?: unknown;
    pdfFile?: unknown;
    timeoutMs?: unknown;
  };
  export?: unknown;
  mainFile?: unknown;
  projectName?: unknown;
  schemaVersion?: unknown;
};

type LoadProjectConfigOptions = {
  reconcileBibliographySources?: boolean;
  workspaceRoot?: string;
};

export async function loadProjectConfig(
  options: LoadProjectConfigOptions | string = WORKSPACE_ROOT
): Promise<ProjectConfigResponse> {
  const normalizedOptions =
    typeof options === "string"
      ? { workspaceRoot: options }
      : options;
  const workspaceRoot = normalizedOptions.workspaceRoot ?? WORKSPACE_ROOT;
  const reconcileBibliographySources =
    normalizedOptions.reconcileBibliographySources ?? true;
  const configFilePath = path.join(workspaceRoot, TEXFORGE_CONFIG_PATH);

  try {
    const rawConfig = await readFile(configFilePath, "utf8");
    const baseConfig = parseProjectConfig(rawConfig);
    const parsedConfig = reconcileBibliographySources
      ? await reconcileProjectConfigBibliographySources(baseConfig, workspaceRoot)
      : baseConfig;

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

async function reconcileProjectConfigBibliographySources(
  config: TexforgeConfig,
  workspaceRoot: string
) {
  const nextSources = (
    await Promise.all(
      config.bibliography.sources.map(async (entryPath) => {
        try {
          const resolvedPath = path.join(workspaceRoot, entryPath);
          const entryStats = await stat(resolvedPath);
          return entryStats.isFile() ? entryPath : null;
        } catch {
          return null;
        }
      })
    )
  ).filter((entryPath): entryPath is string => entryPath !== null);

  if (nextSources.length === config.bibliography.sources.length) {
    return config;
  }

  return saveProjectConfig(
    {
      ...config,
      bibliography: {
        ...config.bibliography,
        sources: nextSources,
      },
    },
    workspaceRoot
  );
}

export async function saveProjectConfig(
  config: TexforgeConfig,
  workspaceRoot = WORKSPACE_ROOT
) {
  const configFilePath = path.join(workspaceRoot, TEXFORGE_CONFIG_PATH);
  const normalizedConfig = parseProjectConfig(JSON.stringify(config));

  await writeFile(
    configFilePath,
    `${JSON.stringify(normalizedConfig, null, 2)}\n`,
    "utf8"
  );

  return normalizedConfig;
}

export async function updateProjectZoteroSettings(
  settings: TexforgeZoteroConfig,
  workspaceRoot = WORKSPACE_ROOT
) {
  const project = await loadProjectConfig(workspaceRoot);
  const nextConfig: TexforgeConfig = {
    ...project.config,
    bibliography: {
      ...project.config.bibliography,
      zotero: settings,
    },
  };

  return saveProjectConfig(nextConfig, workspaceRoot);
}

export async function updateProjectCoreSettings(
  settings: {
    export?: Partial<TexforgeExportConfig>;
    mainFile?: string;
    pdfFile?: string;
    projectName?: string;
  },
  workspaceRoot = WORKSPACE_ROOT
) {
  const project = await loadProjectConfig(workspaceRoot);
  const nextMainFile = settings.mainFile?.trim() || project.config.mainFile;
  const nextProjectName = settings.projectName?.trim() || project.config.projectName;
  const previousDerivedPdfPath = derivePdfPath(project.config.mainFile);
  const shouldUpdateDerivedPdfPath =
    project.config.build.pdfFile === previousDerivedPdfPath;
  const nextPdfFile = settings.pdfFile
    ? normalizeConfigPath(settings.pdfFile, "build.pdfFile")
    : shouldUpdateDerivedPdfPath
      ? derivePdfPath(nextMainFile)
      : project.config.build.pdfFile;

  if (!nextPdfFile.endsWith(".pdf")) {
    throw new RouteError("build.pdfFile must point to a .pdf file.", {
      code: "INVALID_PDF_FILE",
      status: 400,
    });
  }

  const nextConfig: TexforgeConfig = {
    ...project.config,
    build: {
      ...project.config.build,
      pdfFile: nextPdfFile,
    },
    export: settings.export
      ? {
          ...project.config.export,
          ...settings.export,
        }
      : project.config.export,
    mainFile: nextMainFile,
    projectName: nextProjectName,
  };

  return saveProjectConfig(nextConfig, workspaceRoot);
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
  const exportObject = ensureOptionalRecord(partialConfig.export, "export");

  const bibliographySources = readOptionalStringArray(
    bibliographyObject?.sources,
    "bibliography.sources"
  )?.map((entryPath) => normalizeConfigPath(entryPath, "bibliography.sources")) ??
    DEFAULT_TEXFORGE_CONFIG.bibliography.sources;
  const zoteroObject = ensureOptionalRecord(
    bibliographyObject?.zotero,
    "bibliography.zotero"
  );
  const betterBibtexExportPaths = readOptionalStringArray(
    zoteroObject?.betterBibtexExportPaths,
    "bibliography.zotero.betterBibtexExportPaths"
  )?.map((entryPath) =>
    normalizeConfigPath(entryPath, "bibliography.zotero.betterBibtexExportPaths")
  ) ?? DEFAULT_TEXFORGE_CONFIG.bibliography.zotero.betterBibtexExportPaths;
  const libraryLabel =
    readOptionalNullableString(
      zoteroObject?.libraryLabel,
      "bibliography.zotero.libraryLabel"
    ) ?? DEFAULT_TEXFORGE_CONFIG.bibliography.zotero.libraryLabel;
  const libraryId =
    readOptionalNullableString(
      zoteroObject?.libraryId,
      "bibliography.zotero.libraryId"
    ) ?? DEFAULT_TEXFORGE_CONFIG.bibliography.zotero.libraryId;
  const apiKey =
    readOptionalNullableString(
      zoteroObject?.apiKey,
      "bibliography.zotero.apiKey"
    ) ?? DEFAULT_TEXFORGE_CONFIG.bibliography.zotero.apiKey;
  const libraryType =
    readOptionalLiteral<ZoteroLibraryType>(
      zoteroObject?.libraryType,
      "bibliography.zotero.libraryType",
      ["group", "user"]
    ) ?? DEFAULT_TEXFORGE_CONFIG.bibliography.zotero.libraryType;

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
  const exportConfig = readExportConfig(exportObject);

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
      zotero: {
        apiKey,
        betterBibtexExportPaths,
        libraryId,
        libraryLabel,
        libraryType,
      },
    },
    build: {
      latexmkArgs,
      pdfFile,
      timeoutMs,
    },
    export: exportConfig,
    mainFile,
    projectName,
    schemaVersion: TEXFORGE_SCHEMA_VERSION,
  };
}

function readExportConfig(
  exportObject: Record<string, unknown> | undefined
): TexforgeExportConfig {
  return {
    codeBlocks:
      readOptionalLiteral<LatexExportHandlingMode>(
        exportObject?.codeBlocks,
        "export.codeBlocks",
        ["placeholder", "preserve", "remove", "simplify"]
      ) ?? DEFAULT_TEXFORGE_CONFIG.export.codeBlocks,
    comments:
      readOptionalLiteral<LatexExportHandlingMode>(
        exportObject?.comments,
        "export.comments",
        ["placeholder", "preserve", "remove", "simplify"]
      ) ?? DEFAULT_TEXFORGE_CONFIG.export.comments,
    equations:
      readOptionalLiteral<LatexExportHandlingMode>(
        exportObject?.equations,
        "export.equations",
        ["placeholder", "preserve", "remove", "simplify"]
      ) ?? DEFAULT_TEXFORGE_CONFIG.export.equations,
    figures:
      readOptionalLiteral<LatexExportHandlingMode>(
        exportObject?.figures,
        "export.figures",
        ["placeholder", "preserve", "remove", "simplify"]
      ) ?? DEFAULT_TEXFORGE_CONFIG.export.figures,
    includeReviewComments:
      typeof exportObject?.includeReviewComments === "boolean"
        ? exportObject.includeReviewComments
        : DEFAULT_TEXFORGE_CONFIG.export.includeReviewComments,
    tables:
      readOptionalLiteral<LatexExportHandlingMode>(
        exportObject?.tables,
        "export.tables",
        ["placeholder", "preserve", "remove", "simplify"]
      ) ?? DEFAULT_TEXFORGE_CONFIG.export.tables,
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

function readOptionalNullableString(value: unknown, fieldName: string) {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  if (typeof value !== "string") {
    throw new RouteError(`${fieldName} must be a string or null.`, {
      code: "INVALID_CONFIG_FIELD",
      status: 400,
    });
  }

  const trimmedValue = value.trim();
  return trimmedValue.length > 0 ? trimmedValue : null;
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

function readOptionalLiteral<T extends string>(
  value: unknown,
  fieldName: string,
  allowed: readonly T[]
) {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new RouteError(`${fieldName} must be one of: ${allowed.join(", ")}.`, {
      code: "INVALID_CONFIG_FIELD",
      status: 400,
    });
  }

  return value as T;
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

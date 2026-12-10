import { readFile, stat, writeFile } from "fs/promises";
import path from "path";

import { RouteError } from "@/lib/server/api";
import {
  DEFAULT_TEXFORGE_CONFIG,
  TEXFORGE_CONFIG_PATH,
  TEXFORGE_SCHEMA_VERSION,
  type LatexBibliographyMode,
  type LatexBuildFeatureMode,
  type LatexEngine,
  type LatexExportHandlingMode,
  type ProjectConfigResponse,
  type TexforgeBuildConfig,
  type TexforgeConfig,
  type TexforgeExportConfig,
  type TexforgeZoteroConfig,
  type ZoteroLibraryType,
} from "@/lib/project/config";
import {
  readProjectZoteroApiKey,
  writeProjectZoteroApiKey,
} from "@/lib/server/secrets";
import { normalizeWorkspacePath, WORKSPACE_ROOT } from "@/lib/server/workspace";

type PartialConfig = {
  bibliography?: {
    sources?: unknown;
    zotero?: unknown;
  };
  build?: {
    bibliography?: unknown;
    engine?: unknown;
    glossaries?: unknown;
    index?: unknown;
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

const SAFE_EXACT_LATEXMK_ARGS = new Set([
  "-pdf",
  "-pdflatex",
  "-xelatex",
  "-lualatex",
  "-pdfxe",
  "-pdflua",
  "-dvi",
  "-ps",
  "-pdfps",
  "-silent",
  "-quiet",
  "-verbose",
  "-g",
  "-gg",
  "-f",
  "-pv-",
  "-pvc-",
  "-bibtex",
  "-bibtex-",
  "-bibtex-cond",
  "-bibtex-cond1",
  "-biber",
  "-recorder",
  "-deps",
  "-file-line-error",
  "-no-file-line-error",
  "-halt-on-error",
  "-synctex=0",
  "-synctex=1",
  "-synctex=-1",
  "-interaction=nonstopmode",
  "-interaction=batchmode",
  "-interaction=scrollmode",
  "-interaction=errorstopmode",
  "-diagnostics",
  "-time",
  "-cd",
  "-cd-",
  "-c",
  "-C",
]);

const SAFE_JOBNAME_PATTERN = /^-jobname=[A-Za-z0-9._-]+$/;

export function assertSafeLatexmkArgs(args: string[]) {
  for (const arg of args) {
    if (SAFE_EXACT_LATEXMK_ARGS.has(arg) || SAFE_JOBNAME_PATTERN.test(arg)) {
      continue;
    }

    if (arg.startsWith("-outdir=") || arg.startsWith("-auxdir=")) {
      const value = arg.slice(arg.indexOf("=") + 1);
      normalizeConfigPath(value, "build.latexmkArgs");
      continue;
    }

    throw new RouteError(
      `Unsupported or unsafe latexmk argument "${arg}" in texforge.json. Custom shell, Perl, or command-override flags are blocked for security.`,
      {
        code: "UNSAFE_LATEXMK_ARG",
        status: 400,
      }
    );
  }
}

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
    const parsedWithLegacyKey = parseProjectConfig(rawConfig);
    const legacyApiKey = parsedWithLegacyKey.bibliography.zotero.apiKey;

    if (legacyApiKey) {
      await writeProjectZoteroApiKey(workspaceRoot, legacyApiKey);
    }

    const storedApiKey = await readProjectZoteroApiKey(workspaceRoot);
    const sanitizedConfig: TexforgeConfig = {
      ...parsedWithLegacyKey,
      bibliography: {
        ...parsedWithLegacyKey.bibliography,
        zotero: {
          ...parsedWithLegacyKey.bibliography.zotero,
          apiKey: null,
          hasApiKey: Boolean(storedApiKey),
        },
      },
    };

    const reconciledConfig = reconcileBibliographySources
      ? await reconcileProjectConfigBibliographySources(sanitizedConfig, workspaceRoot)
      : sanitizedConfig;

    if (legacyApiKey) {
      await writeSanitizedProjectConfigFile(reconciledConfig, workspaceRoot).catch(
        () => {}
      );
    }

    return {
      config: {
        ...reconciledConfig,
        bibliography: {
          ...reconciledConfig.bibliography,
          zotero: {
            ...reconciledConfig.bibliography.zotero,
            apiKey: null,
            hasApiKey: Boolean(storedApiKey),
          },
        },
      },
      configPath: TEXFORGE_CONFIG_PATH,
      exists: true,
      ok: true,
    };
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      const storedApiKey = await readProjectZoteroApiKey(workspaceRoot);

      return {
        config: {
          ...DEFAULT_TEXFORGE_CONFIG,
          bibliography: {
            ...DEFAULT_TEXFORGE_CONFIG.bibliography,
            zotero: {
              ...DEFAULT_TEXFORGE_CONFIG.bibliography.zotero,
              apiKey: null,
              hasApiKey: Boolean(storedApiKey),
            },
          },
        },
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

export async function resolveProjectZoteroConfig(
  workspaceRoot = WORKSPACE_ROOT
): Promise<TexforgeZoteroConfig> {
  const project = await loadProjectConfig({
    reconcileBibliographySources: false,
    workspaceRoot,
  });
  const storedApiKey = await readProjectZoteroApiKey(workspaceRoot);

  return {
    ...project.config.bibliography.zotero,
    apiKey: storedApiKey,
    hasApiKey: Boolean(storedApiKey),
  };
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

async function writeSanitizedProjectConfigFile(
  config: TexforgeConfig,
  workspaceRoot: string
) {
  const configFilePath = path.join(workspaceRoot, TEXFORGE_CONFIG_PATH);
  const { hasApiKey: _omitHasApiKey, ...persistedZotero } =
    config.bibliography.zotero;
  void _omitHasApiKey;
  const toPersist: TexforgeConfig = {
    ...config,
    bibliography: {
      ...config.bibliography,
      zotero: {
        ...persistedZotero,
        apiKey: null,
      },
    },
  };

  await writeFile(
    configFilePath,
    `${JSON.stringify(toPersist, null, 2)}\n`,
    "utf8"
  );
}

export async function saveProjectConfig(
  config: TexforgeConfig,
  workspaceRoot = WORKSPACE_ROOT
) {
  const normalizedConfig = parseProjectConfig(JSON.stringify(config));

  if (normalizedConfig.bibliography.zotero.apiKey) {
    await writeProjectZoteroApiKey(
      workspaceRoot,
      normalizedConfig.bibliography.zotero.apiKey
    );
  }

  await writeSanitizedProjectConfigFile(normalizedConfig, workspaceRoot);
  const storedApiKey = await readProjectZoteroApiKey(workspaceRoot);

  return {
    ...normalizedConfig,
    bibliography: {
      ...normalizedConfig.bibliography,
      zotero: {
        ...normalizedConfig.bibliography.zotero,
        apiKey: null,
        hasApiKey: Boolean(storedApiKey),
      },
    },
  };
}

export async function updateProjectZoteroSettings(
  settings: TexforgeZoteroConfig & { preserveExistingApiKey?: boolean },
  workspaceRoot = WORKSPACE_ROOT
) {
  const project = await loadProjectConfig(workspaceRoot);

  if (!settings.preserveExistingApiKey) {
    await writeProjectZoteroApiKey(workspaceRoot, settings.apiKey);
  }

  const nextConfig: TexforgeConfig = {
    ...project.config,
    bibliography: {
      ...project.config.bibliography,
      zotero: {
        apiKey: null,
        betterBibtexExportPaths: settings.betterBibtexExportPaths,
        libraryId: settings.libraryId,
        libraryLabel: settings.libraryLabel,
        libraryType: settings.libraryType,
      },
    },
  };

  return saveProjectConfig(nextConfig, workspaceRoot);
}

export async function updateProjectCoreSettings(
  settings: {
    build?: Partial<
      Pick<
        TexforgeBuildConfig,
        "bibliography" | "engine" | "glossaries" | "index" | "timeoutMs"
      >
    >;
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

  const nextBuild: TexforgeBuildConfig = {
    ...project.config.build,
    ...(settings.build ?? {}),
    pdfFile: nextPdfFile,
  };

  const nextConfig: TexforgeConfig = {
    ...project.config,
    build: nextBuild,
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
  const engine =
    readOptionalLiteral<LatexEngine>(buildObject?.engine, "build.engine", [
      "pdflatex",
      "xelatex",
      "lualatex",
    ]) ?? DEFAULT_TEXFORGE_CONFIG.build.engine;
  const glossaries =
    readOptionalLiteral<LatexBuildFeatureMode>(
      buildObject?.glossaries,
      "build.glossaries",
      ["auto", "disabled", "enabled"]
    ) ?? DEFAULT_TEXFORGE_CONFIG.build.glossaries;
  const index =
    readOptionalLiteral<LatexBuildFeatureMode>(buildObject?.index, "build.index", [
      "auto",
      "disabled",
      "enabled",
    ]) ?? DEFAULT_TEXFORGE_CONFIG.build.index;
  const bibliography =
    readOptionalLiteral<LatexBibliographyMode>(
      buildObject?.bibliography,
      "build.bibliography",
      ["auto", "biber", "bibtex", "disabled"]
    ) ?? DEFAULT_TEXFORGE_CONFIG.build.bibliography;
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

  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 300000) {
    throw new RouteError("build.timeoutMs must be an integer between 1000 and 300000.", {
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

  assertSafeLatexmkArgs(latexmkArgs);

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
      bibliography,
      engine,
      glossaries,
      index,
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

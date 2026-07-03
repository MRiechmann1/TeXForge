export const TEXFORGE_CONFIG_PATH = "texforge.json";
export const TEXFORGE_SCHEMA_VERSION = 1;

export type ZoteroLibraryType = "group" | "user";

export type TexforgeZoteroConfig = {
  apiKey: string | null;
  betterBibtexExportPaths: string[];
  libraryId: string | null;
  libraryLabel: string | null;
  libraryType: ZoteroLibraryType;
};

export type TexforgeConfig = {
  bibliography: {
    sources: string[];
    zotero: TexforgeZoteroConfig;
  };
  build: {
    latexmkArgs: string[];
    pdfFile: string;
    timeoutMs: number;
  };
  mainFile: string;
  projectName: string;
  schemaVersion: number;
};

export function derivePdfPathForTarget(
  config: TexforgeConfig,
  target: string
) {
  if (target === config.mainFile) {
    return config.build.pdfFile;
  }

  return target.replace(/\.tex$/i, ".pdf");
}

export const DEFAULT_TEXFORGE_CONFIG: TexforgeConfig = {
  bibliography: {
    sources: [],
    zotero: {
      apiKey: null,
      betterBibtexExportPaths: [],
      libraryId: null,
      libraryLabel: null,
      libraryType: "user",
    },
  },
  build: {
    latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
    pdfFile: "main.pdf",
    timeoutMs: 30000,
  },
  mainFile: "main.tex",
  projectName: "TeXForge Project",
  schemaVersion: TEXFORGE_SCHEMA_VERSION,
};

export type ProjectConfigResponse = {
  compileTargets?: string[];
  config: TexforgeConfig;
  configPath: string;
  exists: boolean;
  ok: true;
};

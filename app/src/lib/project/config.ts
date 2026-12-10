export const TEXFORGE_CONFIG_PATH = "texforge.json";
export const TEXFORGE_SCHEMA_VERSION = 1;

export type ZoteroLibraryType = "group" | "user";
export type LatexEngine = "lualatex" | "pdflatex" | "xelatex";
export type LatexBuildFeatureMode = "auto" | "disabled" | "enabled";
export type LatexBibliographyMode = "auto" | "biber" | "bibtex" | "disabled";

export type LatexExportHandlingMode =
  | "placeholder"
  | "preserve"
  | "remove"
  | "simplify";

export type TexforgeExportConfig = {
  codeBlocks: LatexExportHandlingMode;
  comments: LatexExportHandlingMode;
  equations: LatexExportHandlingMode;
  figures: LatexExportHandlingMode;
  includeReviewComments: boolean;
  tables: LatexExportHandlingMode;
};

export type TexforgeZoteroConfig = {
  apiKey: string | null;
  betterBibtexExportPaths: string[];
  hasApiKey?: boolean;
  libraryId: string | null;
  libraryLabel: string | null;
  libraryType: ZoteroLibraryType;
};

export type TexforgeBuildConfig = {
  bibliography?: LatexBibliographyMode;
  engine?: LatexEngine;
  glossaries?: LatexBuildFeatureMode;
  index?: LatexBuildFeatureMode;
  latexmkArgs: string[];
  pdfFile: string;
  timeoutMs: number;
};

export type TexforgeConfig = {
  bibliography: {
    sources: string[];
    zotero: TexforgeZoteroConfig;
  };
  build: TexforgeBuildConfig;
  export: TexforgeExportConfig;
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
      hasApiKey: false,
      libraryId: null,
      libraryLabel: null,
      libraryType: "user",
    },
  },
  build: {
    bibliography: "auto",
    engine: "pdflatex",
    glossaries: "auto",
    index: "auto",
    latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
    pdfFile: "main.pdf",
    timeoutMs: 30000,
  },
  export: {
    codeBlocks: "preserve",
    comments: "remove",
    equations: "simplify",
    figures: "placeholder",
    includeReviewComments: false,
    tables: "simplify",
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

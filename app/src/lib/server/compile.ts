import { spawn } from "child_process";
import os from "os";
import path from "path";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "fs/promises";

import {
  derivePdfPathForTarget,
  type LatexBibliographyMode,
  type LatexBuildFeatureMode,
  type LatexEngine,
  type TexforgeBuildConfig,
} from "@/lib/project/config";
import { RouteError } from "@/lib/server/api";
import { parseCompileDiagnostics } from "@/lib/server/compile-diagnostics";
import { discoverCompileTargets } from "@/lib/server/compile-targets";
import { loadProjectConfig } from "@/lib/server/project-config";
import { ensureSyncTeXArgs } from "@/lib/server/synctex";
import {
  assertWorkspaceEntry,
  listWorkspaceEntries,
  normalizeWorkspacePath,
  resolveWorkspacePath,
} from "@/lib/server/workspace";
import type { CompileDiagnostic } from "@/lib/workspace/types";

type ExecError = Error & {
  code?: number | string | null;
  killed?: boolean;
  signal?: string | null;
  stderr?: string;
  stdout?: string;
};

type DetectedBuildFeatures = {
  usesGlossaries: boolean;
  usesIndex: boolean;
  usesNomenclature: boolean;
};

type CompileCommand = {
  args: string[];
  cleanupDir: string | null;
  cwd: string;
  target: string;
  timeoutMs: number;
};

type ActiveCompilation = {
  cancel: () => boolean;
  promise: Promise<CompileResult>;
};

export type CompileResult = {
  cancelled?: boolean;
  cleanedFiles?: number;
  diagnostics: CompileDiagnostic[];
  log: string;
  ok: boolean;
  pdfFile: string;
  target: string;
};

const MAX_LOG_BYTES = 2 * 1024 * 1024;
const MAX_FEATURE_SCAN_FILES = 40;
const ENGINE_FLAGS = new Set([
  "-pdf",
  "-pdflatex",
  "-xelatex",
  "-lualatex",
  "-pdfxe",
  "-pdflua",
  "-dvi",
  "-ps",
  "-pdfps",
]);

export const CLEANABLE_BUILD_SUFFIXES = [
  ".aux",
  ".bbl",
  ".bbl-SAVE-ERROR",
  ".bcf",
  ".bcf-SAVE-ERROR",
  ".blg",
  ".brf",
  ".dvi",
  ".fdb_latexmk",
  ".fls",
  ".glg",
  ".glo",
  ".gls",
  ".glsdefs",
  ".acn",
  ".acr",
  ".alg",
  ".idx",
  ".ilg",
  ".ind",
  ".ist",
  ".loa",
  ".lof",
  ".log",
  ".lol",
  ".los",
  ".lot",
  ".nav",
  ".nlg",
  ".nlo",
  ".nls",
  ".out",
  ".run.xml",
  ".slg",
  ".slo",
  ".sls",
  ".snm",
  ".synctex(busy)",
  ".synctex.gz",
  ".tdo",
  ".thm",
  ".toc",
  ".vrb",
  ".xdv",
  ".xdy",
];

const activeCompilations = new Map<string, ActiveCompilation>();

export async function compileWorkspaceProject(options: {
  clean?: boolean;
  target?: string;
  workspaceRoot: string;
}): Promise<CompileResult> {
  if (activeCompilations.has(options.workspaceRoot)) {
    throw new RouteError("A compilation is already running for this workspace.", {
      code: "COMPILE_ALREADY_RUNNING",
      status: 409,
    });
  }

  const project = await loadProjectConfig(options.workspaceRoot);
  const availableTargets = await discoverCompileTargets({
    preferredTarget: project.config.mainFile,
    workspaceRoot: options.workspaceRoot,
  });
  const target = resolveCompileTarget(
    options.target,
    project.config.mainFile,
    availableTargets
  );

  let cleanedFiles = 0;

  if (options.clean) {
    cleanedFiles = await cleanWorkspaceBuildArtifacts({
      workspaceRoot: options.workspaceRoot,
    });
  }

  const command = await resolveCompileCommand({
    build: project.config.build,
    forceRebuild: options.clean === true,
    mainFile: target,
    workspaceRoot: options.workspaceRoot,
  });
  const pdfFile = derivePdfPathForTarget(project.config, command.target);
  const execution = createCompileExecution(command, pdfFile, cleanedFiles);

  try {
    activeCompilations.set(options.workspaceRoot, execution);
    return await execution.promise;
  } finally {
    if (activeCompilations.get(options.workspaceRoot)?.promise === execution.promise) {
      activeCompilations.delete(options.workspaceRoot);
    }

    if (command.cleanupDir) {
      await rm(command.cleanupDir, { force: true, recursive: true }).catch(() => {});
    }
  }
}

export function cancelWorkspaceCompilation(options: { workspaceRoot: string }) {
  const activeCompilation = activeCompilations.get(options.workspaceRoot);

  if (!activeCompilation) {
    return false;
  }

  return activeCompilation.cancel();
}

export function isCleanableBuildArtifact(filePath: string) {
  const normalized = filePath.toLowerCase();
  return CLEANABLE_BUILD_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

export async function cleanWorkspaceBuildArtifacts(options: {
  workspaceRoot: string;
}) {
  const entries = await listWorkspaceEntries(options.workspaceRoot);
  const cleanableFiles = entries.filter(
    (entry) => entry.kind === "file" && isCleanableBuildArtifact(entry.path)
  );

  let removedCount = 0;

  await Promise.all(
    cleanableFiles.map(async (entry) => {
      try {
        const { resolvedPath } = resolveWorkspacePath(entry.path, {
          workspaceRoot: options.workspaceRoot,
        });
        await rm(resolvedPath, { force: true });
        removedCount += 1;
      } catch {}
    })
  );

  return removedCount;
}

function resolveCompileTarget(
  requestedTarget: string | undefined,
  defaultTarget: string,
  availableTargets: string[]
) {
  if (!requestedTarget) {
    return defaultTarget;
  }

  const normalizedTarget = normalizeWorkspacePath(requestedTarget);

  if (!normalizedTarget.endsWith(".tex")) {
    throw new RouteError("Compile target must point to a .tex file.", {
      code: "INVALID_COMPILE_TARGET",
      status: 400,
    });
  }

  if (!availableTargets.includes(normalizedTarget)) {
    throw new RouteError("Compile target is not an available root file.", {
      code: "UNKNOWN_COMPILE_TARGET",
      status: 400,
    });
  }

  return normalizedTarget;
}

async function resolveCompileCommand(options: {
  build: TexforgeBuildConfig;
  forceRebuild: boolean;
  mainFile: string;
  workspaceRoot: string;
}): Promise<CompileCommand> {
  await assertWorkspaceEntry(options.mainFile, "file", {
    workspaceRoot: options.workspaceRoot,
  });

  const baseArgs = applyEngineAndBibliographyArgs(
    ensureSyncTeXArgs(options.build.latexmkArgs),
    options.build.engine ?? "pdflatex",
    options.build.bibliography ?? "auto"
  );

  if (options.forceRebuild && !baseArgs.includes("-g") && !baseArgs.includes("-gg")) {
    baseArgs.push("-g");
  }

  const glossariesMode: LatexBuildFeatureMode = options.build.glossaries ?? "auto";
  const indexMode: LatexBuildFeatureMode = options.build.index ?? "auto";

  const detected =
    glossariesMode === "auto" || indexMode === "auto"
      ? await detectProjectBuildFeatures(options.workspaceRoot, options.mainFile)
      : {
          usesGlossaries: false,
          usesIndex: false,
          usesNomenclature: false,
        };

  const enableGlossaries =
    glossariesMode === "enabled" ||
    (glossariesMode === "auto" && detected.usesGlossaries);
  const enableNomenclature =
    glossariesMode === "enabled" ||
    (glossariesMode === "auto" && detected.usesNomenclature);
  const enableIndex =
    indexMode === "enabled" || (indexMode === "auto" && detected.usesIndex);

  let cleanupDir: string | null = null;
  const extraRcArgs: string[] = [];

  if (enableGlossaries || enableNomenclature || enableIndex) {
    const rcContent = buildSafeLatexmkRc({
      enableGlossaries,
      enableIndex,
      enableNomenclature,
    });
    cleanupDir = await mkdtemp(path.join(os.tmpdir(), "texforge-latexmk-"));
    const rcFilePath = path.join(cleanupDir, "latexmkrc");
    await writeFile(rcFilePath, rcContent, "utf8");
    extraRcArgs.push("-r", rcFilePath);
  }

  return {
    args: [...extraRcArgs, ...baseArgs, options.mainFile],
    cleanupDir,
    cwd: options.workspaceRoot,
    target: options.mainFile,
    timeoutMs: options.build.timeoutMs,
  };
}

function applyEngineAndBibliographyArgs(
  args: string[],
  engine: LatexEngine,
  bibliography: LatexBibliographyMode
) {
  const nextArgs = [...args];

  if (engine === "xelatex" || engine === "lualatex") {
    const targetFlag = engine === "xelatex" ? "-xelatex" : "-lualatex";
    const engineIndex = nextArgs.findIndex((arg) => ENGINE_FLAGS.has(arg));

    if (engineIndex >= 0) {
      nextArgs[engineIndex] = targetFlag;
    } else {
      nextArgs.unshift(targetFlag);
    }
  }

  if (bibliography === "disabled" && !nextArgs.includes("-bibtex-")) {
    nextArgs.push("-bibtex-");
  } else if (
    (bibliography === "biber" || bibliography === "bibtex") &&
    !nextArgs.includes("-bibtex") &&
    !nextArgs.includes("-biber")
  ) {
    nextArgs.push("-bibtex");
  }

  return nextArgs;
}

export async function detectProjectBuildFeatures(
  workspaceRoot: string,
  targetFile: string
): Promise<DetectedBuildFeatures> {
  const visited = new Set<string>();
  const queue: string[] = [targetFile];
  let usesGlossaries = false;
  let usesIndex = false;
  let usesNomenclature = false;

  while (queue.length > 0 && visited.size < MAX_FEATURE_SCAN_FILES) {
    const currentPath = queue.shift();

    if (!currentPath || visited.has(currentPath)) {
      continue;
    }

    visited.add(currentPath);

    try {
      const { resolvedPath } = resolveWorkspacePath(currentPath, { workspaceRoot });
      const rawContent = await readFile(resolvedPath, "utf8");
      const content = stripLatexLineComments(rawContent);

      if (
        /\\usepackage(?:\[[^\]]*\])?\{[^}]*\bglossaries(?:-extra)?\b[^}]*\}/.test(content) ||
        /\\(?:makeglossaries|makenoidxglossaries|printglossaries|printglossary|printacronyms)\b/.test(
          content
        )
      ) {
        usesGlossaries = true;
      }

      if (
        /\\usepackage(?:\[[^\]]*\])?\{[^}]*\bnomencl\b[^}]*\}/.test(content) ||
        /\\(?:makenomenclature|printnomenclature)\b/.test(content)
      ) {
        usesNomenclature = true;
      }

      if (
        /\\usepackage(?:\[[^\]]*\])?\{[^}]*\b(?:imakeidx|makeidx)\b[^}]*\}/.test(content) ||
        /\\(?:makeindex|printindex)\b/.test(content)
      ) {
        usesIndex = true;
      }

      const includeMatches = content.matchAll(/\\(?:input|include|subfile)\{([^}]+)\}/g);

      for (const match of includeMatches) {
        const rawRef = match[1]?.trim();

        if (!rawRef) {
          continue;
        }

        const withExt = rawRef.endsWith(".tex") ? rawRef : `${rawRef}.tex`;

        try {
          const normalized = normalizeWorkspacePath(withExt);

          if (!visited.has(normalized)) {
            queue.push(normalized);
          }
        } catch {}
      }
    } catch {}
  }

  return {
    usesGlossaries,
    usesIndex,
    usesNomenclature,
  };
}

function stripLatexLineComments(source: string) {
  return source
    .split(/\r?\n/)
    .map((line) => line.replace(/(^|[^\\])%.*/, "$1"))
    .join("\n");
}

function buildSafeLatexmkRc(options: {
  enableGlossaries: boolean;
  enableIndex: boolean;
  enableNomenclature: boolean;
}) {
  const lines: string[] = [
    "# Auto-generated by TeXForge for safe glossary/index compilation",
  ];

  if (options.enableGlossaries) {
    lines.push(
      "add_cus_dep('glo', 'gls', 0, 'texforge_makeglossaries');",
      "add_cus_dep('acn', 'acr', 0, 'texforge_makeglossaries');",
      "add_cus_dep('slo', 'sls', 0, 'texforge_makeglossaries');",
      "sub texforge_makeglossaries {",
      "  my ($base_name, $path) = fileparse($_[0]);",
      "  pushd $path;",
      "  my $return = system('makeglossaries', $base_name);",
      "  popd;",
      "  return $return;",
      "}",
      "push @generated_exts, 'glo', 'gls', 'glg', 'acn', 'acr', 'alg', 'ist', 'glsdefs', 'slo', 'sls', 'slg';"
    );
  }

  if (options.enableNomenclature) {
    lines.push(
      "add_cus_dep('nlo', 'nls', 0, 'texforge_makenomencl');",
      "sub texforge_makenomencl {",
      "  return system('makeindex', \"$_[0].nlo\", '-s', 'nomencl.ist', '-o', \"$_[0].nls\");",
      "}",
      "push @generated_exts, 'nlo', 'nls', 'nlg';"
    );
  }

  if (options.enableIndex) {
    lines.push("$makeindex = 'makeindex %O -o %D %S';");
  }

  return `${lines.join("\n")}\n`;
}

function appendBoundedLog(current: string, chunk: string) {
  if (current.length >= MAX_LOG_BYTES) {
    return current;
  }

  const remaining = MAX_LOG_BYTES - current.length;

  if (chunk.length <= remaining) {
    return current + chunk;
  }

  return (
    current +
    chunk.slice(0, remaining) +
    "\n[TeXForge] Compile output truncated after 2 MB.\n"
  );
}

function terminateChildProcess(child: ReturnType<typeof spawn>, signal: NodeJS.Signals) {
  if (process.platform !== "win32" && typeof child.pid === "number" && child.pid > 0) {
    try {
      process.kill(-child.pid, signal);
      return true;
    } catch {}
  }

  return child.kill(signal);
}

function createCompileExecution(
  command: CompileCommand,
  pdfFile: string,
  cleanedFiles: number
) {
  let cancelled = false;
  let timeoutReached = false;
  let settled = false;
  let stdout = "";
  let stderr = "";
  const child = spawn("latexmk", command.args, {
    cwd: command.cwd,
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    stdout = appendBoundedLog(stdout, chunk);
  });
  child.stderr.on("data", (chunk: string) => {
    stderr = appendBoundedLog(stderr, chunk);
  });

  const timeoutId = setTimeout(() => {
    timeoutReached = true;
    terminateChildProcess(child, "SIGTERM");
    setTimeout(() => {
      if (!settled) {
        terminateChildProcess(child, "SIGKILL");
      }
    }, 2000).unref();
  }, command.timeoutMs);

  const promise = new Promise<CompileResult>((resolve, reject) => {
    child.on("error", (error: ExecError) => {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timeoutId);
      reject(mapCompileInfrastructureError(error));
    });

    child.on("close", async (code, signal) => {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timeoutId);

      if (timeoutReached) {
        reject(
          new RouteError("Compilation timed out before latexmk completed.", {
            code: "COMPILE_TIMEOUT",
            status: 504,
          })
        );
        return;
      }

      const log = buildCompileLog({
        code,
        killed: signal !== null,
        message: cancelled ? "Compilation cancelled." : "",
        stderr,
        stdout,
      });

      if (cancelled) {
        resolve({
          cancelled: true,
          cleanedFiles,
          diagnostics: parseCompileDiagnostics(log, command.target),
          log,
          ok: false,
          pdfFile,
          target: command.target,
        });
        return;
      }

      if (code === 0) {
        try {
          await ensureConfiguredPdfOutput(command, pdfFile);
        } catch (error) {
          reject(
            error instanceof RouteError
              ? error
              : new RouteError(
                  "Compilation completed, but the configured PDF output could not be prepared.",
                  {
                    code: "PDF_OUTPUT_PREPARE_FAILED",
                    status: 500,
                  }
                )
          );
          return;
        }

        resolve({
          cleanedFiles,
          diagnostics: parseCompileDiagnostics(log, command.target),
          log,
          ok: true,
          pdfFile,
          target: command.target,
        });
        return;
      }

      let diagnostics = parseCompileDiagnostics(log, command.target);

      if (!diagnostics.some((entry) => entry.severity === "error")) {
        const latexLogContent = await readGeneratedLatexLog(
          command.cwd,
          command.target
        );

        if (latexLogContent) {
          const logDiagnostics = parseCompileDiagnostics(
            latexLogContent,
            command.target
          );

          if (logDiagnostics.length > 0) {
            diagnostics = logDiagnostics;
          }
        }
      }

      resolve({
        cleanedFiles,
        diagnostics,
        log,
        ok: false,
        pdfFile,
        target: command.target,
      });
    });
  });

  return {
    cancel: () => {
      if (settled) {
        return false;
      }

      cancelled = true;
      return terminateChildProcess(child, "SIGTERM");
    },
    promise,
  };
}

async function readGeneratedLatexLog(cwd: string, target: string) {
  const logFile = target.replace(/\.tex$/i, ".log");

  try {
    const content = await readFile(path.join(cwd, logFile), "utf8");
    return content.slice(-MAX_LOG_BYTES);
  } catch {
    return null;
  }
}

async function ensureConfiguredPdfOutput(command: CompileCommand, pdfFile: string) {
  const defaultPdfFile = command.target.replace(/\.tex$/i, ".pdf");

  if (defaultPdfFile === pdfFile) {
    return;
  }

  const sourcePath = path.join(command.cwd, defaultPdfFile);
  const destinationPath = path.join(command.cwd, pdfFile);

  await mkdir(path.dirname(destinationPath), { recursive: true });
  await copyFile(sourcePath, destinationPath);
}

function buildCompileLog(error: Partial<ExecError>) {
  return [error.stdout ?? "", error.stderr ?? "", error.message ?? ""]
    .filter((chunk) => chunk.trim().length > 0)
    .join("\n");
}

function mapCompileInfrastructureError(error: ExecError): RouteError {
  if (error.code === "ENOENT") {
    return new RouteError("latexmk is not available in the runtime environment.", {
      code: "LATEXMK_NOT_FOUND",
      status: 500,
    });
  }

  return new RouteError("Compilation could not be started.", {
    code: "COMPILE_INFRASTRUCTURE_ERROR",
    status: 500,
  });
}

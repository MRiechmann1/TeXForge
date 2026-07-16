import { spawn } from "child_process";
import path from "path";
import { copyFile, mkdir } from "fs/promises";

import { RouteError } from "@/lib/server/api";
import { derivePdfPathForTarget } from "@/lib/project/config";
import { parseCompileDiagnostics } from "@/lib/server/compile-diagnostics";
import { discoverCompileTargets } from "@/lib/server/compile-targets";
import { loadProjectConfig } from "@/lib/server/project-config";
import { ensureSyncTeXArgs } from "@/lib/server/synctex";
import { assertWorkspaceEntry, normalizeWorkspacePath } from "@/lib/server/workspace";
import type { CompileDiagnostic } from "@/lib/workspace/types";

type ExecError = Error & {
  code?: number | string | null;
  killed?: boolean;
  signal?: string | null;
  stderr?: string;
  stdout?: string;
};

type CompileCommand = {
  args: string[];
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
  diagnostics: CompileDiagnostic[];
  log: string;
  ok: boolean;
  pdfFile: string;
  target: string;
};

const activeCompilations = new Map<string, ActiveCompilation>();

export async function compileWorkspaceProject(options: {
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
  const command = await resolveCompileCommand(
    target,
    project.config.build.latexmkArgs,
    project.config.build.timeoutMs,
    options.workspaceRoot
  );
  const pdfFile = derivePdfPathForTarget(project.config, command.target);
  const execution = createCompileExecution(command, pdfFile);

  try {
    activeCompilations.set(options.workspaceRoot, execution);
    return await execution.promise;
  } finally {
    if (activeCompilations.get(options.workspaceRoot)?.promise === execution.promise) {
      activeCompilations.delete(options.workspaceRoot);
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

async function resolveCompileCommand(
  mainFile: string,
  latexmkArgs: string[],
  timeoutMs: number,
  workspaceRoot: string
): Promise<CompileCommand> {
  await assertWorkspaceEntry(mainFile, "file", { workspaceRoot });

  return {
    args: [...ensureSyncTeXArgs(latexmkArgs), mainFile],
    cwd: workspaceRoot,
    target: mainFile,
    timeoutMs,
  };
}

function createCompileExecution(command: CompileCommand, pdfFile: string) {
  let cancelled = false;
  let timeoutReached = false;
  let settled = false;
  let stdout = "";
  let stderr = "";
  const child = spawn("latexmk", command.args, {
    cwd: command.cwd,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk: string) => {
    stderr += chunk;
  });

  const timeoutId = setTimeout(() => {
    timeoutReached = true;
    child.kill("SIGTERM");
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
              : new RouteError("Compilation completed, but the configured PDF output could not be prepared.", {
                  code: "PDF_OUTPUT_PREPARE_FAILED",
                  status: 500,
                })
          );
          return;
        }

        resolve({
          diagnostics: parseCompileDiagnostics(log, command.target),
          log,
          ok: true,
          pdfFile,
          target: command.target,
        });
        return;
      }

      resolve({
        diagnostics: parseCompileDiagnostics(log, command.target),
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
      return child.kill("SIGTERM");
    },
    promise,
  };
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

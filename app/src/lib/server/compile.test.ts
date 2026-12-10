import { EventEmitter } from "events";
import { PassThrough } from "stream";
import { describe, expect, test, vi } from "vitest";

import {
  cancelWorkspaceCompilation,
  compileWorkspaceProject,
} from "@/lib/server/compile";
import { createWorkspace, setWorkspaceRoot } from "@/test/workspace-test-utils";

const spawnMock = vi.hoisted(() => vi.fn());
const execFileMock = vi.hoisted(() => vi.fn());

vi.mock("child_process", () => ({
  execFile: execFileMock,
  spawn: spawnMock,
}));

type MockCompileProcess = EventEmitter & {
  kill: ReturnType<typeof vi.fn>;
  stderr: PassThrough;
  stdout: PassThrough;
};

function createMockCompileProcess() {
  const process = new EventEmitter() as MockCompileProcess;

  process.stdout = new PassThrough();
  process.stderr = new PassThrough();
  process.kill = vi.fn((signal?: NodeJS.Signals) => {
    queueMicrotask(() => {
      process.emit("close", null, signal ?? "SIGTERM");
    });
    return true;
  });

  return process;
}

async function waitForSpawn() {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (spawnMock.mock.calls.length > 0) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  throw new Error("latexmk was not started in time for the test.");
}

describe("compile service", () => {
  test("builds the configured target from the workspace config", async () => {
    const workspaceRoot = await createWorkspace({
      "chapters/draft.tex":
        "\\documentclass{article}\n\\begin{document}\nService\n\\end{document}\n",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Compile Service",
        mainFile: "chapters/draft.tex",
        bibliography: { sources: [] },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "chapters/draft.pdf",
          timeoutMs: 25000,
        },
      }),
    });
    const process = createMockCompileProcess();

    setWorkspaceRoot(workspaceRoot);
    spawnMock.mockReset();
    spawnMock.mockReturnValue(process);

    const promise = compileWorkspaceProject({ workspaceRoot });
    await waitForSpawn();
    queueMicrotask(() => {
      process.stdout.write("latexmk: service success");
      process.emit("close", 0, null);
    });

    await expect(promise).resolves.toMatchObject({
      diagnostics: [],
      log: "latexmk: service success",
      ok: true,
      pdfFile: "chapters/draft.pdf",
      target: "chapters/draft.tex",
    });
    expect(spawnMock).toHaveBeenCalledWith(
      "latexmk",
      [
        "-pdf",
        "-interaction=nonstopmode",
        "-halt-on-error",
        "-synctex=1",
        "chapters/draft.tex",
      ],
      expect.objectContaining({
        cwd: workspaceRoot,
        stdio: ["ignore", "pipe", "pipe"],
      })
    );
  });

  test("returns a failure result when latexmk exits non-zero", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex":
        "\\documentclass{article}\n\\begin{document}\nBroken\n\\end{document}\n",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Compile Failure",
        mainFile: "main.tex",
        bibliography: { sources: [] },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "main.pdf",
          timeoutMs: 30000,
        },
      }),
    });
    const process = createMockCompileProcess();

    setWorkspaceRoot(workspaceRoot);
    spawnMock.mockReset();
    spawnMock.mockReturnValue(process);

    const promise = compileWorkspaceProject({ workspaceRoot });
    await waitForSpawn();
    queueMicrotask(() => {
      process.stdout.write("This is pdfTeX\n");
      process.stderr.write("! Undefined control sequence.\n");
      process.stderr.write("l.7 \\badmacro\n");
      process.emit("close", 1, null);
    });

    await expect(promise).resolves.toMatchObject({
      diagnostics: [
        expect.objectContaining({
          line: 7,
          path: "main.tex",
          severity: "error",
        }),
      ],
      ok: false,
      pdfFile: "main.pdf",
      target: "main.tex",
    });

    const result = await promise;
    expect(result.log).toContain("This is pdfTeX");
    expect(result.log).toContain("Undefined control sequence");
  });

  test("throws a route error when latexmk is unavailable", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex":
        "\\documentclass{article}\n\\begin{document}\nHello\n\\end{document}\n",
    });
    const process = createMockCompileProcess();

    setWorkspaceRoot(workspaceRoot);
    spawnMock.mockReset();
    spawnMock.mockReturnValue(process);

    const promise = compileWorkspaceProject({ workspaceRoot });
    await waitForSpawn();
    queueMicrotask(() => {
      process.emit(
        "error",
        Object.assign(new Error("spawn latexmk ENOENT"), {
          code: "ENOENT",
        })
      );
    });

    await expect(promise).rejects.toMatchObject({
      code: "LATEXMK_NOT_FOUND",
      status: 500,
    });
  });

  test("supports overriding the configured root with another discovered compile target", async () => {
    const workspaceRoot = await createWorkspace({
      "appendix.tex":
        "\\documentclass{article}\n\\begin{document}\nAppendix\n\\end{document}\n",
      "main.tex":
        "\\documentclass{article}\n\\begin{document}\nMain\n\\end{document}\n",
      "sections/results.tex": "Section only",
    });
    const process = createMockCompileProcess();

    setWorkspaceRoot(workspaceRoot);
    spawnMock.mockReset();
    spawnMock.mockReturnValue(process);

    const promise = compileWorkspaceProject({ target: "appendix.tex", workspaceRoot });
    await waitForSpawn();
    queueMicrotask(() => {
      process.stdout.write("latexmk: appendix success");
      process.emit("close", 0, null);
    });

    await expect(promise).resolves.toMatchObject({
      diagnostics: [],
      ok: true,
      pdfFile: "appendix.pdf",
      target: "appendix.tex",
    });
    expect(spawnMock).toHaveBeenCalledWith(
      "latexmk",
      [
        "-pdf",
        "-interaction=nonstopmode",
        "-halt-on-error",
        "-synctex=1",
        "appendix.tex",
      ],
      expect.objectContaining({
        cwd: workspaceRoot,
      })
    );
  });

  test("cancels an active compilation", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex":
        "\\documentclass{article}\n\\begin{document}\nHello\n\\end{document}\n",
    });
    const process = createMockCompileProcess();

    setWorkspaceRoot(workspaceRoot);
    spawnMock.mockReset();
    spawnMock.mockReturnValue(process);

    const promise = compileWorkspaceProject({ workspaceRoot });
    await waitForSpawn();

    expect(cancelWorkspaceCompilation({ workspaceRoot })).toBe(true);

    await expect(promise).resolves.toMatchObject({
      cancelled: true,
      ok: false,
      target: "main.tex",
    });
    expect(process.kill).toHaveBeenCalled();
  });

  test("auto-detects glossaries package and injects a safe latexmk rc file", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex":
        "\\documentclass{article}\n\\usepackage{glossaries}\n\\makeglossaries\n\\begin{document}\n\\printglossaries\n\\end{document}\n",
    });
    const process = createMockCompileProcess();

    setWorkspaceRoot(workspaceRoot);
    spawnMock.mockReset();
    spawnMock.mockReturnValue(process);

    const promise = compileWorkspaceProject({ workspaceRoot });
    await waitForSpawn();
    queueMicrotask(() => {
      process.stdout.write("latexmk: glossary success");
      process.emit("close", 0, null);
    });

    await expect(promise).resolves.toMatchObject({
      ok: true,
      target: "main.tex",
    });

    const spawnedArgs = spawnMock.mock.calls[0]?.[1] as string[];
    expect(spawnedArgs[0]).toBe("-r");
    expect(spawnedArgs[1]).toContain("latexmkrc");
    expect(spawnedArgs).toContain("main.tex");
  });

  test("supports configured xelatex engine and clean rebuild", async () => {
    const workspaceRoot = await createWorkspace({
      "main.aux": "stale aux",
      "main.glo": "stale glossary",
      "main.tex":
        "\\documentclass{article}\n\\begin{document}\nClean rebuild\n\\end{document}\n",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "XeLaTeX Rebuild",
        mainFile: "main.tex",
        bibliography: { sources: [] },
        build: {
          engine: "xelatex",
          glossaries: "disabled",
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "main.pdf",
          timeoutMs: 30000,
        },
      }),
    });
    const process = createMockCompileProcess();

    setWorkspaceRoot(workspaceRoot);
    spawnMock.mockReset();
    spawnMock.mockReturnValue(process);

    const promise = compileWorkspaceProject({ clean: true, workspaceRoot });
    await waitForSpawn();
    queueMicrotask(() => {
      process.stdout.write("latexmk: clean rebuild ok");
      process.emit("close", 0, null);
    });

    await expect(promise).resolves.toMatchObject({
      cleanedFiles: 2,
      ok: true,
      target: "main.tex",
    });

    const spawnedArgs = spawnMock.mock.calls[0]?.[1] as string[];
    expect(spawnedArgs).toContain("-xelatex");
    expect(spawnedArgs).not.toContain("-pdf");
    expect(spawnedArgs).toContain("-g");
  });
});

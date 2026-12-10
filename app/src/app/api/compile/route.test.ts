import { EventEmitter } from "events";
import { PassThrough } from "stream";
import { describe, expect, test, vi } from "vitest";

import {
  createWorkspace,
  importRouteModule,
  jsonRequest,
  postRequest,
  setWorkspaceRoot,
} from "@/test/workspace-test-utils";

const spawnMock = vi.hoisted(() => vi.fn());
const execFileMock = vi.hoisted(() => vi.fn());

vi.mock("child_process", () => ({
  execFile: execFileMock,
  spawn: spawnMock,
}));

type CompileRouteModule = typeof import("./route");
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

describe("compile route integration", () => {
  test("compiles the configured main file successfully", async () => {
    const workspaceRoot = await createWorkspace({
      "documents/paper.tex":
        "\\documentclass{article}\n\\begin{document}\nConfigured\n\\end{document}\n",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Compile Success",
        mainFile: "documents/paper.tex",
        bibliography: { sources: [] },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "documents/paper.pdf",
          timeoutMs: 45000,
        },
      }),
    });
    const process = createMockCompileProcess();

    spawnMock.mockReset();
    spawnMock.mockReturnValue(process);
    setWorkspaceRoot(workspaceRoot);

    const route = await importRouteModule<CompileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const responsePromise = route.POST(postRequest("/api/compile"));
    await waitForSpawn();
    queueMicrotask(() => {
      process.stdout.write("latexmk: success");
      process.emit("close", 0, null);
    });
    const response = await responsePromise;
    const body = (await response.json()) as {
      diagnostics: Array<unknown>;
      log: string;
      ok: boolean;
      target: string;
    };

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      diagnostics: [],
      log: "latexmk: success",
      ok: true,
      target: "documents/paper.tex",
    });
    expect(spawnMock).toHaveBeenCalledWith(
      "latexmk",
      [
        "-pdf",
        "-interaction=nonstopmode",
        "-halt-on-error",
        "-synctex=1",
        "documents/paper.tex",
      ],
      expect.objectContaining({
        cwd: workspaceRoot,
      })
    );
  });

  test("returns a compile failure log when latexmk exits with an error", async () => {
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

    spawnMock.mockReset();
    spawnMock.mockReturnValue(process);
    setWorkspaceRoot(workspaceRoot);

    const route = await importRouteModule<CompileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const responsePromise = route.POST(postRequest("/api/compile"));
    await waitForSpawn();
    queueMicrotask(() => {
      process.stdout.write("This is pdfTeX\n");
      process.stderr.write("! Undefined control sequence.\n");
      process.stderr.write("l.7 \\badmacro\n");
      process.emit("close", 1, null);
    });
    const response = await responsePromise;
    const body = (await response.json()) as {
      diagnostics: Array<{
        line: number | null;
        path: string | null;
        severity: string;
      }>;
      log: string;
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(false);
    expect(body.diagnostics).toEqual([
      expect.objectContaining({
        line: 7,
        path: "main.tex",
        severity: "error",
      }),
    ]);
    expect(body.log).toContain("This is pdfTeX");
    expect(body.log).toContain("Undefined control sequence");
  });

  test("fails validation when the configured main file is missing", async () => {
    const workspaceRoot = await createWorkspace({
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Missing Main File",
        mainFile: "missing.tex",
        bibliography: { sources: [] },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "missing.pdf",
          timeoutMs: 30000,
        },
      }),
    });

    spawnMock.mockReset();
    setWorkspaceRoot(workspaceRoot);

    const route = await importRouteModule<CompileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const response = await route.POST(postRequest("/api/compile"));
    const body = (await response.json()) as {
      code: string;
      error: string;
      ok: false;
    };

    expect(response.status).toBe(404);
    expect(body.ok).toBe(false);
    expect(body.code).toBe("PATH_NOT_FOUND");
  });

  test("compiles the selected nested workspace from the workspace cookie", async () => {
    const workspaceRoot = await createWorkspace({
      "alpha/main.tex": "Alpha workspace",
      "alpha/texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Alpha",
        mainFile: "main.tex",
        bibliography: { sources: [] },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "main.pdf",
          timeoutMs: 30000,
        },
      }),
      "beta/draft.tex": "Beta workspace",
      "beta/texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Beta",
        mainFile: "draft.tex",
        bibliography: { sources: [] },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "draft.pdf",
          timeoutMs: 30000,
        },
      }),
    });
    const process = createMockCompileProcess();

    spawnMock.mockReset();
    spawnMock.mockReturnValue(process);
    setWorkspaceRoot(workspaceRoot);

    const route = await importRouteModule<CompileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const responsePromise = route.POST(
      postRequest("/api/compile", { Cookie: "texforge-workspace=beta" })
    );
    await waitForSpawn();
    queueMicrotask(() => {
      process.stdout.write("latexmk: beta success");
      process.emit("close", 0, null);
    });
    const response = await responsePromise;
    const body = (await response.json()) as {
      log: string;
      ok: boolean;
      target: string;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.target).toBe("draft.tex");
    expect(spawnMock).toHaveBeenCalledWith(
      "latexmk",
      [
        "-pdf",
        "-interaction=nonstopmode",
        "-halt-on-error",
        "-synctex=1",
        "draft.tex",
      ],
      expect.objectContaining({
        cwd: expect.stringContaining("beta"),
      })
    );
  });

  test("accepts an explicit compile target override and returns its derived pdf path", async () => {
    const workspaceRoot = await createWorkspace({
      "appendix.tex":
        "\\documentclass{article}\n\\begin{document}\nAppendix\n\\end{document}\n",
      "paper.tex":
        "\\documentclass{report}\n\\begin{document}\nPaper\n\\end{document}\n",
      "sections/intro.tex": "Included section only",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Override Target",
        mainFile: "paper.tex",
        bibliography: { sources: [] },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "paper.pdf",
          timeoutMs: 30000,
        },
      }),
    });
    const process = createMockCompileProcess();

    spawnMock.mockReset();
    spawnMock.mockReturnValue(process);
    setWorkspaceRoot(workspaceRoot);

    const route = await importRouteModule<CompileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const responsePromise = route.POST(
      jsonRequest("POST", "/api/compile", { target: "appendix.tex" })
    );
    await waitForSpawn();
    queueMicrotask(() => {
      process.stdout.write("latexmk: appendix success");
      process.emit("close", 0, null);
    });
    const response = await responsePromise;
    const body = (await response.json()) as {
      diagnostics: Array<unknown>;
      log: string;
      ok: boolean;
      pdfFile: string;
      target: string;
    };

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      diagnostics: [],
      log: "latexmk: appendix success",
      ok: true,
      pdfFile: "appendix.pdf",
      target: "appendix.tex",
    });
  });

  test("cancels an active compile through the route", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex":
        "\\documentclass{article}\n\\begin{document}\nHello\n\\end{document}\n",
    });
    const process = createMockCompileProcess();

    spawnMock.mockReset();
    spawnMock.mockReturnValue(process);
    setWorkspaceRoot(workspaceRoot);

    const route = await importRouteModule<CompileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const compileResponsePromise = route.POST(postRequest("/api/compile"));
    await waitForSpawn();
    const cancelResponse = await route.DELETE(postRequest("/api/compile"));
    const cancelBody = (await cancelResponse.json()) as {
      cancelled: boolean;
      ok: boolean;
    };
    const compileResponse = await compileResponsePromise;
    const compileBody = (await compileResponse.json()) as {
      cancelled: boolean;
      log: string;
      ok: boolean;
    };

    expect(cancelResponse.status).toBe(200);
    expect(cancelBody).toMatchObject({ cancelled: true, ok: true });
    expect(compileBody.cancelled).toBe(true);
    expect(compileBody.ok).toBe(false);
    expect(process.kill).toHaveBeenCalled();
  });
});

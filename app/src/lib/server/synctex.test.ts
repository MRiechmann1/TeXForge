import { describe, expect, test, vi } from "vitest";

import {
  normalizeSyncTeXInputPath,
  parseFirstSyncTeXRecord,
  resolvePreviewToSourceSync,
  resolveSourceToPreviewSync,
} from "@/lib/server/synctex";
import { createWorkspace, setWorkspaceRoot } from "@/test/workspace-test-utils";

const execFileMock = vi.hoisted(() => vi.fn());

vi.mock("child_process", () => ({
  execFile: execFileMock,
}));

describe("synctex service", () => {
  test("uses the correct forward sync argument format", async () => {
    const workspaceRoot = await createWorkspace({
      "main.pdf": "pdf",
      "main.tex": "\\documentclass{article}\n",
    });

    setWorkspaceRoot(workspaceRoot);
    execFileMock.mockReset();
    execFileMock.mockImplementation(
      (
        _command: string,
        _args: string[],
        _options: unknown,
        callback: (error: Error | null, result: { stdout: string }) => void
      ) => {
        callback(null, {
          stdout: [
            "SyncTeX result begin",
            "Page:3",
            "x:88.384743",
            "y:233.827606",
            "h:71.999985",
            "W:468.000000",
            "H:10.930887",
            "SyncTeX result end",
          ].join("\n"),
        });
      }
    );

    await expect(
      resolveSourceToPreviewSync({
        column: 1,
        inputPath: "main.tex",
        line: 31,
        pdfPath: "main.pdf",
        workspaceRoot,
      })
    ).resolves.toMatchObject({
      page: 3,
      x: 88.384743,
      y: 233.827606,
    });

    expect(execFileMock).toHaveBeenCalledWith(
      "synctex",
      ["view", "-i", "31:1:main.tex", "-o", "main.pdf"],
      expect.objectContaining({
        cwd: workspaceRoot,
        windowsHide: true,
      }),
      expect.any(Function)
    );
  });

  test("parses backward sync responses into editor coordinates", async () => {
    const workspaceRoot = await createWorkspace({
      "main.pdf": "pdf",
    });

    setWorkspaceRoot(workspaceRoot);
    execFileMock.mockReset();
    execFileMock.mockImplementation(
      (
        _command: string,
        _args: string[],
        _options: unknown,
        callback: (error: Error | null, result: { stdout: string }) => void
      ) => {
        callback(null, {
          stdout: [
            "SyncTeX result begin",
            "Input:/workspace/project/./main.tex",
            "Line:31",
            "Column:-1",
            "SyncTeX result end",
          ].join("\n"),
        });
      }
    );

    await expect(
      resolvePreviewToSourceSync({
        page: 3,
        pdfPath: "main.pdf",
        workspaceRoot,
        x: 200,
        y: 300,
      })
    ).resolves.toEqual({
      column: 1,
      line: 31,
      path: "workspace/project/main.tex",
    });
  });

  test("throws a not-found route error when no synctex record exists", () => {
    expect(() => parseFirstSyncTeXRecord("SyncTeX Warning: No tag for main.tex")).toThrowError(
      expect.objectContaining({
        code: "SYNCTEX_NOT_FOUND",
        status: 404,
      })
    );
  });

  test("strips Windows drive-letter workspace root from SyncTeX Input paths", () => {
    expect(
      normalizeSyncTeXInputPath(
        "C:\\Users\\malte\\TeXForge\\workspace\\thesis\\.\\sections\\related_work.tex",
        "C:\\Users\\malte\\TeXForge\\workspace\\thesis"
      )
    ).toBe("sections/related_work.tex");

    expect(
      normalizeSyncTeXInputPath(
        "c:/users/malte/TeXForge/workspace/thesis/./sections/related_work.tex",
        "C:\\Users\\malte\\TeXForge\\workspace\\thesis"
      )
    ).toBe("sections/related_work.tex");

    expect(
      normalizeSyncTeXInputPath(
        "/workspace/thesis/./sections/related_work.tex",
        "/workspace/thesis"
      )
    ).toBe("sections/related_work.tex");
  });
});

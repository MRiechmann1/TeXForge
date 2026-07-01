import { describe, expect, test } from "vitest";

import {
  createWorkspace,
  getRequest,
  importRouteModule,
  jsonRequest,
  setWorkspaceRoot,
} from "@/test/workspace-test-utils";

type WorkspaceRouteModule = typeof import("./route");

describe("workspace route integration", () => {
  test("lists discoverable workspaces and marks the current selection", async () => {
    const workspaceRoot = await createWorkspace({
      "alpha/main.tex": "Alpha workspace",
      "alpha/texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Alpha Project",
        mainFile: "main.tex",
        bibliography: { sources: [] },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "main.pdf",
          timeoutMs: 30000,
        },
      }),
      "beta/main.tex": "Beta workspace",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(
      getRequest("/api/workspace", { Cookie: "texforge-workspace=alpha" })
    );
    const body = (await response.json()) as {
      currentWorkspacePath: string;
      ok: boolean;
      workspaces: Array<{ path: string; projectName: string }>;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.currentWorkspacePath).toBe("alpha");
    expect(body.workspaces).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: "alpha",
          projectName: "Alpha Project",
        }),
        expect.objectContaining({
          path: "beta",
          projectName: "beta",
        }),
      ])
    );
  });

  test("switches the active workspace and sets the selection cookie", async () => {
    const workspaceRoot = await createWorkspace({
      "alpha/main.tex": "Alpha workspace",
      "beta/main.tex": "Beta workspace",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.POST(
      jsonRequest("POST", "/api/workspace", { path: "beta" })
    );
    const body = (await response.json()) as {
      currentWorkspacePath: string;
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.currentWorkspacePath).toBe("beta");
    expect(response.cookies.get("texforge-workspace")?.value).toBe("beta");
  });
});

import { describe, expect, test } from "vitest";

import {
  createWorkspace,
  importRouteModule,
  setWorkspaceRoot,
} from "@/test/workspace-test-utils";

type HealthRouteModule = typeof import("./route");

describe("health route", () => {
  test("reports required workspace/tool checks and optional LaTeX capabilities", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "\\documentclass{article}",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<HealthRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const response = await route.GET();
    const body = (await response.json()) as {
      checks: Array<{ name: string; ok: boolean }>;
      ok: boolean;
      optionalChecks: Array<{ name: string; ok: boolean }>;
      workspaceRoot: string;
    };

    expect([200, 503]).toContain(response.status);
    expect(body.workspaceRoot).toBe(workspaceRoot);
    expect(body.checks.map((entry) => entry.name)).toEqual([
      "workspace",
      "latexmk",
      "git",
      "biber",
    ]);
    expect(body.checks.find((entry) => entry.name === "workspace")?.ok).toBe(true);
    expect(body.optionalChecks.map((entry) => entry.name)).toEqual(
      expect.arrayContaining(["synctex", "makeglossaries", "xelatex", "lualatex"])
    );
  });
});

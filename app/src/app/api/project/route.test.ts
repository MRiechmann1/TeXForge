import { describe, expect, test } from "vitest";

import {
  createWorkspace,
  getRequest,
  importRouteModule,
  setWorkspaceRoot,
} from "@/test/workspace-test-utils";

type ProjectRouteModule = typeof import("./route");

describe("project route integration", () => {
  test("returns discovered compile targets with the configured root first", async () => {
    const workspaceRoot = await createWorkspace({
      "appendix.tex":
        "\\documentclass{article}\n\\begin{document}\nAppendix\n\\end{document}\n",
      "chapters/intro.tex": "Section only",
      "paper.tex":
        "\\documentclass{report}\n\\begin{document}\nPaper\n\\end{document}\n",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Compile Targets",
        mainFile: "paper.tex",
        bibliography: { sources: [] },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "paper.pdf",
          timeoutMs: 30000,
        },
      }),
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<ProjectRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const response = await route.GET(getRequest("/api/project"));
    const body = (await response.json()) as {
      compileTargets: string[];
      config: { mainFile: string };
      ok: true;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.config.mainFile).toBe("paper.tex");
    expect(body.compileTargets).toEqual(["paper.tex", "appendix.tex"]);
  });
});

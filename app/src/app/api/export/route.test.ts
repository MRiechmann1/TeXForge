import { describe, expect, test } from "vitest";

import {
  createWorkspace,
  getRequest,
  importRouteModule,
  setWorkspaceRoot,
} from "@/test/workspace-test-utils";

type ExportRouteModule = typeof import("./route");

describe("export route integration", () => {
  test("downloads the active pdf as an attachment", async () => {
    const workspaceRoot = await createWorkspace({
      "main.pdf": "%PDF-1.4 mock pdf",
      "main.tex": "\\documentclass{article}",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Thesis Project",
        mainFile: "main.tex",
        bibliography: { sources: [] },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "main.pdf",
          timeoutMs: 30000,
        },
      }),
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<ExportRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(getRequest("/api/export?mode=pdf"));
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toContain(
      'attachment; filename="thesis-project.pdf"'
    );
    expect(body).toBe("%PDF-1.4 mock pdf");
  });

  test("exports project zip without build artifacts by default", async () => {
    const workspaceRoot = await createWorkspace({
      ".git/HEAD": "ref: refs/heads/main\n",
      ".texforge/reviews/threads.json": "{}",
      "main.aux": "aux",
      "main.log": "log",
      "main.pdf": "pdf",
      "main.tex": "\\documentclass{article}",
      "references.bib": "@article{alpha,title={Alpha}}",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Alpha Export",
        mainFile: "main.tex",
        bibliography: { sources: ["references.bib"] },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "main.pdf",
          timeoutMs: 30000,
        },
      }),
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<ExportRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(getRequest("/api/export?mode=project"));
    const buffer = Buffer.from(await response.arrayBuffer());
    const text = buffer.toString("utf8");

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/zip");
    expect(response.headers.get("Content-Disposition")).toContain(
      'attachment; filename="alpha-export.zip"'
    );
    expect(text).toContain("alpha-export/main.tex");
    expect(text).toContain("alpha-export/references.bib");
    expect(text).toContain("alpha-export/texforge.json");
    expect(text).not.toContain("alpha-export/main.pdf");
    expect(text).not.toContain("alpha-export/main.log");
    expect(text).not.toContain("alpha-export/main.aux");
    expect(text).not.toContain(".git/HEAD");
    expect(text).not.toContain(".texforge/reviews/threads.json");
  });

  test("exports project zip with build artifacts when requested", async () => {
    const workspaceRoot = await createWorkspace({
      "main.aux": "aux",
      "main.log": "log",
      "main.pdf": "pdf",
      "main.tex": "\\documentclass{article}",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Build Export",
        mainFile: "main.tex",
        bibliography: { sources: [] },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "main.pdf",
          timeoutMs: 30000,
        },
      }),
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<ExportRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(
      getRequest("/api/export?mode=project&includeBuildOutputs=true")
    );
    const text = Buffer.from(await response.arrayBuffer()).toString("utf8");

    expect(response.status).toBe(200);
    expect(text).toContain("build-export/main.tex");
    expect(text).toContain("build-export/main.pdf");
    expect(text).toContain("build-export/main.log");
    expect(text).toContain("build-export/main.aux");
  });
});

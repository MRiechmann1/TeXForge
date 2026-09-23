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

  test("exports an LLM project bundle with overview, content, citations, and raw source", async () => {
    const workspaceRoot = await createWorkspace({
      "chapters/intro.tex":
        "\\section{Intro}\\label{sec:intro}\nIncluded text with \\cite{alpha2026}.\n",
      "main.tex":
        "\\documentclass{article}\n\\title{Bundle Paper}\n\\begin{document}\n\\input{chapters/intro}\n\\bibliography{references}\n\\end{document}\n",
      "references.bib": "@article{alpha2026,title={Alpha}}",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "LLM Export",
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

    const response = await route.GET(
      getRequest("/api/export?mode=llm-bundle&includeRawSource=true")
    );
    const text = Buffer.from(await response.arrayBuffer()).toString("utf8");

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/zip");
    expect(response.headers.get("Content-Disposition")).toContain(
      'attachment; filename="llm-export-llm.zip"'
    );
    expect(text).toContain("llm-export-llm/overview.md");
    expect(text).toContain("llm-export-llm/content.md");
    expect(text).toContain("llm-export-llm/citation-appendix.md");
    expect(text).toContain("llm-export-llm/raw-source-appendix.md");
    expect(text).toContain("1. main.tex");
    expect(text).toContain("2. chapters/intro.tex");
    expect(text).toContain("Included text with [cite: alpha2026].");
    expect(text).toContain("alpha2026");
    expect(text).toContain("sec:intro");
  });

  test("includes review comments from expanded project sources when enabled", async () => {
    const workspaceRoot = await createWorkspace({
      ".texforge/reviews/threads.json": JSON.stringify({
        schemaVersion: 4,
        threads: [
          {
            author: "Reviewer",
            body: "Clarify the included claim.",
            comments: [],
            id: "included-review",
            line: 1,
            path: "chapters/intro.tex",
            range: {
              endColumn: 20,
              endLine: 1,
              startColumn: 1,
              startLine: 1,
            },
            status: "open",
            title: "Clarification",
          },
        ],
      }),
      "chapters/intro.tex": "Included paragraph.\n",
      "main.tex":
        "\\documentclass{article}\n\\begin{document}\n\\input{chapters/intro}\n\\end{document}\n",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Reviewed Export",
        mainFile: "main.tex",
        bibliography: { sources: [] },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "main.pdf",
          timeoutMs: 30000,
        },
        export: { includeReviewComments: true },
      }),
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<ExportRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(getRequest("/api/export?mode=markdown"));
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).toContain(
      "<review>Included paragraph.</review>[Comment by Reviewer: Clarify the included claim.; status: open]"
    );
  });
});

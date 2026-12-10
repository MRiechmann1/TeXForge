import { describe, expect, test } from "vitest";

import {
  createWorkspace,
  getRequest,
  importRouteModule,
  jsonRequest,
  readWorkspaceFile,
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

  test("updates Zotero settings in texforge.json", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}\n",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<ProjectRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const response = await route.POST(
      jsonRequest("POST", "/api/project", {
        action: "update-zotero-settings",
        apiKey: "secret-token",
        betterBibtexExportPaths: ["references.bib", "zotero/library.bib"],
        libraryId: "12345",
        libraryLabel: "My Zotero Library",
        libraryType: "group",
      })
    );
    const body = (await response.json()) as {
      config: {
        bibliography: {
          zotero: {
            apiKey: string | null;
            betterBibtexExportPaths: string[];
            libraryId: string | null;
            libraryLabel: string | null;
            libraryType: string;
          };
        };
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.config.bibliography.zotero).toEqual({
      apiKey: null,
      betterBibtexExportPaths: ["references.bib", "zotero/library.bib"],
      hasApiKey: true,
      libraryId: "12345",
      libraryLabel: "My Zotero Library",
      libraryType: "group",
    });
    const persistedConfig = await readWorkspaceFile(workspaceRoot, "texforge.json");
    expect(persistedConfig).toContain('"libraryLabel": "My Zotero Library"');
    expect(persistedConfig).not.toContain("secret-token");
  });

  test("updates build engine, glossary, index, and bibliography settings", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}\n",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<ProjectRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const response = await route.POST(
      jsonRequest("POST", "/api/project", {
        action: "update-project-settings",
        build: {
          bibliography: "biber",
          engine: "xelatex",
          glossaries: "enabled",
          index: "enabled",
          timeoutMs: 60000,
        },
      })
    );
    const body = (await response.json()) as {
      config: {
        build: {
          bibliography: string;
          engine: string;
          glossaries: string;
          index: string;
          timeoutMs: number;
        };
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.config.build).toMatchObject({
      bibliography: "biber",
      engine: "xelatex",
      glossaries: "enabled",
      index: "enabled",
      timeoutMs: 60000,
    });
  });

  test("rejects unsafe latexmk arguments such as -shell-escape or -e", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}\n",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Unsafe Args",
        mainFile: "main.tex",
        bibliography: { sources: [] },
        build: {
          latexmkArgs: ["-pdf", "-shell-escape"],
          pdfFile: "main.pdf",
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
      code: string;
      ok: boolean;
    };

    expect(response.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(body.code).toBe("UNSAFE_LATEXMK_ARG");
  });

  test("updates project name and main file while keeping derived pdf paths aligned", async () => {
    const workspaceRoot = await createWorkspace({
      "chapters/thesis.tex":
        "\\documentclass{report}\n\\begin{document}\nHello\n\\end{document}\n",
      "main.tex": "\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}\n",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Original Name",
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
    const route = await importRouteModule<ProjectRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const response = await route.POST(
      jsonRequest("POST", "/api/project", {
        action: "update-project-settings",
        mainFile: "chapters/thesis.tex",
        projectName: "Refined Name",
      })
    );
    const body = (await response.json()) as {
      config: {
        build: { pdfFile: string };
        mainFile: string;
        projectName: string;
      };
      message: string;
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.message).toBe("Updated project settings.");
    expect(body.config.projectName).toBe("Refined Name");
    expect(body.config.mainFile).toBe("chapters/thesis.tex");
    expect(body.config.build.pdfFile).toBe("chapters/thesis.pdf");
    await expect(readWorkspaceFile(workspaceRoot, "texforge.json")).resolves.toContain(
      '"projectName": "Refined Name"'
    );
  });

  test("updates readable export handling settings in texforge.json", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}\n",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Export Settings",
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
    const route = await importRouteModule<ProjectRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const response = await route.POST(
      jsonRequest("POST", "/api/project", {
        action: "update-project-settings",
        export: {
          comments: "preserve",
          equations: "placeholder",
          figures: "remove",
          includeReviewComments: true,
        },
      })
    );
    const body = (await response.json()) as {
      config: {
        export: {
          comments: string;
          equations: string;
          figures: string;
          includeReviewComments: boolean;
          tables: string;
        };
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.config.export.comments).toBe("preserve");
    expect(body.config.export.equations).toBe("placeholder");
    expect(body.config.export.figures).toBe("remove");
    expect(body.config.export.includeReviewComments).toBe(true);
    expect(body.config.export.tables).toBe("simplify");
    await expect(readWorkspaceFile(workspaceRoot, "texforge.json")).resolves.toContain(
      '"export"'
    );
  });

  test("reconciles deleted local bibliography sources on refresh", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}\n",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Refresh Repair",
        mainFile: "main.tex",
        bibliography: {
          sources: ["references.bib", "deleted.bib"],
          zotero: {
            apiKey: null,
            betterBibtexExportPaths: ["deleted.bib"],
            libraryId: null,
            libraryLabel: null,
            libraryType: "user",
          },
        },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "main.pdf",
          timeoutMs: 30000,
        },
      }),
      "references.bib": "@article{alpha,title={Alpha}}",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<ProjectRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const response = await route.GET(getRequest("/api/project"));
    const body = (await response.json()) as {
      config: {
        bibliography: {
          sources: string[];
          zotero: { betterBibtexExportPaths: string[] };
        };
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.config.bibliography.sources).toEqual(["references.bib"]);
    expect(body.config.bibliography.zotero.betterBibtexExportPaths).toEqual([
      "deleted.bib",
    ]);
    await expect(readWorkspaceFile(workspaceRoot, "texforge.json")).resolves.toContain(
      '"sources": [\n      "references.bib"\n    ]'
    );
  });

  test("falls back to the most recently opened valid project when the cookie target is missing", async () => {
    const workspaceRoot = await createWorkspace({
      ".texforge/workspaces.json": JSON.stringify({
        lastOpenedAtByPath: {
          alpha: "2026-06-30T10:00:00.000Z",
          beta: "2026-07-01T10:00:00.000Z",
        },
        schemaVersion: 1,
      }),
      "alpha/main.tex":
        "\\documentclass{article}\n\\begin{document}\nAlpha\n\\end{document}\n",
      "beta/main.tex":
        "\\documentclass{article}\n\\begin{document}\nBeta\n\\end{document}\n",
      "beta/texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Beta",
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
    const route = await importRouteModule<ProjectRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const response = await route.GET(
      getRequest("/api/project", { Cookie: "texforge-workspace=missing/project" })
    );
    const body = (await response.json()) as {
      config: { projectName: string };
      ok: true;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.config.projectName).toBe("Beta");
  });
});

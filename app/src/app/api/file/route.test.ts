import { access } from "fs/promises";
import path from "path";

import { describe, expect, test } from "vitest";

import {
  createWorkspace,
  getRequest,
  importRouteModule,
  jsonRequest,
  readWorkspaceFile,
  setWorkspaceRoot,
} from "@/test/workspace-test-utils";

type FileRouteModule = typeof import("./route");

describe("file route integration", () => {
  test("lists workspace entries and reads a file", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "\\documentclass{article}\n\\begin{document}\nMain\n\\end{document}\n",
      "sections/intro.tex": "Introduction",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Test Project",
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
    const route = await importRouteModule<FileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const listResponse = await route.GET(getRequest("/api/file?mode=list"));
    const listBody = (await listResponse.json()) as {
      entries: Array<{ kind: string; path: string }>;
      ok: boolean;
    };

    expect(listResponse.status).toBe(200);
    expect(listBody.ok).toBe(true);
    expect(listBody.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "directory", path: "sections" }),
        expect.objectContaining({ kind: "file", path: "sections/intro.tex" }),
      ])
    );

    const readResponse = await route.GET(
      getRequest("/api/file?path=sections%2Fintro.tex")
    );
    const readBody = (await readResponse.json()) as {
      content: string;
      ok: boolean;
      path: string;
    };

    expect(readResponse.status).toBe(200);
    expect(readBody).toMatchObject({
      content: "Introduction",
      ok: true,
      path: "sections/intro.tex",
    });
  });

  test("serves raw workspace files for browser preview", async () => {
    const workspaceRoot = await createWorkspace({
      "attachments/paper.pdf": "%PDF-1.4 mock pdf",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<FileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(
      getRequest("/api/file?mode=raw&path=attachments%2Fpaper.pdf")
    );
    const rawBody = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toContain("paper.pdf");
    expect(rawBody).toBe("%PDF-1.4 mock pdf");
  });

  test("creates, writes, renames, and deletes workspace entries", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "Initial document",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<FileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const createDirectoryResponse = await route.POST(
      jsonRequest("POST", "/api/file", {
        action: "create-directory",
        path: "chapters",
      })
    );
    expect(createDirectoryResponse.status).toBe(200);

    const createFileResponse = await route.POST(
      jsonRequest("POST", "/api/file", {
        action: "create-file",
        path: "chapters/one.tex",
        content: "Draft chapter",
      })
    );
    expect(createFileResponse.status).toBe(200);
    await expect(
      readWorkspaceFile(workspaceRoot, "chapters/one.tex")
    ).resolves.toBe("Draft chapter");

    const writeResponse = await route.POST(
      jsonRequest("POST", "/api/file", {
        path: "chapters/one.tex",
        content: "Revised chapter",
      })
    );
    expect(writeResponse.status).toBe(200);
    await expect(
      readWorkspaceFile(workspaceRoot, "chapters/one.tex")
    ).resolves.toBe("Revised chapter");

    const renameResponse = await route.PATCH(
      jsonRequest("PATCH", "/api/file", {
        path: "chapters/one.tex",
        nextPath: "chapters/final.tex",
      })
    );
    expect(renameResponse.status).toBe(200);
    await expect(
      readWorkspaceFile(workspaceRoot, "chapters/final.tex")
    ).resolves.toBe("Revised chapter");

    const deleteResponse = await route.DELETE(
      jsonRequest("DELETE", "/api/file", {
        path: "chapters/final.tex",
      })
    );
    expect(deleteResponse.status).toBe(200);
    await expect(
      access(path.join(workspaceRoot, "chapters/final.tex"))
    ).rejects.toThrow();
  });

  test("keeps bibliography config in sync when bibliography files are renamed or deleted", async () => {
    const workspaceRoot = await createWorkspace({
      "references.bib": "@article{alpha, title={Alpha}}\n",
      "nested/library.bib": "@article{beta, title={Beta}}\n",
      "main.tex": "\\documentclass{article}\n\\begin{document}\nMain\n\\end{document}\n",
      "texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Test Project",
        mainFile: "main.tex",
        bibliography: {
          sources: ["references.bib", "nested/library.bib"],
          zotero: {
            apiKey: null,
            betterBibtexExportPaths: ["nested/library.bib"],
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
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<FileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const renameResponse = await route.PATCH(
      jsonRequest("PATCH", "/api/file", {
        path: "nested/library.bib",
        nextPath: "nested/renamed-library.bib",
      })
    );
    expect(renameResponse.status).toBe(200);

    const renamedConfig = JSON.parse(
      await readWorkspaceFile(workspaceRoot, "texforge.json")
    ) as {
      bibliography: {
        sources: string[];
        zotero: { betterBibtexExportPaths: string[] };
      };
    };

    expect(renamedConfig.bibliography.sources).toEqual([
      "references.bib",
      "nested/renamed-library.bib",
    ]);
    expect(renamedConfig.bibliography.zotero.betterBibtexExportPaths).toEqual([
      "nested/renamed-library.bib",
    ]);

    const deleteResponse = await route.DELETE(
      jsonRequest("DELETE", "/api/file", {
        path: "nested/renamed-library.bib",
      })
    );
    expect(deleteResponse.status).toBe(200);

    const deletedConfig = JSON.parse(
      await readWorkspaceFile(workspaceRoot, "texforge.json")
    ) as {
      bibliography: {
        sources: string[];
        zotero: { betterBibtexExportPaths: string[] };
      };
    };

    expect(deletedConfig.bibliography.sources).toEqual(["references.bib"]);
    expect(deletedConfig.bibliography.zotero.betterBibtexExportPaths).toEqual([]);
  });

  test("imports uploaded files into nested workspace paths", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "Initial document",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<FileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const formData = new FormData();
    formData.set("path", "imports");
    formData.append("files", new File(["Alpha"], "alpha.tex"));
    formData.append("paths", "alpha.tex");
    formData.append("files", new File(["Beta"], "beta.tex"));
    formData.append("paths", "nested/beta.tex");

    const response = await route.POST(
      new Request("http://localhost/api/file", {
        body: formData,
        method: "POST",
      }) as Parameters<typeof route.POST>[0]
    );
    const body = (await response.json()) as {
      ok: boolean;
      paths: string[];
    };

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      ok: true,
      paths: ["imports/alpha.tex", "imports/nested/beta.tex"],
    });
    await expect(readWorkspaceFile(workspaceRoot, "imports/alpha.tex")).resolves.toBe(
      "Alpha"
    );
    await expect(
      readWorkspaceFile(workspaceRoot, "imports/nested/beta.tex")
    ).resolves.toBe("Beta");
  });

  test("searches across workspace files and returns match locations", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "\\section{Results}\nThe alpha value is stable.\n",
      "notes/todo.md": "Remember the Alpha milestone.\n",
      "sections/results.tex": "Alpha appears here too.\n",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<FileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(
      getRequest("/api/file?mode=search&query=alpha&limit=5")
    );
    const body = (await response.json()) as {
      matches: Array<{
        column: number;
        line: number;
        path: string;
        preview: string;
      }>;
      ok: boolean;
      query: string;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.query).toBe("alpha");
    expect(body.matches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          column: 5,
          line: 2,
          path: "main.tex",
          preview: "The alpha value is stable.",
        }),
        expect.objectContaining({
          line: 1,
          path: "notes/todo.md",
        }),
      ])
    );
  });

  test("scopes file access to the selected workspace cookie", async () => {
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
      "beta/main.tex": "Beta workspace",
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
    const route = await importRouteModule<FileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const listResponse = await route.GET(
      getRequest("/api/file?mode=list", {
        Cookie: "texforge-workspace=beta",
      })
    );
    const listBody = (await listResponse.json()) as {
      entries: Array<{ path: string }>;
      ok: boolean;
    };

    expect(listResponse.status).toBe(200);
    expect(listBody.ok).toBe(true);
    expect(listBody.entries).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "main.tex" })])
    );
    expect(listBody.entries).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "alpha/main.tex" })])
    );
  });

  test("rejects invalid paths outside the workspace", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "Safe document",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<FileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.POST(
      jsonRequest("POST", "/api/file", {
        action: "create-file",
        path: "../escape.tex",
        content: "bad",
      })
    );
    const body = (await response.json()) as {
      code: string;
      error: string;
      ok: false;
    };

    expect(response.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(body.code).toBe("INVALID_PATH");
  });

  test("rejects invalid search limits", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "Safe document",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<FileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(
      getRequest("/api/file?mode=search&query=safe&limit=0")
    );
    const body = (await response.json()) as {
      code: string;
      error: string;
      ok: false;
    };

    expect(response.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(body.code).toBe("INVALID_QUERY");
  });

  test("blocks direct access to .git internals and sandboxes raw SVG previews", async () => {
    const workspaceRoot = await createWorkspace({
      ".git/config": "[core]\n",
      "figures/diagram.svg": "<svg xmlns='http://www.w3.org/2000/svg'></svg>",
      "main.tex": "\\documentclass{article}\n",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<FileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const gitReadResponse = await route.GET(
      getRequest("/api/file?path=.git%2Fconfig")
    );
    expect(gitReadResponse.status).toBe(403);

    const gitWriteResponse = await route.POST(
      jsonRequest("POST", "/api/file", {
        content: "malicious",
        path: ".git/hooks/pre-commit",
      })
    );
    expect(gitWriteResponse.status).toBe(403);

    const svgResponse = await route.GET(
      getRequest("/api/file?mode=raw&path=figures%2Fdiagram.svg")
    );
    expect(svgResponse.status).toBe(200);
    expect(svgResponse.headers.get("Content-Type")).toBe("image/svg+xml");
    expect(svgResponse.headers.get("Content-Security-Policy")).toBe("sandbox");
    expect(svgResponse.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  test("returns empty listings and blocks writes when no active project is open", async () => {
    const workspaceRoot = await createWorkspace({});
    setWorkspaceRoot(workspaceRoot);

    const fileRoute = await importRouteModule<FileRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const projectRoute = await importRouteModule<typeof import("../project/route")>(
      new URL("../project/route.ts", import.meta.url)
    );
    const gitRoute = await importRouteModule<typeof import("../git/route")>(
      new URL("../git/route.ts", import.meta.url)
    );

    const listResponse = await fileRoute.GET(getRequest("/api/file?mode=list"));
    const listBody = (await listResponse.json()) as { entries: unknown[]; ok: boolean };
    expect(listResponse.status).toBe(200);
    expect(listBody.entries).toEqual([]);

    const createFileResponse = await fileRoute.POST(
      jsonRequest("POST", "/api/file", {
        action: "create-file",
        content: "stray file",
        path: "stray.tex",
      })
    );
    const createFileBody = (await createFileResponse.json()) as { code: string };
    expect(createFileResponse.status).toBe(409);
    expect(createFileBody.code).toBe("NO_ACTIVE_PROJECT");

    const createDirResponse = await fileRoute.POST(
      jsonRequest("POST", "/api/file", {
        action: "create-directory",
        path: "stray-folder",
      })
    );
    expect(createDirResponse.status).toBe(409);

    const projectGetResponse = await projectRoute.GET(getRequest("/api/project"));
    const projectGetBody = (await projectGetResponse.json()) as {
      compileTargets: string[];
      exists: boolean;
    };
    expect(projectGetResponse.status).toBe(200);
    expect(projectGetBody.exists).toBe(false);
    expect(projectGetBody.compileTargets).toEqual([]);

    const projectPostResponse = await projectRoute.POST(
      jsonRequest("POST", "/api/project", {
        action: "update-project-settings",
        projectName: "Accidental Root Project",
      })
    );
    expect(projectPostResponse.status).toBe(409);

    const gitInitResponse = await gitRoute.POST(
      jsonRequest("POST", "/api/git", { action: "init" })
    );
    expect(gitInitResponse.status).toBe(409);
  });
});

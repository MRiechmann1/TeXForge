import { execFileSync } from "child_process";
import { describe, expect, test } from "vitest";

import {
  createWorkspace,
  getRequest,
  importRouteModule,
  jsonRequest,
  multipartRequest,
  readWorkspaceFile,
  setWorkspaceRoot,
} from "@/test/workspace-test-utils";

type WorkspaceRouteModule = typeof import("./route");

const CUSTOM_TEMPLATE_ZIP_BASE64 =
  "UEsDBBQAAAAIALKh4lxFkyMtMQAAAEIAAAAZAAAAY3VzdG9tLXRlbXBsYXRlXHBhcGVyLnRleItJyU8uzU3NK0nOSSwuri5KLcgvKqlNyItJSk3PzKuGyQJFnEuLS/JzgTKpeSnI4gBQSwECFAAUAAAACACyoeJcRZMjLTEAAABCAAAAGQAAAAAAAAAAAAAAAAAAAAAAY3VzdG9tLXRlbXBsYXRlXHBhcGVyLnRleFBLBQYAAAAAAQABAEcAAABoAAAAAAA=";

describe("workspace route integration", () => {
  test("lists discoverable workspaces and marks the current selection", async () => {
    const workspaceRoot = await createWorkspace({
      ".git/HEAD": "ref: refs/heads/main\n",
      "alpha/main.tex": "Alpha workspace",
      "alpha/texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Alpha Project",
        mainFile: "main.tex",
        bibliography: { sources: ["references.bib"] },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "main.pdf",
          timeoutMs: 30000,
        },
      }),
      "alpha/references.bib": "@article{alpha,title={Alpha}}",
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
      catalog: {
        activeWorkspace: { path: string };
        mountedProjectsRoot: { name: string };
        projects: Array<{
          bibliographySources: string[];
          entryFileState: string;
          hasGitRepository: boolean;
          lastOpenedAt: string | null;
          path: string;
          projectName: string;
        }>;
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.catalog.activeWorkspace.path).toBe("alpha");
    expect(body.catalog.mountedProjectsRoot.name).toBeTruthy();
    expect(body.catalog.projects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          bibliographySources: ["references.bib"],
          entryFileState: "ready",
          hasGitRepository: true,
          lastOpenedAt: expect.any(String),
          path: "alpha",
          projectName: "Alpha Project",
        }),
        expect.objectContaining({
          entryFileState: "ready",
          hasGitRepository: true,
          path: "beta",
          projectName: "beta",
        }),
      ])
    );
  });

  test("does not count missing bibliography files in project summaries", async () => {
    const workspaceRoot = await createWorkspace({
      "alpha/main.tex": "Alpha workspace",
      "alpha/references.bib": "@article{alpha,title={Alpha}}",
      "alpha/texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Alpha Project",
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
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const response = await route.GET(
      getRequest("/api/workspace", { Cookie: "texforge-workspace=alpha" })
    );
    const body = (await response.json()) as {
      catalog: {
        projects: Array<{
          bibliographySources: string[];
          path: string;
        }>;
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.catalog.projects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          bibliographySources: ["references.bib"],
          path: "alpha",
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
      catalog: {
        activeWorkspace: { path: string };
        mountedProjectsRoot: { name: string };
        projects: Array<{ path: string }>;
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.catalog.activeWorkspace.path).toBe("beta");
    expect(body.catalog.projects).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "beta" })])
    );
    expect(response.cookies.get("texforge-workspace")?.value).toBe("beta");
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
      "alpha/main.tex": "Alpha workspace",
      "beta/main.tex": "Beta workspace",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(
      getRequest("/api/workspace", { Cookie: "texforge-workspace=missing/project" })
    );
    const body = (await response.json()) as {
      catalog: {
        activeWorkspace: { path: string };
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.catalog.activeWorkspace.path).toBe("beta");
    expect(response.cookies.get("texforge-workspace")?.value).toBe("beta");
  });

  test("falls back to the project picker state when no valid project can be reopened", async () => {
    const workspaceRoot = await createWorkspace({
      ".texforge/workspaces.json": JSON.stringify({
        lastOpenedAtByPath: {
          ghost: "2026-07-01T10:00:00.000Z",
        },
        schemaVersion: 1,
      }),
      "broken/texforge.json": JSON.stringify({
        schemaVersion: 1,
        projectName: "Broken",
        mainFile: "missing.tex",
        bibliography: { sources: [] },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "main.pdf",
          timeoutMs: 30000,
        },
      }),
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(
      getRequest("/api/workspace", { Cookie: "texforge-workspace=ghost" })
    );
    const body = (await response.json()) as {
      catalog: {
        activeWorkspace: { path: string };
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.catalog.activeWorkspace.path).toBe("");
  });

  test("does not list the empty mounted workspace root as a project", async () => {
    const workspaceRoot = await createWorkspace({});

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(getRequest("/api/workspace"));
    const body = (await response.json()) as {
      catalog: {
        activeWorkspace: { path: string };
        projects: Array<{ path: string }>;
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.catalog.activeWorkspace.path).toBe("");
    expect(body.catalog.projects).toEqual([]);
  });

  test("browses mounted workspace directories for project picking", async () => {
    const workspaceRoot = await createWorkspace({
      ".git/HEAD": "ref: refs/heads/main\n",
      "imports/paper/main.tex": "\\documentclass{article}",
      "imports/slides/talk.tex": "\\documentclass{beamer}",
      "projects/demo/main.tex": "\\documentclass{article}",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(getRequest("/api/workspace?mode=browse&path=imports"));
    const body = (await response.json()) as {
      directories: Array<{ name: string; path: string }>;
      ok: boolean;
      path: string;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.path).toBe("imports");
    expect(body.directories).toEqual([
      { name: "paper", path: "imports/paper" },
      { name: "slides", path: "imports/slides" },
    ]);
  });

  test("creates a new project from a starter template and switches to it", async () => {
    const workspaceRoot = await createWorkspace({
      "alpha/main.tex": "Alpha workspace",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.POST(
      jsonRequest("POST", "/api/workspace", {
        action: "create",
        path: "projects/new-paper",
        projectName: "New Paper",
        template: "article",
      })
    );
    const body = (await response.json()) as {
      catalog: {
        activeWorkspace: { path: string };
        projects: Array<{ path: string; projectName: string }>;
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.catalog.activeWorkspace.path).toBe("projects/new-paper");
    expect(body.catalog.projects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: "projects/new-paper",
          projectName: "New Paper",
        }),
      ])
    );
    expect(await readWorkspaceFile(workspaceRoot, "projects/new-paper/main.tex")).toContain(
      "\\documentclass{article}"
    );
    expect(
      await readWorkspaceFile(workspaceRoot, "projects/new-paper/texforge.json")
    ).toContain('"projectName": "New Paper"');
    expect(
      await readWorkspaceFile(workspaceRoot, "projects/new-paper/references.bib")
    ).toContain("New Paper");
    expect(response.cookies.get("texforge-workspace")?.value).toBe(
      "projects/new-paper"
    );
  });

  test("creates a project from a custom zip template and flattens a nested root folder", async () => {
    const workspaceRoot = await createWorkspace({});

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const formData = new FormData();

    formData.set("action", "create");
    formData.set("path", "projects/custom-paper");
    formData.set("projectName", "Custom Paper");
    formData.set("template", "custom");
    formData.set(
      "templateFile",
      new File(
        [Buffer.from(CUSTOM_TEMPLATE_ZIP_BASE64, "base64")],
        "custom-template.zip",
        { type: "application/zip" }
      )
    );

    const response = await route.POST(
      multipartRequest("POST", "/api/workspace", formData)
    );
    const body = (await response.json()) as {
      catalog: {
        activeWorkspace: { path: string };
        projects: Array<{
          hasConfig: boolean;
          mainFile: string | null;
          path: string;
          projectName: string;
        }>;
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.catalog.activeWorkspace.path).toBe("projects/custom-paper");
    expect(body.catalog.projects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          hasConfig: true,
          mainFile: "paper.tex",
          path: "projects/custom-paper",
          projectName: "Custom Paper",
        }),
      ])
    );
    expect(
      await readWorkspaceFile(workspaceRoot, "projects/custom-paper/paper.tex")
    ).toContain("\\documentclass{report}");
    expect(
      await readWorkspaceFile(workspaceRoot, "projects/custom-paper/texforge.json")
    ).toContain('"mainFile": "paper.tex"');
  });

  test("imports an existing project from a ZIP archive", async () => {
    const workspaceRoot = await createWorkspace({});

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const formData = new FormData();

    formData.set("action", "import");
    formData.set("importMode", "zip");
    formData.set("path", "imported-zip");
    formData.set("projectName", "Imported ZIP Thesis");
    formData.set(
      "archiveFile",
      new File(
        [Buffer.from(CUSTOM_TEMPLATE_ZIP_BASE64, "base64")],
        "thesis.zip",
        { type: "application/zip" }
      )
    );

    const response = await route.POST(
      multipartRequest("POST", "/api/workspace", formData)
    );
    const body = (await response.json()) as {
      catalog: { activeWorkspace: { path: string } };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.catalog.activeWorkspace.path).toBe("imported-zip");
    expect(
      await readWorkspaceFile(workspaceRoot, "imported-zip/paper.tex")
    ).toContain("\\documentclass{report}");
  });

  test("imports an external local folder via multipart upload and flattens root folder", async () => {
    const workspaceRoot = await createWorkspace({});

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );
    const formData = new FormData();

    formData.set("action", "import");
    formData.set("importMode", "folder");
    formData.set("path", "external-paper");
    formData.set("projectName", "External Paper");
    formData.append(
      "files",
      new File(["\\documentclass{article}\n\\begin{document}Hi\\end{document}"], "main.tex")
    );
    formData.append("paths", "MyExternalThesis/main.tex");
    formData.append(
      "files",
      new File(["\\section{Chapter}"], "ch1.tex")
    );
    formData.append("paths", "MyExternalThesis/sections/ch1.tex");

    const response = await route.POST(
      multipartRequest("POST", "/api/workspace", formData)
    );
    const body = (await response.json()) as {
      catalog: { activeWorkspace: { path: string } };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.catalog.activeWorkspace.path).toBe("external-paper");
    expect(
      await readWorkspaceFile(workspaceRoot, "external-paper/main.tex")
    ).toContain("\\documentclass{article}");
    expect(
      await readWorkspaceFile(workspaceRoot, "external-paper/sections/ch1.tex")
    ).toContain("\\section{Chapter}");
  });

  test("imports an existing project folder and creates a config when needed", async () => {
    const workspaceRoot = await createWorkspace({
      "imports/paper/chapters/intro.tex": "\\section{Intro}",
      "imports/paper/references.bib": "@book{demo,title={Demo}}",
      "imports/paper/thesis.tex": "\\documentclass{report}",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.POST(
      jsonRequest("POST", "/api/workspace", {
        action: "import",
        path: "imports/paper",
        projectName: "Imported Paper",
      })
    );
    const body = (await response.json()) as {
      catalog: {
        activeWorkspace: { path: string };
        projects: Array<{
          hasConfig: boolean;
          mainFile: string | null;
          path: string;
          projectName: string;
        }>;
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.catalog.activeWorkspace.path).toBe("imports/paper");
    expect(body.catalog.projects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          hasConfig: true,
          mainFile: "thesis.tex",
          path: "imports/paper",
          projectName: "Imported Paper",
        }),
      ])
    );
    expect(
      await readWorkspaceFile(workspaceRoot, "imports/paper/texforge.json")
    ).toContain('"mainFile": "thesis.tex"');
    expect(
      await readWorkspaceFile(workspaceRoot, "imports/paper/texforge.json")
    ).toContain('"projectName": "Imported Paper"');
    expect(
      await readWorkspaceFile(workspaceRoot, "imports/paper/texforge.json")
    ).toContain('"references.bib"');
    expect(response.cookies.get("texforge-workspace")?.value).toBe("imports/paper");
  });

  test("clones a remote project into the workspace and activates it", async () => {
    const workspaceRoot = await createWorkspace({});
    const remoteRoot = await createWorkspace({});
    const authorRoot = await createWorkspace({
      "main.tex": "\\documentclass{article}\n\\begin{document}\nRemote clone\n\\end{document}\n",
    });

    execFileSync("git", ["init", "--bare"], {
      cwd: remoteRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["init"], {
      cwd: authorRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.name", "TeXForge Test"], {
      cwd: authorRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.email", "test@example.com"], {
      cwd: authorRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["add", "main.tex"], {
      cwd: authorRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["commit", "-m", "Initial commit"], {
      cwd: authorRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["branch", "-M", "main"], {
      cwd: authorRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["remote", "add", "origin", remoteRoot], {
      cwd: authorRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["push", "-u", "origin", "main"], {
      cwd: authorRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["symbolic-ref", "HEAD", "refs/heads/main"], {
      cwd: remoteRoot,
      stdio: "ignore",
      windowsHide: true,
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.POST(
      jsonRequest("POST", "/api/workspace", {
        action: "clone-remote",
        path: "projects/remote-clone",
        projectName: "Remote Clone",
        remoteUrl: remoteRoot,
      })
    );
    const body = (await response.json()) as {
      catalog: {
        activeWorkspace: { path: string };
        projects: Array<{
          hasConfig: boolean;
          mainFile: string | null;
          path: string;
          projectName: string;
        }>;
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.catalog.activeWorkspace.path).toBe("projects/remote-clone");
    expect(body.catalog.projects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          hasConfig: true,
          mainFile: "main.tex",
          path: "projects/remote-clone",
          projectName: "Remote Clone",
        }),
      ])
    );
    expect(
      await readWorkspaceFile(workspaceRoot, "projects/remote-clone/main.tex")
    ).toContain("Remote clone");
  });

  test("renames an active project and updates the selection cookie", async () => {
    const workspaceRoot = await createWorkspace({
      "projects/alpha/main.tex": "\\documentclass{article}",
      "projects/alpha/texforge.json": JSON.stringify({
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
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.POST(
      jsonRequest("POST", "/api/workspace", {
        action: "rename",
        nextPath: "projects/renamed-alpha",
        path: "projects/alpha",
      }, { Cookie: "texforge-workspace=projects/alpha" })
    );
    const body = (await response.json()) as {
      catalog: {
        activeWorkspace: { path: string };
        projects: Array<{ path: string }>;
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.catalog.activeWorkspace.path).toBe("projects/renamed-alpha");
    expect(body.catalog.projects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "projects/renamed-alpha" }),
      ])
    );
    expect(
      await readWorkspaceFile(workspaceRoot, "projects/renamed-alpha/main.tex")
    ).toContain("\\documentclass{article}");
    expect(response.cookies.get("texforge-workspace")?.value).toBe(
      "projects/renamed-alpha"
    );
  });

  test("archives an active project and falls back to the project picker state", async () => {
    const workspaceRoot = await createWorkspace({
      "projects/alpha/main.tex": "\\documentclass{article}",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.POST(
      jsonRequest("POST", "/api/workspace", {
        action: "archive",
        path: "projects/alpha",
      }, { Cookie: "texforge-workspace=projects/alpha" })
    );
    const body = (await response.json()) as {
      catalog: {
        activeWorkspace: { path: string };
        projects: Array<{ path: string }>;
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.catalog.activeWorkspace.path).toBe("");
    expect(body.catalog.projects).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "projects/alpha" })])
    );
    expect(response.cookies.get("texforge-workspace")?.value).toBe("");
  });

  test("deletes an active project after explicit path confirmation", async () => {
    const workspaceRoot = await createWorkspace({
      "projects/alpha/main.tex": "\\documentclass{article}",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.POST(
      jsonRequest(
        "POST",
        "/api/workspace",
        {
          action: "delete",
          confirmationPath: "projects/alpha",
          path: "projects/alpha",
        },
        { Cookie: "texforge-workspace=projects/alpha" }
      )
    );
    const body = (await response.json()) as {
      catalog: {
        activeWorkspace: { path: string };
        projects: Array<{ path: string }>;
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.catalog.activeWorkspace.path).toBe("");
    expect(body.catalog.projects).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "projects/alpha" })])
    );
    expect(response.cookies.get("texforge-workspace")?.value).toBe("");
  });

  test("rejects deletion of protected internal directories", async () => {
    const workspaceRoot = await createWorkspace({
      ".texforge/workspaces.json": JSON.stringify({
        lastOpenedAtByPath: {},
        schemaVersion: 1,
      }),
      "projects/alpha/main.tex": "\\documentclass{article}",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<WorkspaceRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.POST(
      jsonRequest("POST", "/api/workspace", {
        action: "delete",
        confirmationPath: ".texforge",
        path: ".texforge",
      })
    );
    const body = (await response.json()) as {
      code: string;
      error: string;
      ok: false;
    };

    expect(response.status).toBe(403);
    expect(body.ok).toBe(false);
    expect(body.code).toBe("PROTECTED_PATH");
  });
});

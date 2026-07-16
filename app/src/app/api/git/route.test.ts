import { execFileSync } from "child_process";
import { readFile, writeFile } from "fs/promises";
import { describe, expect, test } from "vitest";

import {
  createWorkspace,
  getRequest,
  importRouteModule,
  jsonRequest,
  setWorkspaceRoot,
} from "@/test/workspace-test-utils";

type GitRouteModule = typeof import("./route");

describe("git route integration", () => {
  test("detects when the active workspace is not a git repository", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "\\documentclass{article}",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<GitRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(getRequest("/api/git"));
    const body = (await response.json()) as {
      git: {
        ahead: number;
        behind: number;
        branches: unknown[];
        commits: unknown[];
        currentBranch: string | null;
        hasGit: boolean;
        identityConfigured: boolean;
        isRepository: boolean;
        remotes: string[];
        rootPath: string | null;
        stagedChanges: unknown[];
        userEmail: string | null;
        userName: string | null;
        unstagedChanges: unknown[];
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.git).toMatchObject({
      ahead: 0,
      behind: 0,
      branches: [],
      commits: [],
      currentBranch: null,
      hasGit: true,
      isRepository: false,
      remotes: [],
      rootPath: null,
      stagedChanges: [],
      unstagedChanges: [],
    });
  });

  test("initializes a git repository and stores identity from the GUI route", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "\\documentclass{article}",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<GitRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const initResponse = await route.POST(
      jsonRequest("POST", "/api/git", { action: "init" })
    );
    const initBody = (await initResponse.json()) as {
      git: { isRepository: boolean };
      ok: boolean;
    };
    expect(initResponse.status).toBe(200);
    expect(initBody.ok).toBe(true);
    expect(initBody.git.isRepository).toBe(true);

    const identityResponse = await route.POST(
      jsonRequest("POST", "/api/git", {
        action: "set-identity",
        scope: "local",
        userEmail: "test@example.com",
        userName: "TeXForge Test",
      })
    );
    const identityBody = (await identityResponse.json()) as {
      git: {
        identityConfigured: boolean;
        userEmail: string | null;
        userName: string | null;
      };
      ok: boolean;
    };
    expect(identityResponse.status).toBe(200);
    expect(identityBody.ok).toBe(true);
    expect(identityBody.git.identityConfigured).toBe(true);
    expect(identityBody.git.userName).toBe("TeXForge Test");
    expect(identityBody.git.userEmail).toBe("test@example.com");
  });

  test("can initialize a git repository with a LaTeX gitignore scaffold", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "\\documentclass{article}",
    });
    const previousGlobalConfig = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = `${workspaceRoot}/global.gitconfig`;

    try {
      execFileSync("git", ["config", "--global", "user.name", "TeXForge Test"], {
        cwd: workspaceRoot,
        stdio: "ignore",
        windowsHide: true,
      });
      execFileSync("git", ["config", "--global", "user.email", "test@example.com"], {
        cwd: workspaceRoot,
        stdio: "ignore",
        windowsHide: true,
      });

      setWorkspaceRoot(workspaceRoot);
      const route = await importRouteModule<GitRouteModule>(
        new URL("./route.ts", import.meta.url)
      );

      const response = await route.POST(
        jsonRequest("POST", "/api/git", {
          action: "init",
          includeLatexGitIgnore: true,
        })
      );
      const body = (await response.json()) as {
        git: {
          commits: Array<{ subject: string }>;
          isRepository: boolean;
          stagedChanges: unknown[];
          unstagedChanges: unknown[];
        };
        ok: boolean;
      };

      expect(response.status).toBe(200);
      expect(body.ok).toBe(true);
      expect(body.git.isRepository).toBe(true);
      expect(body.git.commits).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ subject: "Initial LaTeX gitignore" }),
        ])
      );
      expect(body.git.stagedChanges).toEqual([]);
      expect(body.git.unstagedChanges).not.toEqual(
        expect.arrayContaining([expect.objectContaining({ path: ".gitignore" })])
      );
      expect(await readFile(`${workspaceRoot}/.gitignore`, "utf8")).toContain(
        "*.synctex.gz"
      );
      expect(await readFile(`${workspaceRoot}/.gitignore`, "utf8")).toContain("*.aux");
    } finally {
      if (previousGlobalConfig === undefined) {
        delete process.env.GIT_CONFIG_GLOBAL;
      } else {
        process.env.GIT_CONFIG_GLOBAL = previousGlobalConfig;
      }
    }
  });

  test("allows commits when git identity is already available", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "\\documentclass{article}",
    });

    execFileSync("git", ["init"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.name", "Test User"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.email", "test@example.com"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["add", "main.tex"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<GitRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.POST(
      jsonRequest("POST", "/api/git", {
        action: "commit",
        message: "Initial commit",
      })
    );
    const body = (await response.json()) as {
      git: { commits: Array<{ subject: string }> };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.git.commits).toEqual(
      expect.arrayContaining([expect.objectContaining({ subject: "Initial commit" })])
    );
  });

  test("blocks commits when git identity is missing", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "\\documentclass{article}",
    });
    const previousGlobalConfig = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = `${workspaceRoot}/missing-global.gitconfig`;

    try {
      execFileSync("git", ["init"], {
        cwd: workspaceRoot,
        stdio: "ignore",
        windowsHide: true,
      });
      execFileSync("git", ["add", "main.tex"], {
        cwd: workspaceRoot,
        stdio: "ignore",
        windowsHide: true,
      });

      setWorkspaceRoot(workspaceRoot);
      const route = await importRouteModule<GitRouteModule>(
        new URL("./route.ts", import.meta.url)
      );

      const response = await route.POST(
        jsonRequest("POST", "/api/git", {
          action: "commit",
          message: "Initial commit",
        })
      );
      const body = (await response.json()) as {
        code?: string;
        error?: string;
        ok?: boolean;
      };

      expect(response.status).toBe(409);
      expect(body.ok).toBe(false);
      expect(body.code).toBe("GIT_IDENTITY_MISSING");
    } finally {
      if (previousGlobalConfig === undefined) {
        delete process.env.GIT_CONFIG_GLOBAL;
      } else {
        process.env.GIT_CONFIG_GLOBAL = previousGlobalConfig;
      }
    }
  });

  test("returns branch metadata with separate staged and unstaged changes", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "\\documentclass{article}\n\\begin{document}\nHello\n\\end{document}\n",
    });

    execFileSync("git", ["init"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.name", "TeXForge Test"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.email", "test@example.com"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["add", "main.tex"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["commit", "-m", "Initial commit"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });

    await writeFile(
      `${workspaceRoot}/main.tex`,
      "\\documentclass{article}\n\\begin{document}\nHello from Git\n\\end{document}\n",
      "utf8"
    );
    await writeFile(`${workspaceRoot}/appendix.tex`, "\\section{Appendix}\n", "utf8");
    await writeFile(`${workspaceRoot}/notes.txt`, "todo\n", "utf8");
    execFileSync("git", ["add", "appendix.tex"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<GitRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(getRequest("/api/git"));
    const body = (await response.json()) as {
      git: {
        ahead: number;
        behind: number;
        currentBranch: string | null;
        hasGit: boolean;
        isRepository: boolean;
        rootPath: string | null;
        stagedChanges: Array<{
          kind: string;
          path: string;
          previousPath: string | null;
        }>;
        unstagedChanges: Array<{
          kind: string;
          path: string;
          previousPath: string | null;
        }>;
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.git.hasGit).toBe(true);
    expect(body.git.isRepository).toBe(true);
    expect(body.git.rootPath).toBe("");
    expect(body.git.currentBranch).toBeTruthy();
    expect(body.git.ahead).toBe(0);
    expect(body.git.behind).toBe(0);
    expect(body.git.stagedChanges).toEqual([
      {
        kind: "added",
        path: "appendix.tex",
        previousPath: null,
      },
    ]);
    expect(body.git.unstagedChanges).toEqual(
      expect.arrayContaining([
        {
          kind: "modified",
          path: "main.tex",
          previousPath: null,
        },
        {
          kind: "untracked",
          path: "notes.txt",
          previousPath: null,
        },
      ])
    );
  });

  test("supports stage, unstage, discard, commit, and checkout actions", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "First draft\n",
      "notes.txt": "scratch\n",
    });

    execFileSync("git", ["init"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.name", "TeXForge Test"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.email", "test@example.com"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["add", "."], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["commit", "-m", "Initial commit"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["checkout", "-b", "draft"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    await writeFile(`${workspaceRoot}/main.tex`, "Draft branch\n", "utf8");
    execFileSync("git", ["commit", "-am", "Draft branch update"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["checkout", "-"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });

    await writeFile(`${workspaceRoot}/notes.txt`, "revised\n", "utf8");
    await writeFile(`${workspaceRoot}/todo.md`, "- item\n", "utf8");

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<GitRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const stageResponse = await route.POST(
      jsonRequest("POST", "/api/git", {
        action: "stage",
        paths: ["notes.txt"],
      })
    );
    const stageBody = (await stageResponse.json()) as {
      git: { stagedChanges: Array<{ path: string }> };
      ok: boolean;
    };
    expect(stageResponse.status).toBe(200);
    expect(stageBody.ok).toBe(true);
    expect(stageBody.git.stagedChanges).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "notes.txt" })])
    );

    const unstageResponse = await route.POST(
      jsonRequest("POST", "/api/git", {
        action: "unstage",
        paths: ["notes.txt"],
      })
    );
    const unstageBody = (await unstageResponse.json()) as {
      git: { stagedChanges: Array<{ path: string }>; unstagedChanges: Array<{ path: string }> };
      ok: boolean;
    };
    expect(unstageResponse.status).toBe(200);
    expect(unstageBody.ok).toBe(true);
    expect(unstageBody.git.stagedChanges).toEqual([]);
    expect(unstageBody.git.unstagedChanges).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "notes.txt" })])
    );

    const discardResponse = await route.POST(
      jsonRequest("POST", "/api/git", {
        action: "discard",
        paths: ["todo.md"],
      })
    );
    const discardBody = (await discardResponse.json()) as {
      git: { unstagedChanges: Array<{ path: string }> };
      ok: boolean;
    };
    expect(discardResponse.status).toBe(200);
    expect(discardBody.ok).toBe(true);
    expect(discardBody.git.unstagedChanges).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "todo.md" })])
    );

    const commitStageResponse = await route.POST(
      jsonRequest("POST", "/api/git", {
        action: "stage",
        paths: ["notes.txt"],
      })
    );
    expect(commitStageResponse.status).toBe(200);

    const commitResponse = await route.POST(
      jsonRequest("POST", "/api/git", {
        action: "commit",
        message: "Update notes",
      })
    );
    const commitBody = (await commitResponse.json()) as {
      git: { stagedChanges: unknown[]; unstagedChanges: unknown[] };
      ok: boolean;
    };
    expect(commitResponse.status).toBe(200);
    expect(commitBody.ok).toBe(true);
    expect(commitBody.git.stagedChanges).toEqual([]);
    expect(commitBody.git.unstagedChanges).toEqual([]);

    const checkoutResponse = await route.POST(
      jsonRequest("POST", "/api/git", {
        action: "checkout",
        reference: "draft",
      })
    );
    const checkoutBody = (await checkoutResponse.json()) as {
      git: { currentBranch: string | null };
      ok: boolean;
    };
    expect(checkoutResponse.status).toBe(200);
    expect(checkoutBody.ok).toBe(true);
    expect(checkoutBody.git.currentBranch).toBe("draft");
  }, 10000);

  test("returns text diffs for staged, unstaged, and untracked files", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "First draft\n",
    });

    execFileSync("git", ["init"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.name", "TeXForge Test"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.email", "test@example.com"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["add", "main.tex"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["commit", "-m", "Initial commit"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });

    await writeFile(`${workspaceRoot}/main.tex`, "First draft\nSecond draft\n", "utf8");
    await writeFile(`${workspaceRoot}/appendix.tex`, "\\section{Appendix}\n", "utf8");
    await writeFile(`${workspaceRoot}/notes.txt`, "scratch\n", "utf8");
    execFileSync("git", ["add", "appendix.tex"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<GitRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const unstagedResponse = await route.GET(
      getRequest("/api/git?mode=diff&scope=unstaged&path=main.tex")
    );
    const unstagedBody = (await unstagedResponse.json()) as {
      diff: { path: string; rawDiff: string; scope: string };
      ok: boolean;
    };
    expect(unstagedResponse.status).toBe(200);
    expect(unstagedBody.ok).toBe(true);
    expect(unstagedBody.diff.path).toBe("main.tex");
    expect(unstagedBody.diff.scope).toBe("unstaged");
    expect(unstagedBody.diff.rawDiff).toContain("+Second draft");

    const stagedResponse = await route.GET(
      getRequest("/api/git?mode=diff&scope=staged&path=appendix.tex")
    );
    const stagedBody = (await stagedResponse.json()) as {
      diff: { path: string; rawDiff: string; scope: string };
      ok: boolean;
    };
    expect(stagedResponse.status).toBe(200);
    expect(stagedBody.ok).toBe(true);
    expect(stagedBody.diff.path).toBe("appendix.tex");
    expect(stagedBody.diff.scope).toBe("staged");
    expect(stagedBody.diff.rawDiff).toContain("+\\section{Appendix}");

    const untrackedResponse = await route.GET(
      getRequest("/api/git?mode=diff&scope=unstaged&path=notes.txt")
    );
    const untrackedBody = (await untrackedResponse.json()) as {
      diff: { path: string; rawDiff: string; scope: string };
      ok: boolean;
    };
    expect(untrackedResponse.status).toBe(200);
    expect(untrackedBody.ok).toBe(true);
    expect(untrackedBody.diff.path).toBe("notes.txt");
    expect(untrackedBody.diff.scope).toBe("unstaged");
    expect(untrackedBody.diff.rawDiff).toContain("--- /dev/null");
    expect(untrackedBody.diff.rawDiff).toContain("+scratch");
  });

  test("preserves spaced bibliography paths in git status and stage actions", async () => {
    const workspaceRoot = await createWorkspace({
      "Meine Bibliothek.bib": "@book{demo,\n  title = {Demo}\n}\n",
      "main.tex": "\\documentclass{article}\n",
    });

    execFileSync("git", ["init"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.name", "TeXForge Test"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.email", "test@example.com"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["add", "."], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["commit", "-m", "Initial commit"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });

    await writeFile(
      `${workspaceRoot}/Meine Bibliothek.bib`,
      "@book{demo,\n  title = {Demo Revised}\n}\n",
      "utf8"
    );

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<GitRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const statusResponse = await route.GET(getRequest("/api/git"));
    const statusBody = (await statusResponse.json()) as {
      git: {
        unstagedChanges: Array<{ path: string }>;
      };
      ok: boolean;
    };

    expect(statusResponse.status).toBe(200);
    expect(statusBody.ok).toBe(true);
    expect(statusBody.git.unstagedChanges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "Meine Bibliothek.bib" }),
      ])
    );

    const stageResponse = await route.POST(
      jsonRequest("POST", "/api/git", {
        action: "stage",
        paths: ["Meine Bibliothek.bib"],
      })
    );
    const stageBody = (await stageResponse.json()) as {
      git: {
        stagedChanges: Array<{ path: string }>;
      };
      ok: boolean;
    };

    expect(stageResponse.status).toBe(200);
    expect(stageBody.ok).toBe(true);
    expect(stageBody.git.stagedChanges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "Meine Bibliothek.bib" }),
      ])
    );
  });

  test("supports fetch, fast-forward pull, push, history, and branch metadata", async () => {
    const remoteRoot = await createWorkspace({});
    const workspaceRoot = await createWorkspace({
      "main.tex": "First draft\n",
    });
    const collaboratorRoot = await createWorkspace({});

    execFileSync("git", ["init", "--bare"], {
      cwd: remoteRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["init"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["checkout", "-b", "main"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.name", "TeXForge Test"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.email", "test@example.com"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["add", "main.tex"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["commit", "-m", "Initial commit"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["remote", "add", "origin", remoteRoot], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["push", "-u", "origin", "main"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["symbolic-ref", "HEAD", "refs/heads/main"], {
      cwd: remoteRoot,
      stdio: "ignore",
      windowsHide: true,
    });

    execFileSync("git", ["clone", remoteRoot, collaboratorRoot], {
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.name", "TeXForge Collaborator"], {
      cwd: collaboratorRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.email", "collab@example.com"], {
      cwd: collaboratorRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    await writeFile(`${collaboratorRoot}/main.tex`, "Remote draft\n", "utf8");
    execFileSync("git", ["commit", "-am", "Remote update"], {
      cwd: collaboratorRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["push"], {
      cwd: collaboratorRoot,
      stdio: "ignore",
      windowsHide: true,
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<GitRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const fetchResponse = await route.POST(
      jsonRequest("POST", "/api/git", { action: "fetch" })
    );
    const fetchBody = (await fetchResponse.json()) as {
      git: { behind: number; branches: Array<{ name: string }>; remotes: string[] };
      ok: boolean;
    };
    expect(fetchResponse.status).toBe(200);
    expect(fetchBody.ok).toBe(true);
    expect(fetchBody.git.behind).toBe(1);
    expect(fetchBody.git.remotes).toEqual(["origin"]);
    expect(fetchBody.git.branches).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "main" })])
    );

    const pullResponse = await route.POST(
      jsonRequest("POST", "/api/git", { action: "pull" })
    );
    const pullBody = (await pullResponse.json()) as {
      git: { behind: number; commits: Array<{ subject: string }> };
      ok: boolean;
    };
    expect(pullResponse.status).toBe(200);
    expect(pullBody.ok).toBe(true);
    expect(pullBody.git.behind).toBe(0);
    expect(pullBody.git.commits).toEqual(
      expect.arrayContaining([expect.objectContaining({ subject: "Remote update" })])
    );

    await writeFile(`${workspaceRoot}/main.tex`, "Local draft\n", "utf8");
    execFileSync("git", ["commit", "-am", "Local update"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });

    const pushResponse = await route.POST(
      jsonRequest("POST", "/api/git", { action: "push" })
    );
    const pushBody = (await pushResponse.json()) as {
      git: { ahead: number; commits: Array<{ subject: string }> };
      ok: boolean;
    };
    expect(pushResponse.status).toBe(200);
    expect(pushBody.ok).toBe(true);
    expect(pushBody.git.ahead).toBe(0);
    expect(pushBody.git.commits).toEqual(
      expect.arrayContaining([expect.objectContaining({ subject: "Local update" })])
    );
  }, 12000);

  test("creates local branches and tracking branches from remotes", async () => {
    const remoteRoot = await createWorkspace({});
    const workspaceRoot = await createWorkspace({
      "main.tex": "First draft\n",
    });

    execFileSync("git", ["init", "--bare"], {
      cwd: remoteRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["init"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["checkout", "-b", "main"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.name", "TeXForge Test"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["config", "user.email", "test@example.com"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["add", "main.tex"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["commit", "-m", "Initial commit"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["remote", "add", "origin", remoteRoot], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["push", "-u", "origin", "main"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["checkout", "-b", "review"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["push", "-u", "origin", "review"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["checkout", "main"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["branch", "-D", "review"], {
      cwd: workspaceRoot,
      stdio: "ignore",
      windowsHide: true,
    });
    execFileSync("git", ["symbolic-ref", "HEAD", "refs/heads/main"], {
      cwd: remoteRoot,
      stdio: "ignore",
      windowsHide: true,
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<GitRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const createResponse = await route.POST(
      jsonRequest("POST", "/api/git", {
        action: "create-branch",
        name: "draft/local-flow",
        startPoint: "main",
      })
    );
    const createBody = (await createResponse.json()) as {
      git: { branches: Array<{ name: string }>; currentBranch: string | null };
      ok: boolean;
    };

    expect(createResponse.status).toBe(200);
    expect(createBody.ok).toBe(true);
    expect(createBody.git.currentBranch).toBe("draft/local-flow");
    expect(createBody.git.branches).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "draft/local-flow" })])
    );

    const trackResponse = await route.POST(
      jsonRequest("POST", "/api/git", {
        action: "checkout-tracking-branch",
        localName: "review",
        remoteReference: "remotes/origin/review",
      })
    );
    const trackBody = (await trackResponse.json()) as {
      git: {
        branches: Array<{ name: string; upstream: string | null }>;
        currentBranch: string | null;
      };
      ok: boolean;
    };

    expect(trackResponse.status).toBe(200);
    expect(trackBody.ok).toBe(true);
    expect(trackBody.git.currentBranch).toBe("review");
    expect(trackBody.git.branches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "review",
          upstream: "origin/review",
        }),
      ])
    );
  }, 12000);
});

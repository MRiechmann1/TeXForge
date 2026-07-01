import { execFileSync } from "child_process";
import { writeFile } from "fs/promises";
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
        currentBranch: string | null;
        hasGit: boolean;
        isRepository: boolean;
        rootPath: string | null;
        stagedChanges: unknown[];
        unstagedChanges: unknown[];
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.git).toEqual({
      ahead: 0,
      behind: 0,
      currentBranch: null,
      hasGit: true,
      isRepository: false,
      rootPath: null,
      stagedChanges: [],
      unstagedChanges: [],
    });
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
  });
});

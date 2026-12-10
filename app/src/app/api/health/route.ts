import { access } from "fs/promises";
import { execFile } from "child_process";
import { promisify } from "util";
import { NextResponse } from "next/server";

import { WORKSPACE_ROOT } from "@/lib/server/workspace";

const execFileAsync = promisify(execFile);
const TOOL_CHECK_CACHE_TTL_MS = 5 * 60 * 1000;

type ToolCheckCacheEntry = {
  checkedAt: number;
  ok: boolean;
};

const toolCheckCache = new Map<string, ToolCheckCacheEntry>();

async function isCommandAvailable(command: string, args: string[]) {
  const cacheKey = `${command} ${args.join(" ")}`;
  const cachedEntry = toolCheckCache.get(cacheKey);

  if (cachedEntry && Date.now() - cachedEntry.checkedAt < TOOL_CHECK_CACHE_TTL_MS) {
    return cachedEntry.ok;
  }

  let ok = false;

  try {
    await execFileAsync(command, args, { timeout: 10000, windowsHide: true });
    ok = true;
  } catch (error) {
    const execError = error as { code?: number | string };
    // Tools like synctex/makeglossaries may return non-zero on --help/--version but exist if code !== ENOENT
    ok =
      typeof execError?.code === "number" &&
      command !== "latexmk" &&
      command !== "git" &&
      command !== "biber";
  }

  toolCheckCache.set(cacheKey, {
    checkedAt: Date.now(),
    ok,
  });

  return ok;
}

export async function GET() {
  const requiredChecks = await Promise.all([
    access(WORKSPACE_ROOT).then(
      () => ({ name: "workspace", ok: true as const }),
      () => ({ name: "workspace", ok: false as const })
    ),
    isCommandAvailable("latexmk", ["-v"]).then((ok) => ({
      name: "latexmk",
      ok,
    })),
    isCommandAvailable("git", ["--version"]).then((ok) => ({
      name: "git",
      ok,
    })),
    isCommandAvailable("biber", ["--version"]).then((ok) => ({
      name: "biber",
      ok,
    })),
  ]);

  const optionalChecks = await Promise.all([
    isCommandAvailable("synctex", ["help"]).then((ok) => ({
      name: "synctex",
      ok,
    })),
    isCommandAvailable("makeglossaries", ["--version"]).then((ok) => ({
      name: "makeglossaries",
      ok,
    })),
    isCommandAvailable("xelatex", ["--version"]).then((ok) => ({
      name: "xelatex",
      ok,
    })),
    isCommandAvailable("lualatex", ["--version"]).then((ok) => ({
      name: "lualatex",
      ok,
    })),
    ...(process.platform !== "win32"
      ? [
          isCommandAvailable("unzip", ["-v"]).then((ok) => ({
            name: "unzip",
            ok,
          })),
        ]
      : []),
  ]);

  const ok = requiredChecks.every((check) => check.ok);

  return NextResponse.json(
    {
      checks: requiredChecks,
      ok,
      optionalChecks,
      workspaceRoot: WORKSPACE_ROOT,
    },
    {
      status: ok ? 200 : 503,
    }
  );
}

import { access } from "fs/promises";
import { execFile } from "child_process";
import { promisify } from "util";
import { NextResponse } from "next/server";

import { WORKSPACE_ROOT } from "@/lib/server/workspace";

const execFileAsync = promisify(execFile);

async function isCommandAvailable(command: string, args: string[]) {
  try {
    await execFileAsync(command, args, { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

export async function GET() {
  const checks = await Promise.all([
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

  const ok = checks.every((check) => check.ok);

  return NextResponse.json(
    {
      checks,
      ok,
      workspaceRoot: WORKSPACE_ROOT,
    },
    {
      status: ok ? 200 : 503,
    }
  );
}

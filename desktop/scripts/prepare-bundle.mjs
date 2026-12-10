import { cpSync, existsSync, mkdirSync, rmSync } from "fs";
import { execSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(currentDir, "..");
const repoRoot = path.resolve(desktopRoot, "..");
const appRoot = path.join(repoRoot, "app");
const standaloneSrc = path.join(appRoot, ".next", "standalone");
const staticSrc = path.join(appRoot, ".next", "static");
const publicSrc = path.join(appRoot, "public");
const bundleDest = path.join(desktopRoot, "app-bundle");

const forceBuild = process.argv.includes("--build");
const serverEntry = path.join(standaloneSrc, "server.js");

if (forceBuild || !existsSync(serverEntry)) {
  console.log("[TeXForge Desktop] Building Next.js standalone app...");
  execSync("npm run build", { cwd: appRoot, stdio: "inherit" });
}

if (!existsSync(serverEntry)) {
  console.error(
    "[TeXForge Desktop] Standalone build failed: app/.next/standalone/server.js not found."
  );
  process.exit(1);
}

console.log("[TeXForge Desktop] Staging standalone bundle into desktop/app-bundle...");
rmSync(bundleDest, { recursive: true, force: true });
mkdirSync(bundleDest, { recursive: true });

cpSync(standaloneSrc, bundleDest, { recursive: true });

for (const unnecessary of [
  "src",
  "scripts",
  "Dockerfile",
  ".gitignore",
  "AGENTS.md",
  "CLAUDE.md",
  "README.md",
  "eslint.config.mjs",
  "tsconfig.json",
  "tsconfig.tsbuildinfo",
  "vitest.config.ts",
]) {
  rmSync(path.join(bundleDest, unnecessary), { recursive: true, force: true });
}

if (existsSync(staticSrc)) {
  const staticDest = path.join(bundleDest, ".next", "static");
  mkdirSync(path.dirname(staticDest), { recursive: true });
  cpSync(staticSrc, staticDest, { recursive: true });
}

if (existsSync(publicSrc)) {
  cpSync(publicSrc, path.join(bundleDest, "public"), { recursive: true });
}

console.log("[TeXForge Desktop] Standalone bundle ready.");

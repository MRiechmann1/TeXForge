import { cpSync, existsSync, mkdirSync, rmSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(currentDir, "..");
const sourceDir = path.join(appRoot, "node_modules", "monaco-editor", "min", "vs");
const targetDir = path.join(appRoot, "public", "monaco", "vs");

if (!existsSync(sourceDir)) {
  console.warn(
    `[TeXForge] Skipping Monaco copy: ${sourceDir} was not found.`
  );
  process.exit(0);
}

mkdirSync(path.dirname(targetDir), { recursive: true });
rmSync(targetDir, { force: true, recursive: true });
cpSync(sourceDir, targetDir, { recursive: true });
console.log(`[TeXForge] Synced local Monaco assets to ${targetDir}`);

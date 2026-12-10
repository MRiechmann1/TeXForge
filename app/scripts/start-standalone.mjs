import { execFileSync, spawn } from "child_process";
import { cpSync, existsSync, mkdirSync } from "fs";
import net from "net";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(currentDir, "..");
const standaloneDir = path.join(appRoot, ".next", "standalone");
const serverEntry = path.join(standaloneDir, "server.js");
const staticSrc = path.join(appRoot, ".next", "static");
const staticDest = path.join(standaloneDir, ".next", "static");
const publicSrc = path.join(appRoot, "public");
const publicDest = path.join(standaloneDir, "public");

if (!existsSync(serverEntry)) {
  console.error(
    "[TeXForge] Standalone build not found. Run `npm run build` in `app/` first."
  );
  process.exit(1);
}

if (existsSync(staticSrc)) {
  mkdirSync(path.dirname(staticDest), { recursive: true });
  cpSync(staticSrc, staticDest, { recursive: true });
}

if (existsSync(publicSrc)) {
  cpSync(publicSrc, publicDest, { recursive: true });
}

const workspaceDir =
  process.env.WORKSPACE_DIR ||
  path.join(os.homedir(), "TeXForge", "workspace");
mkdirSync(workspaceDir, { recursive: true });

function checkBinary(command, args) {
  try {
    execFileSync(command, args, { stdio: "ignore", timeout: 4000, windowsHide: true });
    return true;
  } catch (error) {
    return typeof error?.status === "number";
  }
}

console.log("[TeXForge] Standalone runtime preflight:");
for (const [label, cmd, args] of [
  ["git", "git", ["--version"]],
  ["latexmk", "latexmk", ["-v"]],
  ["biber", "biber", ["--version"]],
  ["makeglossaries", "makeglossaries", ["--version"]],
]) {
  console.log(`  - ${label}: ${checkBinary(cmd, args) ? "OK" : "missing"}`);
}
console.log(`  - workspace: ${workspaceDir}`);

function findAvailablePort(startPort, host) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", (error) => {
      if (error.code === "EADDRINUSE" && startPort < startPort + 50) {
        resolve(findAvailablePort(startPort + 1, host));
      } else {
        reject(error);
      }
    });
    server.listen(startPort, host, () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : startPort;
      server.close(() => resolve(port));
    });
  });
}

const host = process.env.HOSTNAME || "127.0.0.1";
const requestedPort = Number(process.env.PORT || "3000");
const port = await findAvailablePort(requestedPort, host);

console.log(`[TeXForge] Starting standalone server at http://${host}:${port}`);

const child = spawn(process.execPath, [serverEntry], {
  cwd: standaloneDir,
  env: {
    ...process.env,
    HOSTNAME: host,
    NODE_ENV: "production",
    PORT: String(port),
    WORKSPACE_DIR: workspaceDir,
  },
  stdio: "inherit",
});

child.on("exit", (code) => {
  process.exit(code ?? 0);
});

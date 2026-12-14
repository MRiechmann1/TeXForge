import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  shell,
} from "electron";
import { spawn } from "child_process";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "fs";
import net from "net";
import os from "os";
import path from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { fileURLToPath } from "url";

import {
  buildTexLiveFullProfile,
  CTAN_MACTEX_PKG_URL,
  CTAN_TEXLIVE_UNIX_URL,
  CTAN_TEXLIVE_WINDOWS_URL,
  detectEnvironmentAsync,
  getManagedTexLiveRoot,
  quickDetectEnvironment,
} from "./tex-env.mjs";
import {
  DEFAULT_ZOOM_FACTOR,
  normalizeZoomFactor,
  stepZoomFactor,
  ZOOM_STEP,
} from "./zoom.mjs";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(currentDir, "..");

let mainWindow = null;
let setupWindow = null;
let serverProcess = null;
let serverUrl = null;
let activeInstallChild = null;
let activeInstallAbort = null;
let isInstallingTex = false;
const zoomHandledWindows = new WeakSet();

function getConfigPath() {
  return path.join(app.getPath("userData"), "desktop-config.json");
}

function readDesktopConfig() {
  const defaults = {
    customTexBinDir: null,
    workspaceDir: path.join(os.homedir(), "TeXForge", "workspace"),
    zoomFactor: DEFAULT_ZOOM_FACTOR,
  };

  try {
    const raw = readFileSync(getConfigPath(), "utf8");
    const parsed = JSON.parse(raw);
    return {
      customTexBinDir:
        typeof parsed.customTexBinDir === "string" && parsed.customTexBinDir.trim()
          ? parsed.customTexBinDir.trim()
          : null,
      workspaceDir:
        typeof parsed.workspaceDir === "string" && parsed.workspaceDir.trim()
          ? parsed.workspaceDir.trim()
          : defaults.workspaceDir,
      zoomFactor: normalizeZoomFactor(parsed.zoomFactor),
    };
  } catch {
    return defaults;
  }
}

function writeDesktopConfig(nextConfig) {
  mkdirSync(path.dirname(getConfigPath()), { recursive: true });
  writeFileSync(getConfigPath(), JSON.stringify(nextConfig, null, 2), "utf8");
}

function applyZoomFactor(nextFactor) {
  const config = readDesktopConfig();
  const factor = normalizeZoomFactor(nextFactor);

  if (config.zoomFactor !== factor) {
    config.zoomFactor = factor;
    writeDesktopConfig(config);
  }

  for (const win of [mainWindow, setupWindow]) {
    if (win && !win.isDestroyed()) {
      win.webContents.setZoomFactor(factor);
      win.webContents.send("texforge:zoom-changed", { factor });
    }
  }

  return factor;
}

function attachZoomHandlers(win) {
  if (zoomHandledWindows.has(win)) {
    return;
  }
  zoomHandledWindows.add(win);

  const syncWindowZoom = () => {
    if (win.isDestroyed()) {
      return;
    }
    const factor = readDesktopConfig().zoomFactor;
    win.webContents.setZoomFactor(factor);
    void win.webContents.setVisualZoomLevelLimits(1, 1);
  };

  win.webContents.on("dom-ready", syncWindowZoom);
  win.webContents.on("did-finish-load", syncWindowZoom);

  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || input.alt) {
      return;
    }

    const modifierPressed =
      process.platform === "darwin" ? input.meta : input.control;
    if (!modifierPressed) {
      return;
    }

    const isZoomIn =
      input.key === "+" ||
      input.key === "=" ||
      input.code === "NumpadAdd";
    const isZoomOut =
      input.key === "-" ||
      input.key === "_" ||
      input.code === "NumpadSubtract";
    const isZoomReset = input.key === "0" || input.code === "Numpad0";

    if (isZoomIn) {
      event.preventDefault();
      applyZoomFactor(stepZoomFactor(readDesktopConfig().zoomFactor, ZOOM_STEP));
    } else if (isZoomOut) {
      event.preventDefault();
      applyZoomFactor(stepZoomFactor(readDesktopConfig().zoomFactor, -ZOOM_STEP));
    } else if (isZoomReset) {
      event.preventDefault();
      applyZoomFactor(DEFAULT_ZOOM_FACTOR);
    }
  });
}

function getAppBundleDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "app-bundle");
  }
  return path.join(desktopRoot, "app-bundle");
}

function getWindowIconPath() {
  const candidate = path.join(desktopRoot, "build", "icon.png");
  return existsSync(candidate) ? candidate : undefined;
}

function findAvailablePort(startPort, host = "127.0.0.1") {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on("error", (error) => {
      if (error.code === "EADDRINUSE" && startPort < 3900) {
        resolve(findAvailablePort(startPort + 1, host));
      } else {
        reject(error);
      }
    });
    probe.listen(startPort, host, () => {
      const address = probe.address();
      const port =
        typeof address === "object" && address ? address.port : startPort;
      probe.close(() => resolve(port));
    });
  });
}

async function waitForServer(url, child, timeoutMs = 25000) {
  let settled = false;
  let stdoutReadyResolve = null;

  const stdoutReadyPromise = new Promise((resolve) => {
    stdoutReadyResolve = resolve;
  });

  const onStdout = (chunk) => {
    if (chunk.toString().includes("Ready")) {
      stdoutReadyResolve?.(true);
    }
  };

  const onExit = () => {
    stdoutReadyResolve?.(false);
  };

  child.stdout?.on("data", onStdout);
  child.once("exit", onExit);

  const pollPromise = (async () => {
    const deadline = Date.now() + timeoutMs;
    while (!settled && Date.now() < deadline) {
      if (child.exitCode !== null) {
        return false;
      }
      try {
        const response = await fetch(`${url}/icon.svg`, {
          signal: AbortSignal.timeout(1500),
        });
        if (response.ok) {
          return true;
        }
      } catch {
        // Server still booting
      }
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    return false;
  })();

  try {
    const result = await Promise.race([stdoutReadyPromise, pollPromise]);
    return result;
  } finally {
    settled = true;
    child.stdout?.off("data", onStdout);
    child.off("exit", onExit);
  }
}

function stopEmbeddedServer() {
  if (!serverProcess) {
    return;
  }

  try {
    serverProcess.kill();
  } catch {
    // Already exited
  }
  serverProcess = null;
  serverUrl = null;
}

async function startEmbeddedServer(config, envReport) {
  stopEmbeddedServer();

  const bundleDir = getAppBundleDir();
  const serverEntry = path.join(bundleDir, "server.js");
  if (!existsSync(serverEntry)) {
    throw new Error(
      `Standalone Next.js server not found at ${serverEntry}. Run prepare-bundle first.`
    );
  }

  mkdirSync(config.workspaceDir, { recursive: true });
  const host = "127.0.0.1";
  const port = await findAvailablePort(3000, host);
  const url = `http://${host}:${port}`;

  const child = spawn(process.execPath, [serverEntry], {
    cwd: bundleDir,
    env: {
      ...envReport.enrichedEnv,
      ELECTRON_RUN_AS_NODE: "1",
      HOSTNAME: host,
      NODE_ENV: "production",
      PORT: String(port),
      WORKSPACE_DIR: config.workspaceDir,
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  let recentStderr = "";
  child.stderr.on("data", (chunk) => {
    recentStderr = (recentStderr + chunk.toString()).slice(-2000);
  });

  child.on("exit", () => {
    if (serverProcess === child) {
      serverProcess = null;
      serverUrl = null;
    }
  });

  serverProcess = child;
  serverUrl = url;

  const ready = await waitForServer(url, child);
  if (!ready) {
    throw new Error(
      `TeXForge server failed to respond on ${url}${recentStderr ? `\n\n${recentStderr}` : ""}`
    );
  }

  return url;
}

async function getSetupPayload() {
  const config = readDesktopConfig();
  const env = await detectEnvironmentAsync({
    customTexBinDir: config.customTexBinDir,
  });
  return {
    env: {
      customTexBinDir: env.customTexBinDir,
      detectedTexBin: env.detectedTexBin,
      fullReady: env.fullReady,
      installInfo: env.installInfo,
      platform: env.platform,
      texReady: env.texReady,
      tools: env.tools,
    },
    workspaceDir: config.workspaceDir,
  };
}

function sendSetupLog(text) {
  if (setupWindow && !setupWindow.isDestroyed()) {
    setupWindow.webContents.send("texforge:install-log", { text });
  }
}

function sendSetupState(running, state = null) {
  if (setupWindow && !setupWindow.isDestroyed()) {
    setupWindow.webContents.send("texforge:install-state", { running, state });
  }
}

async function downloadFileWithProgress(url, destinationPath, abortSignal) {
  sendSetupLog(`Downloading ${url}...\n`);
  const response = await fetch(url, {
    redirect: "follow",
    signal: abortSignal,
  });

  if (!response.ok || !response.body) {
    throw new Error(`Download failed with HTTP ${response.status}`);
  }

  const totalBytes = Number(response.headers.get("content-length") || 0);
  let downloadedBytes = 0;
  let lastLoggedPercent = -1;

  const nodeStream = Readable.fromWeb(response.body);
  nodeStream.on("data", (chunk) => {
    downloadedBytes += chunk.length;
    if (totalBytes > 0) {
      const percent = Math.floor((downloadedBytes / totalBytes) * 100);
      if (percent >= lastLoggedPercent + 5) {
        lastLoggedPercent = percent;
        const downloadedMb = (downloadedBytes / (1024 * 1024)).toFixed(1);
        const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
        sendSetupLog(`  Progress: ${percent}% (${downloadedMb} / ${totalMb} MB)\n`);
      }
    }
  });

  await pipeline(nodeStream, createWriteStream(destinationPath));
  sendSetupLog(`Download complete: ${destinationPath}\n`);
}

async function runFullTexInstall() {
  if (isInstallingTex) {
    return;
  }

  isInstallingTex = true;
  activeInstallAbort = new AbortController();
  sendSetupState(true);

  try {
    if (process.platform === "win32") {
      const workDir = path.join(os.tmpdir(), "texforge-texlive-install");
      mkdirSync(workDir, { recursive: true });
      const installerPath = path.join(workDir, "install-tl-windows.exe");
      const profilePath = path.join(workDir, "texlive.profile");
      const targetRoot = getManagedTexLiveRoot("win32");

      writeFileSync(profilePath, buildTexLiveFullProfile(targetRoot), "utf8");
      await downloadFileWithProgress(
        CTAN_TEXLIVE_WINDOWS_URL,
        installerPath,
        activeInstallAbort.signal
      );

      sendSetupLog(
        `\nStarting Full TeX Live (scheme-full) installation into:\n  ${targetRoot}\n` +
          `This downloads and configures all CTAN packages (~5 GB) and typically takes 20–45 minutes.\n\n`
      );

      await new Promise((resolve, reject) => {
        const child = spawn(
          installerPath,
          ["--no-gui", `--profile=${profilePath}`],
          {
            cwd: workDir,
            windowsHide: true,
          }
        );
        activeInstallChild = child;

        child.stdout.on("data", (chunk) => sendSetupLog(chunk.toString()));
        child.stderr.on("data", (chunk) => sendSetupLog(chunk.toString()));
        child.on("error", reject);
        child.on("close", (code) => {
          activeInstallChild = null;
          if (code === 0) {
            resolve();
          } else {
            reject(new Error(`TeX Live installer exited with code ${code}`));
          }
        });
      });

      sendSetupLog("\nFull TeX Live installation finished! Re-checking tools...\n");
    } else if (process.platform === "darwin") {
      const downloadsDir = app.getPath("downloads");
      const pkgPath = path.join(downloadsDir, "MacTeX.pkg");

      await downloadFileWithProgress(
        CTAN_MACTEX_PKG_URL,
        pkgPath,
        activeInstallAbort.signal
      );

      sendSetupLog(
        "\nOpening official macOS MacTeX Installer...\n" +
          "Complete the macOS installation wizard, then click 'Re-check Detection' above.\n"
      );
      await shell.openPath(pkgPath);
    } else {
      const workDir = path.join(os.tmpdir(), "texforge-texlive-install");
      mkdirSync(workDir, { recursive: true });
      const tarPath = path.join(workDir, "install-tl-unx.tar.gz");
      const profilePath = path.join(workDir, "texlive.profile");
      const targetRoot = getManagedTexLiveRoot("linux");

      writeFileSync(profilePath, buildTexLiveFullProfile(targetRoot), "utf8");
      await downloadFileWithProgress(
        CTAN_TEXLIVE_UNIX_URL,
        tarPath,
        activeInstallAbort.signal
      );

      sendSetupLog(
        `\nExtracting installer and running Full TeX Live (scheme-full) into ${targetRoot}...\n`
      );

      await new Promise((resolve, reject) => {
        const child = spawn(
          "sh",
          [
            "-c",
            `tar -xzf "${tarPath}" -C "${workDir}" && "${workDir}"/install-tl-*/install-tl --no-interaction --profile="${profilePath}"`,
          ],
          { cwd: workDir }
        );
        activeInstallChild = child;

        child.stdout.on("data", (chunk) => sendSetupLog(chunk.toString()));
        child.stderr.on("data", (chunk) => sendSetupLog(chunk.toString()));
        child.on("error", reject);
        child.on("close", (code) => {
          activeInstallChild = null;
          if (code === 0) {
            resolve();
          } else {
            reject(new Error(`TeX Live installer exited with code ${code}`));
          }
        });
      });

      sendSetupLog("\nFull TeX Live installation finished! Re-checking tools...\n");
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    sendSetupLog(`\nInstallation stopped: ${message}\n`);
  } finally {
    isInstallingTex = false;
    activeInstallAbort = null;
    activeInstallChild = null;
    sendSetupState(false, await getSetupPayload());
  }
}

function buildAppMenu() {
  const isMac = process.platform === "darwin";

  const template = [
    ...(isMac ? [{ role: "appMenu" }] : []),
    {
      label: "File",
      submenu: [
        {
          label:
            process.platform === "darwin"
              ? "Open Workspace Folder in Finder"
              : process.platform === "win32"
                ? "Open Workspace Folder in Explorer"
                : "Open Workspace Folder",
          click: () => {
            const config = readDesktopConfig();
            mkdirSync(config.workspaceDir, { recursive: true });
            void shell.openPath(config.workspaceDir);
          },
        },
        {
          label: "Choose Workspace Folder...",
          click: async () => {
            const picked = await dialog.showOpenDialog({
              properties: ["openDirectory", "createDirectory"],
              title: "Choose TeXForge Workspace Folder",
            });
            if (picked.canceled || !picked.filePaths[0]) {
              return;
            }
            const config = readDesktopConfig();
            config.workspaceDir = picked.filePaths[0];
            writeDesktopConfig(config);
            await openMainWorkbench(true);
          },
        },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    { role: "editMenu" },
    {
      label: "TeX",
      submenu: [
        {
          label: "LaTeX Environment & Full Installer...",
          click: () => openSetupWindow(),
        },
        {
          label: "Restart Embedded Server",
          click: () => void openMainWorkbench(true),
        },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        {
          label: "Actual Size",
          accelerator: "CmdOrCtrl+0",
          click: () => applyZoomFactor(DEFAULT_ZOOM_FACTOR),
        },
        {
          label: "Zoom In",
          accelerator: "CmdOrCtrl+Plus",
          click: () =>
            applyZoomFactor(
              stepZoomFactor(readDesktopConfig().zoomFactor, ZOOM_STEP)
            ),
        },
        {
          label: "Zoom Out",
          accelerator: "CmdOrCtrl+-",
          click: () =>
            applyZoomFactor(
              stepZoomFactor(readDesktopConfig().zoomFactor, -ZOOM_STEP)
            ),
        },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Help",
      submenu: [
        {
          label: "TeXForge on GitHub",
          click: () =>
            void shell.openExternal("https://github.com/MRiechmann1/texforge"),
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function openSetupWindow() {
  if (setupWindow && !setupWindow.isDestroyed()) {
    setupWindow.focus();
    return;
  }

  setupWindow = new BrowserWindow({
    width: 720,
    height: 660,
    minWidth: 620,
    minHeight: 560,
    backgroundColor: "#0f1318",
    title: "TeXForge — LaTeX Setup",
    icon: getWindowIconPath(),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(currentDir, "preload.cjs"),
    },
  });

  attachZoomHandlers(setupWindow);
  setupWindow.loadFile(path.join(currentDir, "setup.html"));
  setupWindow.on("closed", () => {
    setupWindow = null;
  });
}

function ensureMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow;
  }

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: "#0f1318",
    title: "TeXForge",
    icon: getWindowIconPath(),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(currentDir, "preload.cjs"),
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://127.0.0.1:") || url.startsWith("http://localhost:")) {
      return { action: "allow" };
    }
    void shell.openExternal(url);
    return { action: "deny" };
  });

  attachZoomHandlers(mainWindow);

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  return mainWindow;
}

async function openMainWorkbench(forceRestart = false, predetectedEnv = null) {
  const config = readDesktopConfig();
  const envReport =
    predetectedEnv ??
    quickDetectEnvironment({
      customTexBinDir: config.customTexBinDir,
    });

  const needsServerStart = forceRestart || !serverUrl;
  const win = ensureMainWindow();

  if (needsServerStart) {
    void win.loadFile(path.join(currentDir, "loading.html"));
    await startEmbeddedServer(config, envReport);
  }

  if (win.isDestroyed()) {
    return;
  }

  await win.loadURL(serverUrl);
  win.focus();
}

function registerIpcHandlers() {
  ipcMain.handle("texforge:get-setup-state", () => getSetupPayload());
  ipcMain.handle("texforge:recheck-env", () => getSetupPayload());

  ipcMain.handle("texforge:choose-tex-bin", async () => {
    const picked = await dialog.showOpenDialog({
      properties: ["openDirectory"],
      title: "Select TeX bin directory (containing latexmk / pdflatex)",
    });
    if (picked.canceled || !picked.filePaths[0]) {
      return null;
    }
    const config = readDesktopConfig();
    config.customTexBinDir = picked.filePaths[0];
    writeDesktopConfig(config);
    return getSetupPayload();
  });

  ipcMain.handle("texforge:choose-workspace", async () => {
    const picked = await dialog.showOpenDialog({
      properties: ["openDirectory", "createDirectory"],
      title: "Select TeXForge Workspace Folder",
    });
    if (picked.canceled || !picked.filePaths[0]) {
      return null;
    }
    const config = readDesktopConfig();
    config.workspaceDir = picked.filePaths[0];
    writeDesktopConfig(config);
    return getSetupPayload();
  });

  ipcMain.handle("texforge:install-full-tex", async () => {
    await runFullTexInstall();
    return getSetupPayload();
  });

  ipcMain.handle("texforge:cancel-tex-install", () => {
    activeInstallAbort?.abort();
    if (activeInstallChild) {
      try {
        activeInstallChild.kill();
      } catch {}
    }
    return true;
  });

  ipcMain.handle("texforge:open-external", (_event, url) => {
    if (typeof url === "string" && /^https?:\/\//i.test(url)) {
      return shell.openExternal(url);
    }
    return undefined;
  });

  ipcMain.handle("texforge:open-folder", async (_event, projectPath = "") => {
    const config = readDesktopConfig();
    mkdirSync(config.workspaceDir, { recursive: true });

    const normalizedSubPath =
      typeof projectPath === "string"
        ? projectPath.trim().replaceAll("\\", "/").replace(/^\/+/, "")
        : "";
    const resolvedRoot = path.resolve(config.workspaceDir);
    const targetDir = path.resolve(resolvedRoot, normalizedSubPath);
    const relative = path.relative(resolvedRoot, targetDir);

    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      return { error: "Folder path escapes the workspace root.", ok: false };
    }

    if (!existsSync(targetDir)) {
      return { error: "Folder does not exist.", ok: false };
    }

    const openError = await shell.openPath(targetDir);
    if (openError) {
      return { error: openError, ok: false };
    }

    return { ok: true, path: targetDir };
  });

  ipcMain.handle("texforge:get-zoom-factor", () => {
    return readDesktopConfig().zoomFactor;
  });

  ipcMain.handle("texforge:set-zoom-factor", (_event, factor) => {
    return applyZoomFactor(factor);
  });

  ipcMain.handle("texforge:step-zoom", (_event, delta) => {
    return applyZoomFactor(stepZoomFactor(readDesktopConfig().zoomFactor, delta));
  });

  ipcMain.handle("texforge:reset-zoom", () => {
    return applyZoomFactor(DEFAULT_ZOOM_FACTOR);
  });

  ipcMain.handle("texforge:continue-workbench", async () => {
    await openMainWorkbench(true);
    if (setupWindow && !setupWindow.isDestroyed()) {
      setupWindow.close();
    }
    return true;
  });
}

app.whenReady().then(async () => {
  buildAppMenu();
  registerIpcHandlers();

  const config = readDesktopConfig();
  const quickEnv = quickDetectEnvironment({
    customTexBinDir: config.customTexBinDir,
  });
  if (!quickEnv.texReady) {
    openSetupWindow();
    return;
  }

  try {
    await openMainWorkbench(true, quickEnv);
  } catch (error) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
    dialog.showErrorBox(
      "TeXForge Startup Error",
      error instanceof Error ? error.message : String(error)
    );
    openSetupWindow();
  }
});

app.on("activate", () => {
  if (!mainWindow && !setupWindow) {
    void openMainWorkbench(false);
  }
});

app.on("before-quit", () => {
  activeInstallAbort?.abort();
  if (activeInstallChild) {
    try {
      activeInstallChild.kill();
    } catch {}
  }
  stopEmbeddedServer();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

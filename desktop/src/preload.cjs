const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("texforgeDesktop", {
  getSetupState: () => ipcRenderer.invoke("texforge:get-setup-state"),
  recheckEnvironment: () => ipcRenderer.invoke("texforge:recheck-env"),
  chooseTexBinFolder: () => ipcRenderer.invoke("texforge:choose-tex-bin"),
  chooseWorkspaceFolder: () => ipcRenderer.invoke("texforge:choose-workspace"),
  installFullTex: () => ipcRenderer.invoke("texforge:install-full-tex"),
  cancelTexInstall: () => ipcRenderer.invoke("texforge:cancel-tex-install"),
  openExternalUrl: (url) => ipcRenderer.invoke("texforge:open-external", url),
  openFolder: (projectPath) => ipcRenderer.invoke("texforge:open-folder", projectPath),
  getZoomFactor: () => ipcRenderer.invoke("texforge:get-zoom-factor"),
  setZoomFactor: (factor) => ipcRenderer.invoke("texforge:set-zoom-factor", factor),
  stepZoom: (delta) => ipcRenderer.invoke("texforge:step-zoom", delta),
  resetZoom: () => ipcRenderer.invoke("texforge:reset-zoom"),
  onZoomChanged: (listener) => {
    const handler = (_event, payload) => listener(payload);
    ipcRenderer.on("texforge:zoom-changed", handler);
    return () => ipcRenderer.removeListener("texforge:zoom-changed", handler);
  },
  continueToWorkbench: () => ipcRenderer.invoke("texforge:continue-workbench"),
  onInstallLog: (listener) => {
    const handler = (_event, payload) => listener(payload);
    ipcRenderer.on("texforge:install-log", handler);
    return () => ipcRenderer.removeListener("texforge:install-log", handler);
  },
  onInstallState: (listener) => {
    const handler = (_event, payload) => listener(payload);
    ipcRenderer.on("texforge:install-state", handler);
    return () => ipcRenderer.removeListener("texforge:install-state", handler);
  },
});

let lastWheelZoomAt = 0;

window.addEventListener(
  "wheel",
  (event) => {
    if ((!event.ctrlKey && !event.metaKey) || event.altKey) {
      return;
    }

    if (event.deltaY === 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    const now = Date.now();
    if (now - lastWheelZoomAt < 65) {
      return;
    }

    lastWheelZoomAt = now;
    const delta = event.deltaY < 0 ? 0.1 : -0.1;
    void ipcRenderer.invoke("texforge:step-zoom", delta);
  },
  { capture: true, passive: false }
);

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

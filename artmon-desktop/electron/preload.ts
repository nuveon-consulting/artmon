import { contextBridge, ipcRenderer } from "electron";
import type {
  ExportRequest,
  ExportResult,
  HistoryQuery,
  HistoryView,
  LoginResult,
  ThemePreference,
  ThemeState,
  UpdateStatus,
} from "./types.js";

function applyResolvedTheme(resolved: ThemeState["resolved"]): void {
  document.documentElement.classList.toggle("dark", resolved === "dark");
  document.documentElement.style.colorScheme = resolved;
}

function applyAppVersion(version: string): void {
  const writeVersion = (): boolean => {
    const node = document.querySelector(".artmon-boot-version");
    if (!node) {
      return false;
    }
    node.textContent = version;
    return true;
  };
  if (writeVersion()) {
    return;
  }
  const observer = new MutationObserver(() => {
    if (writeVersion()) {
      observer.disconnect();
    }
  });
  observer.observe(document, { childList: true, subtree: true });
}

function whenDocumentElement(callback: () => void): void {
  if (document.documentElement) {
    callback();
    return;
  }
  const observer = new MutationObserver(() => {
    if (document.documentElement) {
      observer.disconnect();
      callback();
    }
  });
  observer.observe(document, { childList: true });
}

const initialTheme = ipcRenderer.sendSync("artmon:theme-state-sync") as ThemeState;
const appVersion = ipcRenderer.sendSync("artmon:app-version-sync") as string;
whenDocumentElement(() => {
  applyResolvedTheme(initialTheme.resolved);
  applyAppVersion(appVersion);
});

contextBridge.exposeInMainWorld("artmon", {
  startup: (): Promise<HistoryView> => ipcRenderer.invoke("artmon:startup"),
  query: (range: HistoryQuery): Promise<HistoryView> => ipcRenderer.invoke("artmon:query", range),
  exportHistory: (request: ExportRequest): Promise<ExportResult> => ipcRenderer.invoke("artmon:export-history", request),
  beginLogin: (): Promise<LoginResult> => ipcRenderer.invoke("artmon:begin-login"),
  checkLogin: (): Promise<LoginResult> => ipcRenderer.invoke("artmon:check-login"),
  refresh: (): Promise<HistoryView> => ipcRenderer.invoke("artmon:refresh"),
  downloadPublicHistory: (): Promise<HistoryView> => ipcRenderer.invoke("artmon:download-public-history"),
  updateStatus: (): Promise<UpdateStatus> => ipcRenderer.invoke("artmon:update-status"),
  checkForUpdate: (): Promise<UpdateStatus> => ipcRenderer.invoke("artmon:check-update"),
  installUpdate: (): Promise<UpdateStatus> => ipcRenderer.invoke("artmon:install-update"),
  dismissUpdate: (): Promise<UpdateStatus> => ipcRenderer.invoke("artmon:dismiss-update"),
  openReleases: (): Promise<void> => ipcRenderer.invoke("artmon:open-releases"),
  onUpdateChanged: (listener: (status: UpdateStatus) => void): (() => void) => {
    const wrapped = (_event: unknown, status: UpdateStatus) => {
      listener(status);
    };
    ipcRenderer.on("artmon:update-changed", wrapped);
    return () => {
      ipcRenderer.removeListener("artmon:update-changed", wrapped);
    };
  },
  appVersion: (): string => appVersion,
  themeState: (): Promise<ThemeState> => ipcRenderer.invoke("artmon:theme-state"),
  setTheme: (preference: ThemePreference): Promise<ThemeState> => ipcRenderer.invoke("artmon:set-theme", preference),
  onThemeChanged: (listener: (state: ThemeState) => void): (() => void) => {
    const wrapped = (_event: unknown, state: ThemeState) => {
      applyResolvedTheme(state.resolved);
      listener(state);
    };
    ipcRenderer.on("artmon:theme-changed", wrapped);
    return () => {
      ipcRenderer.removeListener("artmon:theme-changed", wrapped);
    };
  },
});

import path from "node:path";
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from "electron";
import { AuthSession } from "./auth.js";
import { refreshHeldUnitPrices } from "./collect.js";
import { ArtmonDb } from "./db.js";
import {
  defaultExportFileName,
  isExportFormat,
  isHistoryQuery,
  writeHistoryExport,
} from "./export.js";
import { appIconPath, applyDockIcon } from "./icon.js";
import { configureLog, logError, logInfo } from "./log.js";
import { isThemePreference, readThemePreference, writeThemePreference } from "./preferences.js";
import { refreshPublicMarketHistory } from "./public-history.js";
import { defaultRange, queryHistory } from "./query.js";
import type {
  ExportFormat,
  ExportResult,
  HistoryQuery,
  ResolvedTheme,
  ThemePreference,
  ThemeState,
  UpdateStatus,
} from "./types.js";
import { AppUpdater, UPDATE_FEED_FILE, configureUpdateFeed, readUpdateFeedFile, releasesPageUrl } from "./update.js";

let db: ArtmonDb | null = null;
let auth: AuthSession | null = null;
let updater: AppUpdater | null = null;
let range = defaultRange();
let publicHistoryError = "";

function databasePath(): string {
  return path.join(app.getPath("userData"), "artmon.sqlite");
}

function preferencesPath(): string {
  return path.join(app.getPath("userData"), "artmon-preferences.json");
}

function logDirectory(): string {
  return app.getPath("userData");
}

function resolvedTheme(): ResolvedTheme {
  return nativeTheme.shouldUseDarkColors ? "dark" : "light";
}

function currentThemeState(): ThemeState {
  return {
    preference: readThemePreference(preferencesPath()),
    resolved: resolvedTheme(),
  };
}

function applyThemePreference(preference: ThemePreference): void {
  switch (preference) {
    case "system":
      nativeTheme.themeSource = "system";
      break;
    case "light":
      nativeTheme.themeSource = "light";
      break;
    case "dark":
      nativeTheme.themeSource = "dark";
      break;
    default: {
      const exhaustive: never = preference;
      throw new Error(`Unhandled theme preference: ${exhaustive}`);
    }
  }
  syncWindowBackgrounds();
}

function windowBackground(resolved: ResolvedTheme): string {
  switch (resolved) {
    case "light":
      return "#ffffff";
    case "dark":
      return "#252525";
    default: {
      const exhaustive: never = resolved;
      throw new Error(`Unhandled resolved theme: ${exhaustive}`);
    }
  }
}

function syncWindowBackgrounds(): void {
  const background = windowBackground(resolvedTheme());
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.webContents.getURL().includes("index.html")) {
      window.setBackgroundColor(background);
    }
  }
}

function broadcastTheme(state: ThemeState): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send("artmon:theme-changed", state);
  }
}

function broadcastUpdate(status: UpdateStatus): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send("artmon:update-changed", status);
  }
}

function currentUpdater(): AppUpdater {
  if (!updater) {
    throw new Error("artmon is not ready");
  }
  return updater;
}

async function exportHistory(sender: Electron.WebContents, request: unknown): Promise<ExportResult> {
  if (!db) {
    throw new Error("artmon is not ready");
  }
  if (!isExportRequest(request)) {
    throw new Error("Export needs a format and a date range");
  }
  const window = BrowserWindow.fromWebContents(sender);
  const options = {
    title: "Export artmon history",
    defaultPath: path.join(app.getPath("documents"), defaultExportFileName(request.format)),
    filters: exportFilters(request.format),
  };
  const save = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
  if (save.canceled || !save.filePath) {
    return emptyExportResult(true);
  }
  try {
    const written = writeHistoryExport(db, { fromDate: request.fromDate, toDate: request.toDate }, request.format, save.filePath);
    logInfo("history exported", {
      format: request.format,
      tables: written.tableCount,
      rows: written.rowCount,
    });
    return {
      canceled: false,
      format: request.format,
      fileName: path.basename(save.filePath),
      tableCount: written.tableCount,
      rowCount: written.rowCount,
      error: "",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Export failed";
    logError("history export failed", { format: request.format, error: message });
    return {
      ...emptyExportResult(false),
      format: request.format,
      error: message,
    };
  }
}

function isExportRequest(value: unknown): value is { format: ExportFormat; fromDate: string; toDate: string } {
  if (!value || typeof value !== "object") {
    return false;
  }
  const request = value as { format?: unknown; fromDate?: unknown; toDate?: unknown };
  return isExportFormat(request.format) && isHistoryQuery({ fromDate: request.fromDate, toDate: request.toDate });
}

function exportFilters(format: ExportFormat): Electron.FileFilter[] {
  switch (format) {
    case "xlsx":
      return [{ name: "Excel workbook", extensions: ["xlsx"] }];
    case "csv":
      return [{ name: "CSV archive", extensions: ["zip"] }];
    default: {
      const exhaustive: never = format;
      throw new Error(`Unhandled export format: ${exhaustive}`);
    }
  }
}

function emptyExportResult(canceled: boolean): ExportResult {
  return {
    canceled,
    format: "",
    fileName: "",
    tableCount: 0,
    rowCount: 0,
    error: "",
  };
}

function currentView() {
  if (!db || !auth) {
    throw new Error("artmon is not ready");
  }
  return queryHistory(
    db,
    range,
    auth.loginStep(),
    auth.isActive(),
    auth.lastError(),
    publicHistoryError,
    auth.isCollecting(),
    auth.collectionStatus(),
  );
}

async function refreshStoredPublicMarketHistory(): Promise<void> {
  if (!db) {
    return;
  }
  publicHistoryError = await refreshPublicMarketHistory(db, new Date().toISOString());
}

async function refreshStoredUnitPrices(): Promise<void> {
  if (!db) {
    return;
  }
  const snapshot = db.latestSnapshot();
  if (!snapshot) {
    return;
  }
  try {
    await refreshHeldUnitPrices(db, snapshot.holdings, new Date().toISOString());
  } catch {
    // Existing SQLite history still opens if public unit prices are unavailable.
  }
}

async function refreshPublicHistory(): Promise<void> {
  await refreshStoredPublicMarketHistory();
  await refreshStoredUnitPrices();
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1280,
    height: 860,
    icon: appIconPath(),
    backgroundColor: windowBackground(resolvedTheme()),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  void window.loadFile(path.join(__dirname, "..", "src", "index.html"));
}

function registerIpc(): void {
  ipcMain.handle("artmon:startup", async () => {
    await refreshPublicHistory();
    return currentView();
  });
  ipcMain.handle("artmon:query", async (_event, next: HistoryQuery) => {
    range = next;
    return currentView();
  });
  ipcMain.handle("artmon:export-history", async (event, request: unknown) => {
    return exportHistory(event.sender, request);
  });
  ipcMain.handle("artmon:begin-login", async () => {
    if (!auth) {
      throw new Error("artmon is not ready");
    }
    return auth.start();
  });
  ipcMain.handle("artmon:check-login", async () => {
    if (!auth) {
      throw new Error("artmon is not ready");
    }
    const result = await auth.check();
    if (result.step === "authenticated" && !result.collecting) {
      await refreshStoredPublicMarketHistory();
    }
    return result;
  });
  ipcMain.handle("artmon:refresh", async () => {
    if (!auth) {
      throw new Error("artmon is not ready");
    }
    try {
      await auth.refresh();
    } catch {
      // History still returns with collectionError set.
    }
    await refreshStoredPublicMarketHistory();
    return currentView();
  });
  ipcMain.handle("artmon:download-public-history", async () => {
    await refreshStoredPublicMarketHistory();
    return currentView();
  });
  ipcMain.handle("artmon:update-status", async () => currentUpdater().status());
  ipcMain.handle("artmon:check-update", async () => currentUpdater().check());
  ipcMain.handle("artmon:install-update", async () => currentUpdater().install());
  ipcMain.handle("artmon:dismiss-update", async () => currentUpdater().dismiss());
  ipcMain.handle("artmon:open-releases", async () => {
    await shell.openExternal(releasesPageUrl());
  });
  ipcMain.handle("artmon:theme-state", async () => currentThemeState());
  ipcMain.on("artmon:theme-state-sync", (event) => {
    event.returnValue = currentThemeState();
  });
  ipcMain.on("artmon:app-version-sync", (event) => {
    event.returnValue = app.getVersion();
  });
  ipcMain.handle("artmon:set-theme", async (_event, preference: unknown) => {
    if (!isThemePreference(preference)) {
      throw new Error("Theme preference must be system, light, or dark");
    }
    writeThemePreference(preferencesPath(), preference);
    applyThemePreference(preference);
    const state = currentThemeState();
    broadcastTheme(state);
    return state;
  });
}

function packagedUpdateFeedPath(): string {
  return path.join(process.resourcesPath, UPDATE_FEED_FILE);
}

process.on("uncaughtException", (error) => {
  logError("uncaught exception", { error: error.message });
});

process.on("unhandledRejection", (reason) => {
  logError("unhandled rejection", {
    error: reason instanceof Error ? reason.message : "rejected",
  });
});

app.whenReady().then(() => {
  configureLog(logDirectory());
  logInfo("app started", { packaged: app.isPackaged, version: app.getVersion() });
  db = new ArtmonDb(databasePath());
  auth = new AuthSession(db);
  applyDockIcon();
  applyThemePreference(readThemePreference(preferencesPath()));
  if (app.isPackaged) {
    configureUpdateFeed(readUpdateFeedFile(packagedUpdateFeedPath()));
  }
  nativeTheme.on("updated", () => {
    syncWindowBackgrounds();
    broadcastTheme(currentThemeState());
  });
  updater = new AppUpdater({
    currentVersion: app.getVersion(),
    packaged: app.isPackaged,
    platform: process.platform,
    arch: process.arch,
    execPath: app.getPath("exe"),
    pid: process.pid,
    tempDir: app.getPath("temp"),
    quit: () => {
      app.quit();
    },
  });
  updater.onChange(broadcastUpdate);
  app.on("browser-window-focus", () => {
    void updater?.checkIfDue();
  });
  registerIpc();
  createWindow();
  updater.start();
});

app.on("window-all-closed", () => {
  logInfo("app stopping");
  if (process.platform !== "darwin") {
    updater?.stop();
    void auth?.close();
    db?.close();
    app.quit();
  }
});

app.on("before-quit", () => {
  updater?.stop();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
  void updater?.checkIfDue();
});

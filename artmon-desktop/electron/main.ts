import path from "node:path";
import { app, BrowserWindow, ipcMain } from "electron";
import { AuthSession } from "./auth.js";
import { refreshHeldUnitPrices } from "./collect.js";
import { refreshCpi } from "./cpi.js";
import { ArtmonDb } from "./db.js";
import { defaultRange, queryHistory } from "./query.js";
import type { HistoryQuery } from "./types.js";

let db: ArtmonDb | null = null;
let auth: AuthSession | null = null;
let range = defaultRange();

function databasePath(): string {
  return path.join(app.getPath("userData"), "artmon.sqlite");
}

function currentView() {
  if (!db || !auth) {
    throw new Error("artmon is not ready");
  }
  return queryHistory(db, range, auth.loginStep(), auth.isActive(), auth.lastError());
}

async function refreshStoredCpi(): Promise<void> {
  if (!db) {
    return;
  }
  try {
    await refreshCpi(db, new Date().toISOString());
  } catch {
    // Existing SQLite history still opens if CPI tables are unavailable.
  }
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
  await refreshStoredCpi();
  await refreshStoredUnitPrices();
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1100,
    height: 800,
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
    if (result.step === "authenticated") {
      await refreshStoredCpi();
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
    await refreshStoredCpi();
    return currentView();
  });
}

app.whenReady().then(() => {
  db = new ArtmonDb(databasePath());
  auth = new AuthSession(db);
  registerIpc();
  createWindow();
});

app.on("window-all-closed", () => {
  void auth?.close();
  db?.close();
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

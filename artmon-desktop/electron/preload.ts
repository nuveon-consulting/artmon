import { contextBridge, ipcRenderer } from "electron";
import type { HistoryQuery, HistoryView, LoginResult } from "./types.js";

contextBridge.exposeInMainWorld("artmon", {
  startup: (): Promise<HistoryView> => ipcRenderer.invoke("artmon:startup"),
  query: (range: HistoryQuery): Promise<HistoryView> => ipcRenderer.invoke("artmon:query", range),
  beginLogin: (): Promise<LoginResult> => ipcRenderer.invoke("artmon:begin-login"),
  checkLogin: (): Promise<LoginResult> => ipcRenderer.invoke("artmon:check-login"),
  refresh: (): Promise<HistoryView> => ipcRenderer.invoke("artmon:refresh"),
  downloadPublicHistory: (): Promise<HistoryView> => ipcRenderer.invoke("artmon:download-public-history"),
});

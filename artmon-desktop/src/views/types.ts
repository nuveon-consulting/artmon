import type { HistoryQuery, HistoryView, LoginResult } from "../../electron/types.js";

export interface ArtmonBridge {
  startup: () => Promise<HistoryView>;
  query: (range: HistoryQuery) => Promise<HistoryView>;
  beginLogin: () => Promise<LoginResult>;
  checkLogin: () => Promise<LoginResult>;
  refresh: () => Promise<HistoryView>;
  downloadPublicHistory: () => Promise<HistoryView>;
}

declare global {
  interface Window {
    artmon: ArtmonBridge;
  }
}

import type {
  ExportRequest,
  ExportResult,
  HistoryQuery,
  HistoryView,
  LoginResult,
  ThemePreference,
  ThemeState,
  UpdateStatus,
} from "../../electron/types.js";

export interface ArtmonBridge {
  startup: () => Promise<HistoryView>;
  query: (range: HistoryQuery) => Promise<HistoryView>;
  exportHistory: (request: ExportRequest) => Promise<ExportResult>;
  beginLogin: () => Promise<LoginResult>;
  checkLogin: () => Promise<LoginResult>;
  refresh: () => Promise<HistoryView>;
  downloadPublicHistory: () => Promise<HistoryView>;
  updateStatus: () => Promise<UpdateStatus>;
  checkForUpdate: () => Promise<UpdateStatus>;
  installUpdate: () => Promise<UpdateStatus>;
  dismissUpdate: () => Promise<UpdateStatus>;
  openReleases: () => Promise<void>;
  onUpdateChanged: (listener: (status: UpdateStatus) => void) => () => void;
  appVersion: () => string;
  themeState: () => Promise<ThemeState>;
  setTheme: (preference: ThemePreference) => Promise<ThemeState>;
  onThemeChanged: (listener: (state: ThemeState) => void) => () => void;
}

declare global {
  interface Window {
    artmon: ArtmonBridge;
  }
}

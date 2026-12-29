import { BrowserWindow, session } from "electron";
import { dashboardReady, isKeepAliveSuccess } from "./art/client.js";
import { KEEP_ALIVE_PATH, LEGACY_ORIGIN, LOGIN_URL, MEMBER_ORIGIN } from "./art/urls.js";
import type { FetchInit, PortalPage } from "./art/page.js";
import { appIconPath } from "./icon.js";
import { logError, logInfo, logPathOnly } from "./log.js";

const REQUEST_TIMEOUT_MS = 45000;

export class ChromeSession implements PortalPage {
  private window: BrowserWindow | null = null;
  private partition = "";

  async openLogin(): Promise<void> {
    if (this.window && !this.window.isDestroyed()) {
      this.window.show();
      this.window.focus();
      return;
    }
    if (!this.partition) {
      this.partition = `artmon-login-${Date.now()}`;
    }
    this.window = new BrowserWindow({
      width: 1100,
      height: 800,
      icon: appIconPath(),
      title: "ART Member Online",
      webPreferences: {
        partition: this.partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    this.window.on("closed", () => {
      this.window = null;
    });
    await loadLoginPage(this.window);
  }

  isOpen(): boolean {
    return Boolean(this.window && !this.window.isDestroyed());
  }

  async loginState(): Promise<"waiting" | "authenticated" | "denied" | "closed"> {
    if (!this.window || this.window.isDestroyed()) {
      return "closed";
    }
    const text = await this.window.webContents
      .executeJavaScript("document.body ? document.body.innerText : ''", true)
      .catch(() => "");
    const lower = String(text).toLowerCase();
    if (lower.includes("can't access our website") || lower.includes("access denied")) {
      return "denied";
    }
    const url = this.window.webContents.getURL();
    if (isAuthenticatedUrl(url) && (await this.sessionReady())) {
      return "authenticated";
    }
    return "waiting";
  }

  currentPage(): PortalPage {
    if (this.isOpen() || this.partition) {
      return this;
    }
    throw new Error("ART session is not available");
  }

  async ensureCollectionWindow(): Promise<void> {
    if (this.isOpen()) {
      return;
    }
    if (!this.partition) {
      throw new Error("ART session is not available");
    }
    this.window = new BrowserWindow({
      show: false,
      width: 1100,
      height: 800,
      icon: appIconPath(),
      title: "ART Member Online",
      webPreferences: {
        partition: this.partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    this.window.on("closed", () => {
      this.window = null;
    });
    await this.goto(`${MEMBER_ORIGIN}/`);
    await this.waitUntilReady();
  }

  async close(): Promise<void> {
    await this.releaseWindow();
    if (this.partition) {
      await session.fromPartition(this.partition).clearStorageData();
      this.partition = "";
    }
  }

  async releaseWindow(): Promise<void> {
    const window = this.window;
    this.window = null;
    if (window && !window.isDestroyed()) {
      window.destroy();
    }
  }

  async fetchBytes(url: string): Promise<{ ok: boolean; bytes: Uint8Array }> {
    const startedMs = Date.now();
    try {
      if (this.isOpen()) {
        await this.waitUntilReady();
      }
      const response = await this.requireSession().fetch(url, {
        method: "GET",
        credentials: "include",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const bytes = new Uint8Array(await response.arrayBuffer());
      logInfo("art download", {
        path: logPathOnly(url),
        ok: response.ok,
        bytes: bytes.length,
        durationMs: Date.now() - startedMs,
      });
      return { ok: response.ok, bytes };
    } catch (error) {
      logError("art download failed", {
        path: logPathOnly(url),
        error: error instanceof Error ? error.message : "failed",
        durationMs: Date.now() - startedMs,
      });
      throw error;
    }
  }

  async fetch(url: string, init: FetchInit): Promise<{ ok: boolean; text: string }> {
    const startedMs = Date.now();
    try {
      const result = await this.fetchWithoutLog(url, init);
      const requestPath = logPathOnly(url);
      if (!(result.ok && requestPath === KEEP_ALIVE_PATH)) {
        logInfo("art request", {
          method: init.method,
          path: requestPath,
          ok: result.ok,
          durationMs: Date.now() - startedMs,
        });
      }
      return result;
    } catch (error) {
      logError("art request failed", {
        method: init.method,
        path: logPathOnly(url),
        error: error instanceof Error ? error.message : "failed",
        durationMs: Date.now() - startedMs,
      });
      throw error;
    }
  }

  private async fetchWithoutLog(url: string, init: FetchInit): Promise<{ ok: boolean; text: string }> {
    if (this.isOpen()) {
      await this.waitUntilReady();
      try {
        return await this.fetchInPage(url, init);
      } catch (pageError) {
        try {
          return await this.fetchInSession(url, init);
        } catch (sessionError) {
          if (init.method === "GET" && url.startsWith(LEGACY_ORIGIN)) {
            return this.readHtmlPage(url);
          }
          throw pageError instanceof Error ? pageError : sessionError;
        }
      }
    }
    return this.fetchInSession(url, init);
  }

  async goto(url: string): Promise<void> {
    if (!this.isOpen()) {
      return;
    }
    const window = this.requireWindow();
    try {
      await window.loadURL(url);
    } catch (error) {
      if (!isAbortedLoad(error) || window.isDestroyed()) {
        throw error;
      }
    }
  }

  async csrfToken(): Promise<string> {
    if (this.isOpen()) {
      const contents = this.requireWindow().webContents;
      const token = await contents.executeJavaScript(
        `(() => {
          const field = document.querySelector('input[name="__RequestVerificationToken"]');
          return field && "value" in field ? field.value : "";
        })()`,
        true,
      );
      if (typeof token === "string" && token.length > 0) {
        return token;
      }
      const html = await contents.executeJavaScript("document.documentElement.outerHTML", true);
      return tokenFromHtml(String(html));
    }
    const page = await this.fetchInSession(`${MEMBER_ORIGIN}/`, { method: "GET" });
    return tokenFromHtml(page.text);
  }

  private async fetchInPage(url: string, init: FetchInit): Promise<{ ok: boolean; text: string }> {
    const window = this.requireWindow();
    const contents = window.webContents;
    const requestUrl = pageFetchUrl(url, contents.getURL());
    const encoded = await contents.executeJavaScript(
      `(async () => {
        const response = await fetch(${JSON.stringify(requestUrl)}, {
          method: ${JSON.stringify(init.method)},
          headers: ${JSON.stringify(init.headers ?? {})},
          body: ${init.body === undefined ? "undefined" : JSON.stringify(init.body)},
          credentials: "include",
          signal: AbortSignal.timeout(${REQUEST_TIMEOUT_MS}),
        });
        return JSON.stringify({ ok: response.ok, text: await response.text() });
      })()`,
      true,
    );
    return parseFetchResult(encoded);
  }

  private async fetchInSession(url: string, init: FetchInit): Promise<{ ok: boolean; text: string }> {
    const response = await this.requireSession().fetch(url, {
      method: init.method,
      headers: init.headers,
      body: init.body,
      credentials: "include",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return { ok: response.ok, text: await response.text() };
  }

  private async readHtmlPage(url: string): Promise<{ ok: boolean; text: string }> {
    if (!this.isOpen()) {
      return this.fetchInSession(url, { method: "GET" });
    }
    await this.goto(url);
    const html = await this.requireWindow().webContents.executeJavaScript(
      "document.documentElement ? document.documentElement.outerHTML : ''",
      true,
    );
    const text = String(html);
    return { ok: text.length > 0, text };
  }

  private async sessionReady(): Promise<boolean> {
    try {
      const keepAlive = await this.fetchWithoutLog(`${MEMBER_ORIGIN}${KEEP_ALIVE_PATH}`, { method: "GET" });
      if (!(keepAlive.ok && isKeepAliveSuccess(keepAlive.text))) {
        return false;
      }
      return await dashboardReady(this);
    } catch {
      return false;
    }
  }

  private requireWindow(): BrowserWindow {
    if (!this.window || this.window.isDestroyed()) {
      throw new Error("ART login window is not open");
    }
    return this.window;
  }

  private requireSession() {
    if (!this.partition) {
      throw new Error("ART session is not available");
    }
    return session.fromPartition(this.partition);
  }

  private async waitUntilReady(): Promise<void> {
    const window = this.requireWindow();
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (window.isDestroyed()) {
        throw new Error("ART login window was closed");
      }
      if (!window.webContents.isLoading()) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

async function loadLoginPage(window: BrowserWindow): Promise<void> {
  try {
    await window.loadURL(LOGIN_URL);
  } catch (error) {
    if (!isAbortedLoad(error) || window.isDestroyed()) {
      throw error;
    }
  }
  await waitForLoginPage(window);
}

function isAbortedLoad(error: unknown): boolean {
  return error instanceof Error && error.message.includes("ERR_ABORTED");
}

async function waitForLoginPage(window: BrowserWindow): Promise<void> {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (window.isDestroyed()) {
      throw new Error("ART login window was closed");
    }
    const url = window.webContents.getURL();
    if (url.startsWith(MEMBER_ORIGIN) && !window.webContents.isLoading()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("ART login page did not finish loading");
}

function isAuthenticatedUrl(url: string): boolean {
  if (!url.startsWith(MEMBER_ORIGIN) || url.includes("/login") || url.includes("Incapsula")) {
    return false;
  }
  const path = new URL(url).pathname;
  return path === "/" || path.startsWith("/your-account") || path.startsWith("/contributions");
}

function pageFetchUrl(url: string, currentUrl: string): string {
  if (url.startsWith(MEMBER_ORIGIN) && currentUrl.startsWith(MEMBER_ORIGIN)) {
    return url.slice(MEMBER_ORIGIN.length) || "/";
  }
  return url;
}

function parseFetchResult(encoded: unknown): { ok: boolean; text: string } {
  const value = typeof encoded === "string" ? parseEncodedFetch(encoded) : encoded;
  if (!value || typeof value !== "object" || typeof (value as { ok?: unknown }).ok !== "boolean") {
    throw new Error("ART page fetch returned an unexpected result");
  }
  const result = value as { ok: boolean; text?: unknown };
  if (typeof result.text !== "string") {
    throw new Error("ART page fetch returned an unexpected result");
  }
  return { ok: result.ok, text: result.text };
}

function parseEncodedFetch(encoded: string): unknown {
  try {
    return JSON.parse(encoded) as unknown;
  } catch {
    throw new Error("ART page fetch returned an unexpected result");
  }
}

function tokenFromHtml(html: string): string {
  const match = html.match(/name="__RequestVerificationToken"[^>]*value="([^"]+)"/);
  return match?.[1] ?? "";
}

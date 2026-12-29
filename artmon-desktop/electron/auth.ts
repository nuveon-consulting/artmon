import { collectAndStore } from "./collect.js";
import { ChromeSession } from "./chrome.js";
import type { ArtmonDb } from "./db.js";
import { runId } from "./identity.js";
import type { LoginResult, LoginStep } from "./types.js";

export class AuthSession {
  private chrome = new ChromeSession();
  private step: LoginStep = "signed_out";
  private sessionActive = false;
  private collectionError = "";
  private checking = false;

  constructor(private readonly db: ArtmonDb) {}

  loginStep(): LoginStep {
    return this.step;
  }

  isActive(): boolean {
    return this.sessionActive;
  }

  lastError(): string {
    return this.collectionError;
  }

  async start(): Promise<LoginResult> {
    this.collectionError = "";
    try {
      await this.chrome.openLogin();
      this.step = "browser";
      return { step: this.step, error: "", mfaModes: [] };
    } catch (error) {
      return this.fail(error);
    }
  }

  async check(): Promise<LoginResult> {
    if (this.checking) {
      return { step: this.step, error: this.collectionError, mfaModes: [] };
    }
    if (this.step === "authenticated" && this.sessionActive && this.collectionError) {
      this.checking = true;
      try {
        return await this.collectNow();
      } finally {
        this.checking = false;
      }
    }
    if (this.step !== "browser") {
      return { step: this.step, error: this.collectionError, mfaModes: [] };
    }
    this.checking = true;
    try {
      const state = await this.chrome.loginState();
      switch (state) {
        case "waiting":
          return { step: "browser", error: "", mfaModes: [] };
        case "closed":
          return this.fail(new Error("ART login window was closed"));
        case "denied":
          return this.fail(new Error("ART denied access in the login window"));
        case "authenticated":
          this.sessionActive = true;
          this.step = "authenticated";
          await this.chrome.releaseWindow();
          await this.chrome.ensureCollectionWindow();
          return this.collectNow();
        default: {
          const exhaustive: never = state;
          throw new Error(`Unhandled login state: ${exhaustive}`);
        }
      }
    } catch (error) {
      this.sessionActive = false;
      return this.fail(error);
    } finally {
      this.checking = false;
    }
  }

  private async collectNow(): Promise<LoginResult> {
    try {
      const run = await collectAndStore(this.chrome.currentPage(), this.db);
      this.collectionError = run.outcome === "success" ? "" : run.errorMessage;
    } catch (error) {
      this.collectionError = error instanceof Error ? error.message : "Collection failed";
    } finally {
      await this.chrome.releaseWindow();
    }
    return { step: this.step, error: this.collectionError, mfaModes: [] };
  }

  async refresh(): Promise<void> {
    if (!this.sessionActive) {
      throw new Error("Sign in before refreshing");
    }
    try {
      await this.chrome.ensureCollectionWindow();
      const run = await collectAndStore(this.chrome.currentPage(), this.db);
      this.collectionError = run.errorMessage;
    } catch (error) {
      this.collectionError = error instanceof Error ? error.message : "Collection failed";
      if (this.collectionError.toLowerCase().includes("session") || this.collectionError.toLowerCase().includes("login")) {
        this.sessionActive = false;
        this.step = "signed_out";
        await this.chrome.close().catch(() => undefined);
      }
      throw error;
    } finally {
      await this.chrome.releaseWindow();
    }
  }

  async close(): Promise<void> {
    this.sessionActive = false;
    this.step = "signed_out";
    await this.chrome.close();
  }

  private async fail(error: unknown): Promise<LoginResult> {
    const message = error instanceof Error ? error.message : "Authentication failed";
    this.collectionError = message;
    this.sessionActive = false;
    const now = new Date().toISOString();
    this.db.recordRun({
      id: runId(now),
      startedAt: now,
      finishedAt: now,
      outcome: "auth_failure",
      snapshotCount: 0,
      ledgerCount: 0,
      errorClass: "auth_failure",
      errorMessage: message,
      unclassified: [],
    });
    await this.chrome.close().catch(() => undefined);
    this.step = "signed_out";
    return { step: this.step, error: message, mfaModes: [] };
  }
}

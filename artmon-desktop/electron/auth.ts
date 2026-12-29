import { collectAndStore } from "./collect.js";
import { ChromeSession } from "./chrome.js";
import type { ArtmonDb } from "./db.js";
import { runId } from "./identity.js";
import { logError, logInfo } from "./log.js";
import type { LoginResult, LoginStep } from "./types.js";

export class AuthSession {
  private chrome = new ChromeSession();
  private step: LoginStep = "signed_out";
  private sessionActive = false;
  private collectionError = "";
  private checking = false;
  private collecting = false;
  private collectionProgress = "";
  private collectionTask: Promise<void> | null = null;

  constructor(private readonly db: ArtmonDb) {}

  loginStep(): LoginStep {
    return this.step;
  }

  isActive(): boolean {
    return this.sessionActive;
  }

  isCollecting(): boolean {
    return this.collecting;
  }

  collectionStatus(): string {
    return this.collectionProgress;
  }

  lastError(): string {
    return this.collectionError;
  }

  async start(): Promise<LoginResult> {
    this.collectionError = "";
    try {
      await this.chrome.openLogin();
      this.step = "browser";
      logInfo("login window opened");
      return this.result("");
    } catch (error) {
      return this.fail(error);
    }
  }

  async check(): Promise<LoginResult> {
    if (this.collecting) {
      return this.result("");
    }
    if (this.checking) {
      return this.result(this.collectionError);
    }
    if (this.step === "authenticated" && this.sessionActive && this.collectionError) {
      this.checking = true;
      try {
        this.collecting = true;
        void this.collectNow();
        return this.result("");
      } finally {
        this.checking = false;
      }
    }
    if (this.step !== "browser") {
      return this.result(this.collectionError);
    }
    this.checking = true;
    try {
      const state = await this.chrome.loginState();
      switch (state) {
        case "waiting":
          return this.result("");
        case "closed":
          return this.fail(new Error("ART login window was closed"));
        case "denied":
          return this.fail(new Error("ART denied access in the login window"));
        case "authenticated":
          this.sessionActive = true;
          this.step = "authenticated";
          logInfo("login succeeded");
          await this.chrome.releaseWindow();
          await this.chrome.ensureCollectionWindow();
          this.collecting = true;
          void this.collectNow();
          return this.result("");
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
      await this.runCollection();
    } catch {
      // Collection failures stay on the signed-in session and surface as collectionError.
    }
    return this.result(this.collectionError);
  }

  async refresh(): Promise<void> {
    if (!this.sessionActive) {
      throw new Error("Sign in before refreshing");
    }
    if (this.collectionTask) {
      await this.collectionTask;
      return;
    }
    try {
      await this.chrome.ensureCollectionWindow();
      await this.runCollection();
    } catch (error) {
      this.collectionError = error instanceof Error ? error.message : "Collection failed";
      if (this.collectionError.toLowerCase().includes("session") || this.collectionError.toLowerCase().includes("login")) {
        this.sessionActive = false;
        this.step = "signed_out";
        await this.chrome.close().catch(() => undefined);
      }
      throw error;
    }
  }

  async close(): Promise<void> {
    this.sessionActive = false;
    this.step = "signed_out";
    await this.chrome.close();
  }

  private async runCollection(): Promise<void> {
    if (this.collectionTask) {
      await this.collectionTask;
      return;
    }
    this.collecting = true;
    this.collectionError = "";
    this.collectionProgress = "Collecting from ART";
    this.collectionTask = this.collectAndRelease();
    try {
      await this.collectionTask;
    } finally {
      this.collectionTask = null;
      this.collecting = false;
      this.collectionProgress = "";
    }
  }

  private async collectAndRelease(): Promise<void> {
    try {
      const run = await collectAndStore(this.chrome.currentPage(), this.db, {
        onProgress: (message) => {
          this.collectionProgress = message;
        },
      });
      this.collectionError = run.outcome === "success" ? "" : run.errorMessage;
    } catch (error) {
      this.collectionError = error instanceof Error ? error.message : "Collection failed";
      throw error;
    } finally {
      await this.chrome.releaseWindow();
    }
  }

  private async fail(error: unknown): Promise<LoginResult> {
    const message = error instanceof Error ? error.message : "Authentication failed";
    this.collectionError = message;
    this.sessionActive = false;
    logError("login failed", { error: message });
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
    return this.result(message);
  }

  private result(error: string): LoginResult {
    return {
      step: this.step,
      error,
      collecting: this.collecting,
      mfaModes: [],
    };
  }
}

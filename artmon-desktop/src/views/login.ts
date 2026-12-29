import type { LoginStep } from "../../electron/types.js";

export function renderLogin(step: LoginStep, error: string, sessionActive: boolean): string {
  if (sessionActive && step === "authenticated") {
    return `
      <section class="panel">
        <h2>Signed in</h2>
        <p>The Member Online window closes after login. Refresh can reuse this session until the app quits.</p>
        ${error ? `<p class="error">${escapeHtml(error)}</p>` : ""}
        <button id="refresh">Refresh from ART</button>
      </section>
    `;
  }

  switch (step) {
    case "signed_out":
      return `
        <section class="panel">
          <h2>Sign in to ART</h2>
          <p>Open the official Member Online window and complete login there, including any security check and the SMS or email code.</p>
          <button id="open-login" type="button">Open ART login</button>
          ${error ? `<p class="error">${escapeHtml(error)}</p>` : ""}
        </section>
      `;
    case "browser":
      return `
        <section class="panel">
          <h2>Finish signing in</h2>
          <p>Complete ART login in the Member Online window. After login succeeds, that window closes and artmon collects in the background.</p>
          ${error ? `<p class="error">${escapeHtml(error)}</p>` : ""}
        </section>
      `;
    case "authenticated":
      return `
        <section class="panel">
          <h2>Signed in</h2>
          ${error ? `<p class="error">${escapeHtml(error)}</p>` : ""}
          <button id="refresh">Refresh from ART</button>
        </section>
      `;
    default: {
      const exhaustive: never = step;
      throw new Error(`Unhandled login step: ${exhaustive}`);
    }
  }
}

export function bindLogin(handlers: {
  onOpenLogin: () => Promise<void>;
  onRefresh: () => Promise<void>;
}): void {
  document.getElementById("open-login")?.addEventListener("click", () => {
    void handlers.onOpenLogin();
  });
  document.getElementById("refresh")?.addEventListener("click", () => {
    void handlers.onRefresh();
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

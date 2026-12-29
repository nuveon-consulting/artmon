import type { HistoryQuery, HistoryView } from "../electron/types.js";
import { bindLogin, renderLogin } from "./views/login.js";
import { bindCharts } from "./views/charts.js";
import { bindPublicHistory, bindRange, renderHistory } from "./views/history.js";
import "./views/types.js";

let view: HistoryView | null = null;
let range: HistoryQuery = {
  fromDate: "",
  toDate: "",
};
let pollTimer: number | null = null;
let polling = false;

async function boot(): Promise<void> {
  view = await window.artmon.startup();
  range = {
    fromDate: defaultFrom(),
    toDate: new Date().toISOString().slice(0, 10),
  };
  view = await window.artmon.query(range);
  draw();
}

function draw(): void {
  if (!view) {
    return;
  }
  const root = document.getElementById("app");
  if (!root) {
    return;
  }
  root.innerHTML = `
    <header>
      <h1>artmon</h1>
      <p>Australian Retirement Trust history</p>
    </header>
    ${renderLogin(view.loginStep, view.collectionError, view.sessionActive)}
    ${renderHistory(view, range)}
  `;
  bindLogin({
    onOpenLogin: async () => {
      const started = await window.artmon.beginLogin();
      view = await window.artmon.query(range);
      view = {
        ...view,
        loginStep: started.step,
        collectionError: started.error,
        sessionActive: started.step === "authenticated",
      };
      draw();
      startPolling();
    },
    onRefresh: async () => {
      view = await window.artmon.refresh();
      draw();
    },
  });
  bindRange(async (next) => {
    range = next;
    view = await window.artmon.query(next);
    draw();
  });
  bindPublicHistory(async () => {
    view = await window.artmon.downloadPublicHistory();
    draw();
  });
  bindCharts();
}

function startPolling(): void {
  if (pollTimer !== null) {
    return;
  }
  pollTimer = window.setInterval(() => {
    void pollLogin();
  }, 2000);
}

async function pollLogin(): Promise<void> {
  if (!view || (view.loginStep !== "browser" && !(view.sessionActive && !view.snapshot))) {
    stopPolling();
    return;
  }
  if (polling) {
    return;
  }
  polling = true;
  try {
    const result = await window.artmon.checkLogin();
    view = await window.artmon.query(range);
    view = {
      ...view,
      loginStep: result.step,
      collectionError: result.error || view.collectionError,
      sessionActive: result.step === "authenticated",
    };
    draw();
    if (result.step !== "browser" && view.snapshot) {
      stopPolling();
    }
  } finally {
    polling = false;
  }
}

function stopPolling(): void {
  if (pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}

function defaultFrom(): string {
  return "2000-01-01";
}

void boot();

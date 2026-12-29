import type { ArtmonDb } from "./db.js";
import { historyCharts, snapshotView } from "./series.js";
import type { HistoryQuery, HistoryView, LoginStep } from "./types.js";

export function defaultRange(today = new Date()): HistoryQuery {
  const toDate = today.toISOString().slice(0, 10);
  const from = new Date(Date.UTC(today.getUTCFullYear() - 1, today.getUTCMonth(), today.getUTCDate()));
  return { fromDate: from.toISOString().slice(0, 10), toDate };
}

export function queryHistory(
  db: ArtmonDb,
  range: HistoryQuery,
  loginStep: LoginStep,
  sessionActive: boolean,
  collectionError: string,
): HistoryView {
  const snapshot = db.latestSnapshot();
  const snapshotSeries = db.snapshotsInRange(range.fromDate, range.toDate);
  const performance = db.ledgerRows("performance", range.fromDate, range.toDate);
  const fees = db.ledgerRows("fees", range.fromDate, range.toDate);
  const contributions = db.ledgerRows("contributions", range.fromDate, range.toDate);
  const unitPrices = db.unitPricesInRange(range.fromDate, range.toDate);
  const cpiHistory = db.cpiHistory();
  const lastRun = db.latestRun();
  const persistedError =
    lastRun && lastRun.outcome !== "success" && lastRun.errorMessage ? lastRun.errorMessage : "";
  return {
    snapshot: snapshot ? snapshotView(snapshot) : null,
    snapshotSeries: snapshotSeries.map(snapshotView),
    charts: historyCharts(snapshotSeries, fees, contributions, unitPrices, cpiHistory),
    performance,
    fees,
    contributions,
    lastRun,
    loginStep,
    sessionActive,
    collectionError: collectionError || persistedError,
  };
}

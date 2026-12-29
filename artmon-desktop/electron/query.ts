import type { ArtmonDb } from "./db.js";
import { publicHistoryStatus } from "./public-history.js";
import { contributionEarningsSeries, historyCharts, snapshotView } from "./series.js";
import type { HistoryQuery, HistoryView, LoginStep } from "./types.js";

export function defaultRange(today = new Date()): HistoryQuery {
  return { fromDate: "2000-01-01", toDate: today.toISOString().slice(0, 10) };
}

export function queryHistory(
  db: ArtmonDb,
  range: HistoryQuery,
  loginStep: LoginStep,
  sessionActive: boolean,
  collectionError: string,
  publicHistoryError = "",
  collecting = false,
  collectionProgress = "",
): HistoryView {
  const snapshot = db.latestSnapshot();
  const snapshotSeries = db.snapshotsInRange(range.fromDate, range.toDate);
  const performance = db.ledgerRows("performance", range.fromDate, range.toDate);
  const fees = db.ledgerRows("fees", range.fromDate, range.toDate);
  const contributions = db.ledgerRows("contributions", range.fromDate, range.toDate);
  const unitPrices = db.unitPricesInRange(range.fromDate, range.toDate);
  const cpiHistory = db.cpiHistory();
  const cashIndexHistory = db.cashIndexHistory();
  const lastRun = db.latestRun();
  const persistedError =
    lastRun && lastRun.outcome !== "success" && lastRun.errorMessage ? lastRun.errorMessage : "";
  const charts = historyCharts(snapshotSeries, fees, contributions, unitPrices, cpiHistory, cashIndexHistory);
  const snapshotDate = snapshot?.unitPriceDate || snapshot?.balanceDate || range.toDate;
  const historyTo = snapshotDate > range.toDate ? snapshotDate : range.toDate;
  charts.contributionEarnings = contributionEarningsSeries(
    db.ledgerRows("contributions", "2000-01-01", historyTo),
    db.ledgerRows("fees", "2000-01-01", historyTo),
    db.unitPricesInRange("2000-01-01", historyTo),
    snapshot,
    range,
  );
  return {
    snapshot: snapshot ? snapshotView(snapshot) : null,
    snapshotSeries: snapshotSeries.map(snapshotView),
    charts,
    performance,
    fees,
    contributions,
    lastRun,
    loginStep,
    sessionActive,
    collecting,
    collectionProgress: collecting ? collectionProgress : "",
    collectionError: collecting ? "" : collectionError || persistedError,
    contributionCoverage: db.ledgerCoverage("contributions"),
    feeCoverage: db.ledgerCoverage("fees"),
    publicHistory: publicHistoryStatus(db, publicHistoryError),
  };
}

import { isWithdrawalMovement } from "./classify.js";
import type { ArtmonDb } from "./db.js";
import { publicHistoryStatus } from "./public-history.js";
import {
  contributionEarningsSeries,
  cpiAdjustedEarnings,
  cpiAdjustedEarningsReturnRate,
  cpiAdjustedPortfolioValue,
  earningsTrend,
  historyCharts,
  rbaAdjustedEarnings,
  rbaAdjustedEarningsReturnRate,
  snapshotView,
  unitPriceTrend,
} from "./series.js";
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
  const withdrawals = db.ledgerRows("withdrawals", range.fromDate, range.toDate);
  const unitPrices = db.unitPricesInRange(range.fromDate, range.toDate);
  const cpiHistory = db.cpiHistory();
  const cashIndexHistory = db.cashIndexHistory();
  const storedRun = db.latestRun();
  const lastRun = storedRun
    ? {
        ...storedRun,
        unclassified: storedRun.unclassified.filter((row) => !isWithdrawalMovement(row)),
      }
    : null;
  const persistedError =
    lastRun && lastRun.outcome !== "success" && lastRun.errorMessage ? lastRun.errorMessage : "";
  const charts = historyCharts(
    snapshotSeries,
    fees,
    contributions,
    unitPrices,
    cpiHistory,
    cashIndexHistory,
    withdrawals,
  );
  const snapshotDate = snapshot?.unitPriceDate || snapshot?.balanceDate || range.toDate;
  const historyTo = snapshotDate > range.toDate ? snapshotDate : range.toDate;
  const contributionHistory = db.ledgerRows("contributions", "2000-01-01", historyTo);
  const feeHistory = db.ledgerRows("fees", "2000-01-01", historyTo);
  const withdrawalHistory = db.ledgerRows("withdrawals", "2000-01-01", historyTo);
  const unitPriceHistory = db.unitPricesInRange("2000-01-01", historyTo);
  const balanceHistory = db.balanceHistoryInRange("2000-01-01", historyTo);
  charts.contributionEarnings = contributionEarningsSeries(
    contributionHistory,
    feeHistory,
    unitPriceHistory,
    snapshot,
    range,
    { balances: balanceHistory, withdrawals: withdrawalHistory },
  );
  const reconstructedContributionEarnings = contributionEarningsSeries(
    contributionHistory,
    feeHistory,
    unitPriceHistory,
    snapshot,
    range,
    { extrapolate: false, withdrawals: withdrawalHistory },
  );
  const fullContributionEarnings = contributionEarningsSeries(
    contributionHistory,
    feeHistory,
    unitPriceHistory,
    snapshot,
    {
      fromDate: "2000-01-01",
      toDate: historyTo,
    },
    { extrapolate: false, withdrawals: withdrawalHistory },
  );
  charts.reconstructedEarnings = reconstructedContributionEarnings.earnings;
  charts.cpiAdjustedEarnings = cpiAdjustedEarnings(reconstructedContributionEarnings.earnings, cpiHistory);
  charts.cpiPortfolioValue = fullContributionEarnings.total
    .filter((point) => point.date >= range.fromDate && point.date <= range.toDate)
    .map((point) => ({
      date: point.date,
      amount: point.amount,
      hover: `Portfolio value: ${point.amount} AUD`,
    }));
  charts.cpiAdjustedPortfolioValue = cpiAdjustedPortfolioValue(charts.cpiPortfolioValue, cpiHistory);
  const portfolioTrend = unitPriceTrend({ name: "Portfolio value", points: charts.cpiAdjustedPortfolioValue });
  charts.cpiAdjustedPortfolioTrends = portfolioTrend ? [portfolioTrend] : [];
  const cpiEarningsTrend = earningsTrend({ name: "Earnings", points: charts.cpiAdjustedEarnings });
  charts.cpiAdjustedEarningsTrends = cpiEarningsTrend
    ? [{ ...cpiEarningsTrend, annualRatePercent: cpiAdjustedEarningsReturnRate(reconstructedContributionEarnings, cpiHistory) }]
    : [];
  charts.rbaAdjustedEarnings = rbaAdjustedEarnings(reconstructedContributionEarnings.earnings, cashIndexHistory);
  const rbaEarningsTrend = earningsTrend({ name: "Earnings", points: charts.rbaAdjustedEarnings });
  charts.rbaAdjustedEarningsTrends = rbaEarningsTrend
    ? [{ ...rbaEarningsTrend, annualRatePercent: rbaAdjustedEarningsReturnRate(reconstructedContributionEarnings, cashIndexHistory) }]
    : [];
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

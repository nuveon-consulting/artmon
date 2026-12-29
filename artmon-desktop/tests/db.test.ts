import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { classifyTransaction } from "../electron/classify.js";
import { ArtmonDb } from "../electron/db.js";
import { snapshotFromPayloads } from "../electron/art/parse-json.js";
import { queryHistory } from "../electron/query.js";
import dashboard from "./fixtures/dashboard.json";
import investment from "./fixtures/investment.json";

function tempDb(): { db: ArtmonDb; file: string } {
  const file = path.join(os.tmpdir(), `artmon-test-${Date.now()}-${Math.random()}.sqlite`);
  return { db: new ArtmonDb(file), file };
}

test("ingests the first collection", () => {
  const { db, file } = tempDb();
  const snapshot = snapshotFromPayloads({
    capturedAt: "2026-12-29T01:00:00Z",
    dashboard,
    accounts: dashboard,
    investment,
    investmentDetails: {},
  });
  const contribution = classifyTransaction(
    {
      date: "2026-12-10",
      amount: "500",
      typeCode: "EMPCONTRIB",
      description: "Employer contribution",
    },
    snapshot.capturedAt,
  );
  db.ingestCollection(snapshot, [contribution], {
    id: "run:1",
    startedAt: snapshot.capturedAt,
    finishedAt: snapshot.capturedAt,
    outcome: "success",
    snapshotCount: 1,
    ledgerCount: 1,
    errorClass: "",
    errorMessage: "",
    unclassified: [],
  });
  const view = queryHistory(db, { fromDate: "2026-07-01", toDate: "2026-12-31" }, "signed_out", false, "");
  assert.equal(view.snapshot?.accountBalance, "100000");
  assert.equal(view.contributions.length, 1);
  assert.equal(view.contributionCoverage?.fromDate, "2026-12-10");
  assert.equal(view.lastRun?.ledgerCount, 1);
  db.close();
  fs.unlinkSync(file);
});

test("ignores a duplicate ledger id", () => {
  const { db, file } = tempDb();
  const snapshot = snapshotFromPayloads({
    capturedAt: "2026-12-29T01:00:00Z",
    dashboard,
    accounts: dashboard,
    investment,
    investmentDetails: {},
  });
  const contribution = classifyTransaction(
    {
      date: "2026-12-10",
      amount: "500",
      typeCode: "EMPCONTRIB",
      description: "Employer contribution",
    },
    snapshot.capturedAt,
  );
  const run = {
    id: "run:1",
    startedAt: snapshot.capturedAt,
    finishedAt: snapshot.capturedAt,
    outcome: "success" as const,
    snapshotCount: 1,
    ledgerCount: 1,
    errorClass: "",
    errorMessage: "",
    unclassified: [],
  };
  db.ingestCollection(snapshot, [contribution], run);
  db.ingestCollection({ ...snapshot, id: "snap:2", capturedAt: "2026-12-29T02:00:00Z" }, [contribution], {
    ...run,
    id: "run:2",
    startedAt: "2026-12-29T02:00:00Z",
    finishedAt: "2026-12-29T02:00:00Z",
  });
  const view = queryHistory(db, { fromDate: "2026-07-01", toDate: "2026-12-31" }, "signed_out", false, "");
  assert.equal(view.contributions.length, 1);
  assert.equal(view.lastRun?.ledgerCount, 0);
  db.close();
  fs.unlinkSync(file);
});

test("writes a snapshot when no new transactions arrived", () => {
  const { db, file } = tempDb();
  const first = snapshotFromPayloads({
    capturedAt: "2026-12-29T01:00:00Z",
    dashboard,
    accounts: dashboard,
    investment,
    investmentDetails: {},
  });
  db.ingestCollection(first, [], {
    id: "run:1",
    startedAt: first.capturedAt,
    finishedAt: first.capturedAt,
    outcome: "success",
    snapshotCount: 1,
    ledgerCount: 0,
    errorClass: "",
    errorMessage: "",
    unclassified: [],
  });
  const second = { ...first, id: "snap:2", capturedAt: "2026-12-29T03:00:00Z" };
  db.ingestCollection(second, [], {
    id: "run:2",
    startedAt: second.capturedAt,
    finishedAt: second.capturedAt,
    outcome: "success",
    snapshotCount: 1,
    ledgerCount: 0,
    errorClass: "",
    errorMessage: "",
    unclassified: [],
  });
  const view = queryHistory(db, { fromDate: "2026-07-01", toDate: "2026-12-31" }, "signed_out", false, "");
  assert.equal(view.snapshot?.capturedAt, "2026-12-29T03:00:00Z");
  db.close();
  fs.unlinkSync(file);
});

test("returns snapshot history and separate chart series for the selected range", () => {
  const { db, file } = tempDb();
  const snapshot = snapshotFromPayloads({
    capturedAt: "2026-12-29T01:00:00Z",
    dashboard,
    accounts: dashboard,
    investment,
    investmentDetails: {},
  });
  const fee = classifyTransaction(
    {
      date: "2026-12-15",
      amount: "-10",
      typeCode: "SFEE",
      description: "Administration fee - Flat fee",
    },
    snapshot.capturedAt,
  );
  const contribution = classifyTransaction(
    {
      date: "2026-12-10",
      amount: "500",
      typeCode: "EMPCONTRIB",
      description: "Employer contribution",
    },
    snapshot.capturedAt,
  );
  const tax = classifyTransaction(
    {
      date: "2026-12-10",
      amount: "-75",
      typeCode: "STAX",
      description: "Contributions tax",
    },
    snapshot.capturedAt,
  );
  const withdrawal = classifyTransaction(
    {
      date: "2026-12-20",
      amount: "-100",
      typeCode: "SWITHDRAW",
      description: "Withdrawal - Compassionate grounds",
    },
    snapshot.capturedAt,
  );
  db.ingestCollection(snapshot, [fee, contribution, tax, withdrawal], {
    id: "run:1",
    startedAt: snapshot.capturedAt,
    finishedAt: snapshot.capturedAt,
    outcome: "success",
    snapshotCount: 1,
    ledgerCount: 4,
    errorClass: "",
    errorMessage: "",
    unclassified: [],
  });
  const inRange = queryHistory(db, { fromDate: "2026-12-01", toDate: "2026-12-31" }, "signed_out", false, "");
  const outOfRange = queryHistory(db, { fromDate: "2026-01-01", toDate: "2026-06-30" }, "signed_out", false, "");
  assert.equal(inRange.snapshotSeries.length, 1);
  assert.equal(inRange.charts.unitPrices[0]?.points[0]?.amount, "100");
  assert.equal(inRange.charts.fees[0]?.amount, "-10");
  assert.equal(inRange.charts.contributions[0]?.amount, "500");
  assert.equal(inRange.charts.tax[0]?.amount, "-75");
  assert.equal(inRange.charts.withdrawals[0]?.amount, "-100");
  assert.ok(inRange.charts.contributionEarnings.contributions.length > 0);
  assert.equal(inRange.charts.contributionEarnings.contributions[0]?.date, "2026-12-10");
  assert.equal(inRange.charts.contributionEarnings.earnings.length, 0);
  assert.equal(outOfRange.snapshotSeries.length, 0);
  assert.equal(outOfRange.charts.fees.length, 0);
  assert.equal(outOfRange.charts.contributions.length, 0);
  assert.equal(outOfRange.charts.withdrawals.length, 0);
  db.close();
  fs.unlinkSync(file);
});

test("charts stored daily unit prices", () => {
  const { db, file } = tempDb();
  const snapshot = snapshotFromPayloads({
    capturedAt: "2026-12-29T01:00:00Z",
    dashboard,
    accounts: dashboard,
    investment,
    investmentDetails: {},
  });
  db.upsertUnitPrices(
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-21", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-22", unitPrice: "100.5" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "101" },
    ],
    snapshot.capturedAt,
  );
  db.ingestCollection(snapshot, [], {
    id: "run:perf",
    startedAt: snapshot.capturedAt,
    finishedAt: snapshot.capturedAt,
    outcome: "success",
    snapshotCount: 1,
    ledgerCount: 0,
    errorClass: "",
    errorMessage: "",
    unclassified: [],
  });
  const view = queryHistory(db, { fromDate: "2026-12-21", toDate: "2026-12-23" }, "signed_out", false, "");
  assert.equal(view.charts.unitPrices[0]?.points.length, 3);
  assert.equal(view.charts.unitPrices[0]?.points[0]?.amount, "100");
  assert.equal(view.charts.unitPrices[0]?.points[2]?.amount, "101");
  db.close();
  fs.unlinkSync(file);
});

test("charts unit prices offset by stored CPI", () => {
  const { db, file } = tempDb();
  const snapshot = snapshotFromPayloads({
    capturedAt: "2026-12-29T01:00:00Z",
    dashboard,
    accounts: dashboard,
    investment,
    investmentDetails: {},
  });
  db.upsertUnitPrices(
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-06-30", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-09-30", unitPrice: "110" },
    ],
    snapshot.capturedAt,
  );
  db.upsertCpi(
    [
      { date: "2026-06-30", indexValue: "100", frequency: "monthly" },
      { date: "2026-09-30", indexValue: "110", frequency: "monthly" },
    ],
    snapshot.capturedAt,
  );
  db.ingestCollection(snapshot, [], {
    id: "run:cpi",
    startedAt: snapshot.capturedAt,
    finishedAt: snapshot.capturedAt,
    outcome: "success",
    snapshotCount: 1,
    ledgerCount: 0,
    errorClass: "",
    errorMessage: "",
    unclassified: [],
  });
  const view = queryHistory(db, { fromDate: "2026-06-30", toDate: "2026-09-30" }, "signed_out", false, "");
  assert.equal(view.charts.cpiAdjustedUnitPrices[0]?.points[0]?.amount, "100");
  assert.equal(view.charts.cpiAdjustedUnitPrices[0]?.points[1]?.amount, "100");
  db.close();
  fs.unlinkSync(file);
});

test("charts earnings offset by stored CPI and cash-rate history", () => {
  const { db, file } = tempDb();
  const snapshot = snapshotFromPayloads({
    capturedAt: "2026-12-29T01:00:00Z",
    dashboard,
    accounts: dashboard,
    investment,
    investmentDetails: {},
  });
  db.upsertUnitPrices(
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-06-30", unitPrice: "90" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-07-31", unitPrice: "95" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-09-30", unitPrice: "100" },
    ],
    snapshot.capturedAt,
  );
  db.upsertCpi(
    [
      { date: "2026-06-30", indexValue: "100", frequency: "monthly" },
      { date: "2026-07-31", indexValue: "100", frequency: "monthly" },
      { date: "2026-09-30", indexValue: "110", frequency: "monthly" },
    ],
    snapshot.capturedAt,
  );
  db.upsertCashIndex(
    [
      { date: "2026-06-30", indexValue: "100" },
      { date: "2026-07-31", indexValue: "100" },
      { date: "2026-09-30", indexValue: "110" },
    ],
    snapshot.capturedAt,
  );
  db.ingestCollection(snapshot, [], {
    id: "run:adjusted-earnings",
    startedAt: snapshot.capturedAt,
    finishedAt: snapshot.capturedAt,
    outcome: "success",
    snapshotCount: 1,
    ledgerCount: 0,
    errorClass: "",
    errorMessage: "",
    unclassified: [],
  });
  const view = queryHistory(db, { fromDate: "2026-06-30", toDate: "2026-09-30" }, "signed_out", false, "");
  assert.equal(view.charts.contributionEarnings.earnings[1]?.amount, "5000");
  assert.equal(view.charts.reconstructedEarnings[1]?.amount, "5000");
  assert.equal(view.charts.cpiAdjustedEarnings[1]?.amount, "5000");
  assert.equal(view.charts.cpiAdjustedEarnings[2]?.amount, "9090.91");
  assert.notEqual(view.charts.cpiAdjustedEarnings[2]?.amount, view.charts.contributionEarnings.earnings[2]?.amount);
  assert.equal(view.charts.cpiAdjustedEarningsTrends[0]?.points.length, 3);
  assert.equal(view.charts.cpiPortfolioValue[0]?.amount, view.charts.cpiAdjustedPortfolioValue[0]?.amount);
  assert.equal(view.charts.cpiAdjustedPortfolioValue[2]?.amount, "90909.09");
  assert.equal(view.charts.cpiPortfolioValue[2]?.amount, "100000");
  assert.equal(view.charts.cpiAdjustedPortfolioTrends[0]?.points.length, 3);
  assert.equal(view.charts.rbaAdjustedEarnings[1]?.amount, "5000");
  assert.equal(view.charts.rbaAdjustedEarnings[2]?.amount, "9090.91");
  assert.equal(view.charts.rbaAdjustedEarningsTrends[0]?.points.length, 3);
  const clipped = queryHistory(db, { fromDate: "2026-07-31", toDate: "2026-09-30" }, "signed_out", false, "");
  assert.equal(clipped.charts.contributionEarnings.earnings[0]?.amount, "5000");
  assert.equal(clipped.charts.cpiAdjustedEarnings[0]?.amount, "5000");
  assert.equal(clipped.charts.cpiAdjustedEarnings[1]?.amount, "9090.91");
  assert.equal(clipped.charts.rbaAdjustedEarnings[0]?.amount, "5000");
  assert.equal(clipped.charts.cpiAdjustedPortfolioValue[0]?.amount, clipped.charts.cpiPortfolioValue[0]?.amount);
  db.close();
  fs.unlinkSync(file);
});

test("compensates implausible statement fees without rewriting the original rows", () => {
  const { db, file } = tempDb();
  const snapshot = snapshotFromPayloads({
    capturedAt: "2026-12-29T01:00:00Z",
    dashboard,
    accounts: dashboard,
    investment,
    investmentDetails: {},
  });
  db.ingestCollection(
    snapshot,
    [
      classifyTransaction(
        {
          date: "2025-06-30",
          amount: "-125000",
          typeCode: "SFEE",
          description: "Administration fee",
        },
        snapshot.capturedAt,
      ),
      classifyTransaction(
        {
          date: "2025-06-30",
          amount: "-20",
          typeCode: "SINSPREM",
          description: "Insurance premium",
        },
        snapshot.capturedAt,
      ),
    ],
    {
      id: "run:repair",
      startedAt: snapshot.capturedAt,
      finishedAt: snapshot.capturedAt,
      outcome: "success",
      snapshotCount: 1,
      ledgerCount: 2,
      errorClass: "",
      errorMessage: "",
      unclassified: [],
    },
  );
  db.setSyncState("statements_backfilled", "1");
  db.close();
  const repaired = new ArtmonDb(file);
  const fees = repaired.ledgerRows("fees", "2025-06-01", "2025-06-30");
  assert.equal(fees.some((row) => row.amount === "-125000"), true);
  assert.equal(fees.some((row) => row.id.startsWith("correction:") && row.amount === "125000"), true);
  assert.equal(fees.filter((row) => row.description === "Insurance premium").length, 1);
  assert.equal(repaired.getState("statements_backfilled"), "");
  repaired.close();
  fs.unlinkSync(file);
});

test("promotes a previously unclassified withdrawal into the withdrawals ledger", () => {
  const { db, file } = tempDb();
  db.recordRun({
    id: "run:withdraw",
    startedAt: "2026-12-29T01:00:00Z",
    finishedAt: "2026-12-29T01:00:00Z",
    outcome: "success",
    snapshotCount: 1,
    ledgerCount: 0,
    errorClass: "",
    errorMessage: "",
    unclassified: [
      {
        id: "txn:withdraw-1",
        effectiveDate: "2020-04-30",
        postedAt: "2026-12-29T01:00:00Z",
        kind: "other",
        subtype: "withdrawal",
        amount: "-100",
        currency: "AUD",
        optionName: "",
        description: "Withdrawal - Compassionate grounds",
        rawRef: "SWITHDRAW",
      },
    ],
  });
  db.close();
  const promoted = new ArtmonDb(file);
  const rows = promoted.ledgerRows("withdrawals", "2020-01-01", "2020-12-31");
  const view = queryHistory(promoted, { fromDate: "2020-01-01", toDate: "2020-12-31" }, "signed_out", false, "");
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.kind, "withdrawal");
  assert.equal(rows[0]?.amount, "-100");
  assert.equal(view.charts.withdrawals[0]?.amount, "-100");
  assert.equal(view.lastRun?.unclassified.length, 0);
  promoted.close();
  fs.unlinkSync(file);
});

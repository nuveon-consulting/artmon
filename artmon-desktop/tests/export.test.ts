import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { classifyTransaction } from "../electron/classify.js";
import { ArtmonDb } from "../electron/db.js";
import { snapshotFromPayloads } from "../electron/art/parse-json.js";
import {
  csvText,
  csvZipBuffer,
  defaultExportFileName,
  historyTables,
  writeHistoryExport,
  xlsxBuffer,
} from "../electron/export.js";
import { readZipEntries } from "../electron/zip.js";
import dashboard from "./fixtures/dashboard.json";
import investment from "./fixtures/investment.json";

function tempDb(): { db: ArtmonDb; file: string } {
  const file = path.join(os.tmpdir(), `artmon-export-${Date.now()}-${Math.random()}.sqlite`);
  return { db: new ArtmonDb(file), file };
}

function seedHistory(db: ArtmonDb): void {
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
      description: "Administration fee, flat",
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
  db.upsertBalanceHistory([{ date: "2026-12-23", amount: "100000" }], snapshot.capturedAt);
  db.upsertUnitPrices(
    [{ optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "100.5" }],
    snapshot.capturedAt,
  );
  db.upsertCpi([{ date: "2026-12-31", indexValue: "140.1", frequency: "quarterly" }], snapshot.capturedAt);
  db.upsertCashRates([{ date: "2026-12-23", rate: "3.60", frequency: "daily" }], snapshot.capturedAt);
  db.upsertCashIndex([{ date: "2026-12-23", indexValue: "200.25" }], snapshot.capturedAt);
  db.ingestCollection(snapshot, [fee, contribution, tax], {
    id: "run:export",
    startedAt: snapshot.capturedAt,
    finishedAt: snapshot.capturedAt,
    outcome: "success",
    snapshotCount: 1,
    ledgerCount: 3,
    errorClass: "",
    errorMessage: "",
    unclassified: [],
  });
}

test("keeps performance, fees, and contributions in separate export tables", () => {
  const { db, file } = tempDb();
  seedHistory(db);
  const tables = historyTables(db, { fromDate: "2026-12-01", toDate: "2026-12-31" });
  const names = tables.map((table) => table.name);
  assert.deepEqual(names, [
    "snapshots",
    "holdings",
    "balance_history",
    "performance",
    "fees",
    "contributions",
    "withdrawals",
    "unit_prices",
    "cpi",
    "cash_rates",
    "cash_index",
  ]);
  const fees = tables.find((table) => table.name === "fees");
  const contributions = tables.find((table) => table.name === "contributions");
  const snapshots = tables.find((table) => table.name === "snapshots");
  assert.equal(fees?.rows.length, 1);
  assert.equal(fees?.rows[0]?.[5], "-10");
  assert.equal(contributions?.rows.length, 2);
  assert.equal(contributions?.rows.some((row) => row[5] === "500"), true);
  assert.equal(contributions?.rows.some((row) => row[5] === "-75"), true);
  assert.equal(snapshots?.rows[0]?.[2]?.includes("100000"), true);
  db.close();
  fs.unlinkSync(file);
});

test("filters exported history to the selected date range", () => {
  const { db, file } = tempDb();
  seedHistory(db);
  const tables = historyTables(db, { fromDate: "2026-01-01", toDate: "2026-06-30" });
  assert.equal(tables.find((table) => table.name === "fees")?.rows.length, 0);
  assert.equal(tables.find((table) => table.name === "contributions")?.rows.length, 0);
  assert.equal(tables.find((table) => table.name === "snapshots")?.rows.length, 0);
  db.close();
  fs.unlinkSync(file);
});

test("writes CSV amounts as decimal strings and quotes commas", () => {
  const csv = csvText({
    name: "fees",
    columns: ["description", "amount"],
    rows: [["Administration fee, flat", "-10"]],
  });
  assert.equal(csv.startsWith("\uFEFF"), true);
  assert.match(csv, /"Administration fee, flat",-10/);
});

test("writes a CSV archive with one file per table", () => {
  const { db, file } = tempDb();
  seedHistory(db);
  const tables = historyTables(db, { fromDate: "2026-12-01", toDate: "2026-12-31" });
  const entries = readZipEntries(csvZipBuffer(tables));
  assert.deepEqual(
    entries.map((entry) => entry.name),
    tables.map((table) => `${table.name}.csv`),
  );
  const contributions = entries.find((entry) => entry.name === "contributions.csv")?.data.toString("utf8") ?? "";
  const fees = entries.find((entry) => entry.name === "fees.csv")?.data.toString("utf8") ?? "";
  assert.match(contributions, /,500,/);
  assert.match(contributions, /,-75,/);
  assert.match(fees, /,-10,/);
  assert.equal(contributions.includes("admin_fee"), false);
  assert.equal(fees.includes("employer_sg"), false);
  db.close();
  fs.unlinkSync(file);
});

test("writes an Excel workbook with separate ledger sheets and string amounts", () => {
  const { db, file } = tempDb();
  seedHistory(db);
  const tables = historyTables(db, { fromDate: "2026-12-01", toDate: "2026-12-31" });
  const entries = readZipEntries(xlsxBuffer(tables));
  const workbook = entries.find((entry) => entry.name === "xl/workbook.xml")?.data.toString("utf8") ?? "";
  assert.match(workbook, /name="performance"/);
  assert.match(workbook, /name="fees"/);
  assert.match(workbook, /name="contributions"/);
  assert.match(workbook, /name="withdrawals"/);
  const contributionSheet =
    entries.find((entry) => entry.name === "xl/worksheets/sheet6.xml")?.data.toString("utf8") ?? "";
  assert.match(contributionSheet, /t="inlineStr"/);
  assert.match(contributionSheet, />500</);
  assert.match(contributionSheet, />-75</);
  db.close();
  fs.unlinkSync(file);
});

test("writes the chosen export file from SQLite", () => {
  const { db, file } = tempDb();
  seedHistory(db);
  const xlsxPath = path.join(os.tmpdir(), `artmon-history-${Date.now()}.xlsx`);
  const written = writeHistoryExport(db, { fromDate: "2026-12-01", toDate: "2026-12-31" }, "xlsx", xlsxPath);
  assert.equal(written.tableCount, 11);
  assert.equal(written.rowCount > 0, true);
  assert.equal(fs.existsSync(xlsxPath), true);
  assert.equal(defaultExportFileName("csv", new Date("2026-12-29T00:00:00Z")), "artmon-history-2026-12-29.zip");
  db.close();
  fs.unlinkSync(file);
  fs.unlinkSync(xlsxPath);
});

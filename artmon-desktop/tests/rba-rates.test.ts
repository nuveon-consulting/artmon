import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ArtmonDb } from "../electron/db.js";
import {
  cashIndexFromMonthlyRates,
  cashIndexFromRbaCsv,
  cashRatesFromRbaCsv,
  combinedCashIndex,
  fetchCashIndexHistory,
  fetchCashRateDownload,
  refreshCashIndex,
} from "../electron/rba-rates.js";

const daily = fs.readFileSync(path.join(__dirname, "fixtures", "cash-index.csv"), "utf8");
const monthly = fs.readFileSync(path.join(__dirname, "fixtures", "cash-rate-monthly.csv"), "utf8");

function fixtureFetch(url: string): Promise<{ ok: boolean; text: string }> {
  if (url.includes("f1.1-data.csv")) {
    return Promise.resolve({ ok: true, text: monthly });
  }
  if (url.includes("f1-data.csv")) {
    return Promise.resolve({ ok: true, text: daily });
  }
  return Promise.resolve({ ok: false, text: "" });
}

test("parses the RBA cash rate total return index and skips blanks", () => {
  const points = cashIndexFromRbaCsv(daily);
  assert.equal(points.length, 3);
  assert.equal(points[0]?.date, "2026-06-30");
  assert.equal(points[0]?.indexValue, "100");
  assert.equal(points[2]?.date, "2026-09-30");
  assert.equal(points[2]?.indexValue, "110");
});

test("parses daily and monthly RBA cash rates", () => {
  const dailyRates = cashRatesFromRbaCsv(daily, "FIRMMCRTD", "daily");
  const monthlyRates = cashRatesFromRbaCsv(monthly, "FIRMMCRT", "monthly");
  assert.equal(dailyRates.length, 4);
  assert.equal(dailyRates[0]?.date, "2026-06-30");
  assert.equal(dailyRates[0]?.rate, "4");
  assert.equal(monthlyRates.length, 4);
  assert.equal(monthlyRates[0]?.date, "2026-04-30");
  assert.equal(monthlyRates[0]?.rate, "12");
});

test("compounds monthly cash rates into an index with decimal arithmetic", () => {
  const points = cashIndexFromMonthlyRates(cashRatesFromRbaCsv(monthly, "FIRMMCRT", "monthly"));
  assert.equal(points[0]?.indexValue, "100");
  assert.equal(points[1]?.indexValue, "101");
  assert.equal(points[2]?.indexValue, "102.01");
});

test("uses monthly cash-rate history before the daily total return index starts", () => {
  const points = combinedCashIndex(
    cashRatesFromRbaCsv(monthly, "FIRMMCRT", "monthly"),
    cashIndexFromRbaCsv(daily),
  );
  assert.equal(points[0]?.date, "2026-04-30");
  assert.equal(points[0]?.indexValue, "100");
  assert.equal(points[1]?.date, "2026-05-31");
  assert.equal(points[1]?.indexValue, "101");
  assert.equal(points[2]?.date, "2026-06-30");
  assert.equal(points[2]?.indexValue, "101");
  assert.equal(points.at(-1)?.date, "2026-09-30");
  assert.equal(points.at(-1)?.indexValue, "111.1");
});

test("fetches the cash-rate index from fixture tables without calling the live source", async () => {
  const points = await fetchCashIndexHistory(async (url) => fixtureFetch(url));
  assert.equal(points[0]?.date, "2026-04-30");
  assert.equal(points.at(-1)?.indexValue, "111.1");
});

test("downloads daily and monthly cash rates from fixture tables", async () => {
  const download = await fetchCashRateDownload(async (url) => fixtureFetch(url));
  assert.equal(download.dailyRates.length, 4);
  assert.equal(download.monthlyRates.length, 4);
  assert.equal(download.dailyIndex.length, 3);
});

test("stores cash rates and the combined index in SQLite", async () => {
  const file = path.join(os.tmpdir(), `artmon-cash-${Date.now()}-${Math.random()}.sqlite`);
  const db = new ArtmonDb(file);
  await refreshCashIndex(db, "2026-12-29T01:00:00Z", async (url) => fixtureFetch(url));
  const rates = db.cashRateHistory();
  const stored = db.cashIndexHistory();
  assert.equal(rates.filter((point) => point.frequency === "daily").length, 4);
  assert.equal(rates.filter((point) => point.frequency === "monthly").length, 4);
  assert.equal(stored[0]?.date, "2026-04-30");
  assert.equal(stored.at(-1)?.indexValue, "111.1");
  assert.equal(db.cashRateCoverage("monthly")?.fromDate, "2026-04-30");
  assert.equal(db.cashRateCoverage("daily")?.toDate, "2026-10-01");
  db.close();
  fs.unlinkSync(file);
});

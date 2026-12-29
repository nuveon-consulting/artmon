import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { refreshCpi } from "../electron/cpi.js";
import { ArtmonDb } from "../electron/db.js";
import { publicHistoryStatus, refreshPublicMarketHistory } from "../electron/public-history.js";
import { queryHistory } from "../electron/query.js";
import { refreshCashIndex } from "../electron/rba-rates.js";

const monthlyCpi = fs.readFileSync(path.join(__dirname, "fixtures", "cpi-monthly.csv"), "utf8");
const quarterlyCpi = fs.readFileSync(path.join(__dirname, "fixtures", "cpi-quarterly.csv"), "utf8");
const dailyCash = fs.readFileSync(path.join(__dirname, "fixtures", "cash-index.csv"), "utf8");
const monthlyCash = fs.readFileSync(path.join(__dirname, "fixtures", "cash-rate-monthly.csv"), "utf8");

test("downloads CPI and RBA cash-rate history into SQLite from fixtures", async () => {
  const file = path.join(os.tmpdir(), `artmon-public-${Date.now()}-${Math.random()}.sqlite`);
  const db = new ArtmonDb(file);
  await refreshCpi(db, "2026-12-29T01:00:00Z", async (url) => {
    if (url.includes("g4-data.csv")) {
      return { ok: true, text: monthlyCpi };
    }
    return { ok: true, text: quarterlyCpi };
  });
  await refreshCashIndex(db, "2026-12-29T01:00:00Z", async (url) => {
    if (url.includes("f1.1-data.csv")) {
      return { ok: true, text: monthlyCash };
    }
    return { ok: true, text: dailyCash };
  });
  const status = publicHistoryStatus(db, "");
  assert.equal(status.cpiMonthly?.count, 4);
  assert.equal(status.cpiQuarterly?.count, 3);
  assert.equal(status.cashDaily?.count, 4);
  assert.equal(status.cashMonthly?.count, 4);
  const view = queryHistory(db, { fromDate: "2000-01-01", toDate: "2026-12-29" }, "signed_out", false, "");
  assert.equal(view.publicHistory.cpiQuarterly?.fromDate, "2024-03-31");
  assert.equal(view.publicHistory.cashMonthly?.fromDate, "2026-04-30");
  db.close();
  fs.unlinkSync(file);
});

test("records a public-history download failure without clearing stored coverage", async () => {
  const file = path.join(os.tmpdir(), `artmon-public-fail-${Date.now()}-${Math.random()}.sqlite`);
  const db = new ArtmonDb(file);
  const error = await refreshPublicMarketHistory(db, "2026-12-29T01:00:00Z", {
    cpi: async () => ({ ok: false, text: "" }),
    rates: async () => ({ ok: false, text: "" }),
  });
  assert.match(error, /CPI history was empty/);
  assert.match(error, /RBA cash-rate history was empty/);
  assert.equal(publicHistoryStatus(db, error).cpiMonthly, null);
  db.close();
  fs.unlinkSync(file);
});

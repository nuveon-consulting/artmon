import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { cpiFromRbaCsv, fetchCpiHistory, refreshCpi } from "../electron/cpi.js";
import { ArtmonDb } from "../electron/db.js";
import os from "node:os";

const monthly = fs.readFileSync(path.join(__dirname, "fixtures", "cpi-monthly.csv"), "utf8");
const quarterly = fs.readFileSync(path.join(__dirname, "fixtures", "cpi-quarterly.csv"), "utf8");

test("parses monthly and quarterly CPI index rows and skips blanks", () => {
  const monthlyPoints = cpiFromRbaCsv(monthly, "GCPIAGM", "monthly");
  const quarterlyPoints = cpiFromRbaCsv(quarterly, "GCPIAG", "quarterly");
  assert.equal(monthlyPoints.length, 4);
  assert.equal(monthlyPoints[0]?.date, "2026-06-30");
  assert.equal(monthlyPoints[0]?.indexValue, "100");
  assert.equal(monthlyPoints[3]?.date, "2026-09-30");
  assert.equal(monthlyPoints[3]?.indexValue, "110");
  assert.equal(quarterlyPoints.length, 3);
  assert.equal(quarterlyPoints[0]?.date, "2024-03-31");
  assert.equal(quarterlyPoints[0]?.indexValue, "90");
  assert.equal(quarterlyPoints[2]?.indexValue, "108");
});

test("fetches CPI from fixture tables without calling the live source", async () => {
  const points = await fetchCpiHistory(async (url) => {
    if (url.includes("g4-data.csv")) {
      return { ok: true, text: monthly };
    }
    if (url.includes("g1-data.csv")) {
      return { ok: true, text: quarterly };
    }
    return { ok: false, text: "" };
  });
  assert.equal(points.filter((point) => point.frequency === "monthly").length, 4);
  assert.equal(points.filter((point) => point.frequency === "quarterly").length, 3);
});

test("stores fetched CPI in SQLite", async () => {
  const file = path.join(os.tmpdir(), `artmon-cpi-${Date.now()}-${Math.random()}.sqlite`);
  const db = new ArtmonDb(file);
  await refreshCpi(db, "2026-12-29T01:00:00Z", async (url) => {
    if (url.includes("g4-data.csv")) {
      return { ok: true, text: monthly };
    }
    return { ok: true, text: quarterly };
  });
  const stored = db.cpiHistory();
  assert.equal(stored.length, 7);
  assert.equal(stored.find((point) => point.frequency === "monthly" && point.date === "2026-09-30")?.indexValue, "110");
  db.close();
  fs.unlinkSync(file);
});

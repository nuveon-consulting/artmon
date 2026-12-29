import assert from "node:assert/strict";
import test from "node:test";
import {
  effectiveDatesFromPayload,
  fetchHeldUnitPrices,
  unitPriceHistoryFromPayload,
} from "../electron/art/public-prices.js";
import { parseJsonPayload } from "../electron/art/parse-json.js";
import dates from "./fixtures/unit-price-dates.json";
import history from "./fixtures/unit-price-history.json";

test("parses fixture unit-price history into dated decimal strings", () => {
  const points = unitPriceHistoryFromPayload(parseJsonPayload(JSON.stringify(history)));
  assert.equal(points.length, 3);
  assert.equal(points[0].date, "2026-12-21");
  assert.equal(points[0].unitPrice, "100");
  assert.equal(points[2].date, "2026-12-23");
  assert.equal(points[2].unitPrice, "101");
});

test("parses fixture unit-price effective dates", () => {
  const range = effectiveDatesFromPayload(dates);
  assert.equal(range.fromDate, "2026-12-21");
  assert.equal(range.toDate, "2026-12-23");
});

test("fetches held option unit prices from fixture pages", async () => {
  const points = await fetchHeldUnitPrices(
    [
      {
        optionCode: "BAL",
        optionName: "Balanced",
        units: "1000",
        unitPrice: "101",
        value: "101000",
        allocation: "100",
        unitPriceDate: "2026-12-23",
      },
    ],
    async (url) => {
      if (url.includes("/investment/unit-price/fund/effective-dates")) {
        return { ok: true, text: JSON.stringify(dates) };
      }
      if (url.includes("/investment/unit-price/history")) {
        return { ok: true, text: JSON.stringify(history) };
      }
      throw new Error(`Unexpected fixture URL ${new URL(url).pathname}`);
    },
  );
  assert.equal(points.length, 3);
  assert.equal(points[0].optionCode, "BAL");
  assert.equal(points[0].optionName, "Balanced");
  assert.equal(points[0].date, "2026-12-21");
  assert.equal(points[2].unitPrice, "101");
});

test("fetches only unit prices from the requested start date", async () => {
  const requested: string[] = [];
  await fetchHeldUnitPrices(
    [
      {
        optionCode: "BAL",
        optionName: "Balanced",
        units: "1000",
        unitPrice: "101",
        value: "101000",
        allocation: "100",
        unitPriceDate: "2026-12-23",
      },
    ],
    async (url) => {
      requested.push(url);
      if (url.includes("/investment/unit-price/fund/effective-dates")) {
        return { ok: true, text: JSON.stringify(dates) };
      }
      if (url.includes("/investment/unit-price/history")) {
        return { ok: true, text: JSON.stringify(history) };
      }
      throw new Error(`Unexpected fixture URL ${new URL(url).pathname}`);
    },
    () => "2026-12-22",
  );
  const historyUrl = requested.find((url) => url.includes("/investment/unit-price/history"));
  assert.ok(historyUrl);
  assert.match(historyUrl, /fromDate=2026-12-22/);
});

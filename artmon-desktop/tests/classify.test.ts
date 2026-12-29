import assert from "node:assert/strict";
import test from "node:test";
import { classifySnapshotDelta, classifyTransaction, ledgerTable } from "../electron/classify.js";
import { snapshotFromPayloads } from "../electron/art/parse-json.js";
import dashboard from "./fixtures/dashboard.json";
import investment from "./fixtures/investment.json";
import moved from "./fixtures/investment-moved.json";

test("classifies an employer contribution", () => {
  const row = classifyTransaction(
    {
      date: "2026-12-10",
      amount: "500",
      typeCode: "EMPCONTRIB",
      description: "Employer contribution",
    },
    "2026-12-29T00:00:00Z",
  );
  assert.equal(row.kind, "contribution");
  assert.equal(row.subtype, "employer_sg");
  assert.equal(ledgerTable(row.kind), "contributions");
});

test("classifies contributions tax", () => {
  const row = classifyTransaction(
    {
      date: "2026-12-10",
      amount: "-75",
      typeCode: "STAX",
      description: "Contributions tax",
    },
    "2026-12-29T00:00:00Z",
  );
  assert.equal(row.kind, "tax");
  assert.equal(ledgerTable(row.kind), "contributions");
});

test("classifies an admin fee", () => {
  const row = classifyTransaction(
    {
      date: "2026-12-15",
      amount: "-10",
      typeCode: "SFEE",
      description: "Administration fee - Flat fee",
    },
    "2026-12-29T00:00:00Z",
  );
  assert.equal(row.kind, "fee");
  assert.equal(row.subtype, "admin_fee_flat");
  assert.equal(ledgerTable(row.kind), "fees");
});

test("classifies an insurance premium", () => {
  const row = classifyTransaction(
    {
      date: "2026-12-15",
      amount: "-20",
      typeCode: "SINSPREM",
      description: "Insurance premium",
    },
    "2026-12-29T00:00:00Z",
  );
  assert.equal(row.kind, "insurance");
  assert.equal(ledgerTable(row.kind), "fees");
});

test("classifies a compassionate-grounds withdrawal", () => {
  const row = classifyTransaction(
    {
      date: "2020-04-30",
      amount: "-100",
      typeCode: "SWITHDRAW",
      description: "Withdrawal - Compassionate grounds",
    },
    "2026-12-29T00:00:00Z",
  );
  assert.equal(row.kind, "withdrawal");
  assert.equal(row.subtype, "withdrawal");
  assert.equal(ledgerTable(row.kind), "withdrawals");
});

test("classifies a unit-price-only snapshot delta as performance", () => {
  const previous = snapshotFromPayloads({
    capturedAt: "2026-12-23T00:00:00Z",
    dashboard,
    accounts: dashboard,
    investment,
    investmentDetails: {},
  });
  const current = snapshotFromPayloads({
    capturedAt: "2026-12-24T00:00:00Z",
    dashboard: { ...dashboard, investmentEarnings: "1300.00" },
    accounts: dashboard,
    investment: moved,
    investmentDetails: {},
  });
  const rows = classifySnapshotDelta(previous, current);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, "performance");
  assert.equal(rows[0].subtype, "unit_price_move");
  assert.equal(rows[0].amount, "1000");
});

test("keeps unit-price performance independent of a units change", () => {
  const previous = snapshotFromPayloads({
    capturedAt: "2026-12-23T00:00:00Z",
    dashboard,
    accounts: dashboard,
    investment,
    investmentDetails: {},
  });
  const current = snapshotFromPayloads({
    capturedAt: "2026-12-24T00:00:00Z",
    dashboard: { ...dashboard, investmentEarnings: "1300.00" },
    accounts: dashboard,
    investment: {
      ...moved,
      accounts: [
        {
          ...moved.accounts[0],
          accountUnitHoldings: [
            {
              ...moved.accounts[0].accountUnitHoldings[0],
              numberOfUnits: "1100.00",
              marketValueAmount: "111100.00",
            },
          ],
        },
      ],
    },
    investmentDetails: {},
  });
  const rows = classifySnapshotDelta(previous, current);
  assert.equal(rows[0].amount, "1000");
});

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { parseTransactionHtml } from "../electron/art/parse-html.js";
import { isKeepAliveSuccess } from "../electron/art/client.js";
import {
  decodeKeyValueList,
  historicalBalancesFromDashboard,
  parseJsonPayload,
  snapshotFromPayloads,
} from "../electron/art/parse-json.js";
import dashboard from "./fixtures/dashboard.json";
import investment from "./fixtures/investment.json";

test("parses fixture dashboard and holdings into a snapshot", () => {
  const snapshot = snapshotFromPayloads({
    capturedAt: "2026-12-29T01:00:00Z",
    dashboard,
    accounts: dashboard,
    investment,
    investmentDetails: {},
  });
  assert.equal(snapshot.accountBalance, "100000");
  assert.equal(snapshot.balanceDate, "2026-12-23");
  assert.equal(snapshot.holdings[0].optionName, "Balanced");
  assert.equal(snapshot.holdings[0].unitPrice, "100");
});

test("parses dashboard historical balances", () => {
  const points = historicalBalancesFromDashboard(dashboard);
  assert.equal(points.length, 2);
  assert.equal(points[0].date, "2026-11-30");
  assert.equal(points[0].amount, "99000");
  assert.equal(points[1].date, "2026-12-23");
  assert.equal(points[1].amount, "100000");
});

test("decodes transaction summary key/value pairs", () => {
  const decoded = decodeKeyValueList([
    { Key: "status", Value: "success" },
    { Key: "toDate", Value: "2026-12-23" },
  ]);
  assert.equal(decoded.status, "success");
  assert.equal(decoded.toDate, "2026-12-23");
});

test("preserves JSON numbers as strings", () => {
  const parsed = parseJsonPayload('{"amount":500.25}') as { amount: string };
  assert.equal(parsed.amount, "500.25");
});

test("parses formatted and nested AUD amounts into a snapshot", () => {
  const snapshot = snapshotFromPayloads({
    capturedAt: "2026-12-29T01:00:00Z",
    dashboard: {
      investmentEarnings: { amount: "$1,200.00" },
      memberNumbers: [
        {
          accounts: [{ balanceAmount: "$100,000.00", balanceDate: "2026-12-23T00:00:00" }],
        },
      ],
    },
    accounts: {},
    investment: {
      accounts: [
        {
          accountUnitHoldings: [
            {
              investmentOptionCode: "BAL",
              investmentOptionDescription: "Balanced",
              numberOfUnits: "1,000.00",
              marketValueAmount: { amount: "100000.00" },
              allocationPercentage: "100%",
              unitPrice: { unitPriceDate: "2026-12-23T00:00:00", sellPrice: "$100.00" },
            },
          ],
        },
      ],
    },
    investmentDetails: {},
  });
  assert.equal(snapshot.accountBalance, "100000");
  assert.equal(snapshot.investmentEarnings, "1200");
  assert.equal(snapshot.holdings[0].units, "1000");
  assert.equal(snapshot.holdings[0].unitPrice, "100");
  assert.equal(snapshot.balanceDate, "2026-12-23");
});

test("rejects a non-JSON ART payload", () => {
  assert.throws(() => parseJsonPayload("<html>login</html>"), /not JSON/);
});

test("accepts only the keep-alive success token", () => {
  assert.equal(isKeepAliveSuccess('"Success"'), true);
  assert.equal(isKeepAliveSuccess("Success"), true);
  assert.equal(isKeepAliveSuccess("<html>Success</html>"), false);
});

test("parses fee and contribution HTML fixtures", () => {
  const fees = parseTransactionHtml(
    fs.readFileSync(path.join(__dirname, "fixtures", "fees.html"), "utf8"),
    "SFEE",
  );
  const contributions = parseTransactionHtml(
    fs.readFileSync(path.join(__dirname, "fixtures", "contributions.html"), "utf8"),
    "EMPCONTRIB",
  );
  assert.equal(fees[0].amount, "-10");
  assert.equal(contributions[0].description, "Employer contribution");
});

test("parses ART named-month transaction dates", () => {
  const rows = parseTransactionHtml(
    `<table>
      <tr><th>Date</th><th>Description</th><th>Amount</th></tr>
      <tr><td>15 Dec 2026</td><td>Administration fee - Flat fee</td><td>-$10.00</td></tr>
    </table>`,
    "SFEE",
  );
  assert.equal(rows[0].date, "2026-12-15");
  assert.equal(rows[0].amount, "-10");
});

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { FetchInit, PortalPage } from "../electron/art/page.js";
import { collectAndStore } from "../electron/collect.js";
import { ArtmonDb } from "../electron/db.js";
import dashboard from "./fixtures/dashboard.json";
import investment from "./fixtures/investment.json";

type HtmlMode = "ok" | "fail" | "long-range-rejected" | "all-rejected";

const REJECTED_HTML =
  '<html><div class="validation-summary-errors">The selected date range is not available.</div></html>';
const EMPTY_HTML = `<table>
  <tr><th>Date</th><th>Description</th><th>Amount</th></tr>
</table>`;

class FakePage implements PortalPage {
  constructor(
    private readonly htmlMode: HtmlMode,
    private readonly investmentHtml = false,
  ) {}

  async fetch(url: string, init: FetchInit): Promise<{ ok: boolean; text: string }> {
    if (url.includes("/api/keepsessionalive")) {
      return { ok: true, text: '"Success"' };
    }
    if (url.includes("/api/proxy/memberdashboard") || url.includes("/api/proxy/memberaccounts")) {
      return { ok: true, text: JSON.stringify(dashboard) };
    }
    if (url.includes("/api/proxy/memberinvestment")) {
      if (this.investmentHtml) {
        return { ok: true, text: "<html>investments</html>" };
      }
      return { ok: true, text: JSON.stringify(investment) };
    }
    if (url.includes("/feature/investments/api/investmentdetails")) {
      if (this.investmentHtml) {
        return {
          ok: true,
          text: JSON.stringify({
            investmentDetails: {
              accounts: [
                {
                  investmentSummaries: [
                    {
                      code: "BAL",
                      name: "Balanced",
                      units: "1000",
                      sellPrice: "100",
                      balance: "100000",
                      percent: "100",
                      unitPriceDate: "2026-12-23",
                    },
                  ],
                },
              ],
            },
          }),
        };
      }
      return { ok: true, text: JSON.stringify({ investmentDetails: { accounts: [] } }) };
    }
    if (url.includes("/api/proxy/memberconscontributions")) {
      return { ok: true, text: JSON.stringify({ contributions: [] }) };
    }
    if (url.includes("/feature/transactions/api/gettransactionsummary")) {
      assert.equal(init.method, "POST");
      return { ok: true, text: JSON.stringify([{ Key: "status", Value: "success" }]) };
    }
    if (url.includes("TransactionDetails")) {
      if (this.htmlMode === "fail") {
        throw new Error("ART HTML POST failed for /MemberOnline/MemberPortal/Account/TransactionDetails");
      }
      const params = new URLSearchParams(init.body ?? "");
      const fromDate = params.get("fromDate") ?? "";
      if (this.htmlMode === "all-rejected" || (this.htmlMode === "long-range-rejected" && fromDate === "01/01/2000")) {
        return { ok: true, text: REJECTED_HTML };
      }
      if (this.htmlMode === "ok") {
        assert.equal(fromDate, "01/01/2000");
      }
      const typeCode = params.get("typeCode") ?? "";
      if (typeCode === "SFEE") {
        return { ok: true, text: fs.readFileSync(path.join(__dirname, "fixtures", "fees.html"), "utf8") };
      }
      if (typeCode === "EMPCONTRIB") {
        return {
          ok: true,
          text: fs.readFileSync(path.join(__dirname, "fixtures", "contributions.html"), "utf8"),
        };
      }
      return { ok: true, text: EMPTY_HTML };
    }
    throw new Error(`Unexpected fixture URL ${new URL(url).pathname}`);
  }

  async goto(): Promise<void> {}

  async csrfToken(): Promise<string> {
    return "fixture-token";
  }
}

function tempDb(): { db: ArtmonDb; file: string } {
  const file = path.join(os.tmpdir(), `artmon-collect-${Date.now()}-${Math.random()}.sqlite`);
  return { db: new ArtmonDb(file), file };
}

test("collects a snapshot and classified ledger rows from fixture payloads", async () => {
  const { db, file } = tempDb();
  const run = await collectAndStore(new FakePage("ok"), db, {
    fetchUnitPrices: async () => [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-22", unitPrice: "99.5" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "100" },
    ],
  });
  assert.equal(run.outcome, "success");
  assert.equal(run.snapshotCount, 1);
  assert.equal(db.latestSnapshot()?.accountBalance, "100000");
  assert.equal(db.balanceHistoryInRange("2026-11-01", "2026-12-31").length, 2);
  assert.equal(db.unitPricesInRange("2026-12-01", "2026-12-31").length, 2);
  assert.ok(db.ledgerRows("fees", "2026-07-01", "2026-12-31").length >= 1);
  assert.ok(db.ledgerRows("contributions", "2026-07-01", "2026-12-31").length >= 1);
  db.close();
  fs.unlinkSync(file);
});

test("collects holdings from investment details when investment is HTML", async () => {
  const { db, file } = tempDb();
  const run = await collectAndStore(new FakePage("ok", true), db, {
    fetchUnitPrices: async () => [],
  });
  assert.equal(run.outcome, "success");
  assert.equal(db.latestSnapshot()?.holdings[0]?.optionCode, "BAL");
  db.close();
  fs.unlinkSync(file);
});

test("writes a snapshot when transaction HTML collection fails", async () => {
  const { db, file } = tempDb();
  const run = await collectAndStore(new FakePage("fail"), db, {
    fetchUnitPrices: async () => [],
  });
  assert.equal(run.outcome, "partial_write");
  assert.equal(run.snapshotCount, 1);
  assert.equal(db.latestSnapshot()?.accountBalance, "100000");
  assert.match(run.errorMessage, /transaction HTML/);
  db.close();
  fs.unlinkSync(file);
});

test("falls back to financial years when ART rejects history from 2000", async () => {
  const { db, file } = tempDb();
  const run = await collectAndStore(new FakePage("long-range-rejected"), db, {
    fetchUnitPrices: async () => [],
  });
  assert.equal(run.outcome, "success");
  assert.equal(run.errorMessage, "");
  assert.ok(db.ledgerRows("fees", "2026-07-01", "2026-12-31").length >= 1);
  assert.ok(db.ledgerRows("contributions", "2026-07-01", "2026-12-31").length >= 1);
  db.close();
  fs.unlinkSync(file);
});

test("records a partial write when every transaction history window is rejected", async () => {
  const { db, file } = tempDb();
  const run = await collectAndStore(new FakePage("all-rejected"), db, {
    fetchUnitPrices: async () => [],
  });
  assert.equal(run.outcome, "partial_write");
  assert.equal(run.snapshotCount, 1);
  assert.match(run.errorMessage, /ART transaction history rejected/);
  db.close();
  fs.unlinkSync(file);
});

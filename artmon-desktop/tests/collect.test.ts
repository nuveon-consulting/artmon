import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { FetchInit, PortalPage } from "../electron/art/page.js";
import { transactionHtmlStart } from "../electron/art/urls.js";
import { collectAndStore } from "../electron/collect.js";
import { ArtmonDb } from "../electron/db.js";
import { LOG_FILE_NAME, configureLog, resetLogForTests } from "../electron/log.js";
import dashboard from "./fixtures/dashboard.json";
import investment from "./fixtures/investment.json";

type HtmlMode = "ok" | "fail" | "long-range-rejected" | "all-rejected";

const REJECTED_HTML =
  '<html><div class="validation-summary-errors">The selected date range is not available.</div></html>';
const EMPTY_HTML = `<table>
  <tr><th>Date</th><th>Description</th><th>Amount</th></tr>
</table>`;

class FakePage implements PortalPage {
  readonly fromDates: string[] = [];
  statementFetches = 0;
  statementDownloads = 0;

  constructor(
    private readonly htmlMode: HtmlMode,
    private readonly investmentHtml = false,
    private readonly statements = false,
    private readonly statementDownloadFails = false,
  ) {}

  async fetchBytes(url: string): Promise<{ ok: boolean; bytes: Uint8Array }> {
    if (!url.includes("/MemberOnline/MemberPortal/Document/Download")) {
      throw new Error(`Unexpected fixture URL ${new URL(url).pathname}`);
    }
    this.statementDownloads += 1;
    if (this.statementDownloadFails) {
      return { ok: false, bytes: new Uint8Array() };
    }
    return { ok: true, bytes: new TextEncoder().encode("fixture-pdf") };
  }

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
    if (url.includes("/MemberOnline/MemberPortal/Member/Statements")) {
      this.statementFetches += 1;
      if (this.statements) {
        return {
          ok: true,
          text: fs.readFileSync(path.join(__dirname, "fixtures", "statements.html"), "utf8"),
        };
      }
      return {
        ok: true,
        text: "<table><tr><th>Date issued</th><th>Description</th><th>Type</th></tr></table>",
      };
    }
    if (url.includes("TransactionDetails")) {
      if (this.htmlMode === "fail") {
        throw new Error("ART HTML POST failed for /MemberOnline/MemberPortal/Account/TransactionDetails");
      }
      const params = new URLSearchParams(init.body ?? "");
      const fromDate = params.get("fromDate") ?? "";
      this.fromDates.push(fromDate);
      if (
        this.htmlMode === "all-rejected" ||
        (this.htmlMode === "long-range-rejected" && fromDate === auFormDate(transactionHtmlStart()))
      ) {
        return { ok: true, text: REJECTED_HTML };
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

test("logs collection metadata without account balances", async () => {
  const { db, file } = tempDb();
  const logDir = fs.mkdtempSync(path.join(os.tmpdir(), "artmon-collect-log-"));
  configureLog(logDir);
  const run = await collectAndStore(new FakePage("ok"), db, {
    fetchUnitPrices: async () => [],
  });
  const text = fs.readFileSync(path.join(logDir, LOG_FILE_NAME), "utf8");
  assert.equal(run.outcome, "success");
  assert.match(text, /collection started/);
  assert.match(text, /collection finished/);
  assert.match(text, /ledgerCount=/);
  assert.equal(text.includes("100000"), false);
  resetLogForTests();
  db.close();
  fs.unlinkSync(file);
  fs.rmSync(logDir, { recursive: true, force: true });
});

test("reads transaction HTML only inside the years ART serves online", async () => {
  const { db, file } = tempDb();
  const page = new FakePage("ok");
  const run = await collectAndStore(page, db, {
    fetchUnitPrices: async () => [],
  });
  assert.equal(run.outcome, "success");
  assert.ok(page.fromDates.length > 0);
  assert.ok(page.fromDates.every((fromDate) => fromDate !== "01/01/2000"));
  assert.ok(page.fromDates.includes(auFormDate(transactionHtmlStart())));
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

test("falls back to financial years when ART rejects the transaction HTML window", async () => {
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

test("backfills older statement rows on the first collection", async () => {
  const { db, file } = tempDb();
  const page = new FakePage("ok", false, true);
  const run = await collectAndStore(page, db, {
    fetchUnitPrices: async () => [],
    extractPdfText: async () => fs.readFileSync(path.join(__dirname, "fixtures", "statement.txt"), "utf8"),
  });
  assert.equal(run.outcome, "success");
  assert.equal(page.statementFetches, 1);
  assert.equal(page.statementDownloads, 1);
  assert.equal(db.getState("statements_backfilled"), "1");
  assert.equal(db.getState("statement_balances_backfilled"), "1");
  assert.equal(db.balanceHistoryInRange("2023-07-01", "2023-07-01")[0]?.date, "2023-07-01");
  assert.equal(db.balanceHistoryInRange("2024-06-30", "2024-06-30")[0]?.date, "2024-06-30");
  assert.ok(db.ledgerRows("contributions", "2023-08-01", "2023-08-31").length >= 1);
  assert.ok(db.ledgerRows("fees", "2023-07-01", "2023-07-31").length >= 1);
  assert.equal(db.ledgerRows("contributions", "2026-12-10", "2026-12-10").length, 2);
  db.close();
  fs.unlinkSync(file);
});

test("collects only new rows after history and statement backfill exist", async () => {
  const { db, file } = tempDb();
  const first = new FakePage("ok", false, true);
  await collectAndStore(first, db, {
    fetchUnitPrices: async () => [],
    extractPdfText: async () => fs.readFileSync(path.join(__dirname, "fixtures", "statement.txt"), "utf8"),
  });
  const second = new FakePage("ok", false, true);
  const run = await collectAndStore(second, db, {
    fetchUnitPrices: async () => [],
    extractPdfText: async () => {
      throw new Error("statement extract should not run");
    },
  });
  assert.equal(run.outcome, "success");
  assert.equal(second.statementFetches, 0);
  assert.equal(second.statementDownloads, 0);
  assert.ok(second.fromDates.every((fromDate) => fromDate !== "01/01/2000"));
  assert.ok(second.fromDates.includes("31/10/2026"));
  db.close();
  fs.unlinkSync(file);
});

test("re-reads statements when historic balances have not been stored", async () => {
  const { db, file } = tempDb();
  await collectAndStore(new FakePage("ok", false, true), db, {
    fetchUnitPrices: async () => [],
    extractPdfText: async () => fs.readFileSync(path.join(__dirname, "fixtures", "statement.txt"), "utf8"),
  });
  db.setSyncState("statement_balances_backfilled", "");
  const second = new FakePage("ok", false, true);
  const run = await collectAndStore(second, db, {
    fetchUnitPrices: async () => [],
    extractPdfText: async () => fs.readFileSync(path.join(__dirname, "fixtures", "statement.txt"), "utf8"),
  });
  assert.equal(run.outcome, "success");
  assert.equal(second.statementDownloads, 1);
  assert.equal(db.getState("statement_balances_backfilled"), "1");
  db.close();
  fs.unlinkSync(file);
});

test("retries statement backfill when a statement download fails", async () => {
  const { db, file } = tempDb();
  const run = await collectAndStore(new FakePage("ok", false, true, true), db, {
    fetchUnitPrices: async () => [],
    extractPdfText: async () => fs.readFileSync(path.join(__dirname, "fixtures", "statement.txt"), "utf8"),
  });
  assert.equal(run.outcome, "partial_write");
  assert.match(run.errorMessage, /statements/);
  assert.equal(db.getState("statements_backfilled"), "");
  assert.ok(db.ledgerRows("contributions", "2026-12-10", "2026-12-10").length >= 1);
  db.close();
  fs.unlinkSync(file);
});

function auFormDate(isoDate: string): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    return isoDate;
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

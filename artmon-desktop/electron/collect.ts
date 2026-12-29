import { collectPortalData, keepSessionAlive } from "./art/client.js";
import type { PortalPage } from "./art/page.js";
import { historicalBalancesFromDashboard, snapshotFromPayloads } from "./art/parse-json.js";
import { fetchHeldUnitPrices } from "./art/public-prices.js";
import { collectStatementTransactions, type PdfTextExtractor } from "./art/statements.js";
import {
  HISTORY_START,
  INCREMENTAL_OVERLAP_DAYS,
  STATEMENT_BALANCES_BACKFILLED_KEY,
  STATEMENTS_BACKFILLED_KEY,
  shiftIsoDate,
  transactionHtmlStart,
} from "./art/urls.js";
import { classifySnapshotDelta, classifyTransaction, ledgerTable } from "./classify.js";
import type { ArtmonDb } from "./db.js";
import { runId } from "./identity.js";
import { logError, logInfo, logWarn } from "./log.js";
import type { BalancePoint, Holding, LedgerRow, RunLog, SourceTransaction, UnitPricePoint } from "./types.js";

export interface CollectOptions {
  fetchUnitPrices?: (holdings: Holding[]) => Promise<UnitPricePoint[]>;
  extractPdfText?: PdfTextExtractor;
  onProgress?: (message: string) => void;
}

export async function refreshHeldUnitPrices(
  db: ArtmonDb,
  holdings: Holding[],
  capturedAt: string,
  fetchUnitPrices?: (holdings: Holding[]) => Promise<UnitPricePoint[]>,
): Promise<void> {
  if (holdings.length === 0) {
    return;
  }
  const points = await (fetchUnitPrices ?? ((held) => fetchIncrementalUnitPrices(db, held)))(holdings);
  db.upsertUnitPrices(points, capturedAt);
}

export async function collectAndStore(
  page: PortalPage,
  db: ArtmonDb,
  options: CollectOptions = {},
): Promise<RunLog> {
  const startedAt = new Date().toISOString();
  const startedMs = Date.now();
  const reportProgress = (message: string) => {
    options.onProgress?.(message);
    logInfo("collection step", { step: message });
  };
  try {
    reportProgress("Checking the ART session");
    const alive = await keepSessionAlive(page);
    if (!alive) {
      throw Object.assign(new Error("ART session expired"), { errorClass: "auth_failure" });
    }
    const statementsBackfilled = db.getState(STATEMENTS_BACKFILLED_KEY) === "1";
    const statementBalancesBackfilled = db.getState(STATEMENT_BALANCES_BACKFILLED_KEY) === "1";
    const incremental = db.hasLedgerHistory() && statementsBackfilled;
    const latestLedger = db.latestLedgerDate();
    const fromDate =
      incremental && latestLedger
        ? laterDate(HISTORY_START, shiftIsoDate(latestLedger, -INCREMENTAL_OVERLAP_DAYS))
        : HISTORY_START;
    logInfo("collection started", {
      mode: incremental ? "incremental" : "full",
      fromDate,
      statementsBackfilled,
    });
    const payloads = await collectPortalData(page, {
      fromDate,
      onProgress: reportProgress,
    });
    let statementError = "";
    let statementRows: SourceTransaction[] = [];
    let statementBalances: BalancePoint[] = [];
    if (!statementsBackfilled || !statementBalancesBackfilled) {
      try {
        reportProgress("Downloading older statements");
        const statements = await collectStatementTransactions(page, options.extractPdfText);
        statementRows = statementRowsBeforeHtmlWindow(statements.rows, payloads.transactions);
        statementBalances = statements.balances;
        logInfo("statement backfill finished", { rows: statementRows.length, balances: statementBalances.length });
      } catch (error) {
        statementError = safeStepError("statements", error);
        logWarn("statement backfill failed", { error: statementError });
      }
    }
    reportProgress("Writing local history");
    const capturedAt = new Date().toISOString();
    const snapshot = snapshotFromPayloads({
      capturedAt,
      dashboard: payloads.dashboard,
      accounts: payloads.accounts,
      investment: payloads.investment,
      investmentDetails: payloads.investmentDetails,
    });
    db.upsertBalanceHistory(
      [
        ...statementBalances,
        ...historicalBalancesFromDashboard(payloads.dashboard),
        { date: snapshot.balanceDate, amount: snapshot.accountBalance },
      ],
      capturedAt,
    );
    const previous = db.latestSnapshot();
    const classified = [
      ...payloads.transactions.map((txn) => classifyTransaction(txn, capturedAt)),
      ...statementRows.map((txn) => classifyTransaction(txn, capturedAt)),
      ...classifySnapshotDelta(previous, snapshot),
    ];
    const unclassified = classified.filter((row) => ledgerTable(row.kind) === "unclassified");
    const ledgers = classified.filter((row) => ledgerTable(row.kind) !== "unclassified");
    const errors = [payloads.transactionError, statementError].filter(Boolean);
    const partial = errors.length > 0;
    const run: RunLog = {
      id: runId(startedAt),
      startedAt,
      finishedAt: new Date().toISOString(),
      outcome: partial ? "partial_write" : "success",
      snapshotCount: 1,
      ledgerCount: ledgers.length,
      errorClass: partial ? "collection_failure" : "",
      errorMessage: partial ? errors.join("; ") : "",
      unclassified,
    };
    db.ingestCollection(snapshot, ledgers, run);
    if (!statementsBackfilled && !statementError) {
      db.setSyncState(STATEMENTS_BACKFILLED_KEY, "1");
    }
    if (!statementError && statementBalances.length > 0) {
      db.setSyncState(STATEMENT_BALANCES_BACKFILLED_KEY, "1");
    }
    try {
      await refreshHeldUnitPrices(db, snapshot.holdings, capturedAt, options.fetchUnitPrices);
    } catch (error) {
      logWarn("unit price refresh failed", { error: safeMessage(error) });
    }
    logInfo("collection finished", {
      outcome: run.outcome,
      snapshotCount: run.snapshotCount,
      ledgerCount: run.ledgerCount,
      unclassified: unclassified.length,
      durationMs: Date.now() - startedMs,
      errorClass: run.errorClass,
    });
    if (run.errorMessage) {
      logWarn("collection partial", { error: run.errorMessage });
    }
    return run;
  } catch (error) {
    const errorClass = errorClassOf(error);
    const run: RunLog = {
      id: runId(startedAt),
      startedAt,
      finishedAt: new Date().toISOString(),
      outcome: errorClass === "auth_failure" ? "auth_failure" : "collection_failure",
      snapshotCount: 0,
      ledgerCount: 0,
      errorClass,
      errorMessage: safeMessage(error),
      unclassified: [],
    };
    db.recordRun(run);
    logError("collection failed", {
      errorClass,
      error: run.errorMessage,
      durationMs: Date.now() - startedMs,
    });
    throw Object.assign(new Error(safeMessage(error)), { errorClass });
  }
}

function fetchIncrementalUnitPrices(db: ArtmonDb, holdings: Holding[]): Promise<UnitPricePoint[]> {
  return fetchHeldUnitPrices(holdings, undefined, (optionCode) => {
    const latest = db.latestUnitPriceDate(optionCode);
    return latest ? shiftIsoDate(latest, -INCREMENTAL_OVERLAP_DAYS) : "";
  });
}

function statementRowsBeforeHtmlWindow(
  statementRows: SourceTransaction[],
  htmlRows: SourceTransaction[],
): SourceTransaction[] {
  const htmlDates = htmlRows.map((row) => row.date).filter(Boolean).sort();
  const overlapFrom = htmlDates[0] && htmlDates[0] < transactionHtmlStart() ? htmlDates[0] : transactionHtmlStart();
  return statementRows.filter((row) => row.date < overlapFrom);
}

function laterDate(left: string, right: string): string {
  return left > right ? left : right;
}

function errorClassOf(error: unknown): string {
  if (error && typeof error === "object" && "errorClass" in error) {
    return String((error as { errorClass: string }).errorClass);
  }
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("session") || message.includes("login") || message.includes("blocked")) {
    return "auth_failure";
  }
  return "collection_failure";
}

function safeMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "Collection failed";
}

function safeStepError(step: string, error: unknown): string {
  const message = error instanceof Error && error.message ? error.message : "failed";
  return `${step}: ${message}`;
}

export function classifiedLedgers(rows: LedgerRow[]): LedgerRow[] {
  return rows.filter((row) => ledgerTable(row.kind) !== "unclassified");
}

import { collectPortalData, keepSessionAlive } from "./art/client.js";
import type { PortalPage } from "./art/page.js";
import { historicalBalancesFromDashboard, snapshotFromPayloads } from "./art/parse-json.js";
import { fetchHeldUnitPrices } from "./art/public-prices.js";
import { classifySnapshotDelta, classifyTransaction, ledgerTable } from "./classify.js";
import type { ArtmonDb } from "./db.js";
import { runId } from "./identity.js";
import type { Holding, LedgerRow, RunLog, UnitPricePoint } from "./types.js";

export interface CollectOptions {
  fetchUnitPrices?: (holdings: Holding[]) => Promise<UnitPricePoint[]>;
}

export async function refreshHeldUnitPrices(
  db: ArtmonDb,
  holdings: Holding[],
  capturedAt: string,
  fetchUnitPrices: (holdings: Holding[]) => Promise<UnitPricePoint[]> = fetchHeldUnitPrices,
): Promise<void> {
  if (holdings.length === 0) {
    return;
  }
  const points = await fetchUnitPrices(holdings);
  db.upsertUnitPrices(points, capturedAt);
}

export async function collectAndStore(
  page: PortalPage,
  db: ArtmonDb,
  options: CollectOptions = {},
): Promise<RunLog> {
  const startedAt = new Date().toISOString();
  try {
    const alive = await keepSessionAlive(page);
    if (!alive) {
      throw Object.assign(new Error("ART session expired"), { errorClass: "auth_failure" });
    }
    const payloads = await collectPortalData(page);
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
        ...historicalBalancesFromDashboard(payloads.dashboard),
        { date: snapshot.balanceDate, amount: snapshot.accountBalance },
      ],
      capturedAt,
    );
    const previous = db.latestSnapshot();
    const classified = [
      ...payloads.transactions.map((txn) => classifyTransaction(txn, capturedAt)),
      ...classifySnapshotDelta(previous, snapshot),
    ];
    const unclassified = classified.filter((row) => ledgerTable(row.kind) === "unclassified");
    const ledgers = classified.filter((row) => ledgerTable(row.kind) !== "unclassified");
    const partial = Boolean(payloads.transactionError);
    const run: RunLog = {
      id: runId(startedAt),
      startedAt,
      finishedAt: new Date().toISOString(),
      outcome: partial ? "partial_write" : "success",
      snapshotCount: 1,
      ledgerCount: ledgers.length,
      errorClass: partial ? "collection_failure" : "",
      errorMessage: partial ? payloads.transactionError : "",
      unclassified,
    };
    db.ingestCollection(snapshot, ledgers, run);
    try {
      await refreshHeldUnitPrices(db, snapshot.holdings, capturedAt, options.fetchUnitPrices);
    } catch {
      // Snapshot and ledgers are already stored. The chart can use later unit-price history.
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
    throw Object.assign(new Error(safeMessage(error)), { errorClass });
  }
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

export function classifiedLedgers(rows: LedgerRow[]): LedgerRow[] {
  return rows.filter((row) => ledgerTable(row.kind) !== "unclassified");
}

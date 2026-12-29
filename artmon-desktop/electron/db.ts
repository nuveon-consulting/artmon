import Database from "better-sqlite3";
import { isWithdrawalMovement, ledgerTable, withdrawalLedgerRow } from "./classify.js";
import { compareMoney, negateMoney } from "./money.js";
import type {
  BalancePoint,
  CashIndexPoint,
  CashRatePoint,
  CpiPoint,
  SeriesCoverage,
  Holding,
  LedgerRow,
  RunLog,
  Snapshot,
  UnitPricePoint,
} from "./types.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS snapshots (
  id TEXT PRIMARY KEY,
  captured_at TEXT NOT NULL,
  account_balance TEXT NOT NULL,
  balance_date TEXT NOT NULL,
  unit_price_date TEXT NOT NULL,
  investment_earnings TEXT NOT NULL,
  source TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS holdings (
  snapshot_id TEXT NOT NULL,
  option_code TEXT NOT NULL,
  option_name TEXT NOT NULL,
  units TEXT NOT NULL,
  unit_price TEXT NOT NULL,
  value TEXT NOT NULL,
  allocation TEXT NOT NULL,
  unit_price_date TEXT NOT NULL,
  PRIMARY KEY (snapshot_id, option_code, option_name)
);

CREATE TABLE IF NOT EXISTS performance (
  id TEXT PRIMARY KEY,
  effective_date TEXT NOT NULL,
  posted_at TEXT NOT NULL,
  kind TEXT NOT NULL,
  subtype TEXT NOT NULL,
  amount TEXT NOT NULL,
  currency TEXT NOT NULL,
  option_name TEXT NOT NULL,
  description TEXT NOT NULL,
  raw_ref TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fees (
  id TEXT PRIMARY KEY,
  effective_date TEXT NOT NULL,
  posted_at TEXT NOT NULL,
  kind TEXT NOT NULL,
  subtype TEXT NOT NULL,
  amount TEXT NOT NULL,
  currency TEXT NOT NULL,
  option_name TEXT NOT NULL,
  description TEXT NOT NULL,
  raw_ref TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS contributions (
  id TEXT PRIMARY KEY,
  effective_date TEXT NOT NULL,
  posted_at TEXT NOT NULL,
  kind TEXT NOT NULL,
  subtype TEXT NOT NULL,
  amount TEXT NOT NULL,
  currency TEXT NOT NULL,
  option_name TEXT NOT NULL,
  description TEXT NOT NULL,
  raw_ref TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS withdrawals (
  id TEXT PRIMARY KEY,
  effective_date TEXT NOT NULL,
  posted_at TEXT NOT NULL,
  kind TEXT NOT NULL,
  subtype TEXT NOT NULL,
  amount TEXT NOT NULL,
  currency TEXT NOT NULL,
  option_name TEXT NOT NULL,
  description TEXT NOT NULL,
  raw_ref TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  finished_at TEXT NOT NULL,
  outcome TEXT NOT NULL,
  snapshot_count INTEGER NOT NULL,
  ledger_count INTEGER NOT NULL,
  error_class TEXT NOT NULL,
  error_message TEXT NOT NULL DEFAULT '',
  unclassified_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS balance_history (
  balance_date TEXT PRIMARY KEY,
  balance_amount TEXT NOT NULL,
  captured_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS unit_price_history (
  option_code TEXT NOT NULL,
  option_name TEXT NOT NULL,
  price_date TEXT NOT NULL,
  unit_price TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  PRIMARY KEY (option_code, price_date)
);

CREATE TABLE IF NOT EXISTS cpi_history (
  frequency TEXT NOT NULL,
  period_date TEXT NOT NULL,
  index_value TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  PRIMARY KEY (frequency, period_date)
);

CREATE INDEX IF NOT EXISTS idx_performance_date ON performance (effective_date);
CREATE INDEX IF NOT EXISTS idx_fees_date ON fees (effective_date);
CREATE INDEX IF NOT EXISTS idx_contributions_date ON contributions (effective_date);
CREATE INDEX IF NOT EXISTS idx_withdrawals_date ON withdrawals (effective_date);
CREATE INDEX IF NOT EXISTS idx_unit_price_date ON unit_price_history (price_date);
CREATE INDEX IF NOT EXISTS idx_cpi_date ON cpi_history (period_date);

CREATE TABLE IF NOT EXISTS cash_index_history (
  rate_date TEXT PRIMARY KEY,
  index_value TEXT NOT NULL,
  captured_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cash_rate_history (
  frequency TEXT NOT NULL,
  rate_date TEXT NOT NULL,
  cash_rate TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  PRIMARY KEY (frequency, rate_date)
);
`;

export class ArtmonDb {
  readonly sqlite: Database.Database;

  constructor(filename: string) {
    this.sqlite = new Database(filename);
    this.sqlite.pragma("journal_mode = WAL");
    this.sqlite.exec(SCHEMA);
    this.migrate();
  }

  close(): void {
    this.sqlite.close();
  }

  snapshotsInRange(fromDate: string, toDate: string): Snapshot[] {
    const rows = this.sqlite
      .prepare(
        `SELECT id, captured_at, account_balance, balance_date, unit_price_date, investment_earnings, source
         FROM snapshots
         WHERE COALESCE(NULLIF(balance_date, ''), substr(captured_at, 1, 10)) >= ?
           AND COALESCE(NULLIF(balance_date, ''), substr(captured_at, 1, 10)) <= ?
         ORDER BY balance_date ASC, captured_at ASC`,
      )
      .all(fromDate, toDate) as SnapshotRow[];
    return rows.map((row) => this.hydrateSnapshot(row));
  }

  upsertBalanceHistory(points: BalancePoint[], capturedAt: string): void {
    const insert = this.sqlite.prepare(
      `INSERT OR REPLACE INTO balance_history (balance_date, balance_amount, captured_at)
       VALUES (@date, @amount, @capturedAt)`,
    );
    const tx = this.sqlite.transaction(() => {
      for (const point of points) {
        if (!point.date || !point.amount) {
          continue;
        }
        insert.run({ date: point.date, amount: point.amount, capturedAt });
      }
    });
    tx();
  }

  balanceHistoryInRange(fromDate: string, toDate: string): BalancePoint[] {
    const rows = this.sqlite
      .prepare(
        `SELECT balance_date, balance_amount
         FROM balance_history
         WHERE balance_date >= ? AND balance_date <= ?
         ORDER BY balance_date ASC`,
      )
      .all(fromDate, toDate) as Array<{ balance_date: string; balance_amount: string }>;
    return rows.map((row) => ({ date: row.balance_date, amount: row.balance_amount }));
  }

  upsertUnitPrices(points: UnitPricePoint[], capturedAt: string): void {
    const insert = this.sqlite.prepare(
      `INSERT OR REPLACE INTO unit_price_history
        (option_code, option_name, price_date, unit_price, captured_at)
       VALUES (@optionCode, @optionName, @date, @unitPrice, @capturedAt)`,
    );
    const tx = this.sqlite.transaction(() => {
      for (const point of points) {
        if (!point.optionCode || !point.date || !point.unitPrice) {
          continue;
        }
        insert.run({
          optionCode: point.optionCode,
          optionName: point.optionName || point.optionCode,
          date: point.date,
          unitPrice: point.unitPrice,
          capturedAt,
        });
      }
    });
    tx();
  }

  unitPricesInRange(fromDate: string, toDate: string): UnitPricePoint[] {
    const rows = this.sqlite
      .prepare(
        `SELECT option_code, option_name, price_date, unit_price
         FROM unit_price_history
         WHERE price_date >= ? AND price_date <= ?
         ORDER BY option_name ASC, price_date ASC`,
      )
      .all(fromDate, toDate) as Array<{
      option_code: string;
      option_name: string;
      price_date: string;
      unit_price: string;
    }>;
    return rows.map((row) => ({
      optionCode: row.option_code,
      optionName: row.option_name,
      date: row.price_date,
      unitPrice: row.unit_price,
    }));
  }

  upsertCpi(points: CpiPoint[], capturedAt: string): void {
    const insert = this.sqlite.prepare(
      `INSERT OR REPLACE INTO cpi_history
        (frequency, period_date, index_value, captured_at)
       VALUES (@frequency, @date, @indexValue, @capturedAt)`,
    );
    const tx = this.sqlite.transaction(() => {
      for (const point of points) {
        if (!point.date || !point.indexValue) {
          continue;
        }
        insert.run({
          frequency: point.frequency,
          date: point.date,
          indexValue: point.indexValue,
          capturedAt,
        });
      }
    });
    tx();
  }

  cpiHistory(): CpiPoint[] {
    const rows = this.sqlite
      .prepare(
        `SELECT frequency, period_date, index_value
         FROM cpi_history
         ORDER BY period_date ASC, frequency ASC`,
      )
      .all() as Array<{
      frequency: string;
      period_date: string;
      index_value: string;
    }>;
    return rows.flatMap((row) => {
      if (row.frequency !== "monthly" && row.frequency !== "quarterly") {
        return [];
      }
      return [
        {
          date: row.period_date,
          indexValue: row.index_value,
          frequency: row.frequency,
        },
      ];
    });
  }

  upsertCashIndex(points: CashIndexPoint[], capturedAt: string): void {
    const insert = this.sqlite.prepare(
      `INSERT OR REPLACE INTO cash_index_history (rate_date, index_value, captured_at)
       VALUES (@date, @indexValue, @capturedAt)`,
    );
    const tx = this.sqlite.transaction(() => {
      for (const point of points) {
        if (!point.date || !point.indexValue) {
          continue;
        }
        insert.run({
          date: point.date,
          indexValue: point.indexValue,
          capturedAt,
        });
      }
    });
    tx();
  }

  upsertCashRates(points: CashRatePoint[], capturedAt: string): void {
    const insert = this.sqlite.prepare(
      `INSERT OR REPLACE INTO cash_rate_history (frequency, rate_date, cash_rate, captured_at)
       VALUES (@frequency, @date, @rate, @capturedAt)`,
    );
    const tx = this.sqlite.transaction(() => {
      for (const point of points) {
        if (!point.date || !point.rate) {
          continue;
        }
        insert.run({
          frequency: point.frequency,
          date: point.date,
          rate: point.rate,
          capturedAt,
        });
      }
    });
    tx();
  }

  cashRateHistory(): CashRatePoint[] {
    const rows = this.sqlite
      .prepare(
        `SELECT frequency, rate_date, cash_rate
         FROM cash_rate_history
         ORDER BY rate_date ASC, frequency ASC`,
      )
      .all() as Array<{ frequency: string; rate_date: string; cash_rate: string }>;
    return rows.flatMap((row) => {
      if (row.frequency !== "daily" && row.frequency !== "monthly") {
        return [];
      }
      return [{ date: row.rate_date, rate: row.cash_rate, frequency: row.frequency }];
    });
  }

  replaceCashIndex(points: CashIndexPoint[], capturedAt: string): void {
    const clear = this.sqlite.prepare(`DELETE FROM cash_index_history`);
    const insert = this.sqlite.prepare(
      `INSERT OR REPLACE INTO cash_index_history (rate_date, index_value, captured_at)
       VALUES (@date, @indexValue, @capturedAt)`,
    );
    const tx = this.sqlite.transaction(() => {
      clear.run();
      for (const point of points) {
        if (!point.date || !point.indexValue) {
          continue;
        }
        insert.run({
          date: point.date,
          indexValue: point.indexValue,
          capturedAt,
        });
      }
    });
    tx();
  }

  ledgerCoverage(table: "contributions" | "fees"): SeriesCoverage | null {
    return coverage(
      this.sqlite
        .prepare(
          `SELECT MIN(effective_date) AS from_date, MAX(effective_date) AS to_date, COUNT(*) AS count
           FROM ${table}`,
        )
        .get() as CoverageRow | undefined,
    );
  }

  cpiCoverage(frequency: "monthly" | "quarterly"): SeriesCoverage | null {
    return coverage(
      this.sqlite
        .prepare(
          `SELECT MIN(period_date) AS from_date, MAX(period_date) AS to_date, COUNT(*) AS count
           FROM cpi_history WHERE frequency = ?`,
        )
        .get(frequency) as CoverageRow | undefined,
    );
  }

  cashRateCoverage(frequency: "daily" | "monthly"): SeriesCoverage | null {
    return coverage(
      this.sqlite
        .prepare(
          `SELECT MIN(rate_date) AS from_date, MAX(rate_date) AS to_date, COUNT(*) AS count
           FROM cash_rate_history WHERE frequency = ?`,
        )
        .get(frequency) as CoverageRow | undefined,
    );
  }

  cashIndexHistory(): CashIndexPoint[] {
    const rows = this.sqlite
      .prepare(
        `SELECT rate_date, index_value
         FROM cash_index_history
         ORDER BY rate_date ASC`,
      )
      .all() as Array<{ rate_date: string; index_value: string }>;
    return rows.map((row) => ({
      date: row.rate_date,
      indexValue: row.index_value,
    }));
  }

  getState(key: string): string {
    const row = this.sqlite.prepare(`SELECT value FROM sync_state WHERE key = ?`).get(key) as
      | { value: string }
      | undefined;
    return row?.value ?? "";
  }

  setSyncState(key: string, value: string): void {
    this.setState(key, value);
  }

  hasLedgerHistory(): boolean {
    const row = this.sqlite
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM contributions) +
           (SELECT COUNT(*) FROM fees) +
           (SELECT COUNT(*) FROM withdrawals) AS count`,
      )
      .get() as { count: number };
    return row.count > 0;
  }

  latestLedgerDate(): string {
    const row = this.sqlite
      .prepare(
        `SELECT MAX(effective_date) AS latest FROM (
           SELECT effective_date FROM contributions
           UNION ALL
           SELECT effective_date FROM fees
           UNION ALL
           SELECT effective_date FROM withdrawals
         )`,
      )
      .get() as { latest: string | null };
    return row.latest ?? "";
  }

  latestUnitPriceDate(optionCode: string): string {
    const row = this.sqlite
      .prepare(`SELECT MAX(price_date) AS latest FROM unit_price_history WHERE option_code = ?`)
      .get(optionCode) as { latest: string | null };
    return row.latest ?? "";
  }

  latestSnapshot(): Snapshot | null {
    const row = this.sqlite
      .prepare(
        `SELECT id, captured_at, account_balance, balance_date, unit_price_date, investment_earnings, source
         FROM snapshots ORDER BY captured_at DESC LIMIT 1`,
      )
      .get() as SnapshotRow | undefined;
    if (!row) {
      return null;
    }
    return this.hydrateSnapshot(row);
  }

  ingestCollection(snapshot: Snapshot, ledgers: LedgerRow[], run: RunLog): void {
    const insertSnapshot = this.sqlite.prepare(
      `INSERT OR REPLACE INTO snapshots
        (id, captured_at, account_balance, balance_date, unit_price_date, investment_earnings, source)
       VALUES (@id, @capturedAt, @accountBalance, @balanceDate, @unitPriceDate, @investmentEarnings, @source)`,
    );
    const insertHolding = this.sqlite.prepare(
      `INSERT OR REPLACE INTO holdings
        (snapshot_id, option_code, option_name, units, unit_price, value, allocation, unit_price_date)
       VALUES (@snapshotId, @optionCode, @optionName, @units, @unitPrice, @value, @allocation, @unitPriceDate)`,
    );
    const insertRun = this.sqlite.prepare(
      `INSERT OR REPLACE INTO runs
        (id, started_at, finished_at, outcome, snapshot_count, ledger_count, error_class, error_message, unclassified_json)
       VALUES (@id, @startedAt, @finishedAt, @outcome, @snapshotCount, @ledgerCount, @errorClass, @errorMessage, @unclassifiedJson)`,
    );

    const tx = this.sqlite.transaction(() => {
      insertSnapshot.run(snapshot);
      for (const holding of snapshot.holdings) {
        insertHolding.run({ snapshotId: snapshot.id, ...holding });
      }
      let inserted = 0;
      for (const row of ledgers) {
        if (this.insertLedger(row)) {
          inserted += 1;
        }
      }
      insertRun.run({
        ...run,
        ledgerCount: inserted,
        unclassifiedJson: JSON.stringify(run.unclassified),
      });
      if (run.outcome === "success") {
        this.setState("last_success_at", run.finishedAt);
      }
    });
    tx();
  }

  recordRun(run: RunLog): void {
    this.sqlite
      .prepare(
        `INSERT OR REPLACE INTO runs
          (id, started_at, finished_at, outcome, snapshot_count, ledger_count, error_class, error_message, unclassified_json)
         VALUES (@id, @startedAt, @finishedAt, @outcome, @snapshotCount, @ledgerCount, @errorClass, @errorMessage, @unclassifiedJson)`,
      )
      .run({
        ...run,
        unclassifiedJson: JSON.stringify(run.unclassified),
      });
  }

  ledgerRows(
    table: "performance" | "fees" | "contributions" | "withdrawals",
    fromDate: string,
    toDate: string,
  ): LedgerRow[] {
    const rows = this.sqlite
      .prepare(
        `SELECT id, effective_date, posted_at, kind, subtype, amount, currency, option_name, description, raw_ref
         FROM ${table}
         WHERE effective_date >= ? AND effective_date <= ?
         ORDER BY effective_date ASC, id ASC`,
      )
      .all(fromDate, toDate) as LedgerSqlRow[];
    return rows.map(fromLedgerSql);
  }

  latestRun(): RunLog | null {
    const row = this.sqlite
      .prepare(
        `SELECT id, started_at, finished_at, outcome, snapshot_count, ledger_count, error_class, error_message, unclassified_json
         FROM runs ORDER BY started_at DESC LIMIT 1`,
      )
      .get() as RunSqlRow | undefined;
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      outcome: row.outcome as RunLog["outcome"],
      snapshotCount: row.snapshot_count,
      ledgerCount: row.ledger_count,
      errorClass: row.error_class,
      errorMessage: row.error_message,
      unclassified: JSON.parse(row.unclassified_json) as LedgerRow[],
    };
  }

  private insertLedger(row: LedgerRow): boolean {
    const table = ledgerTable(row.kind);
    if (table === "unclassified") {
      return false;
    }
    const result = this.sqlite
      .prepare(
        `INSERT OR IGNORE INTO ${table}
          (id, effective_date, posted_at, kind, subtype, amount, currency, option_name, description, raw_ref)
         VALUES (@id, @effectiveDate, @postedAt, @kind, @subtype, @amount, @currency, @optionName, @description, @rawRef)`,
      )
      .run(row);
    return result.changes > 0;
  }

  private hydrateSnapshot(row: SnapshotRow): Snapshot {
    const holdings = this.sqlite
      .prepare(
        `SELECT option_code, option_name, units, unit_price, value, allocation, unit_price_date
         FROM holdings WHERE snapshot_id = ? ORDER BY option_name ASC`,
      )
      .all(row.id) as HoldingSqlRow[];
    return {
      id: row.id,
      capturedAt: row.captured_at,
      accountBalance: row.account_balance,
      balanceDate: row.balance_date,
      unitPriceDate: row.unit_price_date,
      investmentEarnings: row.investment_earnings,
      source: row.source,
      holdings: holdings.map(fromHoldingSql),
    };
  }

  private setState(key: string, value: string): void {
    this.sqlite
      .prepare(`INSERT OR REPLACE INTO sync_state (key, value) VALUES (?, ?)`)
      .run(key, value);
  }

  private migrate(): void {
    const columns = this.sqlite.prepare(`PRAGMA table_info(runs)`).all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === "error_message")) {
      this.sqlite.exec(`ALTER TABLE runs ADD COLUMN error_message TEXT NOT NULL DEFAULT ''`);
    }
    this.repairMisparsedStatementRows();
    this.promoteUnclassifiedWithdrawals();
  }

  private promoteUnclassifiedWithdrawals(): void {
    const runs = this.sqlite.prepare(`SELECT unclassified_json FROM runs`).all() as Array<{ unclassified_json: string }>;
    for (const run of runs) {
      let rows: LedgerRow[] = [];
      try {
        rows = JSON.parse(run.unclassified_json) as LedgerRow[];
      } catch {
        continue;
      }
      for (const row of rows) {
        if (isWithdrawalMovement(row)) {
          this.insertLedger(withdrawalLedgerRow(row));
        }
      }
    }
  }

  private repairMisparsedStatementRows(): void {
    const postedAt = new Date().toISOString();
    let corrected = 0;
    for (const row of this.ledgerRows("fees", "2000-01-01", "2100-01-01")) {
      if (row.id.startsWith("correction:") || !implausibleStatementFee(row)) {
        continue;
      }
      if (this.insertLedger(correctionRow(row, postedAt))) {
        corrected += 1;
      }
    }
    for (const row of this.ledgerRows("contributions", "2000-01-01", "2100-01-01")) {
      if (row.id.startsWith("correction:") || !misparsedStatementContribution(row)) {
        continue;
      }
      if (this.insertLedger(correctionRow(row, postedAt))) {
        corrected += 1;
      }
    }
    if (corrected > 0) {
      this.setState("statements_backfilled", "");
    }
  }
}

function implausibleStatementFee(row: LedgerRow): boolean {
  if (row.description !== "Administration fee" && row.description !== "Insurance premium") {
    return false;
  }
  const unsigned = row.amount.startsWith("-") ? row.amount.slice(1) : row.amount;
  try {
    return compareMoney(unsigned, "10000") > 0;
  } catch {
    return false;
  }
}

function misparsedStatementContribution(row: LedgerRow): boolean {
  return /lifecycle|balanced pool|compassionate grounds|contribution tax adjustment/i.test(row.description);
}

function correctionRow(row: LedgerRow, postedAt: string): LedgerRow {
  return {
    ...row,
    id: `correction:${row.id}`,
    postedAt,
    amount: negateMoney(row.amount),
    description: `Correction: ${row.description}`,
    rawRef: row.id,
  };
}

interface SnapshotRow {
  id: string;
  captured_at: string;
  account_balance: string;
  balance_date: string;
  unit_price_date: string;
  investment_earnings: string;
  source: string;
}

interface HoldingSqlRow {
  option_code: string;
  option_name: string;
  units: string;
  unit_price: string;
  value: string;
  allocation: string;
  unit_price_date: string;
}

interface LedgerSqlRow {
  id: string;
  effective_date: string;
  posted_at: string;
  kind: LedgerRow["kind"];
  subtype: string;
  amount: string;
  currency: "AUD";
  option_name: string;
  description: string;
  raw_ref: string;
}

interface RunSqlRow {
  id: string;
  started_at: string;
  finished_at: string;
  outcome: string;
  snapshot_count: number;
  ledger_count: number;
  error_class: string;
  error_message: string;
  unclassified_json: string;
}

function fromHoldingSql(row: HoldingSqlRow): Holding {
  return {
    optionCode: row.option_code,
    optionName: row.option_name,
    units: row.units,
    unitPrice: row.unit_price,
    value: row.value,
    allocation: row.allocation,
    unitPriceDate: row.unit_price_date,
  };
}

function fromLedgerSql(row: LedgerSqlRow): LedgerRow {
  return {
    id: row.id,
    effectiveDate: row.effective_date,
    postedAt: row.posted_at,
    kind: row.kind,
    subtype: row.subtype,
    amount: row.amount,
    currency: row.currency,
    optionName: row.option_name,
    description: row.description,
    rawRef: row.raw_ref,
  };
}

interface CoverageRow {
  from_date: string | null;
  to_date: string | null;
  count: number;
}

function coverage(row: CoverageRow | undefined): SeriesCoverage | null {
  if (!row || !row.from_date || !row.to_date || row.count < 1) {
    return null;
  }
  return {
    fromDate: row.from_date,
    toDate: row.to_date,
    count: row.count,
  };
}

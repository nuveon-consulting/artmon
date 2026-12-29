export type LedgerKind =
  | "performance"
  | "fee"
  | "contribution"
  | "tax"
  | "insurance"
  | "other";

export type LoginStep =
  | "signed_out"
  | "browser"
  | "authenticated";

export type RunOutcome = "success" | "auth_failure" | "upstream_change" | "partial_write" | "collection_failure";

export interface Holding {
  optionCode: string;
  optionName: string;
  units: string;
  unitPrice: string;
  value: string;
  allocation: string;
  unitPriceDate: string;
}

export interface Snapshot {
  id: string;
  capturedAt: string;
  accountBalance: string;
  balanceDate: string;
  unitPriceDate: string;
  investmentEarnings: string;
  source: string;
  holdings: Holding[];
}

export interface LedgerRow {
  id: string;
  effectiveDate: string;
  postedAt: string;
  kind: LedgerKind;
  subtype: string;
  amount: string;
  currency: "AUD";
  optionName: string;
  description: string;
  rawRef: string;
}

export interface RunLog {
  id: string;
  startedAt: string;
  finishedAt: string;
  outcome: RunOutcome;
  snapshotCount: number;
  ledgerCount: number;
  errorClass: string;
  errorMessage: string;
  unclassified: LedgerRow[];
}

export interface SourceTransaction {
  id?: string;
  date: string;
  amount: string;
  typeCode: string;
  description: string;
}

export interface HistoryQuery {
  fromDate: string;
  toDate: string;
}

export interface SnapshotView {
  capturedAt: string;
  accountBalance: string;
  balanceDate: string;
  unitPriceDate: string;
  investmentEarnings: string;
  holdings: Holding[];
}

export interface ChartPoint {
  date: string;
  amount: string;
  hover?: string;
}

export interface NamedChartSeries {
  name: string;
  points: ChartPoint[];
}

export interface BalancePoint {
  date: string;
  amount: string;
}

export interface UnitPricePoint {
  optionCode: string;
  optionName: string;
  date: string;
  unitPrice: string;
}

export interface CpiPoint {
  date: string;
  indexValue: string;
  frequency: "monthly" | "quarterly";
}

export interface UnitPriceTrend {
  name: string;
  points: ChartPoint[];
  periodRatePercent: string;
  annualRatePercent: string;
}

export interface HistoryCharts {
  unitPrices: NamedChartSeries[];
  unitPriceTrends: UnitPriceTrend[];
  cpiAdjustedUnitPrices: NamedChartSeries[];
  cpiBenchmarks: NamedChartSeries[];
  fees: ChartPoint[];
  contributions: ChartPoint[];
  tax: ChartPoint[];
}

export interface HistoryView {
  snapshot: SnapshotView | null;
  snapshotSeries: SnapshotView[];
  charts: HistoryCharts;
  performance: LedgerRow[];
  fees: LedgerRow[];
  contributions: LedgerRow[];
  lastRun: RunLog | null;
  loginStep: LoginStep;
  sessionActive: boolean;
  collectionError: string;
}

export interface LoginResult {
  step: LoginStep;
  error: string;
  mfaModes: Array<"Email" | "SMS">;
}

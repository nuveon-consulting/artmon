export type LedgerKind =
  | "performance"
  | "fee"
  | "contribution"
  | "tax"
  | "insurance"
  | "withdrawal"
  | "other";

export type LoginStep =
  | "signed_out"
  | "browser"
  | "authenticated";

export type UpdatePhase =
  | "idle"
  | "checking"
  | "current"
  | "available"
  | "downloading"
  | "installing"
  | "error";

export interface UpdateStatus {
  phase: UpdatePhase;
  currentVersion: string;
  latestVersion: string;
  downloadedBytes: number;
  totalBytes: number;
  error: string;
  dismissed: boolean;
  canInstall: boolean;
}

export type ThemePreference = "system" | "light" | "dark";

export type ResolvedTheme = "light" | "dark";

export interface ThemeState {
  preference: ThemePreference;
  resolved: ResolvedTheme;
}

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

export type ExportFormat = "xlsx" | "csv";

export interface ExportRequest {
  format: ExportFormat;
  fromDate: string;
  toDate: string;
}

export interface ExportResult {
  canceled: boolean;
  format: ExportFormat | "";
  fileName: string;
  tableCount: number;
  rowCount: number;
  error: string;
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

export interface CashIndexPoint {
  date: string;
  indexValue: string;
}

export interface CashRatePoint {
  date: string;
  rate: string;
  frequency: "daily" | "monthly";
}

export interface SeriesCoverage {
  fromDate: string;
  toDate: string;
  count: number;
}

export interface PublicHistoryStatus {
  cpiMonthly: SeriesCoverage | null;
  cpiQuarterly: SeriesCoverage | null;
  cashDaily: SeriesCoverage | null;
  cashMonthly: SeriesCoverage | null;
  error: string;
}

export interface UnitPriceTrend {
  name: string;
  points: ChartPoint[];
  periodRatePercent: string;
  annualRatePercent: string;
}

export interface ContributionEarningsChart {
  contributions: ChartPoint[];
  earnings: ChartPoint[];
  stacked: ChartPoint[];
  prior: ChartPoint[];
  total: ChartPoint[];
}

export interface HistoryCharts {
  unitPrices: NamedChartSeries[];
  unitPriceTrends: UnitPriceTrend[];
  cpiAdjustedUnitPrices: NamedChartSeries[];
  cpiAdjustedTrends: UnitPriceTrend[];
  cpiBenchmarks: NamedChartSeries[];
  rbaAdjustedUnitPrices: NamedChartSeries[];
  rbaAdjustedTrends: UnitPriceTrend[];
  rbaBenchmarks: NamedChartSeries[];
  fees: ChartPoint[];
  contributions: ChartPoint[];
  tax: ChartPoint[];
  withdrawals: ChartPoint[];
  contributionEarnings: ContributionEarningsChart;
  reconstructedEarnings: ChartPoint[];
  cpiAdjustedEarnings: ChartPoint[];
  cpiAdjustedEarningsTrends: UnitPriceTrend[];
  cpiPortfolioValue: ChartPoint[];
  cpiAdjustedPortfolioValue: ChartPoint[];
  cpiAdjustedPortfolioTrends: UnitPriceTrend[];
  rbaAdjustedEarnings: ChartPoint[];
  rbaAdjustedEarningsTrends: UnitPriceTrend[];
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
  collecting: boolean;
  collectionProgress: string;
  collectionError: string;
  contributionCoverage: SeriesCoverage | null;
  feeCoverage: SeriesCoverage | null;
  publicHistory: PublicHistoryStatus;
}

export interface LoginResult {
  step: LoginStep;
  error: string;
  collecting: boolean;
  mfaModes: Array<"Email" | "SMS">;
}

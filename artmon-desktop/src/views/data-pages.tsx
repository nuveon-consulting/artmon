import type {
  ExportFormat,
  ExportResult,
  HistoryQuery,
  HistoryView,
  LedgerRow,
  LoginStep,
  PublicHistoryStatus,
  RunLog,
  SeriesCoverage,
} from "../../electron/types";
import type { DataPage } from "@/nav";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency, formatUnitPrice } from "@/lib/currency";
import { RangeForm } from "./range-form";

export function DataPageView({
  page,
  view,
  range,
  busy,
  onRange,
  onOpenLogin,
  onRefresh,
  onDownloadPublicHistory,
  onExport,
}: {
  page: DataPage;
  view: HistoryView;
  range: HistoryQuery;
  busy: boolean;
  onRange: (range: HistoryQuery) => void;
  onOpenLogin: () => void;
  onRefresh: () => void;
  onDownloadPublicHistory: () => void;
  onExport: (format: ExportFormat) => Promise<ExportResult>;
}) {
  switch (page) {
    case "snapshot":
      return <SnapshotPage view={view} />;
    case "performance":
      return <LedgerPage title="Performance" rows={view.performance} range={range} onRange={onRange} />;
    case "fees":
      return <LedgerPage title="Fees" rows={view.fees} range={range} onRange={onRange} />;
    case "contributions":
      return <LedgerPage title="Contributions" rows={view.contributions} range={range} onRange={onRange} />;
    case "public-history":
      return <PublicHistoryPage status={view.publicHistory} />;
    case "export":
      return <ExportPage range={range} busy={busy} onRange={onRange} onExport={onExport} />;
    case "collection":
      return (
        <CollectionPage
          view={view}
          busy={busy}
          onOpenLogin={onOpenLogin}
          onRefresh={onRefresh}
          onDownloadPublicHistory={onDownloadPublicHistory}
        />
      );
    default: {
      const exhaustive: never = page;
      throw new Error(`Unhandled data page: ${exhaustive}`);
    }
  }
}

function SnapshotPage({ view }: { view: HistoryView }) {
  if (!view.snapshot) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Latest snapshot</CardTitle>
          <CardDescription>No snapshot has been collected yet.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 md:grid-cols-3">
        <SummaryCard label="Balance" value={formatCurrency(view.snapshot.accountBalance)} detail={`As at ${view.snapshot.balanceDate}`} />
        <SummaryCard label="Unit prices" value={view.snapshot.unitPriceDate} detail="Latest declared unit-price date" />
        <SummaryCard
          label="Investment earnings"
          value={formatCurrency(view.snapshot.investmentEarnings)}
          detail="ART reported earnings for the current period"
        />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Holdings</CardTitle>
          <CardDescription>Units, unit price, value, and allocation for each held option.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Option</TableHead>
                <TableHead>Units</TableHead>
                <TableHead>Unit price</TableHead>
                <TableHead>Value</TableHead>
                <TableHead>Allocation</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {view.snapshot.holdings.map((holding) => (
                <TableRow key={holding.optionCode || holding.optionName}>
                  <TableCell>{holding.optionName}</TableCell>
                  <TableCell>{holding.units}</TableCell>
                  <TableCell>{formatUnitPrice(holding.unitPrice)}</TableCell>
                  <TableCell>{formatCurrency(holding.value)}</TableCell>
                  <TableCell>{holding.allocation}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function SummaryCard({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle>{value}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground">{detail}</p>
      </CardContent>
    </Card>
  );
}

function LedgerPage({
  title,
  rows,
  range,
  onRange,
}: {
  title: string;
  rows: LedgerRow[];
  range: HistoryQuery;
  onRange: (range: HistoryQuery) => void;
}) {
  return (
    <div className="grid gap-4">
      <RangeForm key={`${range.fromDate}:${range.toDate}`} range={range} onRange={onRange} />
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>
            {rows.length} {rows.length === 1 ? "row" : "rows"} in this range.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-muted-foreground">
                    No rows in this range.
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>{row.effectiveDate}</TableCell>
                    <TableCell>{row.subtype}</TableCell>
                    <TableCell className="whitespace-normal">{formatLedgerDescription(row)}</TableCell>
                    <TableCell className="text-right">{formatLedgerAmount(row)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function ExportPage({
  range,
  busy,
  onRange,
  onExport,
}: {
  range: HistoryQuery;
  busy: boolean;
  onRange: (range: HistoryQuery) => void;
  onExport: (format: ExportFormat) => Promise<ExportResult>;
}) {
  return (
    <div className="grid gap-4">
      <RangeForm key={`${range.fromDate}:${range.toDate}`} range={range} onRange={onRange} />
      <Card>
        <CardHeader>
          <CardTitle>Export history</CardTitle>
          <CardDescription>
            Save the selected date range from the local database. Performance, fees, and contributions stay in
            separate tables. Amounts are written as decimal strings.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <p className="text-sm text-muted-foreground">
            An Excel workbook uses one sheet per table. A CSV export writes a zip archive with one file per table.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void onExport("xlsx")}>
              Export Excel workbook
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => void onExport("csv")}>
              Export CSV archive
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function PublicHistoryPage({ status }: { status: PublicHistoryStatus }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Public history</CardTitle>
        <CardDescription>
          Stored CPI and RBA cash-rate coverage. Download and ART collection run from Collection.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-2 text-sm">
          <li>{coverageLine("Monthly CPI", status.cpiMonthly, "observations")}</li>
          <li>{coverageLine("Quarterly CPI", status.cpiQuarterly, "observations")}</li>
          <li>{coverageLine("Daily RBA cash rate", status.cashDaily, "observations")}</li>
          <li>{coverageLine("Monthly RBA cash rate", status.cashMonthly, "observations")}</li>
        </ul>
      </CardContent>
    </Card>
  );
}

function CollectionPage({
  view,
  busy,
  onOpenLogin,
  onRefresh,
  onDownloadPublicHistory,
}: {
  view: HistoryView;
  busy: boolean;
  onOpenLogin: () => void;
  onRefresh: () => void;
  onDownloadPublicHistory: () => void;
}) {
  const collecting = view.collecting;
  const actionsDisabled = busy || collecting;
  const collectionError = collecting ? "" : view.collectionError || view.lastRun?.errorMessage || "";
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Sign in and sync</CardTitle>
          <CardDescription>
            Open ART login, refresh the Member Online session, and download public CPI and cash-rate history from
            this page.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Member Online</span>
            <Badge variant={view.sessionActive ? "default" : "secondary"}>{sessionLabel(view)}</Badge>
          </div>
          {view.loginStep === "browser" ? (
            <Alert>
              <AlertTitle>Finish signing in</AlertTitle>
              <AlertDescription>
                Complete ART login in the Member Online window. After login succeeds, that window closes and
                artmon collects in the background.
              </AlertDescription>
            </Alert>
          ) : null}
          {collecting ? (
            <Alert>
              <AlertTitle>Collecting from ART</AlertTitle>
              <AlertDescription>
                {view.collectionProgress || "Collecting from ART"}. The first collection reads recent
                transaction history and older statements, then writes them into the local database.
              </AlertDescription>
            </Alert>
          ) : null}
          {!collecting && view.lastRun?.outcome === "success" ? (
            <Alert>
              <AlertTitle>Collection succeeded</AlertTitle>
              <AlertDescription>
                Finished at {formatTimestamp(view.lastRun.finishedAt)}. {coverageLine("Contributions", view.contributionCoverage)}.{" "}
                {coverageLine("Fees", view.feeCoverage)}.
              </AlertDescription>
            </Alert>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {sessionAction(view.loginStep, view.sessionActive) === "login" ? (
              <Button disabled={actionsDisabled} onClick={onOpenLogin}>
                Open ART login
              </Button>
            ) : null}
            {sessionAction(view.loginStep, view.sessionActive) === "refresh" ? (
              <Button disabled={actionsDisabled} onClick={onRefresh}>
                {collecting ? "Collecting from ART…" : "Refresh from ART"}
              </Button>
            ) : null}
            <Button variant="outline" disabled={actionsDisabled} onClick={onDownloadPublicHistory}>
              Download CPI and RBA history
            </Button>
          </div>
        </CardContent>
      </Card>
      {collectionError ? (
        <Alert variant="destructive">
          <AlertTitle>Collection error</AlertTitle>
          <AlertDescription>{collectionError}</AlertDescription>
        </Alert>
      ) : null}
      {view.publicHistory.error ? (
        <Alert variant="destructive">
          <AlertTitle>Public history download failed</AlertTitle>
          <AlertDescription>{view.publicHistory.error}</AlertDescription>
        </Alert>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Last collection</CardTitle>
          <CardDescription>
            {collecting
              ? "A collection is running now."
              : view.lastRun
                ? `${outcomeLabel(view.lastRun.outcome)} at ${formatTimestamp(view.lastRun.finishedAt)}`
                : "No collection has been recorded yet."}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2">
          {view.lastRun && !collecting ? (
            <p className="text-sm text-muted-foreground">
              Snapshots written: {view.lastRun.snapshotCount}. New ledger rows stored: {view.lastRun.ledgerCount}.
            </p>
          ) : null}
          <p className="text-sm text-muted-foreground">{coverageLine("Contributions", view.contributionCoverage)}</p>
          <p className="text-sm text-muted-foreground">{coverageLine("Fees", view.feeCoverage)}</p>
        </CardContent>
      </Card>
      {view.lastRun && view.lastRun.unclassified.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Unclassified movements</CardTitle>
            <CardDescription>These rows did not match a performance, fee, contribution, or withdrawal rule.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.lastRun.unclassified.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>{row.effectiveDate}</TableCell>
                    <TableCell className="whitespace-normal">{row.description}</TableCell>
                    <TableCell className="text-right">{formatCurrency(row.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function formatLedgerAmount(row: LedgerRow): string {
  if (row.subtype === "unit_price_open") {
    return formatUnitPrice(row.amount);
  }
  return formatCurrency(row.amount);
}

function formatLedgerDescription(row: LedgerRow): string {
  return row.description.replace(/ unit price (-?\d+(?:\.\d+)?)$/, (_match, amount: string) => {
    return ` unit price ${formatUnitPrice(amount)}`;
  });
}

function coverageLine(label: string, coverage: SeriesCoverage | null, noun = "rows"): string {
  if (!coverage) {
    return `${label}: none stored yet`;
  }
  return `${label}: ${coverage.count} ${noun} from ${coverage.fromDate} to ${coverage.toDate}`;
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString();
}

function outcomeLabel(outcome: RunLog["outcome"]): string {
  switch (outcome) {
    case "success":
      return "Succeeded";
    case "partial_write":
      return "Partial write";
    case "auth_failure":
      return "Sign-in failed";
    case "collection_failure":
      return "Failed";
    case "upstream_change":
      return "Portal response changed";
    default: {
      const exhaustive: never = outcome;
      throw new Error(`Unhandled collection outcome: ${exhaustive}`);
    }
  }
}

function sessionLabel(view: HistoryView): string {
  if (view.sessionActive && view.loginStep === "authenticated") {
    return "Signed in";
  }
  switch (view.loginStep) {
    case "signed_out":
      return "Signed out";
    case "browser":
      return "Signing in";
    case "authenticated":
      return "Signed in";
    default: {
      const exhaustive: never = view.loginStep;
      throw new Error(`Unhandled login step: ${exhaustive}`);
    }
  }
}

function sessionAction(step: LoginStep, sessionActive: boolean): "login" | "refresh" | "wait" {
  if (sessionActive && step === "authenticated") {
    return "refresh";
  }
  switch (step) {
    case "signed_out":
      return "login";
    case "browser":
      return "wait";
    case "authenticated":
      return "refresh";
    default: {
      const exhaustive: never = step;
      throw new Error(`Unhandled login step: ${exhaustive}`);
    }
  }
}

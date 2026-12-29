import type { HistoryQuery, HistoryView, LedgerRow, PublicHistoryStatus, SeriesCoverage } from "../../electron/types";
import type { DataPage } from "@/nav";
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
import { RangeForm } from "./range-form";

export function DataPageView({
  page,
  view,
  range,
  busy,
  onRange,
  onDownloadPublicHistory,
}: {
  page: DataPage;
  view: HistoryView;
  range: HistoryQuery;
  busy: boolean;
  onRange: (range: HistoryQuery) => void;
  onDownloadPublicHistory: () => void;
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
      return (
        <PublicHistoryPage
          status={view.publicHistory}
          busy={busy}
          onDownload={onDownloadPublicHistory}
        />
      );
    case "collection":
      return <CollectionPage view={view} />;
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
        <SummaryCard label="Balance" value={`${view.snapshot.accountBalance} AUD`} detail={`As at ${view.snapshot.balanceDate}`} />
        <SummaryCard label="Unit prices" value={view.snapshot.unitPriceDate} detail="Latest declared unit-price date" />
        <SummaryCard
          label="Investment earnings"
          value={`${view.snapshot.investmentEarnings} AUD`}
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
                  <TableCell>{holding.unitPrice}</TableCell>
                  <TableCell>{holding.value}</TableCell>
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
                    <TableCell className="whitespace-normal">{row.description}</TableCell>
                    <TableCell className="text-right">{row.amount}</TableCell>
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

function PublicHistoryPage({
  status,
  busy,
  onDownload,
}: {
  status: PublicHistoryStatus;
  busy: boolean;
  onDownload: () => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Public history</CardTitle>
        <CardDescription>
          CPI and RBA cash rates download from the Reserve Bank tables. This does not need an ART login.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <ul className="grid gap-2 text-sm">
          <li>{coverageLine("Monthly CPI", status.cpiMonthly)}</li>
          <li>{coverageLine("Quarterly CPI", status.cpiQuarterly)}</li>
          <li>{coverageLine("Daily RBA cash rate", status.cashDaily)}</li>
          <li>{coverageLine("Monthly RBA cash rate", status.cashMonthly)}</li>
        </ul>
        {status.error ? (
          <Alert variant="destructive">
            <AlertTitle>Download failed</AlertTitle>
            <AlertDescription>{status.error}</AlertDescription>
          </Alert>
        ) : null}
        <div>
          <Button disabled={busy} onClick={onDownload}>
            Download CPI and RBA history
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function CollectionPage({ view }: { view: HistoryView }) {
  if (!view.lastRun) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Last collection</CardTitle>
          <CardDescription>No collection has been recorded yet.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Last collection</CardTitle>
          <CardDescription>
            {view.lastRun.outcome} at {view.lastRun.finishedAt}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <p className="text-sm text-muted-foreground">
            Snapshots written: {view.lastRun.snapshotCount}. Ledger rows written: {view.lastRun.ledgerCount}.
          </p>
          {view.lastRun.errorMessage ? (
            <Alert variant="destructive">
              <AlertTitle>Collection error</AlertTitle>
              <AlertDescription>{view.lastRun.errorMessage}</AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>
      {view.lastRun.unclassified.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Unclassified movements</CardTitle>
            <CardDescription>These rows did not match a performance, fee, or contribution rule.</CardDescription>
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
                    <TableCell className="text-right">{row.amount}</TableCell>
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

function coverageLine(label: string, coverage: SeriesCoverage | null): string {
  if (!coverage) {
    return `${label}: not downloaded yet`;
  }
  return `${label}: ${coverage.count} observations from ${coverage.fromDate} to ${coverage.toDate}`;
}

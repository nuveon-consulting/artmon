import type { HistoryQuery, HistoryView } from "../../electron/types";
import type { ReportPage } from "@/nav";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartPanel } from "./chart-panel";
import { renderReport } from "./charts";
import { RangeForm } from "./range-form";

export function ReportPageView({
  page,
  view,
  range,
  onRange,
}: {
  page: ReportPage;
  view: HistoryView;
  range: HistoryQuery;
  onRange: (range: HistoryQuery) => void;
}) {
  return (
    <div className="grid gap-4">
      <RangeForm key={`${range.fromDate}:${range.toDate}`} range={range} onRange={onRange} />
      <Card>
        <CardHeader>
          <CardTitle>{reportTitle(page)}</CardTitle>
          <CardDescription>{reportDescription(page)}</CardDescription>
        </CardHeader>
        <CardContent>
          <ChartPanel html={renderReport(view.charts, page, range)} />
        </CardContent>
      </Card>
    </div>
  );
}

function reportTitle(page: ReportPage): string {
  switch (page) {
    case "unit-prices":
      return "Unit prices";
    case "cpi-adjusted":
      return "CPI-adjusted unit prices";
    case "rba-adjusted":
      return "RBA-adjusted unit prices";
    case "movements":
      return "Fees, contributions and tax";
    case "contribution-earnings":
      return "Earnings from contributions";
    case "cpi-adjusted-portfolio":
      return "CPI-adjusted portfolio value";
    case "cpi-adjusted-earnings":
      return "CPI-adjusted earnings";
    case "rba-adjusted-earnings":
      return "RBA-adjusted earnings";
    default: {
      const exhaustive: never = page;
      throw new Error(`Unhandled report page: ${exhaustive}`);
    }
  }
}

function reportDescription(page: ReportPage): string {
  switch (page) {
    case "unit-prices":
      return "Daily unit prices for held options, independent of contributions and account fees.";
    case "cpi-adjusted":
      return "Unit prices and the same prices in the purchasing power of the first date in this range.";
    case "rba-adjusted":
      return "Unit prices and the same prices restated against the cash-rate index of the first date in this range.";
    case "movements":
      return "Account fees, contributions, contributions tax, and withdrawals as separate series.";
    case "contribution-earnings":
      return "Earnings, contributions, and prior value stacked back from the current account balance. Each available series is shown even when reconstructed earnings start later. Prior value is omitted when contribution history starts from zero. Before reconstructed earnings begin, account value follows contributions and compounds between stored historic balances, so the estimated path meets each known balance and then the first reconstructed balance.";
    case "cpi-adjusted-portfolio":
      return "Account value and the same value in the purchasing power of the first date in this range.";
    case "cpi-adjusted-earnings":
      return "Cumulative earnings and the same earnings in the purchasing power of the first date in this range.";
    case "rba-adjusted-earnings":
      return "Cumulative earnings and the same earnings restated against the cash-rate index of the first date in this range.";
    default: {
      const exhaustive: never = page;
      throw new Error(`Unhandled report page: ${exhaustive}`);
    }
  }
}

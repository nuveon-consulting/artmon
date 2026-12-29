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
          <ChartPanel html={renderReport(view.charts, page)} />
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
      return "Unit prices restated in current purchasing power.";
    case "rba-adjusted":
      return "Unit prices restated against the RBA cash rate total return index.";
    case "movements":
      return "Account fees, contributions, and contributions tax as separate series.";
    case "contribution-earnings":
      return "Earnings, contributions, and prior value stacked back from the current account balance.";
    case "cpi-adjusted-earnings":
      return "Investment earnings restated in current purchasing power.";
    case "rba-adjusted-earnings":
      return "Investment earnings restated against the RBA cash rate total return index.";
    default: {
      const exhaustive: never = page;
      throw new Error(`Unhandled report page: ${exhaustive}`);
    }
  }
}

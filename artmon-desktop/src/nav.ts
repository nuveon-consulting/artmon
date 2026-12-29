export type DataPage =
  | "snapshot"
  | "performance"
  | "fees"
  | "contributions"
  | "public-history"
  | "collection";

export type ReportPage = "unit-prices" | "cpi-adjusted" | "rba-adjusted" | "movements" | "contribution-earnings";

export type AppPage = DataPage | ReportPage;

export const DATA_PAGES: Array<{ id: DataPage; label: string }> = [
  { id: "snapshot", label: "Snapshot" },
  { id: "performance", label: "Performance" },
  { id: "fees", label: "Fees" },
  { id: "contributions", label: "Contributions" },
  { id: "public-history", label: "Public history" },
  { id: "collection", label: "Collection" },
];

export const REPORT_PAGES: Array<{ id: ReportPage; label: string }> = [
  { id: "unit-prices", label: "Unit prices" },
  { id: "cpi-adjusted", label: "CPI-adjusted unit prices" },
  { id: "rba-adjusted", label: "RBA-adjusted unit prices" },
  { id: "movements", label: "Fees, contributions and tax" },
  { id: "contribution-earnings", label: "Earnings from contributions" },
];

export function isReportPage(page: AppPage): page is ReportPage {
  return REPORT_PAGES.some((item) => item.id === page);
}

export function pageTitle(page: AppPage): string {
  const match = [...DATA_PAGES, ...REPORT_PAGES].find((item) => item.id === page);
  return match?.label ?? "artmon";
}

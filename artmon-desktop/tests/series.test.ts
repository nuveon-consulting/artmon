import assert from "node:assert/strict";
import test from "node:test";
import { addMoney } from "../electron/money.js";
import {
  cashFlowAdjustedPerformance,
  contributionEarningsSeries,
  cpiAdjustedEarnings,
  cpiAdjustedEarningsReturnRate,
  cpiAdjustedPortfolioValue,
  cpiAdjustedUnitPrices,
  cashIndexOnOrBefore,
  cpiOnOrBefore,
  dailyTotals,
  earningsTrend,
  rbaAdjustedEarningsReturnRate,
  historyCharts,
  latestCashIndex,
  latestCpi,
  rbaAdjustedEarnings,
  rbaAdjustedUnitPrices,
  latestSnapshotsByBalanceDate,
  unitPricePerformance,
  unitPriceSeries,
  unitPriceTrend,
} from "../electron/series.js";
import type { LedgerRow, Snapshot } from "../electron/types.js";

function snapshot(capturedAt: string, balanceDate: string, balance: string, unitPrice: string): Snapshot {
  return {
    id: `snap:${capturedAt}`,
    capturedAt,
    accountBalance: balance,
    balanceDate,
    unitPriceDate: balanceDate,
    investmentEarnings: "0",
    source: "fixture",
    holdings: [
      {
        optionCode: "BAL",
        optionName: "Balanced",
        units: "1000",
        unitPrice,
        value: balance,
        allocation: "100",
        unitPriceDate: balanceDate,
      },
    ],
  };
}

function row(date: string, amount: string, kind: LedgerRow["kind"], subtype: string): LedgerRow {
  return {
    id: `${kind}:${date}:${subtype}:${amount}`,
    effectiveDate: date,
    postedAt: `${date}T00:00:00Z`,
    kind,
    subtype,
    amount,
    currency: "AUD",
    optionName: "",
    description: subtype,
    rawRef: subtype,
  };
}

test("keeps the latest snapshot for each balance date", () => {
  const series = latestSnapshotsByBalanceDate([
    snapshot("2026-12-23T01:00:00Z", "2026-12-23", "100000", "100"),
    snapshot("2026-12-23T03:00:00Z", "2026-12-23", "100100", "100.1"),
    snapshot("2026-12-24T01:00:00Z", "2026-12-24", "100200", "100.2"),
  ]);
  assert.equal(series.length, 2);
  assert.equal(series[0].accountBalance, "100100");
  assert.equal(series[1].accountBalance, "100200");
});

test("sums ledger amounts by date without mixing series", () => {
  const fees = dailyTotals([
    row("2026-12-15", "-10", "fee", "admin_fee_flat"),
    row("2026-12-15", "-20", "insurance", "insurance_premium"),
  ]);
  const charts = historyCharts(
    [snapshot("2026-12-23T01:00:00Z", "2026-12-23", "100000", "100")],
    [
      row("2026-12-15", "-10", "fee", "admin_fee_flat"),
      row("2026-12-15", "-20", "insurance", "insurance_premium"),
    ],
    [
      row("2026-12-10", "500", "contribution", "employer_sg"),
      row("2026-12-10", "-75", "tax", "contributions_tax"),
    ],
    [],
    [],
    [],
    [row("2020-04-30", "-100", "withdrawal", "withdrawal")],
  );
  assert.equal(fees[0].amount, "-30");
  assert.equal(charts.fees[0].amount, "-30");
  assert.equal(charts.contributions[0].amount, "500");
  assert.equal(charts.tax[0].amount, "-75");
  assert.equal(charts.withdrawals[0].amount, "-100");
  assert.equal(charts.unitPrices[0].points[0].amount, "100");
});

test("charts daily unit prices for held options", () => {
  const charts = historyCharts(
    [snapshot("2026-12-23T01:00:00Z", "2026-12-23", "100000", "101")],
    [],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-21", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-22", unitPrice: "100.5" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "101" },
    ],
  );
  assert.equal(charts.unitPrices[0].points.length, 3);
  assert.equal(charts.unitPrices[0].points[0].amount, "100");
  assert.equal(charts.unitPrices[0].points[2].amount, "101");
  assert.equal(charts.unitPriceTrends[0].points.length, 3);
  assert.equal(charts.unitPriceTrends[0].points[0].date, "2026-12-21");
  assert.equal(charts.unitPriceTrends[0].points[2].date, "2026-12-23");
  assert.equal(unitPriceSeries([], [snapshot("2026-12-23T01:00:00Z", "2026-12-23", "100000", "101")])[0].points[0].amount, "101");
});

test("offsets unit prices by historic and current CPI", () => {
  const cpi = [
    { date: "2024-03-31", indexValue: "90", frequency: "quarterly" as const },
    { date: "2026-06-30", indexValue: "100", frequency: "monthly" as const },
    { date: "2026-09-30", indexValue: "110", frequency: "monthly" as const },
  ];
  assert.equal(latestCpi(cpi)?.indexValue, "110");
  assert.equal(cpiOnOrBefore(cpi, "2026-07-15")?.indexValue, "100");
  assert.equal(cpiOnOrBefore(cpi, "2024-04-01")?.indexValue, "90");
  const charts = historyCharts(
    [],
    [],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-06-30", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-09-30", unitPrice: "121" },
    ],
    cpi,
  );
  assert.equal(charts.cpiAdjustedUnitPrices[0]?.points[0]?.amount, "100");
  assert.equal(charts.cpiAdjustedUnitPrices[0]?.points[1]?.amount, "110");
  assert.equal(charts.cpiAdjustedTrends[0]?.points.length, 2);
  assert.equal(charts.cpiAdjustedTrends[0]?.points[0]?.date, "2026-06-30");
  assert.equal(charts.cpiAdjustedTrends[0]?.points[1]?.date, "2026-09-30");
  const decimalAdjusted = cpiAdjustedUnitPrices(
    [{ name: "Balanced", points: [{ date: "2026-06-30", amount: "2.5" }] }],
    cpi,
  );
  assert.equal(decimalAdjusted.adjusted[0]?.points[0]?.amount, "2.5");
  const adjusted = cpiAdjustedUnitPrices(charts.unitPrices, cpi);
  assert.match(adjusted.adjusted[0]?.points[0]?.hover ?? "", /CPI 100 on 2026-06-30/);
  assert.match(adjusted.adjusted[0]?.points[1]?.hover ?? "", /Base CPI 100 on 2026-06-30/);
});

test("offsets unit prices by the historic and current RBA cash rate index", () => {
  const cashIndex = [
    { date: "2026-06-30", indexValue: "100" },
    { date: "2026-07-15", indexValue: "102" },
    { date: "2026-09-30", indexValue: "110" },
  ];
  assert.equal(latestCashIndex(cashIndex)?.indexValue, "110");
  assert.equal(cashIndexOnOrBefore(cashIndex, "2026-07-20")?.indexValue, "102");
  const charts = historyCharts(
    [],
    [],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-06-30", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-09-30", unitPrice: "121" },
    ],
    [],
    cashIndex,
  );
  assert.equal(charts.rbaAdjustedUnitPrices[0]?.points[0]?.amount, "100");
  assert.equal(charts.rbaAdjustedUnitPrices[0]?.points[1]?.amount, "110");
  assert.equal(charts.rbaAdjustedTrends[0]?.points.length, 2);
  const adjusted = rbaAdjustedUnitPrices(charts.unitPrices, cashIndex);
  assert.match(adjusted.adjusted[0]?.points[0]?.hover ?? "", /Cash rate index 100 on 2026-06-30/);
  assert.match(adjusted.adjusted[0]?.points[1]?.hover ?? "", /Base cash rate index 100 on 2026-06-30/);
});

test("fits a unit-price trend and reports the effective annual growth rate", () => {
  const trend = unitPriceTrend({
    name: "Balanced",
    points: [
      { date: "2026-01-01", amount: "100" },
      { date: "2027-01-01", amount: "110" },
    ],
  });
  assert.ok(trend);
  assert.equal(trend.points[0].amount, "100");
  assert.equal(trend.points[1].amount, "110");
  assert.equal(trend.periodRatePercent, "10.0");
  assert.equal(trend.annualRatePercent, "10.0");
});

test("removes contributions, fees, and tax from investment performance", () => {
  const performance = cashFlowAdjustedPerformance(
    [
      { date: "2026-11-30", amount: "99000" },
      { date: "2026-12-23", amount: "100000" },
    ],
    [
      row("2026-12-10", "500", "contribution", "employer_sg"),
      row("2026-12-10", "-75", "tax", "contributions_tax"),
      row("2026-12-15", "-10", "fee", "admin_fee_flat"),
    ],
  );
  assert.equal(performance[0].amount, "0");
  assert.equal(performance[1].amount, "585");
});

test("stacks earnings, contributions, and prior value back from the snapshot", () => {
  const held = snapshot("2026-12-23T01:00:00Z", "2026-12-23", "110000", "110");
  const series = contributionEarningsSeries(
    [
      row("2026-12-10", "500", "contribution", "employer_sg"),
      row("2026-12-10", "-75", "tax", "contributions_tax"),
    ],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-10", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "110" },
    ],
    held,
    { fromDate: "2026-12-01", toDate: "2026-12-31" },
  );
  assert.equal(series.earnings[0]?.amount, "0");
  assert.equal(series.contributions[0]?.amount, "425");
  assert.equal(series.stacked[0]?.amount, "100000");
  assert.equal(series.prior[0]?.amount, "99575");
  assert.equal(series.total[0]?.amount, "100000");
  assert.equal(series.earnings[1]?.amount, "10000");
  assert.equal(series.contributions[1]?.amount, "425");
  assert.equal(series.stacked[1]?.amount, "100000");
  assert.equal(series.prior[1]?.amount, "99575");
  assert.equal(series.total[1]?.amount, "110000");
});

test("omits contribution points before contribution history and when none exist", () => {
  const held = snapshot("2026-12-23T01:00:00Z", "2026-12-23", "110000", "110");
  const prices = [
    { optionCode: "BAL", optionName: "Balanced", date: "2026-12-01", unitPrice: "100" },
    { optionCode: "BAL", optionName: "Balanced", date: "2026-12-10", unitPrice: "100" },
    { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "110" },
  ];
  const withLateContribution = contributionEarningsSeries(
    [row("2026-12-10", "500", "contribution", "employer_sg")],
    [],
    prices,
    held,
    { fromDate: "2026-12-01", toDate: "2026-12-31" },
  );
  assert.equal(withLateContribution.earnings[0]?.date, "2026-12-01");
  assert.equal(withLateContribution.contributions[0]?.date, "2026-12-10");
  assert.equal(withLateContribution.contributions.at(-1)?.date, "2026-12-23");
  const withoutContributions = contributionEarningsSeries([], [], prices, held, {
    fromDate: "2026-12-01",
    toDate: "2026-12-31",
  });
  assert.equal(withoutContributions.contributions.length, 0);
  assert.equal(withoutContributions.earnings.length, 3);
  assert.equal(withoutContributions.total.length, 3);
});

test("increases cumulative contributions when a later contribution arrives", () => {
  const held = snapshot("2026-12-23T01:00:00Z", "2026-12-23", "110200", "110");
  held.holdings[0].units = "1001.81818181";
  const series = contributionEarningsSeries(
    [
      row("2026-12-10", "500", "contribution", "employer_sg"),
      row("2026-12-20", "200", "contribution", "employer_sg"),
    ],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-10", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-20", unitPrice: "110" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "110" },
    ],
    held,
    { fromDate: "2026-12-01", toDate: "2026-12-31" },
  );
  assert.equal(series.contributions[0]?.amount, "500");
  assert.equal(series.prior[0]?.amount, "99500");
  assert.equal(series.total[0]?.amount, "100000");
  assert.equal(series.contributions[1]?.amount, "700");
  assert.equal(series.earnings[1]?.amount, "10000");
  assert.equal(series.stacked[1]?.amount, "100200");
  assert.equal(series.prior[1]?.amount, "99500");
  assert.equal(series.contributions[2]?.amount, "700");
  assert.equal(series.earnings[2]?.amount, "10000");
  assert.equal(series.prior[2]?.amount, "99500");
  assert.equal(series.total[2]?.amount, "110200");
});

test("keeps earlier cumulative contributions when the selected range starts later", () => {
  const held = snapshot("2026-12-23T01:00:00Z", "2026-12-23", "110000", "110");
  const series = contributionEarningsSeries(
    [row("2026-12-10", "500", "contribution", "employer_sg")],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-10", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "110" },
    ],
    held,
    { fromDate: "2026-12-20", toDate: "2026-12-31" },
  );
  assert.equal(series.contributions.length, 1);
  assert.equal(series.contributions[0]?.date, "2026-12-23");
  assert.equal(series.contributions[0]?.amount, "500");
  assert.equal(series.earnings[0]?.amount, "10000");
  assert.equal(series.stacked[0]?.amount, "100000");
  assert.equal(series.prior[0]?.amount, "99500");
  assert.equal(series.total[0]?.amount, "110000");
});

test("lets fees reduce reconstructed account value without reducing the contributions line", () => {
  const held = snapshot("2026-12-23T01:00:00Z", "2026-12-23", "109989", "110");
  held.holdings[0].units = "999.9";
  const series = contributionEarningsSeries(
    [row("2026-12-10", "500", "contribution", "employer_sg")],
    [row("2026-12-15", "-10", "fee", "admin_fee_flat")],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-10", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-15", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "110" },
    ],
    held,
    { fromDate: "2026-12-01", toDate: "2026-12-31" },
  );
  assert.equal(series.contributions[0]?.amount, "500");
  assert.equal(series.prior[0]?.amount, "99500");
  assert.equal(series.contributions[2]?.amount, "500");
  assert.equal(series.earnings[1]?.amount, "0");
  assert.equal(series.prior[1]?.amount, "99490");
  assert.equal(series.total[1]?.amount, "99990");
  assert.equal(series.earnings[2]?.amount, "9999");
  assert.equal(series.prior[2]?.amount, "99490");
  assert.equal(series.total[2]?.amount, "109989");
});

test("shows contributions when reconstructed earnings start later", () => {
  const held = snapshot("2026-12-23T01:00:00Z", "2026-12-23", "110000", "110");
  const series = contributionEarningsSeries(
    [row("2014-12-01", "500", "contribution", "employer_sg")],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-20", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "110" },
    ],
    held,
    { fromDate: "2014-12-01", toDate: "2026-12-31" },
  );
  assert.equal(series.contributions[0]?.date, "2014-12-01");
  assert.equal(series.contributions[0]?.amount, "500");
  assert.equal(series.contributions.find((point) => point.date === "2014-12-10")?.amount, "500");
  assert.equal(series.earnings[0]?.date, "2014-12-01");
  assert.equal(series.total[0]?.date, "2014-12-01");
  assert.equal(series.prior.length, 0);
  assert.equal(series.stacked[0]?.amount, "500");
  assert.equal(series.total.find((point) => point.date === "2026-12-20")?.amount, "100000");
});

test("omits prior value when contribution history starts from zero", () => {
  const held = snapshot("2026-12-23T01:00:00Z", "2026-12-23", "110000", "110");
  const series = contributionEarningsSeries(
    [row("2014-12-01", "500", "contribution", "employer_sg")],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-20", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "110" },
    ],
    held,
    { fromDate: "2014-12-01", toDate: "2026-12-31" },
  );
  assert.equal(series.contributions[0]?.date, "2014-12-01");
  assert.equal(series.prior.length, 0);
  assert.equal(series.stacked[0]?.amount, "500");
  assert.equal(series.stacked.find((point) => point.date === "2026-12-20")?.amount, "500");
});

test("extrapolates account value from contributions with compounding before reconstructed earnings", () => {
  const held = snapshot("2026-12-23T01:00:00Z", "2026-12-23", "110000", "110");
  const series = contributionEarningsSeries(
    [row("2014-12-01", "500", "contribution", "employer_sg")],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-20", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "110" },
    ],
    held,
    { fromDate: "2014-12-01", toDate: "2026-12-31" },
  );
  const before = series.total.find((point) => point.date === "2020-12-01");
  const reconstructed = series.total.find((point) => point.date === "2026-12-20");
  assert.equal(series.contributions.find((point) => point.date === "2020-12-01")?.amount, "500");
  assert.ok(before);
  assert.equal(reconstructed?.amount, "100000");
  assert.equal(
    addMoney(series.earnings.find((point) => point.date === "2020-12-01")?.amount ?? "0", "500"),
    before?.amount,
  );
  const withoutExtrapolation = contributionEarningsSeries(
    [row("2014-12-01", "500", "contribution", "employer_sg")],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-20", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "110" },
    ],
    held,
    { fromDate: "2014-12-01", toDate: "2026-12-31" },
    { extrapolate: false },
  );
  assert.equal(withoutExtrapolation.total[0]?.date, "2026-12-20");
});

test("anchors extrapolated account value to stored historic balances", () => {
  const held = snapshot("2026-12-23T01:00:00Z", "2026-12-23", "110000", "110");
  const series = contributionEarningsSeries(
    [row("2014-12-01", "500", "contribution", "employer_sg")],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-20", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "110" },
    ],
    held,
    { fromDate: "2014-12-01", toDate: "2026-12-31" },
    { balances: [{ date: "2020-06-30", amount: "20000" }] },
  );
  assert.equal(series.total.find((point) => point.date === "2020-06-30")?.amount, "20000");
  assert.equal(series.total.find((point) => point.date === "2026-12-20")?.amount, "100000");
  assert.ok(series.total.find((point) => point.date === "2018-06-30"));
});

test("keeps prior value when reconstructed history starts before contributions", () => {
  const held = snapshot("2026-12-23T01:00:00Z", "2026-12-23", "110000", "110");
  const series = contributionEarningsSeries(
    [row("2026-12-10", "500", "contribution", "employer_sg")],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-01", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-10", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "110" },
    ],
    held,
    { fromDate: "2026-12-01", toDate: "2026-12-31" },
  );
  assert.equal(series.contributions[0]?.date, "2026-12-10");
  assert.equal(series.prior[0]?.date, "2026-12-01");
  assert.ok(series.prior.length > 0);
});

test("shows contributions when reconstructed earnings are missing", () => {
  const series = contributionEarningsSeries(
    [row("2026-12-10", "500", "contribution", "employer_sg")],
    [],
    [],
    snapshot("2026-12-23T01:00:00Z", "2026-12-23", "110000", "110"),
    { fromDate: "2026-12-01", toDate: "2026-12-31" },
  );
  assert.equal(series.contributions[0]?.date, "2026-12-10");
  assert.equal(series.contributions[0]?.amount, "500");
  assert.equal(series.earnings.length, 0);
  assert.equal(series.total.length, 0);
  assert.equal(series.prior.length, 0);
});

test("increases cumulative earnings when later unit prices rise", () => {
  const held = snapshot("2026-12-24T01:00:00Z", "2026-12-24", "120000", "120");
  const series = contributionEarningsSeries(
    [row("2026-12-10", "500", "contribution", "employer_sg")],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-10", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "110" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-24", unitPrice: "120" },
    ],
    held,
    { fromDate: "2026-12-01", toDate: "2026-12-31" },
  );
  assert.equal(series.earnings[0]?.amount, "0");
  assert.equal(series.earnings[1]?.amount, "10000");
  assert.equal(series.earnings[2]?.amount, "20000");
  assert.equal(series.contributions[2]?.amount, "500");
  assert.equal(series.stacked[2]?.amount, "100000");
  assert.equal(series.prior[2]?.amount, "99500");
  assert.equal(series.total[2]?.amount, "120000");
});

test("restates earnings in the purchasing power of the first date", () => {
  const held = snapshot("2026-12-24T01:00:00Z", "2026-12-24", "120000", "120");
  const series = contributionEarningsSeries(
    [row("2026-12-10", "500", "contribution", "employer_sg")],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-10", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "110" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-24", unitPrice: "120" },
    ],
    held,
    { fromDate: "2026-12-01", toDate: "2026-12-31" },
  );
  const adjusted = cpiAdjustedEarnings(series.earnings, [
    { date: "2026-12-10", indexValue: "100", frequency: "monthly" },
    { date: "2026-12-23", indexValue: "100", frequency: "monthly" },
    { date: "2026-12-24", indexValue: "110", frequency: "monthly" },
  ]);
  assert.equal(adjusted[0]?.amount, "0");
  assert.equal(adjusted[1]?.amount, "10000");
  assert.equal(adjusted[2]?.amount, "18181.82");
  assert.notEqual(adjusted[2]?.amount, series.earnings[2]?.amount);
  assert.match(adjusted[1]?.hover ?? "", /CPI 100 on 2026-12-23/);
  assert.match(adjusted[2]?.hover ?? "", /Base CPI 100 on 2026-12-10/);
  assert.equal(cpiAdjustedEarnings(series.earnings, []).length, 0);
  const trend = earningsTrend({ name: "Earnings", points: adjusted });
  assert.ok(trend);
  assert.equal(trend.points.length, 3);
  assert.equal(trend.annualRatePercent, "");
});

test("restates portfolio value in the purchasing power of the first date", () => {
  const adjusted = cpiAdjustedPortfolioValue(
    [
      { date: "2026-06-30", amount: "90000" },
      { date: "2026-07-31", amount: "95000" },
      { date: "2026-09-30", amount: "100000" },
    ],
    [
      { date: "2026-06-30", indexValue: "100", frequency: "monthly" },
      { date: "2026-07-31", indexValue: "100", frequency: "monthly" },
      { date: "2026-09-30", indexValue: "110", frequency: "monthly" },
    ],
  );
  assert.equal(adjusted[0]?.amount, "90000");
  assert.equal(adjusted[1]?.amount, "95000");
  assert.equal(adjusted[2]?.amount, "90909.09");
  assert.match(adjusted[2]?.hover ?? "", /Portfolio value: 100000 AUD/);
  assert.equal(cpiAdjustedPortfolioValue([{ date: "2026-09-30", amount: "100000" }], []).length, 0);
});

test("reports the CPI-adjusted annual investment return for earnings", () => {
  const held = snapshot("2027-01-01T01:00:00Z", "2027-01-01", "110000", "110");
  const series = contributionEarningsSeries(
    [],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-01-01", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2027-01-01", unitPrice: "110" },
    ],
    held,
    { fromDate: "2026-01-01", toDate: "2027-01-01" },
  );
  assert.equal(
    cpiAdjustedEarningsReturnRate(series, [
      { date: "2026-01-01", indexValue: "100", frequency: "monthly" },
      { date: "2027-01-01", indexValue: "100", frequency: "monthly" },
    ]),
    "10.0",
  );
  assert.equal(
    cpiAdjustedEarningsReturnRate(series, [
      { date: "2026-01-01", indexValue: "100", frequency: "monthly" },
      { date: "2027-01-01", indexValue: "110", frequency: "monthly" },
    ]),
    "0.0",
  );
});

test("restates earnings against the RBA cash rate index", () => {
  const held = snapshot("2026-12-24T01:00:00Z", "2026-12-24", "120000", "120");
  const series = contributionEarningsSeries(
    [row("2026-12-10", "500", "contribution", "employer_sg")],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-10", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-23", unitPrice: "110" },
      { optionCode: "BAL", optionName: "Balanced", date: "2026-12-24", unitPrice: "120" },
    ],
    held,
    { fromDate: "2026-12-01", toDate: "2026-12-31" },
  );
  const adjusted = rbaAdjustedEarnings(series.earnings, [
    { date: "2026-12-10", indexValue: "100" },
    { date: "2026-12-23", indexValue: "100" },
    { date: "2026-12-24", indexValue: "110" },
  ]);
  assert.equal(adjusted[0]?.amount, "0");
  assert.equal(adjusted[1]?.amount, "10000");
  assert.equal(adjusted[2]?.amount, "18181.82");
  assert.notEqual(adjusted[2]?.amount, series.earnings[2]?.amount);
  assert.match(adjusted[1]?.hover ?? "", /Cash rate index 100 on 2026-12-23/);
  assert.match(adjusted[2]?.hover ?? "", /Base Cash rate index 100 on 2026-12-10/);
  assert.equal(rbaAdjustedEarnings(series.earnings, []).length, 0);
  const trend = earningsTrend({ name: "Earnings", points: adjusted });
  assert.ok(trend);
  assert.equal(trend.points.length, 3);
  assert.equal(trend.annualRatePercent, "");
});

test("reports the RBA-adjusted annual investment return for earnings", () => {
  const held = snapshot("2027-01-01T01:00:00Z", "2027-01-01", "110000", "110");
  const series = contributionEarningsSeries(
    [],
    [],
    [
      { optionCode: "BAL", optionName: "Balanced", date: "2026-01-01", unitPrice: "100" },
      { optionCode: "BAL", optionName: "Balanced", date: "2027-01-01", unitPrice: "110" },
    ],
    held,
    { fromDate: "2026-01-01", toDate: "2027-01-01" },
  );
  assert.equal(
    rbaAdjustedEarningsReturnRate(series, [
      { date: "2026-01-01", indexValue: "100" },
      { date: "2027-01-01", indexValue: "100" },
    ]),
    "10.0",
  );
  assert.equal(
    rbaAdjustedEarningsReturnRate(series, [
      { date: "2026-01-01", indexValue: "100" },
      { date: "2027-01-01", indexValue: "110" },
    ]),
    "0.0",
  );
});

test("measures unit-price performance on units already held", () => {
  const previous = snapshot("2026-12-23T01:00:00Z", "2026-12-23", "100000", "100");
  const current = snapshot("2026-12-24T01:00:00Z", "2026-12-24", "111100", "101");
  current.holdings[0].units = "1100";
  const performance = unitPricePerformance([previous, current]);
  assert.equal(performance[1].amount, "1000");
});

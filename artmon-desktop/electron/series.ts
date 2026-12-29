import { addMoney, divideMoney, multiplyMoney, normalizeMoney, subtractMoney } from "./money.js";
import type {
  BalancePoint,
  CashIndexPoint,
  ChartPoint,
  ContributionEarningsChart,
  CpiPoint,
  HistoryCharts,
  HistoryQuery,
  LedgerRow,
  NamedChartSeries,
  Snapshot,
  SnapshotView,
  UnitPricePoint,
  UnitPriceTrend,
} from "./types.js";

export function snapshotView(snapshot: Snapshot): SnapshotView {
  return {
    capturedAt: snapshot.capturedAt,
    accountBalance: snapshot.accountBalance,
    balanceDate: snapshot.balanceDate,
    unitPriceDate: snapshot.unitPriceDate,
    investmentEarnings: snapshot.investmentEarnings,
    holdings: snapshot.holdings,
  };
}

export function latestSnapshotsByBalanceDate(snapshots: Snapshot[]): Snapshot[] {
  const latest = new Map<string, Snapshot>();
  for (const snapshot of snapshots) {
    const date = snapshot.balanceDate || snapshot.capturedAt.slice(0, 10);
    const current = latest.get(date);
    if (!current || snapshot.capturedAt >= current.capturedAt) {
      latest.set(date, snapshot);
    }
  }
  return [...latest.values()].sort((left, right) =>
    (left.balanceDate || left.capturedAt).localeCompare(right.balanceDate || right.capturedAt),
  );
}

export function dailyTotals(rows: LedgerRow[]): ChartPoint[] {
  const totals = new Map<string, string>();
  for (const row of rows) {
    const current = totals.get(row.effectiveDate) ?? "0";
    totals.set(row.effectiveDate, addMoney(current, row.amount));
  }
  return [...totals.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, amount]) => ({ date, amount }));
}

export function mergeBalanceHistory(history: BalancePoint[], snapshots: Snapshot[]): BalancePoint[] {
  const latest = new Map<string, string>();
  for (const point of history) {
    latest.set(point.date, point.amount);
  }
  for (const snapshot of latestSnapshotsByBalanceDate(snapshots)) {
    const date = snapshot.balanceDate || snapshot.capturedAt.slice(0, 10);
    latest.set(date, snapshot.accountBalance);
  }
  return [...latest.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, amount]) => ({ date, amount }));
}

export function cashFlowAdjustedPerformance(balances: BalancePoint[], cashFlows: LedgerRow[]): ChartPoint[] {
  if (balances.length < 2) {
    return [];
  }
  const start = balances[0];
  return balances.map((point) => {
    const cash = cashFlows
      .filter((row) => row.effectiveDate > start.date && row.effectiveDate <= point.date)
      .reduce((sum, row) => addMoney(sum, row.amount), "0");
    return {
      date: point.date,
      amount: subtractMoney(subtractMoney(point.amount, start.amount), cash),
    };
  });
}

export function unitPricePerformance(snapshots: Snapshot[]): ChartPoint[] {
  const series = latestSnapshotsByBalanceDate(snapshots);
  if (series.length < 2) {
    return [];
  }
  const points: ChartPoint[] = [
    { date: series[0].balanceDate || series[0].capturedAt.slice(0, 10), amount: "0" },
  ];
  let cumulative = "0";
  for (let index = 1; index < series.length; index += 1) {
    const previous = series[index - 1];
    const current = series[index];
    for (const holding of previous.holdings) {
      const next = current.holdings.find(
        (item) => item.optionCode === holding.optionCode || item.optionName === holding.optionName,
      );
      if (!next) {
        continue;
      }
      cumulative = addMoney(
        cumulative,
        multiplyMoney(holding.units, subtractMoney(next.unitPrice, holding.unitPrice)),
      );
    }
    points.push({
      date: current.balanceDate || current.capturedAt.slice(0, 10),
      amount: cumulative,
    });
  }
  return points;
}

export function unitPriceSeries(history: UnitPricePoint[], snapshots: Snapshot[]): NamedChartSeries[] {
  const grouped = new Map<string, ChartPoint[]>();
  if (history.length > 0) {
    for (const point of history) {
      const name = point.optionName || point.optionCode || "Holding";
      const points = grouped.get(name) ?? [];
      points.push({ date: point.date, amount: point.unitPrice });
      grouped.set(name, points);
    }
  } else {
    for (const snapshot of latestSnapshotsByBalanceDate(snapshots)) {
      const date = snapshot.unitPriceDate || snapshot.balanceDate || snapshot.capturedAt.slice(0, 10);
      for (const holding of snapshot.holdings) {
        const name = holding.optionName || holding.optionCode || "Holding";
        const points = grouped.get(name) ?? [];
        points.push({ date, amount: holding.unitPrice });
        grouped.set(name, points);
      }
    }
  }
  return [...grouped.entries()].map(([name, points]) => ({
    name,
    points: uniqueSortedPoints(points),
  }));
}

export function unitPriceTrend(series: NamedChartSeries): UnitPriceTrend | null {
  const points = series.points;
  if (points.length < 2) {
    return null;
  }
  const origin = points[0].date;
  const lastDate = points[points.length - 1].date;
  const spanDays = daysBetween(origin, lastDate);
  if (spanDays <= 0) {
    return null;
  }
  const samples = points.map((point) => ({
    x: daysBetween(origin, point.date),
    y: plotAmount(point.amount),
  }));
  const fit = linearFit(samples);
  if (!fit) {
    return null;
  }
  const startAmount = amountFromFit(fit.intercept);
  const endAmount = amountFromFit(fit.intercept + fit.slope * spanDays);
  const startValue = plotAmount(startAmount);
  const endValue = plotAmount(endAmount);
  if (startValue <= 0 || endValue <= 0) {
    return null;
  }
  return trendFromFit(series.name, points, origin, spanDays, fit, startValue, endValue);
}

export function earningsTrend(series: NamedChartSeries): UnitPriceTrend | null {
  const points = series.points;
  if (points.length < 2) {
    return null;
  }
  const origin = points[0].date;
  const lastDate = points[points.length - 1].date;
  const spanDays = daysBetween(origin, lastDate);
  if (spanDays <= 0) {
    return null;
  }
  const samples = points.map((point) => ({
    x: daysBetween(origin, point.date),
    y: plotAmount(point.amount),
  }));
  const fit = linearFit(samples);
  if (!fit) {
    return null;
  }
  return {
    name: series.name,
    points: points.map((point) => ({
      date: point.date,
      amount: cents(amountFromFit(fit.intercept + fit.slope * daysBetween(origin, point.date))),
    })),
    periodRatePercent: "",
    annualRatePercent: "",
  };
}

export function cpiAdjustedEarningsReturnRate(chart: ContributionEarningsChart, cpiHistory: CpiPoint[]): string {
  return adjustedInvestmentReturnRate(chart, (date) => cpiOnOrBefore(cpiHistory, date)?.indexValue ?? "");
}

export function rbaAdjustedEarningsReturnRate(
  chart: ContributionEarningsChart,
  cashIndexHistory: CashIndexPoint[],
): string {
  return adjustedInvestmentReturnRate(chart, (date) => cashIndexOnOrBefore(cashIndexHistory, date)?.indexValue ?? "");
}

function adjustedInvestmentReturnRate(
  chart: ContributionEarningsChart,
  indexOn: (date: string) => string,
): string {
  const earnings = chart.earnings;
  const total = chart.total;
  if (earnings.length < 2 || earnings.length !== total.length) {
    return "";
  }
  const startDate = earnings[0].date;
  const endDate = earnings[earnings.length - 1].date;
  const spanDays = daysBetween(startDate, endDate);
  const startIndex = indexOn(startDate);
  const endIndex = indexOn(endDate);
  if (spanDays <= 0 || !startIndex || !endIndex) {
    return "";
  }
  let growth = "1";
  for (let index = 1; index < earnings.length; index += 1) {
    const previousValue = total[index - 1]?.amount ?? "";
    if (!previousValue || previousValue === "0" || previousValue.startsWith("-")) {
      continue;
    }
    try {
      const dailyEarnings = subtractMoney(earnings[index].amount, earnings[index - 1].amount);
      const dailyReturn = divideMoney(dailyEarnings, previousValue, 8);
      growth = multiplyMoney(growth, addMoney("1", dailyReturn));
    } catch {
      return "";
    }
  }
  try {
    const adjustedGrowth = plotAmount(divideMoney(multiplyMoney(growth, startIndex), endIndex, 8));
    if (!Number.isFinite(adjustedGrowth) || adjustedGrowth <= 0) {
      return "";
    }
    return formatPercent(adjustedGrowth ** (365.25 / spanDays) - 1);
  } catch {
    return "";
  }
}

function trendFromFit(
  name: string,
  points: ChartPoint[],
  origin: string,
  spanDays: number,
  fit: { slope: number; intercept: number },
  startValue: number,
  endValue: number,
  rateSpanDays = spanDays,
): UnitPriceTrend {
  const growth = endValue / startValue;
  const periodRate = growth - 1;
  const annualRate = growth ** (365.25 / rateSpanDays) - 1;
  return {
    name,
    points: points.map((point) => ({
      date: point.date,
      amount: amountFromFit(fit.intercept + fit.slope * daysBetween(origin, point.date)),
    })),
    periodRatePercent: formatPercent(periodRate),
    annualRatePercent: formatPercent(annualRate),
  };
}

export function historyCharts(
  snapshots: Snapshot[],
  fees: LedgerRow[],
  contributions: LedgerRow[],
  unitPriceHistory: UnitPricePoint[] = [],
  cpiHistory: CpiPoint[] = [],
  cashIndexHistory: CashIndexPoint[] = [],
): HistoryCharts {
  const unitPrices = unitPriceSeries(unitPriceHistory, snapshots);
  const cpiAdjusted = cpiAdjustedUnitPrices(unitPrices, cpiHistory);
  const rbaAdjusted = rbaAdjustedUnitPrices(unitPrices, cashIndexHistory);
  return {
    unitPrices,
    unitPriceTrends: unitPrices
      .map((series) => unitPriceTrend(series))
      .filter((trend): trend is UnitPriceTrend => trend !== null),
    cpiAdjustedUnitPrices: cpiAdjusted.adjusted,
    cpiAdjustedTrends: cpiAdjusted.adjusted
      .map((series) => unitPriceTrend(series))
      .filter((trend): trend is UnitPriceTrend => trend !== null),
    cpiBenchmarks: cpiAdjusted.benchmarks,
    rbaAdjustedUnitPrices: rbaAdjusted.adjusted,
    rbaAdjustedTrends: rbaAdjusted.adjusted
      .map((series) => unitPriceTrend(series))
      .filter((trend): trend is UnitPriceTrend => trend !== null),
    rbaBenchmarks: rbaAdjusted.benchmarks,
    fees: dailyTotals(fees),
    contributions: dailyTotals(contributions.filter((row) => row.kind === "contribution")),
    tax: dailyTotals(contributions.filter((row) => row.kind === "tax")),
    contributionEarnings: emptyContributionEarnings(),
    cpiAdjustedEarnings: [],
    cpiAdjustedEarningsTrends: [],
    rbaAdjustedEarnings: [],
    rbaAdjustedEarningsTrends: [],
  };
}

export function emptyContributionEarnings(): ContributionEarningsChart {
  return { contributions: [], earnings: [], stacked: [], prior: [], total: [] };
}

export function contributionEarningsSeries(
  contributionRows: LedgerRow[],
  feeRows: LedgerRow[],
  unitPrices: UnitPricePoint[],
  snapshot: Snapshot | null,
  range: HistoryQuery,
): ContributionEarningsChart {
  if (!snapshot) {
    return emptyContributionEarnings();
  }
  const values = reconstructAccountValues(contributionRows, feeRows, unitPrices, snapshot);
  if (values.length === 0) {
    return emptyContributionEarnings();
  }
  const dailyEarnings = dailyEarningsByDate(values, contributionRows, feeRows);
  const dailyContributions = dailyContributionTotals(contributionRows);
  const last = values[values.length - 1];
  let contributionAggregate = "0";
  let earningsAggregate = "0";
  for (const [date, amount] of dailyContributions) {
    if (date <= last.date) {
      contributionAggregate = addMoney(contributionAggregate, amount);
    }
  }
  for (const point of values) {
    earningsAggregate = addMoney(earningsAggregate, dailyEarnings.get(point.date) ?? "0");
  }
  const backwards: Array<{
    date: string;
    contributionAmount: string;
    earned: string;
    stackedAmount: string;
    priorAmount: string;
    totalAmount: string;
  }> = [];
  for (let index = values.length - 1; index >= 0; index -= 1) {
    const point = values[index];
    const contributionAmount = cents(contributionAggregate);
    const earned = cents(earningsAggregate);
    const totalAmount = cents(point.amount);
    const priorAmount = cents(subtractMoney(subtractMoney(totalAmount, earned), contributionAmount));
    const stackedAmount = cents(addMoney(priorAmount, contributionAmount));
    backwards.push({
      date: point.date,
      contributionAmount,
      earned,
      stackedAmount,
      priorAmount,
      totalAmount,
    });
    const previousDate = index > 0 ? values[index - 1].date : "";
    contributionAggregate = subtractMoney(
      contributionAggregate,
      contributionTotalAfter(dailyContributions, previousDate, point.date),
    );
    earningsAggregate = subtractMoney(earningsAggregate, dailyEarnings.get(point.date) ?? "0");
  }
  const displayed = backwards
    .slice()
    .reverse()
    .filter((point) => point.date >= range.fromDate && point.date <= range.toDate);
  if (displayed.length === 0) {
    return emptyContributionEarnings();
  }
  const contributions: ChartPoint[] = [];
  const earnings: ChartPoint[] = [];
  const stacked: ChartPoint[] = [];
  const prior: ChartPoint[] = [];
  const total: ChartPoint[] = [];
  for (const point of displayed) {
    contributions.push({
      date: point.date,
      amount: point.contributionAmount,
      hover: `Contributions: ${point.contributionAmount} AUD`,
    });
    earnings.push({
      date: point.date,
      amount: point.earned,
      hover: `Earnings: ${point.earned} AUD`,
    });
    stacked.push({
      date: point.date,
      amount: point.stackedAmount,
      hover: `Prior value and contributions: ${point.stackedAmount} AUD`,
    });
    prior.push({
      date: point.date,
      amount: point.priorAmount,
      hover: `Prior value: ${point.priorAmount} AUD`,
    });
    total.push({
      date: point.date,
      amount: point.totalAmount,
      hover: [
        `Earnings: ${point.earned} AUD`,
        `Contributions: ${point.contributionAmount} AUD`,
        `Prior value: ${point.priorAmount} AUD`,
        `Account value: ${point.totalAmount} AUD`,
      ].join("\n"),
    });
  }
  return { contributions, earnings, stacked, prior, total };
}

export function cpiAdjustedEarnings(earnings: ChartPoint[], cpiHistory: CpiPoint[]): ChartPoint[] {
  const current = latestCpi(cpiHistory);
  if (!current) {
    return [];
  }
  return adjustEarnings(earnings, (date) => {
    const historic = cpiOnOrBefore(cpiHistory, date);
    if (!historic) {
      return null;
    }
    return {
      currentIndex: current.indexValue,
      historicIndex: historic.indexValue,
      historicLabel: `CPI ${historic.indexValue} on ${historic.date}`,
      currentLabel: `Current CPI ${current.indexValue} on ${current.date}`,
      kind: "CPI-adjusted",
    };
  });
}

export function rbaAdjustedEarnings(earnings: ChartPoint[], cashIndexHistory: CashIndexPoint[]): ChartPoint[] {
  const current = latestCashIndex(cashIndexHistory);
  if (!current) {
    return [];
  }
  return adjustEarnings(earnings, (date) => {
    const historic = cashIndexOnOrBefore(cashIndexHistory, date);
    if (!historic) {
      return null;
    }
    return {
      currentIndex: current.indexValue,
      historicIndex: historic.indexValue,
      historicLabel: `Cash rate index ${historic.indexValue} on ${historic.date}`,
      currentLabel: `Current cash rate index ${current.indexValue} on ${current.date}`,
      kind: "RBA-adjusted",
    };
  });
}

interface EarningsAdjustment {
  currentIndex: string;
  historicIndex: string;
  historicLabel: string;
  currentLabel: string;
  kind: string;
}

function adjustEarnings(
  earnings: ChartPoint[],
  adjustmentOn: (date: string) => EarningsAdjustment | null,
): ChartPoint[] {
  const adjusted: ChartPoint[] = [];
  for (const point of earnings) {
    const adjustment = adjustmentOn(point.date);
    if (!adjustment) {
      continue;
    }
    try {
      const amount = restateAmount(point.amount, adjustment.currentIndex, adjustment.historicIndex);
      adjusted.push({
        date: point.date,
        amount,
        hover: [
          `Earnings ${adjustment.kind}: ${amount} AUD`,
          `Earnings: ${point.amount} AUD`,
          adjustment.historicLabel,
          adjustment.currentLabel,
        ].join("\n"),
      });
    } catch {
      continue;
    }
  }
  return adjusted;
}

function restateAmount(amount: string, currentIndex: string, historicIndex: string): string {
  return cents(divideMoney(multiplyMoney(amount, currentIndex), historicIndex));
}

function dailyContributionTotals(contributionRows: LedgerRow[]): Map<string, string> {
  const totals = new Map<string, string>();
  for (const row of contributionRows) {
    if (row.kind !== "contribution" && row.kind !== "tax") {
      continue;
    }
    totals.set(row.effectiveDate, addMoney(totals.get(row.effectiveDate) ?? "0", row.amount));
  }
  return totals;
}

function contributionTotalAfter(dailyContributions: Map<string, string>, afterDate: string, throughDate: string): string {
  let total = "0";
  for (const [date, amount] of dailyContributions) {
    if (date > afterDate && date <= throughDate) {
      total = addMoney(total, amount);
    }
  }
  return total;
}

function dailyEarningsByDate(
  values: Array<{ date: string; amount: string }>,
  contributionRows: LedgerRow[],
  feeRows: LedgerRow[],
): Map<string, string> {
  const flows = [...contributionRows, ...feeRows]
    .filter(isAccountCashFlow)
    .slice()
    .sort((left, right) => left.effectiveDate.localeCompare(right.effectiveDate) || left.id.localeCompare(right.id));
  const earningsByDate = new Map<string, string>();
  let flowIndex = 0;
  let previous: { date: string; amount: string } | null = null;
  for (const point of values) {
    if (previous) {
      let cash = "0";
      while (flowIndex < flows.length && flows[flowIndex].effectiveDate <= point.date) {
        if (flows[flowIndex].effectiveDate > previous.date) {
          cash = addMoney(cash, flows[flowIndex].amount);
        }
        flowIndex += 1;
      }
      earningsByDate.set(point.date, subtractMoney(subtractMoney(point.amount, previous.amount), cash));
    } else {
      while (flowIndex < flows.length && flows[flowIndex].effectiveDate <= point.date) {
        flowIndex += 1;
      }
      earningsByDate.set(point.date, "0");
    }
    previous = point;
  }
  return earningsByDate;
}

function reconstructAccountValues(
  contributionRows: LedgerRow[],
  feeRows: LedgerRow[],
  unitPrices: UnitPricePoint[],
  snapshot: Snapshot,
): Array<{ date: string; amount: string }> {
  const holdings = snapshot.holdings.filter((holding) => holding.optionCode.trim() && holding.units);
  if (holdings.length === 0) {
    return [];
  }
  const pricesByOption = groupUnitPrices(unitPrices);
  const dates = [...new Set(unitPrices.map((point) => point.date).filter(Boolean))].sort();
  if (dates.length === 0) {
    return [];
  }
  const flows = [...contributionRows, ...feeRows]
    .filter(isAccountCashFlow)
    .slice()
    .sort((left, right) => left.effectiveDate.localeCompare(right.effectiveDate) || left.id.localeCompare(right.id));
  const units = new Map<string, string>();
  for (const holding of holdings) {
    units.set(holding.optionCode.trim(), normalizeMoney(holding.units));
  }
  for (let index = flows.length - 1; index >= 0; index -= 1) {
    const flow = flows[index];
    if (flow.effectiveDate <= dates[0]) {
      continue;
    }
    applyCashFlow(units, holdings, pricesByOption, flow, true);
  }
  const snapshotDate = snapshot.unitPriceDate || snapshot.balanceDate;
  const points: Array<{ date: string; amount: string }> = [];
  let flowIndex = 0;
  while (flowIndex < flows.length && flows[flowIndex].effectiveDate <= dates[0]) {
    flowIndex += 1;
  }
  for (const date of dates) {
    while (flowIndex < flows.length && flows[flowIndex].effectiveDate <= date) {
      applyCashFlow(units, holdings, pricesByOption, flows[flowIndex], false);
      flowIndex += 1;
    }
    const reconstructed = holdingValue(units, holdings, pricesByOption, date);
    if (!reconstructed) {
      continue;
    }
    const amount = date === dates[dates.length - 1] || date === snapshotDate ? snapshot.accountBalance : reconstructed;
    points.push({ date, amount });
  }
  return points;
}

function groupUnitPrices(unitPrices: UnitPricePoint[]): Map<string, UnitPricePoint[]> {
  const byOption = new Map<string, UnitPricePoint[]>();
  for (const point of unitPrices) {
    const code = point.optionCode.trim();
    if (!code || !point.date || !point.unitPrice) {
      continue;
    }
    const series = byOption.get(code) ?? [];
    series.push(point);
    byOption.set(code, series);
  }
  for (const series of byOption.values()) {
    series.sort((left, right) => left.date.localeCompare(right.date));
  }
  return byOption;
}

function isAccountCashFlow(row: LedgerRow): boolean {
  switch (row.kind) {
    case "contribution":
    case "tax":
    case "fee":
    case "insurance":
      return true;
    case "performance":
    case "other":
      return false;
    default: {
      const exhaustive: never = row.kind;
      throw new Error(`Unhandled ledger kind: ${exhaustive}`);
    }
  }
}

function applyCashFlow(
  units: Map<string, string>,
  holdings: Snapshot["holdings"],
  pricesByOption: Map<string, UnitPricePoint[]>,
  flow: LedgerRow,
  reverse: boolean,
): void {
  const code = optionForFlow(flow, holdings);
  const current = units.get(code);
  if (!current) {
    return;
  }
  const price = cashFlowPrice(pricesByOption.get(code) ?? [], flow.effectiveDate);
  if (!price || price === "0") {
    return;
  }
  const delta = divideMoney(flow.amount, price, 8);
  units.set(code, reverse ? subtractMoney(current, delta) : addMoney(current, delta));
}

function optionForFlow(flow: LedgerRow, holdings: Snapshot["holdings"]): string {
  const name = flow.optionName.trim();
  if (name) {
    const match = holdings.find((holding) => holding.optionName === name || holding.optionCode === name);
    if (match) {
      return match.optionCode.trim();
    }
  }
  if (holdings.length === 1) {
    return holdings[0].optionCode.trim();
  }
  return holdings.reduce((largest, holding) =>
    compareUnits(holding.units, largest.units) > 0 ? holding : largest,
  ).optionCode.trim();
}

function compareUnits(left: string, right: string): number {
  try {
    return normalizeMoney(left) === normalizeMoney(right)
      ? 0
      : subtractMoney(normalizeMoney(left), normalizeMoney(right)).startsWith("-")
        ? -1
        : 1;
  } catch {
    return 0;
  }
}

function cashFlowPrice(series: UnitPricePoint[], date: string): string {
  const onOrBefore = lastPriceOnOrBefore(series, date);
  if (onOrBefore) {
    return onOrBefore;
  }
  return series[0]?.unitPrice ?? "";
}

function holdingValue(
  units: Map<string, string>,
  holdings: Snapshot["holdings"],
  pricesByOption: Map<string, UnitPricePoint[]>,
  date: string,
): string {
  let total = "0";
  let priced = false;
  for (const holding of holdings) {
    const code = holding.optionCode.trim();
    const price = lastPriceOnOrBefore(pricesByOption.get(code) ?? [], date);
    const held = units.get(code);
    if (!price || !held) {
      continue;
    }
    total = addMoney(total, multiplyMoney(held, price));
    priced = true;
  }
  return priced ? total : "";
}

function lastPriceOnOrBefore(series: UnitPricePoint[], date: string): string {
  let latest = "";
  for (const point of series) {
    if (point.date > date) {
      break;
    }
    latest = point.unitPrice;
  }
  return latest;
}

export function cpiAdjustedUnitPrices(
  unitPrices: NamedChartSeries[],
  cpiHistory: CpiPoint[],
): { adjusted: NamedChartSeries[]; benchmarks: NamedChartSeries[] } {
  const current = latestCpi(cpiHistory);
  if (!current) {
    return { adjusted: [], benchmarks: [] };
  }
  const adjusted: NamedChartSeries[] = [];
  const benchmarks: NamedChartSeries[] = [];
  for (const series of unitPrices) {
    const points: ChartPoint[] = [];
    for (const point of series.points) {
      const historic = cpiOnOrBefore(cpiHistory, point.date);
      if (!historic) {
        continue;
      }
      try {
        const amount = divideMoney(multiplyMoney(point.amount, current.indexValue), historic.indexValue);
        points.push({
          date: point.date,
          amount,
          hover: [
            `${series.name} CPI-adjusted: ${amount} AUD`,
            `Unit price: ${point.amount} AUD`,
            `CPI ${historic.indexValue} on ${historic.date}`,
            `Current CPI ${current.indexValue} on ${current.date}`,
          ].join("\n"),
        });
      } catch {
        continue;
      }
    }
    if (points.length === 0) {
      continue;
    }
    adjusted.push({ name: series.name, points });
    const start = points[0];
    benchmarks.push({
      name: `${series.name} CPI benchmark`,
      points: points.map((point) => ({
        date: point.date,
        amount: start.amount,
        hover: `${series.name} CPI benchmark: ${start.amount} AUD`,
      })),
    });
  }
  return { adjusted, benchmarks };
}

export function rbaAdjustedUnitPrices(
  unitPrices: NamedChartSeries[],
  cashIndexHistory: CashIndexPoint[],
): { adjusted: NamedChartSeries[]; benchmarks: NamedChartSeries[] } {
  const current = latestCashIndex(cashIndexHistory);
  if (!current) {
    return { adjusted: [], benchmarks: [] };
  }
  const adjusted: NamedChartSeries[] = [];
  const benchmarks: NamedChartSeries[] = [];
  for (const series of unitPrices) {
    const points: ChartPoint[] = [];
    for (const point of series.points) {
      const historic = cashIndexOnOrBefore(cashIndexHistory, point.date);
      if (!historic) {
        continue;
      }
      try {
        const amount = divideMoney(multiplyMoney(point.amount, current.indexValue), historic.indexValue);
        points.push({
          date: point.date,
          amount,
          hover: [
            `${series.name} RBA-adjusted: ${amount} AUD`,
            `Unit price: ${point.amount} AUD`,
            `Cash rate index ${historic.indexValue} on ${historic.date}`,
            `Current cash rate index ${current.indexValue} on ${current.date}`,
          ].join("\n"),
        });
      } catch {
        continue;
      }
    }
    if (points.length === 0) {
      continue;
    }
    adjusted.push({ name: series.name, points });
    const start = points[0];
    benchmarks.push({
      name: `${series.name} RBA benchmark`,
      points: points.map((point) => ({
        date: point.date,
        amount: start.amount,
        hover: `${series.name} RBA benchmark: ${start.amount} AUD`,
      })),
    });
  }
  return { adjusted, benchmarks };
}

export function latestCashIndex(history: CashIndexPoint[]): CashIndexPoint | null {
  let latest: CashIndexPoint | null = null;
  for (const point of history) {
    if (!latest || point.date >= latest.date) {
      latest = point;
    }
  }
  return latest;
}

export function cashIndexOnOrBefore(history: CashIndexPoint[], date: string): CashIndexPoint | null {
  let latest: CashIndexPoint | null = null;
  for (const point of history) {
    if (point.date > date) {
      continue;
    }
    if (!latest || point.date >= latest.date) {
      latest = point;
    }
  }
  return latest;
}

export function latestCpi(history: CpiPoint[]): CpiPoint | null {
  return lastCpi(history, "monthly") ?? lastCpi(history, "quarterly");
}

export function cpiOnOrBefore(history: CpiPoint[], date: string): CpiPoint | null {
  return lastCpiOnOrBefore(history, "monthly", date) ?? lastCpiOnOrBefore(history, "quarterly", date);
}

function lastCpi(history: CpiPoint[], frequency: CpiPoint["frequency"]): CpiPoint | null {
  let latest: CpiPoint | null = null;
  for (const point of history) {
    if (point.frequency !== frequency) {
      continue;
    }
    if (!latest || point.date >= latest.date) {
      latest = point;
    }
  }
  return latest;
}

function lastCpiOnOrBefore(
  history: CpiPoint[],
  frequency: CpiPoint["frequency"],
  date: string,
): CpiPoint | null {
  let latest: CpiPoint | null = null;
  for (const point of history) {
    if (point.frequency !== frequency || point.date > date) {
      continue;
    }
    if (!latest || point.date >= latest.date) {
      latest = point;
    }
  }
  return latest;
}

function linearFit(samples: Array<{ x: number; y: number }>): { slope: number; intercept: number } | null {
  const n = samples.length;
  if (n < 2) {
    return null;
  }
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (const sample of samples) {
    sumX += sample.x;
    sumY += sample.y;
    sumXY += sample.x * sample.y;
    sumXX += sample.x * sample.x;
  }
  const denominator = n * sumXX - sumX * sumX;
  if (denominator === 0) {
    return null;
  }
  const slope = (n * sumXY - sumX * sumY) / denominator;
  const intercept = (sumY - slope * sumX) / n;
  return { slope, intercept };
}

function daysBetween(fromDate: string, toDate: string): number {
  const from = Date.parse(`${fromDate}T00:00:00Z`);
  const to = Date.parse(`${toDate}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) {
    return 0;
  }
  return Math.round((to - from) / 86400000);
}

function plotAmount(amount: string): number {
  const normalized = amount.trim();
  const negative = normalized.startsWith("-");
  const digits = negative ? normalized.slice(1) : normalized;
  const [whole, fraction = ""] = digits.split(".");
  const value = Number(whole) + Number(`0.${fraction || "0"}`);
  return negative ? -value : value;
}

function amountFromFit(value: number): string {
  return normalizeMoney(value.toFixed(8));
}

function formatPercent(rate: number): string {
  const percent = rate * 100;
  const rounded = percent.toFixed(1);
  return rounded === "-0.0" ? "0.0" : rounded;
}

function cents(amount: string): string {
  return divideMoney(amount, "1", 2);
}

function uniqueSortedPoints(points: ChartPoint[]): ChartPoint[] {
  const latest = new Map<string, string>();
  for (const point of points) {
    latest.set(point.date, point.amount);
  }
  return [...latest.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, amount]) => ({ date, amount }));
}

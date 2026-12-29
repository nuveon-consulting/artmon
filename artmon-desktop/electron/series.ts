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
  const growth = endValue / startValue;
  const periodRate = growth - 1;
  const annualRate = growth ** (365.25 / spanDays) - 1;
  return {
    name: series.name,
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
  };
}

export function emptyContributionEarnings(): ContributionEarningsChart {
  return { contributions: [], earnings: [], total: [] };
}

export function contributionEarningsSeries(
  rows: LedgerRow[],
  unitPrices: UnitPricePoint[],
  snapshot: Snapshot | null,
  range: HistoryQuery,
): ContributionEarningsChart {
  const prices = weightedUnitPrices(unitPrices, snapshot);
  if (prices.length === 0) {
    return emptyContributionEarnings();
  }
  const events = rows
    .filter((row) => row.kind === "contribution" || row.kind === "tax")
    .slice()
    .sort((left, right) => left.effectiveDate.localeCompare(right.effectiveDate) || left.id.localeCompare(right.id));
  if (events.length === 0) {
    return emptyContributionEarnings();
  }
  const contributions: ChartPoint[] = [];
  const earnings: ChartPoint[] = [];
  const total: ChartPoint[] = [];
  let units = "0";
  let net = "0";
  let eventIndex = 0;
  let applied = false;
  for (const price of prices) {
    while (eventIndex < events.length && events[eventIndex].effectiveDate <= price.date) {
      const event = events[eventIndex];
      const eventPrice = priceOnOrBefore(prices, event.effectiveDate) ?? price;
      if (eventPrice.amount !== "0") {
        units = addMoney(units, divideMoney(event.amount, eventPrice.amount, 8));
        net = addMoney(net, event.amount);
        applied = true;
      }
      eventIndex += 1;
    }
    if (!applied || price.date < range.fromDate || price.date > range.toDate) {
      continue;
    }
    const contributionAmount = cents(net);
    const totalAmount = cents(multiplyMoney(units, price.amount));
    const earned = subtractMoney(totalAmount, contributionAmount);
    contributions.push({
      date: price.date,
      amount: contributionAmount,
      hover: `Contributions: ${contributionAmount} AUD`,
    });
    earnings.push({
      date: price.date,
      amount: earned,
      hover: `Earnings: ${earned} AUD`,
    });
    total.push({
      date: price.date,
      amount: totalAmount,
      hover: [
        `Contributions: ${contributionAmount} AUD`,
        `Earnings: ${earned} AUD`,
        `Total: ${totalAmount} AUD`,
      ].join("\n"),
    });
  }
  return { contributions, earnings, total };
}

function weightedUnitPrices(
  unitPrices: UnitPricePoint[],
  snapshot: Snapshot | null,
): Array<{ date: string; amount: string }> {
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
  const holdings = snapshot?.holdings.filter((holding) => holding.optionCode.trim()) ?? [];
  const weights = optionWeights(holdings, [...byOption.keys()]);
  if (weights.length === 0) {
    return [];
  }
  const dates = [...new Set(unitPrices.map((point) => point.date).filter(Boolean))].sort();
  const points: Array<{ date: string; amount: string }> = [];
  for (const date of dates) {
    let weighted = "0";
    let weightTotal = "0";
    for (const weight of weights) {
      const price = lastPriceOnOrBefore(byOption.get(weight.code) ?? [], date);
      if (!price) {
        continue;
      }
      weighted = addMoney(weighted, multiplyMoney(price, weight.weight));
      weightTotal = addMoney(weightTotal, weight.weight);
    }
    if (weightTotal === "0") {
      continue;
    }
    points.push({ date, amount: divideMoney(weighted, weightTotal, 8) });
  }
  return points;
}

function optionWeights(
  holdings: Snapshot["holdings"],
  optionCodes: string[],
): Array<{ code: string; weight: string }> {
  const held = holdings.filter((holding) => optionCodes.includes(holding.optionCode.trim()));
  if (held.length > 0) {
    const weights = held.map((holding) => ({
      code: holding.optionCode.trim(),
      weight: allocationWeight(holding.allocation),
    }));
    if (weights.some((item) => item.weight !== "0")) {
      return weights;
    }
    return held.map((holding) => ({ code: holding.optionCode.trim(), weight: "1" }));
  }
  return optionCodes.map((code) => ({ code, weight: "1" }));
}

function allocationWeight(allocation: string): string {
  const trimmed = allocation.trim().replace(/%$/, "");
  try {
    return normalizeMoney(trimmed || "0");
  } catch {
    return "0";
  }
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

function priceOnOrBefore(
  prices: Array<{ date: string; amount: string }>,
  date: string,
): { date: string; amount: string } | null {
  let latest: { date: string; amount: string } | null = null;
  for (const price of prices) {
    if (price.date > date) {
      break;
    }
    latest = price;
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

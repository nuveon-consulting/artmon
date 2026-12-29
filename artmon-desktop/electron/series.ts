import { addMoney, compareMoney, divideMoney, multiplyMoney, normalizeMoney, subtractMoney } from "./money.js";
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
  withdrawals: LedgerRow[] = [],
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
    withdrawals: dailyTotals(withdrawals),
    contributionEarnings: emptyContributionEarnings(),
    reconstructedEarnings: [],
    cpiAdjustedEarnings: [],
    cpiAdjustedEarningsTrends: [],
    cpiPortfolioValue: [],
    cpiAdjustedPortfolioValue: [],
    cpiAdjustedPortfolioTrends: [],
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
  options: { extrapolate?: boolean; balances?: BalancePoint[]; withdrawals?: LedgerRow[] } = {},
): ContributionEarningsChart {
  const extrapolate = options.extrapolate !== false;
  const cashFlowRows = [...feeRows, ...(options.withdrawals ?? [])];
  const values = snapshot ? reconstructAccountValues(contributionRows, cashFlowRows, unitPrices, snapshot) : [];
  const dailyContributions = dailyContributionTotals(contributionRows);
  const firstContributionDate = firstContributionHistoryDate(contributionRows);
  const reconstructed =
    values.length > 0 ? reconstructedContributionEarnings(values, contributionRows, cashFlowRows, dailyContributions) : [];
  const estimated = extrapolate
    ? extrapolateContributionEarnings(
        reconstructed,
        contributionRows,
        cashFlowRows,
        dailyContributions,
        firstContributionDate,
        options.balances ?? [],
      )
    : [];
  const displayed = [...estimated, ...reconstructed].filter(
    (point) => point.date >= range.fromDate && point.date <= range.toDate,
  );
  const contributions = contributionChartPoints(
    dailyContributions,
    firstContributionDate,
    displayed,
    reconstructed.map((point) => point.date),
    range,
  );
  if (displayed.length === 0) {
    return contributions.length === 0
      ? emptyContributionEarnings()
      : { contributions, earnings: [], stacked: [], prior: [], total: [] };
  }
  const showPrior = !contributionHistoryStartsFromZero(firstContributionDate, reconstructed);
  const earnings: ChartPoint[] = [];
  const stacked: ChartPoint[] = [];
  const prior: ChartPoint[] = [];
  const total: ChartPoint[] = [];
  for (const point of displayed) {
    const stackedAmount = showPrior ? point.stackedAmount : point.contributionAmount;
    earnings.push({
      date: point.date,
      amount: point.earned,
      hover: `${point.estimated ? "Estimated earnings" : "Earnings"}: ${point.earned} AUD`,
    });
    stacked.push({
      date: point.date,
      amount: stackedAmount,
      hover: showPrior
        ? `Prior value and contributions: ${stackedAmount} AUD`
        : `Contributions: ${stackedAmount} AUD`,
    });
    if (showPrior) {
      prior.push({
        date: point.date,
        amount: point.priorAmount,
        hover: `Prior value: ${point.priorAmount} AUD`,
      });
    }
    total.push({
      date: point.date,
      amount: point.totalAmount,
      hover: [
        `${point.estimated ? "Estimated earnings" : "Earnings"}: ${point.earned} AUD`,
        `Contributions: ${point.contributionAmount} AUD`,
        showPrior ? `Prior value: ${point.priorAmount} AUD` : "",
        `${point.estimated ? "Estimated account value" : "Account value"}: ${point.totalAmount} AUD`,
      ]
        .filter(Boolean)
        .join("\n"),
    });
  }
  return { contributions, earnings, stacked, prior, total };
}

function contributionHistoryStartsFromZero(
  firstContributionDate: string,
  reconstructed: ReconstructedContributionEarnings[],
): boolean {
  if (!firstContributionDate) {
    return false;
  }
  const firstReconstruction = reconstructed[0]?.date ?? "";
  if (!firstReconstruction || firstContributionDate < firstReconstruction) {
    return true;
  }
  return reconstructed.every((point) => compareMoney(point.priorAmount, "0") === 0);
}

type ReconstructedContributionEarnings = {
  date: string;
  contributionAmount: string;
  earned: string;
  stackedAmount: string;
  priorAmount: string;
  totalAmount: string;
  estimated?: boolean;
};

function reconstructedContributionEarnings(
  values: Array<{ date: string; amount: string }>,
  contributionRows: LedgerRow[],
  feeRows: LedgerRow[],
  dailyContributions: Map<string, string>,
): ReconstructedContributionEarnings[] {
  const dailyEarnings = dailyEarningsByDate(values, contributionRows, feeRows);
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
  const backwards: ReconstructedContributionEarnings[] = [];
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
  return backwards.reverse();
}

function extrapolateContributionEarnings(
  reconstructed: ReconstructedContributionEarnings[],
  contributionRows: LedgerRow[],
  feeRows: LedgerRow[],
  dailyContributions: Map<string, string>,
  firstContributionDate: string,
  balances: BalancePoint[],
): ReconstructedContributionEarnings[] {
  const anchor = reconstructed[0];
  if (!anchor || !firstContributionDate || firstContributionDate >= anchor.date) {
    return [];
  }
  const cashFlows = dailyAccountCashFlows(contributionRows, feeRows);
  const known = knownBalancesBefore(balances, firstContributionDate, anchor.date);
  const simulated = simulateAnchoredBalances(cashFlows, firstContributionDate, anchor.date, anchor.totalAmount, known);
  if (simulated.length === 0) {
    return [];
  }
  const points: ReconstructedContributionEarnings[] = [];
  let contributionAggregate = "0";
  for (const point of simulated) {
    if (point.date >= anchor.date) {
      break;
    }
    contributionAggregate = addMoney(contributionAggregate, dailyContributions.get(point.date) ?? "0");
    const contributionAmount = cents(contributionAggregate);
    const totalAmount = cents(point.amount);
    const earned = cents(subtractMoney(totalAmount, contributionAmount));
    points.push({
      date: point.date,
      contributionAmount,
      earned,
      stackedAmount: contributionAmount,
      priorAmount: "0",
      totalAmount,
      estimated: true,
    });
  }
  return points;
}

function knownBalancesBefore(
  balances: BalancePoint[],
  firstContributionDate: string,
  reconstructionDate: string,
): BalancePoint[] {
  const byDate = new Map<string, string>();
  for (const point of balances) {
    if (!point.date || !point.amount || point.date < firstContributionDate || point.date >= reconstructionDate) {
      continue;
    }
    byDate.set(point.date, point.amount);
  }
  return [...byDate.entries()]
    .map(([date, amount]) => ({ date, amount }))
    .sort((left, right) => left.date.localeCompare(right.date));
}

function simulateAnchoredBalances(
  cashFlows: Map<string, string>,
  fromDate: string,
  toDate: string,
  target: string,
  known: BalancePoint[],
): Array<{ date: string; amount: string }> {
  const targets = [...known, { date: toDate, amount: target }];
  const points: Array<{ date: string; amount: string }> = [];
  let cursorDate = "";
  let cursorBalance = "0";
  let firstSegment = true;
  for (const next of targets) {
    const segmentFrom = firstSegment ? fromDate : nextUtcDate(cursorDate);
    firstSegment = false;
    if (!segmentFrom || segmentFrom > next.date) {
      cursorDate = next.date;
      cursorBalance = next.amount;
      continue;
    }
    const dailyFactor = fitCompoundDailyFactor(cashFlows, segmentFrom, next.date, next.amount, cursorBalance);
    const simulated = dailyFactor
      ? simulateCompoundedBalance(cashFlows, segmentFrom, next.date, dailyFactor, cursorBalance).points
      : interpolateBalances(cursorBalance, segmentFrom, next.date, next.amount);
    for (const point of simulated) {
      if (point.date >= toDate) {
        break;
      }
      points.push(point.date === next.date ? { date: point.date, amount: next.amount } : point);
    }
    cursorDate = next.date;
    cursorBalance = next.amount;
  }
  return points;
}

function interpolateBalances(
  startBalance: string,
  fromDate: string,
  toDate: string,
  target: string,
): Array<{ date: string; amount: string }> {
  const dates = eachUtcDate(fromDate, toDate);
  if (dates.length === 0) {
    return [];
  }
  const delta = subtractMoney(target, startBalance);
  return dates.map((date, index) => ({
    date,
    amount: addMoney(startBalance, divideMoney(multiplyMoney(delta, String(index + 1)), String(dates.length), 8)),
  }));
}

function nextUtcDate(date: string): string {
  if (!date) {
    return "";
  }
  const cursor = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(cursor.getTime())) {
    return "";
  }
  cursor.setUTCDate(cursor.getUTCDate() + 1);
  return cursor.toISOString().slice(0, 10);
}

function dailyAccountCashFlows(contributionRows: LedgerRow[], feeRows: LedgerRow[]): Map<string, string> {
  const totals = new Map<string, string>();
  for (const row of [...contributionRows, ...feeRows]) {
    if (!isAccountCashFlow(row)) {
      continue;
    }
    totals.set(row.effectiveDate, addMoney(totals.get(row.effectiveDate) ?? "0", row.amount));
  }
  return totals;
}

function fitCompoundDailyFactor(
  cashFlows: Map<string, string>,
  fromDate: string,
  toDate: string,
  target: string,
  startBalance = "0",
): string {
  let low = -0.9;
  let high = 1;
  let highBalance = simulateCompoundedBalance(
    cashFlows,
    fromDate,
    toDate,
    dailyFactorFromAnnual(high),
    startBalance,
  ).end;
  while (compareMoney(highBalance, target) < 0 && high < 8) {
    high *= 2;
    highBalance = simulateCompoundedBalance(
      cashFlows,
      fromDate,
      toDate,
      dailyFactorFromAnnual(high),
      startBalance,
    ).end;
  }
  let lowBalance = simulateCompoundedBalance(
    cashFlows,
    fromDate,
    toDate,
    dailyFactorFromAnnual(low),
    startBalance,
  ).end;
  while (compareMoney(lowBalance, target) > 0 && low > -0.99) {
    low = (low - 1) / 2;
    lowBalance = simulateCompoundedBalance(
      cashFlows,
      fromDate,
      toDate,
      dailyFactorFromAnnual(low),
      startBalance,
    ).end;
  }
  if (compareMoney(lowBalance, target) > 0 || compareMoney(highBalance, target) < 0) {
    return "";
  }
  for (let step = 0; step < 60; step += 1) {
    const mid = (low + high) / 2;
    const balance = simulateCompoundedBalance(
      cashFlows,
      fromDate,
      toDate,
      dailyFactorFromAnnual(mid),
      startBalance,
    ).end;
    if (compareMoney(balance, target) < 0) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return dailyFactorFromAnnual((low + high) / 2);
}

function dailyFactorFromAnnual(annualRate: number): string {
  return normalizeMoney(((1 + annualRate) ** (1 / 365.25)).toFixed(12));
}

function simulateCompoundedBalance(
  cashFlows: Map<string, string>,
  fromDate: string,
  toDate: string,
  dailyFactor: string,
  startBalance = "0",
): { end: string; points: Array<{ date: string; amount: string }> } {
  const points: Array<{ date: string; amount: string }> = [];
  let balance = startBalance;
  for (const date of eachUtcDate(fromDate, toDate)) {
    if (balance !== "0") {
      balance = divideMoney(multiplyMoney(balance, dailyFactor), "1", 8);
    }
    balance = addMoney(balance, cashFlows.get(date) ?? "0");
    points.push({ date, amount: balance });
  }
  return { end: points.at(-1)?.amount ?? startBalance, points };
}

function contributionChartPoints(
  dailyContributions: Map<string, string>,
  firstContributionDate: string,
  displayedReconstruction: ReconstructedContributionEarnings[],
  reconstructionDates: string[],
  range: HistoryQuery,
): ChartPoint[] {
  if (!firstContributionDate) {
    return [];
  }
  const reconstructionByDate = new Map(displayedReconstruction.map((point) => [point.date, point.contributionAmount]));
  const firstReconstruction = reconstructionDates[0] ?? "";
  const lastReconstruction = reconstructionDates[reconstructionDates.length - 1] ?? "";
  let lastContribution = "";
  for (const date of dailyContributions.keys()) {
    if (!lastContribution || date > lastContribution) {
      lastContribution = date;
    }
  }
  let through = lastReconstruction || lastContribution;
  if (lastContribution > through) {
    through = lastContribution;
  }
  if (through > range.toDate) {
    through = range.toDate;
  }
  const start = firstContributionDate > range.fromDate ? firstContributionDate : range.fromDate;
  if (!through || start > through) {
    return [];
  }
  let cumulative = "0";
  for (const [date, amount] of dailyContributions) {
    if (date < start) {
      cumulative = addMoney(cumulative, amount);
    }
  }
  const points: ChartPoint[] = [];
  for (const date of eachUtcDate(start, through)) {
    cumulative = addMoney(cumulative, dailyContributions.get(date) ?? "0");
    const reconstructedAmount = reconstructionByDate.get(date);
    if (firstReconstruction && date >= firstReconstruction && reconstructedAmount === undefined) {
      continue;
    }
    const amount = reconstructedAmount ?? cents(cumulative);
    points.push({
      date,
      amount,
      hover: `Contributions: ${amount} AUD`,
    });
  }
  return points;
}

export function cpiAdjustedEarnings(earnings: ChartPoint[], cpiHistory: CpiPoint[]): ChartPoint[] {
  return cpiAdjustedMoneySeries(earnings, cpiHistory, "Earnings");
}

export function cpiAdjustedPortfolioValue(values: ChartPoint[], cpiHistory: CpiPoint[]): ChartPoint[] {
  return cpiAdjustedMoneySeries(values, cpiHistory, "Portfolio value");
}

function cpiAdjustedMoneySeries(values: ChartPoint[], cpiHistory: CpiPoint[], valueName: string): ChartPoint[] {
  const base = firstCpiOnSeries(values, cpiHistory);
  if (!base) {
    return [];
  }
  return restateMoneySeries(values, base, (date) => cpiOnOrBefore(cpiHistory, date), {
    valueName,
    kind: "CPI-adjusted",
    indexName: "CPI",
  });
}

function firstCpiOnSeries(points: ChartPoint[], cpiHistory: CpiPoint[]): CpiPoint | null {
  for (const point of points) {
    const cpi = cpiOnOrBefore(cpiHistory, point.date);
    if (cpi) {
      return cpi;
    }
  }
  return null;
}

export function rbaAdjustedEarnings(earnings: ChartPoint[], cashIndexHistory: CashIndexPoint[]): ChartPoint[] {
  const base = firstCashIndexOnSeries(earnings, cashIndexHistory);
  if (!base) {
    return [];
  }
  return restateMoneySeries(earnings, base, (date) => cashIndexOnOrBefore(cashIndexHistory, date), {
    valueName: "Earnings",
    kind: "RBA-adjusted",
    indexName: "Cash rate index",
  });
}

function firstCashIndexOnSeries(points: ChartPoint[], cashIndexHistory: CashIndexPoint[]): CashIndexPoint | null {
  for (const point of points) {
    const index = cashIndexOnOrBefore(cashIndexHistory, point.date);
    if (index) {
      return index;
    }
  }
  return null;
}

function restateMoneySeries(
  values: ChartPoint[],
  base: { date: string; indexValue: string },
  indexOn: (date: string) => { date: string; indexValue: string } | null,
  labels: { valueName: string; kind: string; indexName: string },
): ChartPoint[] {
  const adjusted: ChartPoint[] = [];
  for (const point of values) {
    const historic = indexOn(point.date);
    if (!historic) {
      continue;
    }
    try {
      const amount = restateAmount(point.amount, base.indexValue, historic.indexValue);
      adjusted.push({
        date: point.date,
        amount,
        hover: [
          `${labels.valueName} ${labels.kind}: ${amount} AUD`,
          `${labels.valueName}: ${point.amount} AUD`,
          `${labels.indexName} ${historic.indexValue} on ${historic.date}`,
          `Base ${labels.indexName} ${base.indexValue} on ${base.date}`,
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

function firstContributionHistoryDate(contributionRows: LedgerRow[]): string {
  let first = "";
  for (const row of contributionRows) {
    if (row.kind !== "contribution" && row.kind !== "tax") {
      continue;
    }
    if (!first || row.effectiveDate < first) {
      first = row.effectiveDate;
    }
  }
  return first;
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
    case "withdrawal":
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
  const adjusted: NamedChartSeries[] = [];
  for (const series of unitPrices) {
    const base = firstCpiOnSeries(series.points, cpiHistory);
    if (!base) {
      continue;
    }
    const points: ChartPoint[] = [];
    for (const point of series.points) {
      const historic = cpiOnOrBefore(cpiHistory, point.date);
      if (!historic) {
        continue;
      }
      try {
        const amount = divideMoney(multiplyMoney(point.amount, base.indexValue), historic.indexValue);
        points.push({
          date: point.date,
          amount,
          hover: [
            `${series.name} CPI-adjusted: ${amount} AUD`,
            `Unit price: ${point.amount} AUD`,
            `CPI ${historic.indexValue} on ${historic.date}`,
            `Base CPI ${base.indexValue} on ${base.date}`,
          ].join("\n"),
        });
      } catch {
        continue;
      }
    }
    if (points.length === 0) {
      continue;
    }
    adjusted.push({ name: `${series.name} CPI-adjusted`, points });
  }
  return { adjusted, benchmarks: [] };
}

export function rbaAdjustedUnitPrices(
  unitPrices: NamedChartSeries[],
  cashIndexHistory: CashIndexPoint[],
): { adjusted: NamedChartSeries[]; benchmarks: NamedChartSeries[] } {
  const adjusted: NamedChartSeries[] = [];
  for (const series of unitPrices) {
    const base = firstCashIndexOnSeries(series.points, cashIndexHistory);
    if (!base) {
      continue;
    }
    const points: ChartPoint[] = [];
    for (const point of series.points) {
      const historic = cashIndexOnOrBefore(cashIndexHistory, point.date);
      if (!historic) {
        continue;
      }
      try {
        const amount = divideMoney(multiplyMoney(point.amount, base.indexValue), historic.indexValue);
        points.push({
          date: point.date,
          amount,
          hover: [
            `${series.name} RBA-adjusted: ${amount} AUD`,
            `Unit price: ${point.amount} AUD`,
            `Cash rate index ${historic.indexValue} on ${historic.date}`,
            `Base cash rate index ${base.indexValue} on ${base.date}`,
          ].join("\n"),
        });
      } catch {
        continue;
      }
    }
    if (points.length === 0) {
      continue;
    }
    adjusted.push({ name: `${series.name} RBA-adjusted`, points });
  }
  return { adjusted, benchmarks: [] };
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

function eachUtcDate(fromDate: string, toDate: string): string[] {
  if (!fromDate || !toDate || fromDate > toDate) {
    return [];
  }
  const dates: string[] = [];
  const cursor = new Date(`${fromDate}T00:00:00Z`);
  const end = Date.parse(`${toDate}T00:00:00Z`);
  if (!Number.isFinite(cursor.getTime()) || !Number.isFinite(end)) {
    return [];
  }
  while (cursor.getTime() <= end) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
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

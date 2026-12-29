import type { ChartPoint, HistoryCharts, UnitPriceTrend } from "../../electron/types.js";
import { formatAudMentions, formatCurrency, formatUnitPrice } from "../lib/currency";

interface DrawnSeries {
  name: string;
  swatch: string;
  points: ChartPoint[];
  kind: "line" | "bar";
  dashed?: boolean;
}

const WIDTH = 760;
const HEIGHT = 240;
const PAD = { top: 20, right: 56, bottom: 44, left: 128 };
const X_INSET = 16;
const SWATCHES = ["swatch-a", "swatch-b", "swatch-c", "swatch-d"];

export type ReportId =
  | "unit-prices"
  | "cpi-adjusted"
  | "rba-adjusted"
  | "movements"
  | "contribution-earnings"
  | "cpi-adjusted-earnings"
  | "rba-adjusted-earnings";

export function renderReport(charts: HistoryCharts, report: ReportId): string {
  switch (report) {
    case "unit-prices":
      return renderChart(
        "unit-price-chart",
        "Unit prices",
        charts.unitPrices.map((series) => ({
          name: series.name,
          swatch: "swatch-unit-price",
          points: series.points,
          kind: "line" as const,
        })),
        "Daily unit price of each held option. This is independent of contributions and account fees. Investment fees already inside the unit price stay in this series. The dashed trend line shows the fitted growth, and the legend shows the effective annual rate from that gradient.",
        charts.unitPriceTrends,
      );
    case "cpi-adjusted":
      return renderChart(
        "cpi-unit-price-chart",
        "CPI-adjusted unit prices",
        [
          ...charts.cpiAdjustedUnitPrices.map((series) => ({
            name: series.name,
            swatch: "swatch-cpi-price",
            points: series.points,
            kind: "line" as const,
          })),
          ...charts.cpiBenchmarks.map((series) => ({
            name: series.name,
            swatch: "swatch-cpi-benchmark",
            points: series.points,
            kind: "line" as const,
            dashed: true,
          })),
        ],
        "Each unit price is restated in current purchasing power using the latest CPI and the CPI in force on that date. Monthly CPI is used when it is available, and earlier dates use quarterly CPI. The red dashed line is the starting CPI-adjusted unit price, so a rising line has outpaced inflation. The green dashed trend line shows the fitted real growth, and the legend shows the effective annual rate from that gradient.",
        charts.cpiAdjustedTrends,
        "swatch-cpi-trend",
      );
    case "rba-adjusted":
      return renderChart(
        "rba-unit-price-chart",
        "RBA-rate-adjusted unit prices",
        [
          ...charts.rbaAdjustedUnitPrices.map((series) => ({
            name: series.name,
            swatch: "swatch-cpi-price",
            points: series.points,
            kind: "line" as const,
          })),
          ...charts.rbaBenchmarks.map((series) => ({
            name: series.name,
            swatch: "swatch-cpi-benchmark",
            points: series.points,
            kind: "line" as const,
            dashed: true,
          })),
        ],
        "Each unit price is restated against the RBA cash rate total return index, using the latest index and the index on that date. The red dashed line is the starting RBA-adjusted unit price, so a rising line has outpaced the cash rate. The green dashed trend line shows the fitted growth after that adjustment, and the legend shows the effective annual rate from that gradient.",
        charts.rbaAdjustedTrends,
        "swatch-cpi-trend",
      );
    case "movements":
      return renderMovementsChart(charts);
    case "contribution-earnings":
      return renderContributionEarningsChart(charts);
    case "cpi-adjusted-earnings":
      return renderChart(
        "cpi-earnings-chart",
        "CPI-adjusted earnings",
        [
          {
            name: "Earnings",
            swatch: "swatch-cpi-price",
            points: charts.cpiAdjustedEarnings,
            kind: "line" as const,
          },
        ],
        "Cumulative investment earnings are restated in current purchasing power using the latest CPI and the CPI in force on that date. Monthly CPI is used when it is available, and earlier dates use quarterly CPI. The green dashed trend line shows the fitted earnings path. The legend shows the effective annual investment return after inflation.",
        charts.cpiAdjustedEarningsTrends,
        "swatch-cpi-trend",
        formatCurrency,
      );
    case "rba-adjusted-earnings":
      return renderChart(
        "rba-earnings-chart",
        "RBA-adjusted earnings",
        [
          {
            name: "Earnings",
            swatch: "swatch-cpi-price",
            points: charts.rbaAdjustedEarnings,
            kind: "line" as const,
          },
        ],
        "Cumulative investment earnings are restated against the RBA cash rate total return index, using the latest index and the index on that date. The green dashed trend line shows the fitted earnings path. The legend shows the effective annual investment return after the cash rate.",
        charts.rbaAdjustedEarningsTrends,
        "swatch-cpi-trend",
        formatCurrency,
      );
    default: {
      const exhaustive: never = report;
      throw new Error(`Unhandled report: ${exhaustive}`);
    }
  }
}

function renderContributionEarningsChart(charts: HistoryCharts): string {
  const contributions = charts.contributionEarnings.contributions;
  const total = charts.contributionEarnings.total;
  const earnings = charts.contributionEarnings.earnings;
  const stackedPoints = charts.contributionEarnings.stacked;
  const priorPoints = charts.contributionEarnings.prior;
  const note =
    "All stored contributions and investment earnings are aggregated, then subtracted backwards from the current account value. The stack is earnings at the top, then contributions, then a muted area for prior value from before the stored history.";
  if (total.length === 0) {
    return `
      <figure class="chart" id="contribution-earnings-chart">
        <figcaption>Earnings from contributions</figcaption>
        <p class="chart-note">${escapeHtml(note)}</p>
        <p class="chart-empty">Contribution earnings need a stored snapshot, holdings, and daily unit prices.</p>
      </figure>
    `;
  }
  const dates = total.map((point) => point.date);
  const account = total.map((point) => point.amount);
  const earned = earnings.map((point) => point.amount);
  const stacked = stackedPoints.map((point) => point.amount);
  const prior = priorPoints.map((point) => point.amount);
  const amounts = [...account, ...stacked, ...earned, ...prior, "0"];
  const rawMin = plotNumber(minString(amounts));
  const rawMax = plotNumber(maxString(amounts));
  const pad = rawMax === rawMin ? Math.max(Math.abs(rawMax) * 0.05, 1) : Math.max((rawMax - rawMin) * 0.08, 1);
  const min = rawMin >= 0 ? 0 : rawMin - pad;
  const max = rawMax + pad;
  const span = max - min || 1;
  const width = WIDTH;
  const height = HEIGHT;
  const padBox = { top: 20, right: 24, bottom: 44, left: 112 };
  const innerWidth = width - padBox.left - padBox.right;
  const innerHeight = height - padBox.top - padBox.bottom;
  const xFor = (date: string): number => {
    if (dates.length === 1) {
      return padBox.left + innerWidth / 2;
    }
    return padBox.left + X_INSET + (dates.indexOf(date) / (dates.length - 1)) * (innerWidth - X_INSET * 2);
  };
  const yFor = (amount: string): number => padBox.top + ((max - plotNumber(amount)) / span) * innerHeight;
  const zeroY = yFor("0");
  const ticks = axisTicks(min, max);
  const grid = ticks
    .map((tick) => {
      const y = yFor(tickAmount(tick));
      return `
        <line class="chart-grid" x1="${padBox.left}" y1="${y}" x2="${width - padBox.right}" y2="${y}"></line>
        <text x="${padBox.left - 8}" y="${y + 4}" text-anchor="end">${escapeHtml(formatAxisMoney(tick))}</text>
      `;
    })
    .join("");
  const priorArea = stackedAreaPath(dates, dates.map(() => "0"), prior, xFor, yFor);
  const contributionArea = stackedAreaPath(dates, prior, stacked, xFor, yFor);
  const earningsArea = stackedAreaPath(dates, stacked, account, xFor, yFor);
  const priorLine = linePath(dates, prior, xFor, yFor);
  const stackedLine = linePath(dates, stacked, xFor, yFor);
  const earningsLine = linePath(dates, account, xFor, yFor);
  const hits = total
    .map((point, index) => {
      const contribution = contributions[index];
      const earning = earnings[index];
      const prior = priorPoints[index];
      const label = formatAudMentions(
        point.hover ??
          [
            `Earnings: ${earning?.amount ?? "0"} AUD`,
            `Contributions: ${contribution?.amount ?? "0"} AUD`,
            `Prior value: ${prior?.amount ?? "0"} AUD`,
            `Account value: ${point.amount} AUD`,
          ].join("\n"),
      );
      return `<circle class="chart-hit swatch-earn" data-date="${escapeHtml(point.date)}" data-label="${escapeHtml(label)}" cx="${xFor(point.date)}" cy="${yFor(point.amount)}" r="4"></circle>`;
    })
    .join("");
  return `
    <figure class="chart" id="contribution-earnings-chart">
      <figcaption>Earnings from contributions</figcaption>
      <p class="chart-note">${escapeHtml(note)}</p>
      <div class="chart-legend">
        <span class="chart-legend-item"><i class="swatch-earn"></i>Earnings</span>
        <span class="chart-legend-item"><i class="swatch-contrib"></i>Contributions</span>
        <span class="chart-legend-item"><i class="swatch-prior"></i>Prior value</span>
      </div>
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Earnings from contributions">
        ${grid}
        <line class="chart-axis" x1="${padBox.left}" y1="${padBox.top}" x2="${padBox.left}" y2="${height - padBox.bottom}"></line>
        <line class="chart-zero" x1="${padBox.left}" y1="${zeroY}" x2="${width - padBox.right}" y2="${zeroY}"></line>
        <path class="chart-area swatch-prior" d="${priorArea}"></path>
        <path class="chart-area swatch-contrib" d="${contributionArea}"></path>
        <path class="chart-area swatch-earn" d="${earningsArea}"></path>
        <path class="chart-line swatch-prior" d="${priorLine}" fill="none" stroke-width="2"></path>
        <path class="chart-line swatch-contrib" d="${stackedLine}" fill="none" stroke-width="2"></path>
        <path class="chart-line swatch-earn" d="${earningsLine}" fill="none" stroke-width="2"></path>
        ${hits}
        ${monthAxisLabels(dates, xFor, height - 14)}
      </svg>
      <div class="chart-tooltip" hidden></div>
    </figure>
  `;
}

function stackedAreaPath(
  dates: string[],
  lower: string[],
  upper: string[],
  xFor: (date: string) => number,
  yFor: (amount: string) => number,
): string {
  if (dates.length === 0) {
    return "";
  }
  const forward = dates.map((date, index) => `${index === 0 ? "M" : "L"} ${xFor(date)} ${yFor(upper[index] ?? "0")}`);
  const back = [...dates]
    .reverse()
    .map((date, index) => {
      const source = dates.length - 1 - index;
      return `L ${xFor(date)} ${yFor(lower[source] ?? "0")}`;
    });
  return `${forward.join(" ")} ${back.join(" ")} Z`;
}

function linePath(
  dates: string[],
  amounts: string[],
  xFor: (date: string) => number,
  yFor: (amount: string) => number,
): string {
  return dates
    .map((date, index) => `${index === 0 ? "M" : "L"} ${xFor(date)} ${yFor(amounts[index] ?? "0")}`)
    .join(" ");
}

function renderMovementsChart(charts: HistoryCharts): string {
  const series: DrawnSeries[] = [
    { name: "Fees", swatch: "swatch-fee", points: charts.fees, kind: "bar" },
    { name: "Contributions", swatch: "swatch-contrib", points: charts.contributions, kind: "bar" },
    { name: "Tax", swatch: "swatch-tax", points: charts.tax, kind: "bar" },
  ];
  const visible = series.filter((item) => item.points.length > 0);
  const dates = uniqueDates(visible);
  const note =
    "Account fees, contributions, and contributions tax stay as separate bars. Each series uses its own scale so the amounts stay readable. These cash movements are not part of the unit-price series.";
  if (dates.length === 0) {
    return `
      <figure class="chart" id="account-movements-chart">
        <figcaption>Fees, contributions and tax</figcaption>
        <p class="chart-note">${escapeHtml(note)}</p>
        <p class="chart-empty">No chart data in this range.</p>
      </figure>
    `;
  }
  const width = WIDTH;
  const pad = { top: 10, right: 20, bottom: 42, left: 112 };
  const panelHeight = 112;
  const panelGap = 22;
  const height = pad.top + visible.length * panelHeight + (visible.length - 1) * panelGap + pad.bottom;
  const innerWidth = width - pad.left - pad.right;
  const xInset = 18;
  const xFor = (date: string): number => movementX(date, dates, pad.left, innerWidth, xInset);
  const barWidth = movementBarWidth(dates, pad.left, innerWidth, xInset);
  const panels = visible
    .map((item, index) => {
      const top = pad.top + index * (panelHeight + panelGap);
      return drawMovementPanel(item, top, panelHeight, pad, width, xFor, barWidth);
    })
    .join("");
  const xLabels = monthAxisLabels(dates, xFor, height - 14);
  const legend = visible
    .map(
      (item) =>
        `<span class="chart-legend-item"><i class="bar ${item.swatch}"></i>${escapeHtml(item.name)}</span>`,
    )
    .join("");
  return `
    <figure class="chart" id="account-movements-chart">
      <figcaption>Fees, contributions and tax</figcaption>
      <p class="chart-note">${escapeHtml(note)}</p>
      <div class="chart-legend">${legend}</div>
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Fees, contributions and tax">
        ${panels}
        ${xLabels}
      </svg>
      <div class="chart-tooltip" hidden></div>
    </figure>
  `;
}

function drawMovementPanel(
  series: DrawnSeries,
  top: number,
  panelHeight: number,
  pad: { top: number; right: number; bottom: number; left: number },
  width: number,
  xFor: (date: string) => number,
  barWidth: number,
): string {
  const amounts = series.points.map((point) => plotNumber(point.amount));
  const rawMin = Math.min(0, ...amounts);
  const rawMax = Math.max(0, ...amounts);
  const span = rawMax - rawMin || 1;
  const min = rawMin < 0 ? rawMin - span * 0.08 : 0;
  const max = rawMax > 0 ? rawMax + span * 0.08 : 0;
  const plotSpan = max - min || 1;
  const plotTop = top + 18;
  const plotBottom = top + panelHeight;
  const plotHeight = plotBottom - plotTop;
  const yFor = (amount: number): number => plotTop + ((max - amount) / plotSpan) * plotHeight;
  const zeroY = yFor(0);
  const ticks = axisTicks(min, max);
  const grid = ticks
    .map((tick) => {
      const y = yFor(tick);
      return `
        <line class="chart-grid" x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}"></line>
        <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end">${escapeHtml(formatAxisMoney(tick))}</text>
      `;
    })
    .join("");
  const bars = series.points
    .map((point) => {
      const value = plotNumber(point.amount);
      const y = yFor(value);
      const barTop = Math.min(y, zeroY);
      const height = Math.max(value === 0 ? 0 : 3, Math.abs(zeroY - y));
      const x = xFor(point.date) - barWidth / 2;
      return `<rect class="chart-bar ${series.swatch}" data-date="${escapeHtml(point.date)}" data-label="${escapeHtml(pointLabel(series.name, point))}" x="${x}" y="${barTop}" width="${barWidth}" height="${height}"></rect>`;
    })
    .join("");
  return `
    <text class="chart-panel-label" x="${pad.left}" y="${top + 12}">${escapeHtml(series.name)}</text>
    ${grid}
    <line class="chart-axis" x1="${pad.left}" y1="${plotTop}" x2="${pad.left}" y2="${plotBottom}"></line>
    <line class="chart-zero" x1="${pad.left}" y1="${zeroY}" x2="${width - pad.right}" y2="${zeroY}"></line>
    ${bars}
  `;
}

function movementX(
  date: string,
  dates: string[],
  left: number,
  innerWidth: number,
  inset: number,
): number {
  if (dates.length === 1) {
    return left + innerWidth / 2;
  }
  const index = Math.max(0, dates.indexOf(date));
  return left + inset + (index / (dates.length - 1)) * (innerWidth - inset * 2);
}

function movementBarWidth(
  dates: string[],
  left: number,
  innerWidth: number,
  inset: number,
): number {
  if (dates.length <= 1) {
    return 16;
  }
  const slot = (innerWidth - inset * 2) / (dates.length - 1);
  return Math.max(8, Math.min(16, slot * 0.62));
}

function monthAxisLabels(dates: string[], xFor: (date: string) => number, y: number): string {
  const ticks = spacedMonthTicks(monthTicks(dates), dates, xFor);
  const showYearAlways = dates[0].slice(0, 4) !== dates[dates.length - 1].slice(0, 4);
  return ticks
    .map((tick, index) => {
      const previousYear = index === 0 ? "" : ticks[index - 1].slice(0, 4);
      const showYear = showYearAlways || index === 0 || index === ticks.length - 1 || tick.slice(0, 4) !== previousYear;
      return `<text x="${xFor(tick)}" y="${y}" text-anchor="middle">${escapeHtml(formatMonthLabel(tick, showYear))}</text>`;
    })
    .join("");
}

function spacedMonthTicks(
  ticks: string[],
  dates: string[],
  xFor: (date: string) => number,
): string[] {
  if (ticks.length <= 2) {
    return ticks;
  }
  const showYearAlways = dates[0].slice(0, 4) !== dates[dates.length - 1].slice(0, 4);
  const kept: string[] = [ticks[0]];
  for (let index = 1; index < ticks.length - 1; index += 1) {
    const tick = ticks[index];
    const previous = kept[kept.length - 1];
    const previousYear = kept.length === 1 ? "" : kept[kept.length - 2].slice(0, 4);
    const previousLabel = formatMonthLabel(
      previous,
      showYearAlways || kept.length === 1 || previous.slice(0, 4) !== previousYear,
    );
    const label = formatMonthLabel(tick, showYearAlways || tick.slice(0, 4) !== previous.slice(0, 4));
    const needed = (previousLabel.length + label.length) * 3.6 + 8;
    if (xFor(tick) - xFor(previous) >= needed) {
      kept.push(tick);
    }
  }
  const last = ticks[ticks.length - 1];
  const previous = kept[kept.length - 1];
  const lastLabel = formatMonthLabel(last, true);
  const previousLabel = formatMonthLabel(previous, kept.length === 1 || showYearAlways);
  const needed = (previousLabel.length + lastLabel.length) * 3.6 + 8;
  if (xFor(last) - xFor(previous) < needed && kept.length > 1) {
    kept.pop();
  }
  kept.push(last);
  return kept;
}

function monthTicks(dates: string[]): string[] {
  const ticks: string[] = [];
  let lastMonth = "";
  for (const date of dates) {
    const month = date.slice(0, 7);
    if (month !== lastMonth) {
      ticks.push(date);
      lastMonth = month;
    }
  }
  const last = dates[dates.length - 1];
  if (ticks[ticks.length - 1] !== last) {
    if (ticks[ticks.length - 1]?.slice(0, 7) === last.slice(0, 7)) {
      ticks[ticks.length - 1] = last;
    } else {
      ticks.push(last);
    }
  }
  const kept: string[] = [];
  for (const tick of ticks) {
    const previous = kept[kept.length - 1];
    if (previous && dates.indexOf(tick) - dates.indexOf(previous) < 2 && tick !== last) {
      continue;
    }
    kept.push(tick);
  }
  if (kept.length >= 2) {
    const lastKept = kept[kept.length - 1];
    const previous = kept[kept.length - 2];
    if (dates.indexOf(lastKept) - dates.indexOf(previous) < 2) {
      kept.splice(kept.length - 2, 1);
    }
  }
  if (kept.length > 12) {
    const step = Math.ceil((kept.length - 2) / 10);
    return kept.filter((_, index) => index === 0 || index === kept.length - 1 || index % step === 0);
  }
  return kept;
}

function axisTicks(min: number, max: number): number[] {
  const span = max - min || 1;
  const raw = span / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const residual = raw / magnitude;
  const nice = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10;
  const step = nice * magnitude;
  const ticks: number[] = [];
  const start = Math.ceil((min - step * 1e-9) / step) * step;
  for (let value = start; value <= max + step * 1e-9; value += step) {
    ticks.push(Number(value.toFixed(8)));
  }
  if (!ticks.some((tick) => Math.abs(tick) < step * 1e-9)) {
    ticks.push(0);
  }
  if (max > 0 && !ticks.some((tick) => tick > 0)) {
    ticks.push(niceTickWithin(max));
  }
  if (min < 0 && !ticks.some((tick) => tick < 0)) {
    ticks.push(-niceTickWithin(-min));
  }
  return [...new Set(ticks)].sort((left, right) => left - right);
}

function niceTickWithin(limit: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(limit, 1e-9)));
  const residual = limit / magnitude;
  const nice = residual >= 5 ? 5 : residual >= 2 ? 2 : 1;
  return nice * magnitude;
}

function formatAxisMoney(value: number): string {
  return formatCurrency(tickAmount(value));
}

function tickAmount(value: number): string {
  if (!Number.isFinite(value)) {
    return "0";
  }
  return String(value);
}

function formatMonthLabel(date: string, showYear: boolean): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const month = months[Number(date.slice(5, 7)) - 1] ?? date;
  return showYear ? `${month} ${date.slice(0, 4)}` : month;
}

export function bindCharts(): void {
  for (const figure of document.querySelectorAll<HTMLElement>(".chart")) {
    const svg = figure.querySelector("svg");
    const tooltip = figure.querySelector<HTMLElement>(".chart-tooltip");
    if (!svg || !tooltip) {
      continue;
    }
    svg.addEventListener("mousemove", (event) => {
      const hit = nearestPoint(svg, event);
      if (!hit) {
        tooltip.hidden = true;
        return;
      }
      tooltip.hidden = false;
      tooltip.textContent = hit.label;
      placeTooltip(tooltip, figure, event);
      highlight(svg, hit.date);
    });
    svg.addEventListener("mouseleave", () => {
      tooltip.hidden = true;
      highlight(svg, "");
    });
  }
}

function renderChart(
  id: string,
  title: string,
  series: DrawnSeries[],
  note = "",
  trends: UnitPriceTrend[] = [],
  trendSwatch = "swatch-unit-trend",
  format: (amount: string) => string = formatUnitPrice,
): string {
  const dates = uniqueDates(series);
  if (dates.length === 0) {
    const empty =
      id === "unit-price-chart"
        ? "Daily unit prices are not stored yet. Sign in to collect them."
        : id === "cpi-unit-price-chart"
          ? "CPI-adjusted unit prices need stored unit prices and CPI history."
          : id === "rba-unit-price-chart"
            ? "RBA-rate-adjusted unit prices need stored unit prices and cash-rate history."
            : id === "cpi-earnings-chart"
              ? "CPI-adjusted earnings need a stored snapshot, holdings, daily unit prices, and CPI history."
              : id === "rba-earnings-chart"
                ? "RBA-adjusted earnings need a stored snapshot, holdings, daily unit prices, and cash-rate history."
                : "No chart data in this range.";
    return `
      <figure class="chart" id="${id}">
        <figcaption>${escapeHtml(title)}</figcaption>
        ${note ? `<p class="chart-note">${escapeHtml(note)}</p>` : ""}
        <p class="chart-empty">${escapeHtml(empty)}</p>
      </figure>
    `;
  }
  const amounts = [
    ...series.flatMap((item) => item.points.map((point) => point.amount)),
    ...trends.flatMap((trend) => trend.points.map((point) => point.amount)),
  ];
  const includeZero = series.some((item) => item.kind === "bar");
  const minAmount = includeZero && comparePlot("0", minString(amounts)) < 0 ? "0" : minString(amounts);
  const maxAmount = includeZero && comparePlot("0", maxString(amounts)) > 0 ? "0" : maxString(amounts);
  const rawMin = plotNumber(minAmount);
  const rawMax = plotNumber(maxAmount);
  const pad = rawMax === rawMin ? Math.max(Math.abs(rawMax) * 0.05, 1) : 0;
  const min = rawMin - pad;
  const max = rawMax + pad;
  const span = max - min || 1;
  const innerWidth = WIDTH - PAD.left - PAD.right;
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;
  const xFor = (date: string): number => {
    if (dates.length === 1) {
      return PAD.left + innerWidth / 2;
    }
    return PAD.left + X_INSET + (dates.indexOf(date) / (dates.length - 1)) * (innerWidth - X_INSET * 2);
  };
  const yFor = (amount: string): number => PAD.top + ((max - plotNumber(amount)) / span) * innerHeight;
  const zeroY = yFor(includeZero ? "0" : minAmount);
  const barSeries = series.filter((item) => item.kind === "bar" && item.points.length > 0);
  const marks = series.map((item) => drawSeries(item, dates, xFor, yFor, zeroY, innerWidth, barSeries, format)).join("");
  const trendMarks = trends.map((trend) => drawTrend(trend, trendSwatch, xFor, yFor, format)).join("");
  const labelledDates = axisDates(dates);
  const xLabels = labelledDates
    .map((date) => {
      const anchor = date === dates[0] ? "start" : date === dates[dates.length - 1] ? "end" : "middle";
      return `<text x="${xFor(date)}" y="${HEIGHT - 14}" text-anchor="${anchor}">${escapeHtml(date)}</text>`;
    })
    .join("");
  const legend = [
    ...series
      .filter((item) => item.points.length > 0)
      .map(
        (item) =>
          `<span class="chart-legend-item"><i class="${item.dashed ? `trend ${item.swatch}` : item.swatch}"></i>${escapeHtml(item.name)}</span>`,
      ),
    ...trends.map(
      (trend) =>
        `<span class="chart-legend-item"><i class="trend ${trendSwatch}"></i>${escapeHtml(trendLegend(trend))}</span>`,
    ),
  ].join("");
  return `
    <figure class="chart" id="${id}">
      <figcaption>${escapeHtml(title)}</figcaption>
      ${note ? `<p class="chart-note">${escapeHtml(note)}</p>` : ""}
      <div class="chart-legend">${legend}</div>
      <svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${escapeHtml(title)}">
        <line class="chart-axis" x1="${PAD.left}" y1="${PAD.top}" x2="${PAD.left}" y2="${HEIGHT - PAD.bottom}"></line>
        <line class="chart-axis" x1="${PAD.left}" y1="${zeroY}" x2="${WIDTH - PAD.right}" y2="${zeroY}"></line>
        <text x="${PAD.left - 8}" y="${PAD.top + 4}" text-anchor="end">${escapeHtml(format(maxAmount))}</text>
        <text x="${PAD.left - 8}" y="${HEIGHT - PAD.bottom}" text-anchor="end">${escapeHtml(format(minAmount))}</text>
        ${marks}
        ${trendMarks}
        ${xLabels}
      </svg>
      <div class="chart-tooltip" hidden></div>
    </figure>
  `;
}

function drawSeries(
  series: DrawnSeries,
  dates: string[],
  xFor: (date: string) => number,
  yFor: (amount: string) => number,
  zeroY: number,
  innerWidth: number,
  barSeries: DrawnSeries[],
  format: (amount: string) => string,
): string {
  if (series.points.length === 0) {
    return "";
  }
  if (series.kind === "bar") {
    const barCount = Math.max(barSeries.length, 1);
    const barIndex = Math.max(
      0,
      barSeries.findIndex((item) => item.name === series.name),
    );
    const groupWidth = Math.max(8, innerWidth / Math.max(dates.length, 1) - 8);
    const barWidth = Math.max(3, groupWidth / barCount);
    const offset = (barIndex - (barCount - 1) / 2) * barWidth;
    return series.points
      .map((point) => {
        const x = xFor(point.date) - barWidth / 2 + offset;
        const y = yFor(point.amount);
        const top = Math.min(y, zeroY);
        const height = Math.max(1, Math.abs(zeroY - y));
        return `<rect class="chart-bar ${series.swatch}" data-date="${escapeHtml(point.date)}" data-label="${escapeHtml(pointLabel(series.name, point, format))}" x="${x}" y="${top}" width="${barWidth}" height="${height}"></rect>`;
      })
      .join("");
  }
  const path = series.points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${xFor(point.date)} ${yFor(point.amount)}`)
    .join(" ");
  const hits = hitMarks(series.name, series.points, series.swatch, xFor, yFor, format);
  const lineClass = series.dashed ? "chart-trend" : "chart-line";
  return `<path class="${lineClass} ${series.swatch}" d="${path}" fill="none" stroke-width="2"></path>${hits}`;
}

function drawTrend(
  trend: UnitPriceTrend,
  swatch: string,
  xFor: (date: string) => number,
  yFor: (amount: string) => number,
  format: (amount: string) => string,
): string {
  if (trend.points.length < 2) {
    return "";
  }
  const path = trend.points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${xFor(point.date)} ${yFor(point.amount)}`)
    .join(" ");
  const hits = hitMarks(`${trend.name} trend`, trend.points, swatch, xFor, yFor, format);
  return `<path class="chart-trend ${swatch}" d="${path}" fill="none" stroke-width="2"></path>${hits}`;
}

function trendLegend(trend: UnitPriceTrend): string {
  if (!trend.annualRatePercent) {
    return `${trend.name} trend`;
  }
  return `${trend.name} trend ${trend.annualRatePercent}% p.a.`;
}

function hitMarks(
  seriesName: string,
  points: ChartPoint[],
  swatch: string,
  xFor: (date: string) => number,
  yFor: (amount: string) => number,
  format: (amount: string) => string,
): string {
  return points
    .map(
      (point) =>
        `<circle class="chart-hit ${swatch}" data-date="${escapeHtml(point.date)}" data-label="${escapeHtml(pointLabel(seriesName, point, format))}" cx="${xFor(point.date)}" cy="${yFor(point.amount)}" r="4"></circle>`,
    )
    .join("");
}

function nearestPoint(svg: SVGSVGElement, event: MouseEvent): { date: string; label: string } | null {
  const marks = [...svg.querySelectorAll<SVGElement>("[data-date]")];
  if (marks.length === 0) {
    return null;
  }
  const bounds = svg.getBoundingClientRect();
  const viewWidth = svg.viewBox.baseVal.width || WIDTH;
  const x = ((event.clientX - bounds.left) / bounds.width) * viewWidth;
  let best: SVGElement | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const mark of marks) {
    const cx =
      Number(mark.getAttribute("cx") ?? mark.getAttribute("x") ?? "0") + Number(mark.getAttribute("width") ?? "0") / 2;
    const distance = Math.abs(cx - x);
    if (distance < bestDistance) {
      best = mark;
      bestDistance = distance;
    }
  }
  if (!best) {
    return null;
  }
  const date = best.getAttribute("data-date") ?? "";
  const labels = marks
    .filter((mark) => mark.getAttribute("data-date") === date)
    .map((mark) => mark.getAttribute("data-label") ?? "")
    .filter(Boolean);
  return { date, label: [date, ...labels].join("\n") };
}

function placeTooltip(tooltip: HTMLElement, figure: HTMLElement, event: MouseEvent): void {
  const bounds = figure.getBoundingClientRect();
  const pad = 12;
  tooltip.style.left = "0px";
  tooltip.style.top = "0px";
  const tip = tooltip.getBoundingClientRect();
  let left = event.clientX - bounds.left + pad;
  let top = event.clientY - bounds.top + pad;
  if (bounds.left + left + tip.width > window.innerWidth - 8) {
    left = event.clientX - bounds.left - tip.width - pad;
  }
  if (bounds.top + top + tip.height > window.innerHeight - 8) {
    top = event.clientY - bounds.top - tip.height - pad;
  }
  if (bounds.left + left < 8) {
    left = 8 - bounds.left;
  }
  if (bounds.top + top < 8) {
    top = 8 - bounds.top;
  }
  if (bounds.left + left + tip.width > window.innerWidth - 8) {
    left = window.innerWidth - 8 - tip.width - bounds.left;
  }
  if (bounds.top + top + tip.height > window.innerHeight - 8) {
    top = window.innerHeight - 8 - tip.height - bounds.top;
  }
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

function highlight(svg: SVGSVGElement, date: string): void {
  for (const mark of svg.querySelectorAll("[data-date]")) {
    mark.classList.toggle("is-active", Boolean(date) && mark.getAttribute("data-date") === date);
  }
}

function uniqueDates(series: DrawnSeries[]): string[] {
  return [...new Set(series.flatMap((item) => item.points.map((point) => point.date)))].sort();
}

function axisDates(dates: string[]): string[] {
  if (dates.length <= 4) {
    return dates;
  }
  return [dates[0], dates[Math.floor(dates.length / 2)], dates[dates.length - 1]];
}

function pointLabel(
  seriesName: string,
  point: ChartPoint,
  format: (amount: string) => string = formatCurrency,
): string {
  if (point.hover) {
    return formatAudMentions(point.hover, format);
  }
  return `${seriesName}: ${format(point.amount)}`;
}

function minString(amounts: string[]): string {
  return amounts.reduce((lowest, amount) => (comparePlot(amount, lowest) < 0 ? amount : lowest));
}

function maxString(amounts: string[]): string {
  return amounts.reduce((highest, amount) => (comparePlot(amount, highest) > 0 ? amount : highest));
}

function comparePlot(left: string, right: string): number {
  return plotNumber(left) - plotNumber(right);
}

function plotNumber(amount: string): number {
  const normalized = amount.trim();
  const negative = normalized.startsWith("-");
  const digits = negative ? normalized.slice(1) : normalized;
  const [whole, fraction = ""] = digits.split(".");
  const value = Number(whole) + Number(`0.${fraction || "0"}`);
  return negative ? -value : value;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

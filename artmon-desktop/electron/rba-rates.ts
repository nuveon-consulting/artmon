import { parseCsv, RBA_ORIGIN } from "./cpi.js";
import type { ArtmonDb } from "./db.js";
import { addMoney, divideMoney, multiplyMoney, normalizeMoney } from "./money.js";
import type { CashIndexPoint, CashRatePoint } from "./types.js";

export const RBA_CASH_RATE_PATH = "/statistics/tables/csv/f1-data.csv";
export const RBA_CASH_RATE_MONTHLY_PATH = "/statistics/tables/csv/f1.1-data.csv";
export const RBA_CASH_INDEX_SERIES = "FIRMMCTRI";
export const RBA_CASH_RATE_DAILY_SERIES = "FIRMMCRTD";
export const RBA_CASH_RATE_MONTHLY_SERIES = "FIRMMCRT";

const REQUEST_TIMEOUT_MS = 20000;
const MONTHS: Record<string, string> = {
  Jan: "01",
  Feb: "02",
  Mar: "03",
  Apr: "04",
  May: "05",
  Jun: "06",
  Jul: "07",
  Aug: "08",
  Sep: "09",
  Oct: "10",
  Nov: "11",
  Dec: "12",
};

export type RateFetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{
  ok: boolean;
  text: string;
}>;

export interface CashRateDownload {
  dailyRates: CashRatePoint[];
  monthlyRates: CashRatePoint[];
  dailyIndex: CashIndexPoint[];
  index: CashIndexPoint[];
}

export async function fetchCashRateDownload(fetchImpl: RateFetch = defaultRateFetch): Promise<CashRateDownload> {
  const dailyText = await fetchRateTable(`${RBA_ORIGIN}${RBA_CASH_RATE_PATH}`, fetchImpl);
  const monthlyText = await fetchRateTable(`${RBA_ORIGIN}${RBA_CASH_RATE_MONTHLY_PATH}`, fetchImpl);
  const dailyRates = dailyText ? cashRatesFromRbaCsv(dailyText, RBA_CASH_RATE_DAILY_SERIES, "daily") : [];
  const dailyIndex = dailyText ? cashIndexFromRbaCsv(dailyText) : [];
  const monthlyRates = monthlyText ? cashRatesFromRbaCsv(monthlyText, RBA_CASH_RATE_MONTHLY_SERIES, "monthly") : [];
  const index = combinedCashIndex(monthlyRates, dailyIndex);
  if (dailyRates.length === 0 && monthlyRates.length === 0 && index.length === 0) {
    throw new Error("RBA cash-rate history was empty");
  }
  return { dailyRates, monthlyRates, dailyIndex, index };
}

export async function fetchCashIndexHistory(fetchImpl: RateFetch = defaultRateFetch): Promise<CashIndexPoint[]> {
  const download = await fetchCashRateDownload(fetchImpl);
  if (download.index.length === 0) {
    throw new Error("RBA cash-rate index was empty");
  }
  return download.index;
}

export async function refreshCashIndex(
  db: ArtmonDb,
  capturedAt: string,
  fetchImpl: RateFetch = defaultRateFetch,
): Promise<void> {
  const download = await fetchCashRateDownload(fetchImpl);
  db.upsertCashRates([...download.monthlyRates, ...download.dailyRates], capturedAt);
  if (download.index.length > 0) {
    db.replaceCashIndex(download.index, capturedAt);
  }
}

export function cashIndexFromRbaCsv(text: string): CashIndexPoint[] {
  return seriesFromRbaCsv(text, RBA_CASH_INDEX_SERIES).map((point) => ({
    date: point.date,
    indexValue: point.value,
  }));
}

export function cashRatesFromRbaCsv(
  text: string,
  seriesId: string,
  frequency: CashRatePoint["frequency"],
): CashRatePoint[] {
  return seriesFromRbaCsv(text, seriesId).map((point) => ({
    date: point.date,
    rate: point.value,
    frequency,
  }));
}

export function cashIndexFromMonthlyRates(rates: CashRatePoint[]): CashIndexPoint[] {
  const ordered = [...rates].sort((left, right) => left.date.localeCompare(right.date));
  const points: CashIndexPoint[] = [];
  let indexValue = "100";
  let previousRate = "";
  for (const rate of ordered) {
    if (previousRate) {
      indexValue = multiplyMoney(indexValue, monthlyFactor(previousRate));
    }
    points.push({ date: rate.date, indexValue });
    previousRate = rate.rate;
  }
  return points;
}

export function combinedCashIndex(monthlyRates: CashRatePoint[], dailyIndex: CashIndexPoint[]): CashIndexPoint[] {
  const monthlyIndex = cashIndexFromMonthlyRates(monthlyRates);
  if (dailyIndex.length === 0) {
    return monthlyIndex;
  }
  const firstDaily = dailyIndex[0];
  if (!firstDaily) {
    return monthlyIndex;
  }
  const earlier = monthlyIndex.filter((point) => point.date < firstDaily.date);
  const joinMonthly = earlier.at(-1);
  if (!joinMonthly || firstDaily.indexValue === "0") {
    return [...earlier, ...dailyIndex];
  }
  const scale = divideMoney(joinMonthly.indexValue, firstDaily.indexValue, 12);
  return [
    ...earlier,
    ...dailyIndex.map((point) => ({
      date: point.date,
      indexValue: multiplyMoney(point.indexValue, scale),
    })),
  ];
}

async function fetchRateTable(url: string, fetchImpl: RateFetch): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      headers: { Accept: "text/csv" },
      signal: controller.signal,
    });
    if (!response.ok) {
      return "";
    }
    return response.text;
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

function seriesFromRbaCsv(text: string, seriesId: string): Array<{ date: string; value: string }> {
  const rows = parseCsv(text);
  const seriesRow = rows.find((row) => row[0] === "Series ID");
  if (!seriesRow) {
    throw new Error("RBA cash-rate table is missing series identifiers");
  }
  const column = seriesRow.findIndex((value) => value === seriesId);
  if (column < 1) {
    throw new Error(`RBA cash-rate table is missing series ${seriesId}`);
  }
  const points: Array<{ date: string; value: string }> = [];
  for (const row of rows) {
    const date = isoFromRbaDate(row[0] ?? "");
    const raw = (row[column] ?? "").trim();
    if (!date || !raw) {
      continue;
    }
    try {
      points.push({ date, value: normalizeMoney(raw) });
    } catch {
      continue;
    }
  }
  return points;
}

function monthlyFactor(rate: string): string {
  return addMoney("1", divideMoney(rate, "1200", 12));
}

async function defaultRateFetch(
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
): Promise<{ ok: boolean; text: string }> {
  const response = await fetch(url, init);
  return { ok: response.ok, text: await response.text() };
}

function isoFromRbaDate(value: string): string {
  const named = value.trim().match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (named) {
    const month = MONTHS[named[2][0].toUpperCase() + named[2].slice(1).toLowerCase()];
    if (!month) {
      return "";
    }
    return `${named[3]}-${month}-${named[1].padStart(2, "0")}`;
  }
  const numeric = value.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!numeric) {
    return "";
  }
  return `${numeric[3]}-${numeric[2].padStart(2, "0")}-${numeric[1].padStart(2, "0")}`;
}

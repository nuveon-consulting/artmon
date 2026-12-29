import { randomUUID } from "node:crypto";
import { moneyFromUnknown } from "../money.js";
import type { Holding, UnitPricePoint } from "../types.js";
import { parseJsonPayload } from "./parse-json.js";
import {
  PUBLIC_API_ORIGIN,
  PUBLIC_API_SUBSCRIPTION_KEY,
  PUBLIC_UNIT_PRICE_DATES_PATH,
  PUBLIC_UNIT_PRICE_HISTORY_PATH,
} from "./urls.js";

const PAGE_SIZE = 500;
const REQUEST_TIMEOUT_MS = 20000;

export type PublicFetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{
  ok: boolean;
  text: string;
}>;

export async function fetchHeldUnitPrices(
  holdings: Holding[],
  fetchImpl: PublicFetch = defaultPublicFetch,
  fromDateFor?: (optionCode: string) => string,
): Promise<UnitPricePoint[]> {
  const points: UnitPricePoint[] = [];
  const seen = new Set<string>();
  for (const holding of holdings) {
    const optionCode = holding.optionCode.trim();
    if (!optionCode || seen.has(optionCode)) {
      continue;
    }
    seen.add(optionCode);
    const range = await fetchEffectiveDates(optionCode, fetchImpl);
    const requestedFrom = fromDateFor?.(optionCode) ?? "";
    const fromDate = requestedFrom && requestedFrom > range.fromDate ? requestedFrom : range.fromDate;
    if (fromDate > range.toDate) {
      continue;
    }
    const history = await fetchUnitPriceHistory(optionCode, fromDate, range.toDate, fetchImpl);
    for (const row of history) {
      points.push({
        optionCode,
        optionName: holding.optionName || optionCode,
        date: row.date,
        unitPrice: row.unitPrice,
      });
    }
  }
  return points;
}

export function unitPriceHistoryFromPayload(payload: unknown): Array<{ date: string; unitPrice: string }> {
  const record = asRecord(payload);
  const rows = Array.isArray(record.unitPrices) ? record.unitPrices : [];
  const points: Array<{ date: string; unitPrice: string }> = [];
  for (const row of rows) {
    const item = asRecord(row);
    const date = dateOnly(stringField(item, "date"));
    const price = moneyField(item, "sellPrice") || moneyField(item, "buyPrice");
    if (!date || !price) {
      continue;
    }
    points.push({ date, unitPrice: price });
  }
  return points.sort((left, right) => left.date.localeCompare(right.date));
}

export function effectiveDatesFromPayload(payload: unknown): { fromDate: string; toDate: string } {
  const record = asRecord(payload);
  const fromDate = dateOnly(stringField(record, "leastMinDate"));
  const toDate = dateOnly(stringField(record, "leastMaxDate"));
  if (fromDate && toDate) {
    return { fromDate, toDate };
  }
  const rows = Array.isArray(record.effectiveDates) ? record.effectiveDates : [];
  const first = asRecord(rows[0]);
  return {
    fromDate: dateOnly(stringField(first, "minDate")),
    toDate: dateOnly(stringField(first, "maxDate")),
  };
}

async function fetchEffectiveDates(
  fundCode: string,
  fetchImpl: PublicFetch,
): Promise<{ fromDate: string; toDate: string }> {
  const url = `${PUBLIC_API_ORIGIN}${PUBLIC_UNIT_PRICE_DATES_PATH}?fundCodes=${encodeURIComponent(fundCode)}&hasTenYearLimit=false`;
  const payload = parseJsonPayload(await publicGet(url, fetchImpl));
  const range = effectiveDatesFromPayload(payload);
  if (!range.fromDate || !range.toDate) {
    throw new Error("ART public unit-price dates were incomplete");
  }
  return range;
}

async function fetchUnitPriceHistory(
  fundCode: string,
  fromDate: string,
  toDate: string,
  fetchImpl: PublicFetch,
): Promise<Array<{ date: string; unitPrice: string }>> {
  const points: Array<{ date: string; unitPrice: string }> = [];
  let pageNumber = 1;
  let totalPages = 1;
  while (pageNumber <= totalPages) {
    const url =
      `${PUBLIC_API_ORIGIN}${PUBLIC_UNIT_PRICE_HISTORY_PATH}` +
      `?fundCodes=${encodeURIComponent(fundCode)}` +
      `&fromDate=${encodeURIComponent(fromDate)}` +
      `&toDate=${encodeURIComponent(toDate)}` +
      `&pageSize=${PAGE_SIZE}` +
      `&pageNumber=${pageNumber}`;
    const payload = parseJsonPayload(await publicGet(url, fetchImpl));
    const record = asRecord(payload);
    totalPages = pageCount(record.totalPages);
    points.push(...unitPriceHistoryFromPayload(payload));
    pageNumber += 1;
  }
  return points;
}

async function publicGet(url: string, fetchImpl: PublicFetch): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const result = await fetchImpl(url, {
      headers: publicHeaders(),
      signal: controller.signal,
    });
    if (!result.ok) {
      throw new Error("ART public unit-price request failed");
    }
    return result.text;
  } catch (error) {
    if (error instanceof Error && error.message === "ART public unit-price request failed") {
      throw error;
    }
    throw new Error("ART public unit-price request failed");
  } finally {
    clearTimeout(timer);
  }
}

async function defaultPublicFetch(
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
): Promise<{ ok: boolean; text: string }> {
  const response = await fetch(url, init);
  return { ok: response.ok, text: await response.text() };
}

function publicHeaders(): Record<string, string> {
  return {
    Accept: "application/json",
    "x-art-subscription-key": PUBLIC_API_SUBSCRIPTION_KEY,
    "x-art-initiating-application": "PublicWeb",
    "x-art-correlation-id": randomUUID(),
  };
}

function pageCount(value: unknown): number {
  const parsed = typeof value === "string" ? Number(value) : typeof value === "number" ? value : 1;
  if (!Number.isFinite(parsed) || parsed < 1) {
    return 1;
  }
  return Math.floor(parsed);
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === "string" ? value : "";
}

function moneyField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (value === undefined || value === null || value === "") {
    return "";
  }
  try {
    return moneyFromUnknown(value);
  } catch {
    return "";
  }
}

function dateOnly(value: string): string {
  return value.slice(0, 10);
}

import { normalizeMoney } from "./money.js";
import type { ArtmonDb } from "./db.js";
import type { CpiPoint } from "./types.js";

export const RBA_ORIGIN = "https://www.rba.gov.au";
export const RBA_CPI_MONTHLY_PATH = "/statistics/tables/csv/g4-data.csv";
export const RBA_CPI_QUARTERLY_PATH = "/statistics/tables/csv/g1-data.csv";
export const RBA_CPI_MONTHLY_SERIES = "GCPIAGM";
export const RBA_CPI_QUARTERLY_SERIES = "GCPIAG";

const REQUEST_TIMEOUT_MS = 20000;

export type CpiFetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{
  ok: boolean;
  text: string;
}>;

export async function fetchCpiHistory(fetchImpl: CpiFetch = defaultCpiFetch): Promise<CpiPoint[]> {
  const monthly = await fetchCpiTable(
    `${RBA_ORIGIN}${RBA_CPI_MONTHLY_PATH}`,
    RBA_CPI_MONTHLY_SERIES,
    "monthly",
    fetchImpl,
  );
  const quarterly = await fetchCpiTable(
    `${RBA_ORIGIN}${RBA_CPI_QUARTERLY_PATH}`,
    RBA_CPI_QUARTERLY_SERIES,
    "quarterly",
    fetchImpl,
  );
  if (monthly.length === 0 && quarterly.length === 0) {
    throw new Error("CPI history was empty");
  }
  return [...quarterly, ...monthly];
}

export async function refreshCpi(
  db: ArtmonDb,
  capturedAt: string,
  fetchImpl: CpiFetch = defaultCpiFetch,
): Promise<void> {
  const points = await fetchCpiHistory(fetchImpl);
  db.upsertCpi(points, capturedAt);
}

export function cpiFromRbaCsv(text: string, seriesId: string, frequency: CpiPoint["frequency"]): CpiPoint[] {
  const rows = parseCsv(text);
  const seriesRow = rows.find((row) => row[0] === "Series ID");
  if (!seriesRow) {
    throw new Error("CPI table is missing series identifiers");
  }
  const column = seriesRow.findIndex((value) => value === seriesId);
  if (column < 1) {
    throw new Error("CPI table is missing the all-groups index");
  }
  const points: CpiPoint[] = [];
  for (const row of rows) {
    const date = isoFromAuDate(row[0] ?? "");
    const raw = (row[column] ?? "").trim();
    if (!date || !raw) {
      continue;
    }
    try {
      points.push({ date, indexValue: normalizeMoney(raw), frequency });
    } catch {
      continue;
    }
  }
  return points;
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    switch (char) {
      case '"':
        quoted = true;
        break;
      case ",":
        row.push(cell);
        cell = "";
        break;
      case "\n":
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
        break;
      case "\r":
        break;
      default:
        cell += char;
        break;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

async function fetchCpiTable(
  url: string,
  seriesId: string,
  frequency: CpiPoint["frequency"],
  fetchImpl: CpiFetch,
): Promise<CpiPoint[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      headers: { Accept: "text/csv" },
      signal: controller.signal,
    });
    if (!response.ok) {
      return [];
    }
    return cpiFromRbaCsv(response.text, seriesId, frequency);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function defaultCpiFetch(
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
): Promise<{ ok: boolean; text: string }> {
  const response = await fetch(url, init);
  return { ok: response.ok, text: await response.text() };
}

function isoFromAuDate(value: string): string {
  const match = value.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) {
    return "";
  }
  return `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
}

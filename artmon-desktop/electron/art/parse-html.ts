import { normalizeMoney } from "../money.js";
import type { SourceTransaction } from "../types.js";

export interface StatementDocument {
  issuedDate: string;
  description: string;
  fileType: string;
  documentId: string;
}

export function parseStatementsHtml(html: string): StatementDocument[] {
  const rows: StatementDocument[] = [];
  const tableMatch = html.match(/<table[\s\S]*?<\/table>/i);
  if (!tableMatch) {
    return rows;
  }
  const bodyRows = [...tableMatch[0].matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((match) => match[0]);
  for (const rowHtml of bodyRows) {
    const cells = [...rowHtml.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((match) =>
      stripTags(match[1]),
    );
    if (cells.length < 3 || /^date issued$/i.test(cells[0])) {
      continue;
    }
    const href = rowHtml.match(/Document\/Download\?documentId=([^&"']+)/i);
    const documentId = href?.[1] ?? "";
    const issuedDate = parseAuDate(cells[0]);
    if (!documentId || !issuedDate || !cells[1]) {
      continue;
    }
    rows.push({
      issuedDate,
      description: cells[1],
      fileType: cells[2],
      documentId,
    });
  }
  return rows;
}

export function parseTransactionHtml(html: string, typeCode: string): SourceTransaction[] {
  const rows: SourceTransaction[] = [];
  const tableMatch = html.match(/<table[\s\S]*?<\/table>/i);
  if (!tableMatch) {
    return rows;
  }
  const table = tableMatch[0];
  const bodyRows = [...table.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((match) => match[0]);
  for (const rowHtml of bodyRows) {
    const cells = [...rowHtml.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((match) =>
      stripTags(match[1]),
    );
    if (cells.length < 3) {
      continue;
    }
    if (/^date$/i.test(cells[0]) || /description/i.test(cells[1])) {
      continue;
    }
    const date = parseAuDate(cells[0]);
    const description = cells[1];
    const amount = parseAmount(cells[cells.length - 1]);
    if (!date || !description || !amount) {
      continue;
    }
    rows.push({
      date,
      amount,
      typeCode,
      description,
    });
  }
  return rows;
}

function stripTags(value: string): string {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

const MONTHS: Record<string, string> = {
  jan: "01",
  january: "01",
  feb: "02",
  february: "02",
  mar: "03",
  march: "03",
  apr: "04",
  april: "04",
  may: "05",
  jun: "06",
  june: "06",
  jul: "07",
  july: "07",
  aug: "08",
  august: "08",
  sep: "09",
  sept: "09",
  september: "09",
  oct: "10",
  october: "10",
  nov: "11",
  november: "11",
  dec: "12",
  december: "12",
};

function parseAuDate(value: string): string {
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    return `${iso[1]}-${iso[2]}-${iso[3]}`;
  }
  const au = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (au) {
    const day = au[1].padStart(2, "0");
    const month = au[2].padStart(2, "0");
    return `${au[3]}-${month}-${day}`;
  }
  const named = value.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (!named) {
    return "";
  }
  const month = MONTHS[named[2].toLowerCase()];
  if (!month) {
    return "";
  }
  return `${named[3]}-${month}-${named[1].padStart(2, "0")}`;
}

function parseAmount(value: string): string {
  try {
    return normalizeMoney(value);
  } catch {
    return "";
  }
}

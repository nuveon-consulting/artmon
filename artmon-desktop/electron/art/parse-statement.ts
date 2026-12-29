import { compareMoney, normalizeMoney } from "../money.js";
import type { BalancePoint, SourceTransaction } from "../types.js";

const MAX_STATEMENT_FEE = "10000";

const DATE_PATTERN = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g;
const MONEY_PATTERN = /-?\$?\d{1,3}(?:,\d{3})*(?:\.\d{2})|-?\$?\d+\.\d{2}/g;
const MONTHS: Record<string, string> = {
  january: "01",
  february: "02",
  march: "03",
  april: "04",
  may: "05",
  june: "06",
  july: "07",
  august: "08",
  september: "09",
  october: "10",
  november: "11",
  december: "12",
};

interface StatementSection {
  typeCode: string;
  start: number;
  end: number;
}

export function parseStatementText(text: string): SourceTransaction[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return [];
  }
  const rows: SourceTransaction[] = [];
  for (const section of contributionSections(normalized)) {
    rows.push(...contributionRows(normalized.slice(section.start, section.end), section.typeCode));
  }
  rows.push(...monthlyFeeRows(normalized));
  rows.push(...monthlyInsuranceRows(normalized));
  rows.push(...annualFeeRows(normalized));
  rows.push(...taxAdjustmentRows(normalized));
  return dedupe(rows);
}

export function parseStatementBalances(text: string): BalancePoint[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return [];
  }
  const points = new Map<string, string>();
  const labelPattern =
    /\b(?:your starting balance|your finishing balance|balance on|balance as at|opening balance|closing balance)\b/gi;
  for (const match of normalized.matchAll(labelPattern)) {
    if (match.index === undefined) {
      continue;
    }
    const window = normalized.slice(match.index, match.index + 96);
    const amount = firstMoney(window);
    const date = firstFlexibleDate(window);
    if (!amount || !date) {
      continue;
    }
    points.set(date, amount);
  }
  return [...points.entries()]
    .map(([date, amount]) => ({ date, amount }))
    .sort((left, right) => left.date.localeCompare(right.date));
}

export function isAnnualStatementDocument(description: string, fileType: string): boolean {
  const name = description.toLowerCase();
  const type = fileType.toLowerCase();
  if (!type.includes("pdf")) {
    return false;
  }
  return (
    name.includes("annual statement") ||
    name.includes("member statement") ||
    name.includes("annual statement notification")
  );
}

function contributionSections(text: string): StatementSection[] {
  const markers: Array<{ typeCode: string; pattern: RegExp }> = [
    { typeCode: "EMPCONTRIB", pattern: /employer contributions/gi },
    { typeCode: "SSCONTRIB", pattern: /salary sacrifice(?: contributions)?/gi },
    { typeCode: "MEMCONTRIB", pattern: /member contributions/gi },
    { typeCode: "GOVCOCONTIB", pattern: /(?:government )?co-contributions?/gi },
    { typeCode: "LISCONTRIBUTION", pattern: /low[- ]income(?: super)? contributions?/gi },
    { typeCode: "SUPATO", pattern: /(?:ato|superannuation guarantee payments from the ato)/gi },
    { typeCode: "STRANSFER", pattern: /transfers and roll-ins|roll-ins from other funds|rollovers? in/gi },
  ];
  const found: Array<{ typeCode: string; index: number }> = [];
  for (const marker of markers) {
    for (const match of text.matchAll(marker.pattern)) {
      if (match.index === undefined) {
        continue;
      }
      const window = text.slice(match.index, match.index + 180).toLowerCase();
      if (!window.includes("date") && !/\d{1,2}\/\d{1,2}\/\d{4}/.test(window)) {
        continue;
      }
      found.push({ typeCode: marker.typeCode, index: match.index });
    }
  }
  found.sort((left, right) => left.index - right.index);
  return found.map((item, index) => ({
    typeCode: item.typeCode,
    start: item.index,
    end: found[index + 1]?.index ?? text.length,
  }));
}

function contributionRows(section: string, typeCode: string): SourceTransaction[] {
  const rows: SourceTransaction[] = [];
  const dates = [...section.matchAll(DATE_PATTERN)];
  for (let index = 0; index < dates.length; index += 1) {
    const match = dates[index];
    const start = (match.index ?? 0) + match[0].length;
    const end = dates[index + 1]?.index ?? section.length;
    const body = section.slice(start, end);
    if (/^\s*total\b/i.test(body)) {
      continue;
    }
    const amounts = moneyTokens(body);
    if (amounts.length === 0) {
      continue;
    }
    const description = body.slice(0, body.search(MONEY_PATTERN)).replace(/\s+/g, " ").trim();
    if (!description || /^total\b/i.test(description) || skipContributionDescription(description)) {
      continue;
    }
    const date = auDate(match[1], match[2], match[3]);
    if (/compassionate/i.test(description)) {
      rows.push({
        date,
        amount: amounts[0].startsWith("-") ? amounts[0] : `-${amounts[0]}`,
        typeCode: "SWITHDRAW",
        description: `Withdrawal - ${description}`,
      });
      continue;
    }
    rows.push({
      date,
      amount: amounts[0],
      typeCode,
      description: `${labelFor(typeCode)} - ${description}`,
    });
    const tax = contributionTax(amounts);
    if (tax) {
      rows.push({
        date,
        amount: tax,
        typeCode: "STAX",
        description: "Contributions tax",
      });
    }
  }
  return rows;
}

function monthlyFeeRows(text: string): SourceTransaction[] {
  const start = indexOfAny(text, [
    "administration fees and costs",
    "administration fees",
  ]);
  if (start < 0) {
    return [];
  }
  const section = text.slice(start, start + 2500);
  const rows: SourceTransaction[] = [];
  const monthPattern =
    /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\s+((?:-?\$?\d[\d,]*(?:\.\d{2})\s*){1,3})/gi;
  for (const match of section.matchAll(monthPattern)) {
    const date = monthEnd(match[2], MONTHS[match[1].toLowerCase()] ?? "");
    const amounts = moneyTokens(match[3]);
    if (!date || amounts.length === 0) {
      continue;
    }
    if (amounts.length >= 3) {
      pushFee(rows, feeRow(date, signedDeduction(amounts[0]), "Administration fee - Flat fee"));
      pushFee(rows, feeRow(date, signedDeduction(amounts[1]), "Administration fee - Percentage fee"));
      continue;
    }
    pushFee(rows, feeRow(date, signedDeduction(amounts[amounts.length - 1]), "Administration fee"));
  }
  return rows;
}

function monthlyInsuranceRows(text: string): SourceTransaction[] {
  const start = indexOfAny(text, ["insurance premiums and fees", "insurance premiums"]);
  if (start < 0) {
    return [];
  }
  const section = text.slice(start, start + 1800);
  const rows: SourceTransaction[] = [];
  const monthPattern =
    /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})\s+(-?\$?\d[\d,]*(?:\.\d{2}))/gi;
  for (const match of section.matchAll(monthPattern)) {
    const month = MONTHS[match[1].toLowerCase()] ?? shortMonth(match[1]);
    const date = monthEnd(match[2], month);
    const amount = parseMoney(match[3]);
    if (!date || !amount) {
      continue;
    }
    pushFee(rows, {
      date,
      amount: signedDeduction(amount),
      typeCode: "SINSPREM",
      description: "Insurance premium",
    });
  }
  return rows;
}

function annualFeeRows(text: string): SourceTransaction[] {
  if (monthlyFeeRows(text).length > 0 || monthlyInsuranceRows(text).length > 0) {
    return [];
  }
  const rows: SourceTransaction[] = [];
  const yearEnd = financialYearEnd(text);
  if (!yearEnd) {
    return rows;
  }
  const flat = text.match(/Administration fee\s*[-–]\s*flat fee\s+(-?\$?\d[\d,]*(?:\.\d{2}))/i);
  const percentage = text.match(/Administration fee\s*[-–]\s*percentage fee\s+(-?\$?\d[\d,]*(?:\.\d{2}))/i);
  const insurance = text.match(/Insurance premiums?\s+(-?\$?\d[\d,]*(?:\.\d{2}))/i);
  if (flat?.[1]) {
    pushFee(rows, feeRow(yearEnd, signedDeduction(parseMoney(flat[1])), "Administration fee - Flat fee"));
  }
  if (percentage?.[1]) {
    pushFee(rows, feeRow(yearEnd, signedDeduction(parseMoney(percentage[1])), "Administration fee - Percentage fee"));
  }
  if (insurance?.[1]) {
    pushFee(rows, {
      date: yearEnd,
      amount: signedDeduction(parseMoney(insurance[1])),
      typeCode: "SINSPREM",
      description: "Insurance premium",
    });
  }
  return rows.filter((row) => row.amount);
}

function taxAdjustmentRows(text: string): SourceTransaction[] {
  const rows: SourceTransaction[] = [];
  const pattern = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\s+Contribution tax adjustment\s+(-?\$?\d[\d,]*(?:\.\d{2}))/gi;
  for (const match of text.matchAll(pattern)) {
    const amount = parseMoney(match[4]);
    if (!amount) {
      continue;
    }
    rows.push({
      date: auDate(match[1], match[2], match[3]),
      amount,
      typeCode: "STAX",
      description: "Contribution tax adjustment",
    });
  }
  return rows;
}

function feeRow(date: string, amount: string, description: string): SourceTransaction {
  return {
    date,
    amount,
    typeCode: "SFEE",
    description,
  };
}

function pushFee(rows: SourceTransaction[], row: SourceTransaction): void {
  if (!row.amount || !plausibleFee(row.amount)) {
    return;
  }
  rows.push(row);
}

function plausibleFee(amount: string): boolean {
  const unsigned = amount.startsWith("-") ? amount.slice(1) : amount;
  try {
    return compareMoney(unsigned, MAX_STATEMENT_FEE) <= 0;
  } catch {
    return false;
  }
}

function skipContributionDescription(description: string): boolean {
  return /contribution tax adjustment|investment strategy|balanced pool|opening balance|closing balance|account balance/i.test(
    description,
  );
}

function contributionTax(amounts: string[]): string {
  if (amounts.length >= 3) {
    return signedTax(amounts[1]);
  }
  if (amounts.length === 2 && amounts[1].startsWith("-")) {
    return amounts[1];
  }
  return "";
}

function signedDeduction(amount: string): string {
  if (!amount || amount === "0") {
    return amount;
  }
  return amount.startsWith("-") ? amount : `-${amount}`;
}

function signedTax(amount: string): string {
  if (!amount || amount === "0") {
    return "";
  }
  return amount.startsWith("-") ? amount : `-${amount}`;
}

function moneyTokens(text: string): string[] {
  return [...text.matchAll(MONEY_PATTERN)].map((match) => parseMoney(match[0])).filter(Boolean);
}

function parseMoney(value: string): string {
  try {
    return normalizeMoney(value);
  } catch {
    return "";
  }
}

function firstMoney(text: string): string {
  const match = text.match(MONEY_PATTERN);
  return match ? parseMoney(match[0]) : "";
}

function firstFlexibleDate(text: string): string {
  const au = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (au) {
    return auDate(au[1], au[2], au[3]);
  }
  const named = text.match(
    /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b/i,
  );
  if (!named) {
    return "";
  }
  const month = MONTHS[named[2].toLowerCase()] ?? "";
  return month ? auDate(named[1], month, named[3]) : "";
}

function auDate(day: string, month: string, year: string): string {
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

function monthEnd(year: string, month: string): string {
  if (!month) {
    return "";
  }
  const lastDay = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  return `${year}-${month}-${String(lastDay).padStart(2, "0")}`;
}

function financialYearEnd(text: string): string {
  const match = text.match(/1 July (\d{4})\s*[-–]\s*30 June (\d{4})/i);
  return match ? `${match[2]}-06-30` : "";
}

function indexOfAny(text: string, needles: string[]): number {
  const lower = text.toLowerCase();
  const indexes = needles.map((needle) => lower.indexOf(needle)).filter((index) => index >= 0);
  return indexes.length > 0 ? Math.min(...indexes) : -1;
}

function shortMonth(value: string): string {
  const key = value.toLowerCase().slice(0, 3);
  const found = Object.entries(MONTHS).find(([name]) => name.startsWith(key));
  return found?.[1] ?? "";
}

function labelFor(typeCode: string): string {
  switch (typeCode) {
    case "EMPCONTRIB":
      return "Employer contribution";
    case "SSCONTRIB":
      return "Salary sacrifice contribution";
    case "MEMCONTRIB":
      return "Member contribution";
    case "GOVCOCONTIB":
      return "Government co-contribution";
    case "LISCONTRIBUTION":
      return "Low-income super contribution";
    case "SUPATO":
      return "ATO superannuation guarantee";
    case "STRANSFER":
      return "Transfer or roll-in";
    default:
      return "Contribution";
  }
}

function dedupe(rows: SourceTransaction[]): SourceTransaction[] {
  const seen = new Set<string>();
  const unique: SourceTransaction[] = [];
  for (const row of rows) {
    const key = `${row.date}|${row.amount}|${row.typeCode}|${row.description}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(row);
  }
  return unique;
}

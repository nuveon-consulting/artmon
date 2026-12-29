import fs from "node:fs";
import type { ArtmonDb } from "./db.js";
import type { ExportFormat, HistoryQuery, LedgerRow, Snapshot } from "./types.js";
import { writeZip } from "./zip.js";

export interface ExportTable {
  name: string;
  columns: string[];
  rows: string[][];
}

export interface WrittenExport {
  tableCount: number;
  rowCount: number;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isExportFormat(value: unknown): value is ExportFormat {
  return value === "xlsx" || value === "csv";
}

export function isHistoryQuery(value: unknown): value is HistoryQuery {
  if (!value || typeof value !== "object") {
    return false;
  }
  const range = value as { fromDate?: unknown; toDate?: unknown };
  return isDate(range.fromDate) && isDate(range.toDate);
}

export function defaultExportFileName(format: ExportFormat, today = new Date()): string {
  const stamp = today.toISOString().slice(0, 10);
  switch (format) {
    case "xlsx":
      return `artmon-history-${stamp}.xlsx`;
    case "csv":
      return `artmon-history-${stamp}.zip`;
    default: {
      const exhaustive: never = format;
      throw new Error(`Unhandled export format: ${exhaustive}`);
    }
  }
}

export function historyTables(db: ArtmonDb, range: HistoryQuery): ExportTable[] {
  const snapshots = db.snapshotsInRange(range.fromDate, range.toDate);
  return [
    snapshotTable(snapshots),
    holdingsTable(snapshots),
    {
      name: "balance_history",
      columns: ["balance_date", "balance_amount"],
      rows: db.balanceHistoryInRange(range.fromDate, range.toDate).map((point) => [point.date, point.amount]),
    },
    ledgerTable("performance", db.ledgerRows("performance", range.fromDate, range.toDate)),
    ledgerTable("fees", db.ledgerRows("fees", range.fromDate, range.toDate)),
    ledgerTable("contributions", db.ledgerRows("contributions", range.fromDate, range.toDate)),
    ledgerTable("withdrawals", db.ledgerRows("withdrawals", range.fromDate, range.toDate)),
    {
      name: "unit_prices",
      columns: ["option_code", "option_name", "price_date", "unit_price"],
      rows: db
        .unitPricesInRange(range.fromDate, range.toDate)
        .map((point) => [point.optionCode, point.optionName, point.date, point.unitPrice]),
    },
    {
      name: "cpi",
      columns: ["frequency", "period_date", "index_value"],
      rows: db
        .cpiHistory()
        .filter((point) => inRange(point.date, range))
        .map((point) => [point.frequency, point.date, point.indexValue]),
    },
    {
      name: "cash_rates",
      columns: ["frequency", "rate_date", "cash_rate"],
      rows: db
        .cashRateHistory()
        .filter((point) => inRange(point.date, range))
        .map((point) => [point.frequency, point.date, point.rate]),
    },
    {
      name: "cash_index",
      columns: ["rate_date", "index_value"],
      rows: db
        .cashIndexHistory()
        .filter((point) => inRange(point.date, range))
        .map((point) => [point.date, point.indexValue]),
    },
  ];
}

export function csvText(table: ExportTable): string {
  const lines = [table.columns, ...table.rows].map((row) => row.map(csvField).join(","));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function csvZipBuffer(tables: ExportTable[]): Buffer {
  return writeZip(
    tables.map((table) => ({
      name: `${table.name}.csv`,
      data: Buffer.from(csvText(table), "utf8"),
    })),
  );
}

export function xlsxBuffer(tables: ExportTable[]): Buffer {
  const sheets = tables.map((table, index) => ({
    table,
    id: index + 1,
    path: `xl/worksheets/sheet${index + 1}.xml`,
  }));
  return writeZip([
    { name: "[Content_Types].xml", data: xmlBuffer(contentTypesXml(sheets.length)) },
    { name: "_rels/.rels", data: xmlBuffer(rootRelsXml()) },
    { name: "xl/workbook.xml", data: xmlBuffer(workbookXml(sheets.map((sheet) => sheet.table.name))) },
    { name: "xl/_rels/workbook.xml.rels", data: xmlBuffer(workbookRelsXml(sheets.length)) },
    ...sheets.map((sheet) => ({ name: sheet.path, data: xmlBuffer(worksheetXml(sheet.table)) })),
  ]);
}

export function writeHistoryExport(
  db: ArtmonDb,
  range: HistoryQuery,
  format: ExportFormat,
  filePath: string,
): WrittenExport {
  const tables = historyTables(db, range);
  const payload = exportBuffer(format, tables);
  fs.writeFileSync(filePath, payload);
  return {
    tableCount: tables.length,
    rowCount: tables.reduce((sum, table) => sum + table.rows.length, 0),
  };
}

function exportBuffer(format: ExportFormat, tables: ExportTable[]): Buffer {
  switch (format) {
    case "xlsx":
      return xlsxBuffer(tables);
    case "csv":
      return csvZipBuffer(tables);
    default: {
      const exhaustive: never = format;
      throw new Error(`Unhandled export format: ${exhaustive}`);
    }
  }
}

function snapshotTable(snapshots: Snapshot[]): ExportTable {
  return {
    name: "snapshots",
    columns: [
      "id",
      "captured_at",
      "account_balance",
      "balance_date",
      "unit_price_date",
      "investment_earnings",
      "source",
    ],
    rows: snapshots.map((snapshot) => [
      snapshot.id,
      snapshot.capturedAt,
      snapshot.accountBalance,
      snapshot.balanceDate,
      snapshot.unitPriceDate,
      snapshot.investmentEarnings,
      snapshot.source,
    ]),
  };
}

function holdingsTable(snapshots: Snapshot[]): ExportTable {
  return {
    name: "holdings",
    columns: [
      "snapshot_id",
      "captured_at",
      "balance_date",
      "option_code",
      "option_name",
      "units",
      "unit_price",
      "value",
      "allocation",
      "unit_price_date",
    ],
    rows: snapshots.flatMap((snapshot) =>
      snapshot.holdings.map((holding) => [
        snapshot.id,
        snapshot.capturedAt,
        snapshot.balanceDate,
        holding.optionCode,
        holding.optionName,
        holding.units,
        holding.unitPrice,
        holding.value,
        holding.allocation,
        holding.unitPriceDate,
      ]),
    ),
  };
}

function ledgerTable(name: string, rows: LedgerRow[]): ExportTable {
  return {
    name,
    columns: [
      "id",
      "effective_date",
      "posted_at",
      "kind",
      "subtype",
      "amount",
      "currency",
      "option_name",
      "description",
      "raw_ref",
    ],
    rows: rows.map((row) => [
      row.id,
      row.effectiveDate,
      row.postedAt,
      row.kind,
      row.subtype,
      row.amount,
      row.currency,
      row.optionName,
      row.description,
      row.rawRef,
    ]),
  };
}

function csvField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function worksheetXml(table: ExportTable): string {
  const rows = [table.columns, ...table.rows]
    .map((row, rowIndex) => {
      const cells = row
        .map((value, columnIndex) => {
          const ref = `${columnName(columnIndex)}${rowIndex + 1}`;
          return `<c r="${ref}" t="inlineStr"><is><t>${xmlText(value)}</t></is></c>`;
        })
        .join("");
      return `<row r="${rowIndex + 1}">${cells}</row>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`;
}

function workbookXml(names: string[]): string {
  const sheets = names
    .map((name, index) => `<sheet name="${xmlText(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets}</sheets></workbook>`;
}

function workbookRelsXml(sheetCount: number): string {
  const sheets = Array.from({ length: sheetCount }, (_, index) => {
    const id = index + 1;
    return `<Relationship Id="rId${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${id}.xml"/>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets}</Relationships>`;
}

function contentTypesXml(sheetCount: number): string {
  const sheets = Array.from({ length: sheetCount }, (_, index) => {
    return `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets}</Types>`;
}

function rootRelsXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
}

function columnName(index: number): string {
  let value = index + 1;
  let name = "";
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}

function xmlText(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function xmlBuffer(value: string): Buffer {
  return Buffer.from(value, "utf8");
}

function inRange(date: string, range: HistoryQuery): boolean {
  return date >= range.fromDate && date <= range.toDate;
}

function isDate(value: unknown): value is string {
  return typeof value === "string" && DATE_PATTERN.test(value);
}

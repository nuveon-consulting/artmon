import { moneyFromUnknown, normalizeMoney } from "../money.js";
import type { BalancePoint, Holding, Snapshot, SourceTransaction } from "../types.js";
import { snapshotId } from "../identity.js";

export function parseJsonPayload(text: string): unknown {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (!(trimmed.startsWith("{") || trimmed.startsWith("["))) {
    throw new Error("ART payload was not JSON");
  }
  return JSON.parse(trimmed, (_key, value) => (typeof value === "number" ? String(value) : value));
}

export function decodeKeyValueList(payload: unknown): Record<string, unknown> {
  if (!Array.isArray(payload)) {
    if (payload && typeof payload === "object") {
      return payload as Record<string, unknown>;
    }
    throw new Error("Transaction summary was not a list or object");
  }
  const decoded: Record<string, unknown> = {};
  for (const item of payload) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const row = item as { Key?: unknown; Value?: unknown; key?: unknown; value?: unknown };
    const key = String(row.Key ?? row.key ?? "");
    if (!key) {
      continue;
    }
    const raw = row.Value ?? row.value;
    decoded[key] = typeof raw === "string" ? tryParseNested(raw) : raw;
  }
  return decoded;
}

export function snapshotFromPayloads(input: {
  capturedAt: string;
  dashboard: unknown;
  accounts: unknown;
  investment: unknown;
  investmentDetails: unknown;
}): Snapshot {
  const dashboard = asRecord(input.dashboard);
  const accounts = asRecord(input.accounts);
  const investment = asRecord(input.investment);
  const details = asRecord(input.investmentDetails);

  const dashboardAccount = firstAccount(dashboard);
  const accountsAccount = firstAccount(accounts);
  const investmentAccount = firstAccount(investment);
  const detailsRoot = asRecord(details.investmentDetails ?? details);
  const detailsAccount = firstAccount(detailsRoot);

  const holdings = holdingsFromInvestment(investmentAccount, detailsAccount);
  const balance =
    moneyField(dashboardAccount, "balanceAmount") ||
    moneyField(accountsAccount, "balanceAmount") ||
    moneyField(investmentAccount, "balanceAmount") ||
    moneyField(asRecord(details.investmentOptionsTotal), "balanceAmount") ||
    "";
  if (!balance && holdings.length === 0) {
    throw new Error("Snapshot payloads did not contain a balance or holdings");
  }
  const balanceDate =
    stringField(dashboardAccount, "balanceDate") ||
    stringField(accountsAccount, "balanceDate") ||
    stringField(investmentAccount, "balanceDate") ||
    "";
  const unitPriceDate =
    holdings.find((holding) => holding.unitPriceDate)?.unitPriceDate ||
    stringField(detailsAccount, "unitPriceDate") ||
    "";

  return {
    id: snapshotId(input.capturedAt),
    capturedAt: input.capturedAt,
    accountBalance: balance || "0",
    balanceDate: dateOnly(balanceDate),
    unitPriceDate: dateOnly(unitPriceDate),
    investmentEarnings: moneyField(dashboard, "investmentEarnings") || "0",
    source: "art-member-online",
    holdings,
  };
}

export function historicalBalancesFromDashboard(dashboard: unknown): BalancePoint[] {
  const account = firstAccount(asRecord(dashboard));
  const rows = Array.isArray(account.historicalBalances) ? account.historicalBalances : [];
  const points: BalancePoint[] = [];
  for (const item of rows) {
    const record = asRecord(item);
    const date = dateOnly(stringField(record, "balanceDate"));
    const amount = moneyField(record, "balanceAmount");
    if (!date || !amount) {
      continue;
    }
    points.push({ date, amount });
  }
  return points.sort((left, right) => left.date.localeCompare(right.date));
}

export function memberNumberFromPayloads(dashboard: unknown, accounts: unknown): string {
  return (
    stringField(asRecord(dashboard), "membershipNumber") ||
    stringField(asRecord(accounts), "membershipNumber") ||
    ""
  );
}

export function transactionsFromSummary(payload: unknown): SourceTransaction[] {
  const decoded = decodeKeyValueList(payload);
  const accounts = Array.isArray(decoded.accounts) ? decoded.accounts : [];
  const rows: SourceTransaction[] = [];
  for (const account of accounts) {
    const details = asRecord(asRecord(account).accountDetails);
    const items = Array.isArray(details.accountSummaryItems) ? details.accountSummaryItems : [];
    for (const item of items) {
      const record = asRecord(item);
      const description = stringField(record, "transactionType") || stringField(record, "subAccount");
      const amount = moneyField(record, "amount");
      if (!description || !amount) {
        continue;
      }
      rows.push({
        date: dateOnly(stringField(decoded, "toDate") || stringField(decoded, "balanceDate")),
        amount,
        typeCode: "",
        description,
      });
    }
  }
  return rows;
}

function holdingsFromInvestment(
  investmentAccount: Record<string, unknown>,
  detailsAccount: Record<string, unknown>,
): Holding[] {
  const unitHoldings = Array.isArray(investmentAccount.accountUnitHoldings)
    ? investmentAccount.accountUnitHoldings
    : [];
  if (unitHoldings.length > 0) {
    return unitHoldings.map((item) => {
      const holding = asRecord(item);
      const unitPrice = asRecord(holding.unitPrice);
      return {
        optionCode: stringField(holding, "investmentOptionCode"),
        optionName: stringField(holding, "investmentOptionDescription") || stringField(holding, "investmentOptionCode"),
        units: decimalField(holding, "numberOfUnits"),
        unitPrice: moneyField(unitPrice, "sellPrice") || moneyField(unitPrice, "stockPrice") || "0",
        value: moneyField(holding, "marketValueAmount") || "0",
        allocation: decimalField(holding, "allocationPercentage") || decimalField(holding, "percent") || "0",
        unitPriceDate: dateOnly(stringField(unitPrice, "unitPriceDate")),
      };
    });
  }

  const summaries = Array.isArray(detailsAccount.investmentSummaries)
    ? detailsAccount.investmentSummaries
    : [];
  return summaries.map((item) => {
    const holding = asRecord(item);
    return {
      optionCode: stringField(holding, "code"),
      optionName: stringField(holding, "name") || stringField(holding, "code"),
      units: decimalField(holding, "units"),
      unitPrice: moneyField(holding, "sellPrice") || "0",
      value: moneyField(holding, "balance") || "0",
      allocation: decimalField(holding, "percent") || "0",
      unitPriceDate: dateOnly(stringField(holding, "unitPriceDate")),
    };
  });
}

function firstAccount(payload: Record<string, unknown>): Record<string, unknown> {
  if (Array.isArray(payload.accounts) && payload.accounts[0]) {
    return asRecord(payload.accounts[0]);
  }
  if (Array.isArray(payload.memberNumbers)) {
    const member = asRecord(payload.memberNumbers[0]);
    if (Array.isArray(member.accounts) && member.accounts[0]) {
      return asRecord(member.accounts[0]);
    }
  }
  return payload;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return "";
}

function moneyField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (value === undefined || value === null || value === "") {
    return "";
  }
  if (value && typeof value === "object") {
    const nested = asRecord(value);
    return moneyField(nested, "amount") || moneyField(nested, "value") || moneyField(nested, "balanceAmount");
  }
  try {
    return moneyFromUnknown(value);
  } catch {
    return "";
  }
}

function decimalField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (value === undefined || value === null || value === "") {
    return "0";
  }
  if (typeof value === "string" || typeof value === "number") {
    try {
      return normalizeMoney(String(value).replace("%", ""));
    } catch {
      return "0";
    }
  }
  return "0";
}

function dateOnly(value: string): string {
  return value.slice(0, 10);
}

function tryParseNested(value: string): unknown {
  const trimmed = value.trim();
  if (!(trimmed.startsWith("{") || trimmed.startsWith("["))) {
    return value;
  }
  try {
    return parseJsonPayload(trimmed);
  } catch {
    return value;
  }
}

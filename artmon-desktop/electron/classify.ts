import { ledgerId } from "./identity.js";
import { compareMoney, multiplyMoney, subtractMoney } from "./money.js";
import type { Holding, LedgerKind, LedgerRow, Snapshot, SourceTransaction } from "./types.js";

const TYPE_CODE_KIND: Record<string, { kind: LedgerKind; subtype: string }> = {
  EMPCONTRIB: { kind: "contribution", subtype: "employer_sg" },
  LISCONTRIBUTION: { kind: "contribution", subtype: "low_income" },
  MEMCONTRIB: { kind: "contribution", subtype: "member" },
  GOVCOCONTIB: { kind: "contribution", subtype: "co_contribution" },
  SSCONTRIB: { kind: "contribution", subtype: "salary_sacrifice" },
  SUPATO: { kind: "contribution", subtype: "ato_sg" },
  STRANSFER: { kind: "contribution", subtype: "rollover_in" },
  SINSPROC: { kind: "other", subtype: "insurance_proceeds" },
  SFEE: { kind: "fee", subtype: "admin_fee" },
  SINSPREM: { kind: "insurance", subtype: "insurance_premium" },
  STAX: { kind: "tax", subtype: "contributions_tax" },
  SWITHDRAW: { kind: "withdrawal", subtype: "withdrawal" },
  SADDITIONAL: { kind: "other", subtype: "additional" },
};

export function classifyTransaction(txn: SourceTransaction, postedAt: string): LedgerRow {
  const mapped = mapTransaction(txn);
  return {
    id: ledgerId({
      sourceId: txn.id,
      date: txn.date,
      amount: txn.amount,
      typeCode: txn.typeCode || mapped.subtype,
      description: txn.description,
    }),
    effectiveDate: txn.date,
    postedAt,
    kind: mapped.kind,
    subtype: mapped.subtype,
    amount: txn.amount,
    currency: "AUD",
    optionName: "",
    description: txn.description,
    rawRef: txn.typeCode,
  };
}

export function classifySnapshotDelta(
  previous: Snapshot | null,
  current: Snapshot,
): LedgerRow[] {
  if (!previous) {
    return current.holdings.map((holding) =>
      unitPriceRow(current, holding, holding.unitPrice, "unit_price_open"),
    );
  }

  const rows: LedgerRow[] = [];
  for (const holding of current.holdings) {
    const prior = previous.holdings.find(
      (item) => item.optionCode === holding.optionCode || item.optionName === holding.optionName,
    );
    if (!prior) {
      rows.push(unitPriceRow(current, holding, holding.unitPrice, "unit_price_open"));
      continue;
    }
    if (compareMoney(prior.unitPrice, holding.unitPrice) !== 0) {
      rows.push(
        unitPriceRow(
          current,
          holding,
          multiplyMoney(prior.units, subtractMoney(holding.unitPrice, prior.unitPrice)),
          "unit_price_move",
        ),
      );
    }
  }
  return rows;
}

export function ledgerTable(
  kind: LedgerKind,
): "performance" | "fees" | "contributions" | "withdrawals" | "unclassified" {
  switch (kind) {
    case "performance":
      return "performance";
    case "fee":
    case "insurance":
      return "fees";
    case "contribution":
    case "tax":
      return "contributions";
    case "withdrawal":
      return "withdrawals";
    case "other":
      return "unclassified";
    default: {
      const exhaustive: never = kind;
      throw new Error(`Unhandled ledger kind: ${exhaustive}`);
    }
  }
}

export function isWithdrawalMovement(row: {
  kind?: string;
  subtype: string;
  description: string;
  rawRef: string;
}): boolean {
  if (row.kind === "withdrawal" || row.subtype === "withdrawal") {
    return true;
  }
  if (row.rawRef.trim().toUpperCase() === "SWITHDRAW") {
    return true;
  }
  const text = row.description.toLowerCase();
  return text.includes("withdrawal") || text.includes("compassionate");
}

export function withdrawalLedgerRow(row: LedgerRow): LedgerRow {
  return {
    ...row,
    kind: "withdrawal",
    subtype: row.subtype && row.subtype !== "unclassified" ? row.subtype : "withdrawal",
  };
}

function mapTransaction(txn: SourceTransaction): { kind: LedgerKind; subtype: string } {
  const code = txn.typeCode.trim().toUpperCase();
  if (code && TYPE_CODE_KIND[code]) {
    return refineByDescription(TYPE_CODE_KIND[code], txn.description);
  }
  return classifyByDescription(txn.description);
}

function refineByDescription(
  mapped: { kind: LedgerKind; subtype: string },
  description: string,
): { kind: LedgerKind; subtype: string } {
  const text = description.toLowerCase();
  if (mapped.kind === "fee" && text.includes("percentage")) {
    return { kind: "fee", subtype: "admin_fee_percentage" };
  }
  if (mapped.kind === "fee" && text.includes("flat")) {
    return { kind: "fee", subtype: "admin_fee_flat" };
  }
  if (mapped.kind === "tax" && text.includes("contribution")) {
    return { kind: "tax", subtype: "contributions_tax" };
  }
  if (text.includes("contribution tax adjustment") || text.includes("contributions tax")) {
    return { kind: "tax", subtype: "contributions_tax" };
  }
  if (text.includes("compassionate") || text.includes("withdrawal")) {
    return { kind: "withdrawal", subtype: "withdrawal" };
  }
  return mapped;
}

function classifyByDescription(description: string): { kind: LedgerKind; subtype: string } {
  const text = description.toLowerCase();
  if (text.includes("salary sacrifice")) {
    return { kind: "contribution", subtype: "salary_sacrifice" };
  }
  if (text.includes("employer") && text.includes("contribution")) {
    return { kind: "contribution", subtype: "employer_sg" };
  }
  if (text.includes("co-contribution") || text.includes("co contribution")) {
    return { kind: "contribution", subtype: "co_contribution" };
  }
  if (text.includes("contribution tax") || text.includes("contributions tax")) {
    return { kind: "tax", subtype: "contributions_tax" };
  }
  if (text.includes("insurance premium") || text.includes("insurance")) {
    return { kind: "insurance", subtype: "insurance_premium" };
  }
  if (text.includes("administration fee") || text.includes("admin fee")) {
    return { kind: "fee", subtype: "admin_fee" };
  }
  if (text.includes("advice fee")) {
    return { kind: "fee", subtype: "advice_fee" };
  }
  if (text.includes("withdrawal") || text.includes("compassionate")) {
    return { kind: "withdrawal", subtype: "withdrawal" };
  }
  return { kind: "other", subtype: "unclassified" };
}

function unitPriceRow(
  snapshot: Snapshot,
  holding: Holding,
  amount: string,
  subtype: string,
): LedgerRow {
  return {
    id: ledgerId({
      date: holding.unitPriceDate || snapshot.balanceDate,
      amount,
      typeCode: subtype,
      description: `${holding.optionName}:${holding.unitPrice}`,
    }),
    effectiveDate: holding.unitPriceDate || snapshot.balanceDate,
    postedAt: snapshot.capturedAt,
    kind: "performance",
    subtype,
    amount,
    currency: "AUD",
    optionName: holding.optionName,
    description: `${holding.optionName} unit price ${holding.unitPrice}`,
    rawRef: snapshot.id,
  };
}

import { createHash } from "node:crypto";
import { normalizeMoney } from "./money.js";

export function ledgerId(input: {
  sourceId?: string;
  date: string;
  amount: string;
  typeCode: string;
  description: string;
}): string {
  if (input.sourceId && input.sourceId.trim().length > 0) {
    return `art:${input.sourceId.trim()}`;
  }
  const material = [
    input.date.trim(),
    normalizeMoney(input.amount),
    input.typeCode.trim().toUpperCase(),
    input.description.trim().toLowerCase(),
  ].join("|");
  return `hash:${createHash("sha256").update(material).digest("hex")}`;
}

export function snapshotId(capturedAt: string): string {
  return `snap:${capturedAt}`;
}

export function runId(startedAt: string): string {
  return `run:${startedAt}`;
}

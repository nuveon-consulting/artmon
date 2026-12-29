import assert from "node:assert/strict";
import test from "node:test";
import { formatAudMentions, formatCurrency, formatUnitPrice } from "../src/lib/currency.js";

function environmentCurrency(amount: string, minimumFractionDigits: number, maximumFractionDigits: number): string {
  const locales =
    typeof navigator !== "undefined" && navigator.languages?.length
      ? navigator.languages
      : typeof navigator !== "undefined" && navigator.language
        ? navigator.language
        : undefined;
  return new Intl.NumberFormat(locales, {
    style: "currency",
    currency: "AUD",
    minimumFractionDigits,
    maximumFractionDigits,
  }).format(amount as unknown as Parameters<Intl.NumberFormat["format"]>[0]);
}

test("formats AUD amounts with the environment locale", () => {
  assert.equal(formatCurrency("1200.5"), environmentCurrency("1200.5", 2, 2));
  assert.equal(formatCurrency("-10.5"), environmentCurrency("-10.5", 2, 2));
  assert.equal(formatCurrency("0"), environmentCurrency("0", 2, 2));
});

test("keeps decimal-string precision when formatting currency", () => {
  assert.equal(
    formatCurrency("9007199254740993.12"),
    environmentCurrency("9007199254740993.12", 2, 2),
  );
});

test("formats unit prices as currency without dropping stored fraction digits", () => {
  assert.equal(formatUnitPrice("1.2345"), environmentCurrency("1.2345", 4, 4));
  assert.equal(formatUnitPrice("100"), environmentCurrency("100", 4, 4));
  assert.equal(formatUnitPrice("2.123456"), environmentCurrency("2.123456", 6, 6));
});

test("keeps extra stored fraction digits on currency amounts", () => {
  assert.equal(formatCurrency("1.2345"), environmentCurrency("1.2345", 2, 4));
});

test("replaces raw AUD mentions with environment currency formatting", () => {
  assert.equal(
    formatAudMentions("Balanced: 110 AUD\nUnit price: 100.5 AUD"),
    `Balanced: ${formatCurrency("110")}\nUnit price: ${formatCurrency("100.5")}`,
  );
  assert.equal(
    formatAudMentions("Balanced: 1.2345 AUD", formatUnitPrice),
    `Balanced: ${formatUnitPrice("1.2345")}`,
  );
});

test("leaves invalid amounts unchanged", () => {
  assert.equal(formatCurrency("n/a"), "n/a");
});

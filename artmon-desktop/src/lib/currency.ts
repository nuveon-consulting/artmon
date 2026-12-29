const MONEY_PATTERN = /^-?\d+(?:\.\d+)?$/;
const AUD_AMOUNT = /(-?\d+(?:\.\d+)?) AUD\b/g;
const CURRENCY = "AUD";

export function formatCurrency(amount: string): string {
  return formatAud(amount, 2, Math.max(2, fractionLength(amount)));
}

export function formatUnitPrice(amount: string): string {
  const fractionDigits = Math.max(4, fractionLength(amount));
  return formatAud(amount, fractionDigits, fractionDigits);
}

export function formatAudMentions(
  text: string,
  format: (amount: string) => string = formatCurrency,
): string {
  return text.replace(AUD_AMOUNT, (_match, amount: string) => format(amount));
}

function formatAud(amount: string, minimumFractionDigits: number, maximumFractionDigits: number): string {
  const literal = numericLiteral(amount);
  if (!literal) {
    return amount;
  }
  const formatter = new Intl.NumberFormat(environmentLocales(), {
    style: "currency",
    currency: CURRENCY,
    minimumFractionDigits,
    maximumFractionDigits,
  });
  return formatter.format(literal);
}

function environmentLocales(): Intl.LocalesArgument {
  if (typeof navigator !== "undefined") {
    if (navigator.languages && navigator.languages.length > 0) {
      return navigator.languages;
    }
    if (navigator.language) {
      return navigator.language;
    }
  }
  return undefined;
}

function numericLiteral(amount: string): Parameters<Intl.NumberFormat["format"]>[0] | null {
  const trimmed = amount.trim();
  if (!MONEY_PATTERN.test(trimmed)) {
    return null;
  }
  return trimmed as unknown as Parameters<Intl.NumberFormat["format"]>[0];
}

function fractionLength(amount: string): number {
  const trimmed = amount.trim();
  const fraction = trimmed.startsWith("-") ? trimmed.slice(1).split(".")[1] : trimmed.split(".")[1];
  return fraction?.length ?? 0;
}

const MONEY_PATTERN = /^-?\d+(?:\.\d+)?$/;

export function normalizeMoney(raw: string): string {
  const trimmed = raw.trim().replace(/[$,\s]/g, "");
  const negative = trimmed.startsWith("(") && trimmed.endsWith(")");
  const unsigned = negative ? trimmed.slice(1, -1) : trimmed.replace(/^\+/, "");
  const signed = unsigned.startsWith("-") || negative ? `-${unsigned.replace(/^-/, "")}` : unsigned;
  if (!MONEY_PATTERN.test(signed)) {
    throw new Error("Invalid AUD amount");
  }
  const negativeValue = signed.startsWith("-");
  const digits = negativeValue ? signed.slice(1) : signed;
  const [wholeRaw, fractionRaw = ""] = digits.split(".");
  const whole = wholeRaw.replace(/^0+(?=\d)/, "") || "0";
  const fraction = fractionRaw.replace(/0+$/, "");
  const normalized = fraction.length > 0 ? `${whole}.${fraction}` : whole;
  if (normalized === "0") {
    return "0";
  }
  return negativeValue ? `-${normalized}` : normalized;
}

export function moneyFromUnknown(value: unknown): string {
  if (typeof value === "string") {
    return normalizeMoney(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("Invalid AUD amount");
    }
    return normalizeMoney(String(value));
  }
  throw new Error("Invalid AUD amount");
}

export function addMoney(left: string, right: string): string {
  const a = splitMoney(normalizeMoney(left));
  const b = splitMoney(normalizeMoney(right));
  const scale = Math.max(a.fraction.length, b.fraction.length);
  const sum = toScaled(a, scale) + toScaled(b, scale);
  return fromScaled(sum, scale);
}

export function subtractMoney(left: string, right: string): string {
  return addMoney(left, negateMoney(right));
}

export function negateMoney(value: string): string {
  const normalized = normalizeMoney(value);
  if (normalized === "0") {
    return "0";
  }
  return normalized.startsWith("-") ? normalized.slice(1) : `-${normalized}`;
}

export function multiplyMoney(left: string, right: string): string {
  const a = splitMoney(normalizeMoney(left));
  const b = splitMoney(normalizeMoney(right));
  const product = toScaled(a, a.fraction.length) * toScaled(b, b.fraction.length);
  return fromScaled(product, a.fraction.length + b.fraction.length);
}

export function divideMoney(left: string, right: string, scale = 6): string {
  if (!Number.isInteger(scale) || scale < 0) {
    throw new Error("Invalid AUD amount");
  }
  const numerator = splitMoney(normalizeMoney(left));
  const denominator = splitMoney(normalizeMoney(right));
  const divisor = toScaled(denominator, denominator.fraction.length);
  if (divisor === 0n) {
    throw new Error("Invalid AUD amount");
  }
  const negative = numerator.negative !== denominator.negative;
  const dividend =
    toScaled({ ...numerator, negative: false }, numerator.fraction.length) *
    10n ** BigInt(denominator.fraction.length + scale);
  const unsignedDivisor = (divisor < 0n ? -divisor : divisor) * 10n ** BigInt(numerator.fraction.length);
  let quotient = dividend / unsignedDivisor;
  const remainder = dividend % unsignedDivisor;
  if (remainder * 2n >= unsignedDivisor) {
    quotient += 1n;
  }
  return fromScaled(negative ? -quotient : quotient, scale);
}

export function compareMoney(left: string, right: string): number {
  const diff = subtractMoney(left, right);
  if (diff === "0") {
    return 0;
  }
  return diff.startsWith("-") ? -1 : 1;
}

export function moneyEquals(left: string, right: string): boolean {
  return compareMoney(left, right) === 0;
}

interface SplitMoney {
  negative: boolean;
  whole: string;
  fraction: string;
}

function splitMoney(value: string): SplitMoney {
  const negative = value.startsWith("-");
  const digits = negative ? value.slice(1) : value;
  const [whole, fraction = ""] = digits.split(".");
  return { negative, whole, fraction };
}

function toScaled(value: SplitMoney, scale: number): bigint {
  const fraction = value.fraction.padEnd(scale, "0");
  const digits = `${value.whole}${fraction}`.replace(/^0+(?=\d)/, "") || "0";
  const scaled = BigInt(digits);
  return value.negative ? -scaled : scaled;
}

function fromScaled(value: bigint, scale: number): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(scale + 1, "0");
  const whole = scale === 0 ? digits : digits.slice(0, -scale) || "0";
  const fraction = scale === 0 ? "" : digits.slice(-scale).replace(/0+$/, "");
  const normalized = fraction.length > 0 ? `${whole}.${fraction}` : whole;
  if (normalized === "0") {
    return "0";
  }
  return negative ? `-${normalized}` : normalized;
}

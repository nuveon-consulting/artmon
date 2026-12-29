import { refreshCpi, type CpiFetch } from "./cpi.js";
import type { ArtmonDb } from "./db.js";
import { logInfo, logWarn } from "./log.js";
import { refreshCashIndex, type RateFetch } from "./rba-rates.js";
import type { PublicHistoryStatus } from "./types.js";

export async function refreshPublicMarketHistory(
  db: ArtmonDb,
  capturedAt: string,
  fetchers: { cpi?: CpiFetch; rates?: RateFetch } = {},
): Promise<string> {
  const errors: string[] = [];
  logInfo("public history download started");
  try {
    await refreshCpi(db, capturedAt, fetchers.cpi);
  } catch (error) {
    const message = error instanceof Error ? error.message : "CPI download failed";
    errors.push(message);
    logWarn("cpi download failed", { error: message });
  }
  try {
    await refreshCashIndex(db, capturedAt, fetchers.rates);
  } catch (error) {
    const message = error instanceof Error ? error.message : "RBA cash-rate download failed";
    errors.push(message);
    logWarn("cash-rate download failed", { error: message });
  }
  if (errors.length === 0) {
    logInfo("public history download finished");
  }
  return errors.join(" ");
}

export function publicHistoryStatus(db: ArtmonDb, error: string): PublicHistoryStatus {
  return {
    cpiMonthly: db.cpiCoverage("monthly"),
    cpiQuarterly: db.cpiCoverage("quarterly"),
    cashDaily: db.cashRateCoverage("daily"),
    cashMonthly: db.cashRateCoverage("monthly"),
    error,
  };
}

import type { PortalPage } from "./page.js";
import {
  ACCOUNT_CODE,
  ACCOUNTS_PATH,
  CONTRIBUTIONS_PATH,
  DASHBOARD_PATH,
  HISTORY_START,
  INVESTMENT_DETAILS_PATH,
  INVESTMENT_PATH,
  KEEP_ALIVE_PATH,
  MEMBER_ORIGIN,
  TRANSACTION_SUMMARY_PATH,
  TRANSACTION_TYPE_CODES,
  collectionWindow,
  financialYearWindow,
  financialYearsFrom,
  transactionDetailsRequest,
  transactionHtmlStart,
} from "./urls.js";
import { memberNumberFromPayloads, parseJsonPayload, snapshotFromPayloads } from "./parse-json.js";
import { parseTransactionHtml } from "./parse-html.js";
import type { SourceTransaction } from "../types.js";

export interface SnapshotPayloads {
  dashboard: unknown;
  accounts: unknown;
  investment: unknown;
  investmentDetails: unknown;
}

export interface CollectedPayloads extends SnapshotPayloads {
  contributions: unknown[];
  transactionSummary: unknown;
  transactions: SourceTransaction[];
  transactionError: string;
}

export async function keepSessionAlive(page: PortalPage): Promise<boolean> {
  const result = await page.fetch(`${MEMBER_ORIGIN}${KEEP_ALIVE_PATH}`, { method: "GET" });
  return result.ok && isKeepAliveSuccess(result.text);
}

export async function dashboardReady(page: PortalPage): Promise<boolean> {
  const result = await page.fetch(`${MEMBER_ORIGIN}${DASHBOARD_PATH}`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  const trimmed = result.text.trim();
  return result.ok && (trimmed.startsWith("{") || trimmed.startsWith("["));
}

export function isKeepAliveSuccess(text: string): boolean {
  const trimmed = text.trim();
  return trimmed === '"Success"' || trimmed === "Success";
}

async function collectSnapshotPayloads(page: PortalPage): Promise<SnapshotPayloads> {
  const dashboard = await getJson(page, `${MEMBER_ORIGIN}${DASHBOARD_PATH}`, "dashboard");
  const accounts = await getJson(page, `${MEMBER_ORIGIN}${ACCOUNTS_PATH}`, "accounts");
  const investment = await getInvestment(page);
  const investmentDetails = await getJson(
    page,
    `${MEMBER_ORIGIN}${INVESTMENT_DETAILS_PATH}`,
    "investment details",
  );
  return { dashboard, accounts, investment, investmentDetails };
}

async function getInvestment(page: PortalPage): Promise<unknown> {
  try {
    return await getJson(page, `${MEMBER_ORIGIN}${INVESTMENT_PATH}`, "investment");
  } catch {
    await page.goto(`${MEMBER_ORIGIN}/your-account/investments`);
    try {
      return await getJson(page, `${MEMBER_ORIGIN}${INVESTMENT_PATH}`, "investment");
    } catch {
      // Holdings can still be read from investment details if this payload is HTML.
      return {};
    }
  }
}

export interface CollectPortalOptions {
  fromDate?: string;
  onProgress?: (message: string) => void;
}

export async function collectPortalData(
  page: PortalPage,
  options: CollectPortalOptions = {},
): Promise<CollectedPayloads> {
  options.onProgress?.("Reading the account snapshot");
  const snapshot = await collectSnapshotPayloads(page);
  const window = collectionWindow();
  const fromDate = options.fromDate && options.fromDate > HISTORY_START ? options.fromDate : HISTORY_START;
  const htmlFromDate = laterDate(fromDate, transactionHtmlStart());
  options.onProgress?.("Reading contribution summaries");
  const contributions = await collectContributionSummaries(page, fromDate);

  let transactionSummary: unknown = {};
  const transactions: SourceTransaction[] = [];
  let transactionError = "";
  try {
    const parsedSnapshot = snapshotFromPayloads({
      capturedAt: new Date().toISOString(),
      dashboard: snapshot.dashboard,
      accounts: snapshot.accounts,
      investment: snapshot.investment,
      investmentDetails: snapshot.investmentDetails,
    });
    const toDate = parsedSnapshot.unitPriceDate || parsedSnapshot.balanceDate || window.toDate;
    const memberNumber = memberNumberFromPayloads(snapshot.dashboard, snapshot.accounts);
    const token = await readCsrfToken(page);
    transactionSummary = await postJson(
      page,
      `${MEMBER_ORIGIN}${TRANSACTION_SUMMARY_PATH}`,
      token,
      {
        memberNumber,
        accountCode: ACCOUNT_CODE,
        startDate: htmlFromDate,
        endDate: toDate,
        channelCode: "SVM",
        transactionDisplayLevel: 1,
        transactionFilterLevel: 1,
        includeEmployer: false,
      },
      "transaction summary",
    );

    options.onProgress?.("Reading transaction history");
    for (const typeCode of TRANSACTION_TYPE_CODES) {
      try {
        transactions.push(...(await collectTypeHistory(page, typeCode, htmlFromDate, toDate)));
      } catch (error) {
        transactionError = safeStepError(`transaction HTML ${typeCode}`, error);
      }
    }
  } catch (error) {
    transactionError = safeStepError("transactions", error);
  }

  return {
    ...snapshot,
    contributions,
    transactionSummary,
    transactions,
    transactionError,
  };
}

async function collectContributionSummaries(page: PortalPage, fromDate: string): Promise<unknown[]> {
  const summaries: unknown[] = [];
  for (const financialYear of financialYearsFrom(fromDate)) {
    try {
      summaries.push(
        await getJson(
          page,
          `${MEMBER_ORIGIN}${CONTRIBUTIONS_PATH}?financialYear=${financialYear}`,
          "contributions",
        ),
      );
    } catch {
      continue;
    }
  }
  return summaries;
}

async function collectTypeHistory(
  page: PortalPage,
  typeCode: string,
  fromDate: string,
  toDate: string,
): Promise<SourceTransaction[]> {
  const full = await readTypeHistory(page, typeCode, fromDate, toDate);
  if (!full.rejected) {
    return full.rows;
  }
  const rows: SourceTransaction[] = [];
  let accepted = false;
  let consecutiveRejects = 0;
  for (const financialYear of financialYearsFrom(fromDate)) {
    const window = financialYearWindow(financialYear);
    const yearFrom = window.fromDate < fromDate ? fromDate : window.fromDate;
    const yearTo = window.toDate > toDate ? toDate : window.toDate;
    if (yearFrom > yearTo) {
      continue;
    }
    const year = await readTypeHistory(page, typeCode, yearFrom, yearTo);
    if (year.rejected) {
      consecutiveRejects += 1;
      if (consecutiveRejects >= 2) {
        break;
      }
      continue;
    }
    consecutiveRejects = 0;
    accepted = true;
    rows.push(...year.rows);
  }
  if (!accepted) {
    throw new Error(`ART transaction history rejected ${typeCode}`);
  }
  return rows;
}

async function readTypeHistory(
  page: PortalPage,
  typeCode: string,
  fromDate: string,
  toDate: string,
): Promise<{ rejected: boolean; rows: SourceTransaction[] }> {
  const request = transactionDetailsRequest({ fromDate, toDate, typeCode });
  const html = await postText(page, request.url, request.body);
  if (!/<table/i.test(html) && /validation-summary-errors/i.test(html)) {
    return { rejected: true, rows: [] };
  }
  return { rejected: false, rows: parseTransactionHtml(html, typeCode) };
}

async function getJson(page: PortalPage, url: string, step: string): Promise<unknown> {
  const result = await page.fetch(url, {
    method: "GET",
    headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
  });
  if (!result.ok) {
    throw new Error(`ART GET failed for ${pathOnly(url)}`);
  }
  try {
    return parseJsonPayload(result.text);
  } catch {
    throw new Error(`${step} response was ${payloadKind(result.text)}`);
  }
}

function payloadKind(text: string): string {
  return text.trim().startsWith("<") ? "HTML" : "not JSON";
}

async function postJson(
  page: PortalPage,
  url: string,
  token: string,
  body: unknown,
  step: string,
): Promise<unknown> {
  const result = await page.fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "content-type": "application/json;charset=UTF-8",
      "X-Requested-With": "XMLHttpRequest",
      __RequestVerificationToken: token,
    },
    body: JSON.stringify(body),
  });
  if (!result.ok) {
    throw new Error(`ART POST failed for ${pathOnly(url)}`);
  }
  try {
    return parseJsonPayload(result.text);
  } catch {
    throw new Error(`${step} response was not JSON`);
  }
}

async function postText(page: PortalPage, url: string, body: string): Promise<string> {
  const result = await page.fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!result.ok) {
    throw new Error(`ART HTML POST failed for ${pathOnly(url)}`);
  }
  return result.text;
}

async function readCsrfToken(page: PortalPage): Promise<string> {
  await page.goto(`${MEMBER_ORIGIN}/`);
  return page.csrfToken();
}

function laterDate(left: string, right: string): string {
  return left > right ? left : right;
}

function pathOnly(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return "unknown";
  }
}

function safeStepError(step: string, error: unknown): string {
  const message = error instanceof Error && error.message ? error.message : "failed";
  return `${step}: ${message}`;
}

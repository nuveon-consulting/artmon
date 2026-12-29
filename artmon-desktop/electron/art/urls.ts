export const MEMBER_ORIGIN = "https://member.secure.australianretirementtrust.com.au";
export const LEGACY_ORIGIN = "https://secure.australianretirementtrust.com.au";
export const PUBLIC_API_ORIGIN = "https://api.art.com.au/integration/publicweb/v1";

export const PUBLIC_UNIT_PRICE_DATES_PATH = "/investment/unit-price/fund/effective-dates";
export const PUBLIC_UNIT_PRICE_HISTORY_PATH = "/investment/unit-price/history";

// Public website client key used by ART's published unit-price graphs.
export const PUBLIC_API_SUBSCRIPTION_KEY = "cd5f1fdb33994fe7ac89d1367d5edba0";

export const LOGIN_URL = `${MEMBER_ORIGIN}/login`;
export const DASHBOARD_PATH = "/api/proxy/memberdashboard";
export const ACCOUNTS_PATH = "/api/proxy/memberaccounts";
export const INVESTMENT_PATH = "/api/proxy/memberinvestment";
export const INVESTMENT_DETAILS_PATH = "/feature/investments/api/investmentdetails";
export const CONTRIBUTIONS_PATH = "/api/proxy/memberconscontributions";
export const TRANSACTION_SUMMARY_PATH = "/feature/transactions/api/gettransactionsummary";
export const KEEP_ALIVE_PATH = "/api/keepsessionalive";
export const SEND_CODE_PATH = "/Account/SendCode";
export const VERIFY_CODE_PATH = "/Account/VerifyCode";

export const ACCOUNT_CODE = "SOL";

export const TRANSACTION_TYPE_CODES = [
  "EMPCONTRIB",
  "LISCONTRIBUTION",
  "MEMCONTRIB",
  "GOVCOCONTIB",
  "SSCONTRIB",
  "SUPATO",
  "STRANSFER",
  "SINSPROC",
  "SFEE",
  "SINSPREM",
  "STAX",
  "SWITHDRAW",
  "SADDITIONAL",
] as const;

export const TRANSACTION_DETAILS_PATH = "/MemberOnline/MemberPortal/Account/TransactionDetails";
export const STATEMENTS_PATH = "/MemberOnline/MemberPortal/Member/Statements";
export const DOCUMENT_DOWNLOAD_PATH = "/MemberOnline/MemberPortal/Document/Download";
export const STATEMENT_PAGE_SIZE = 100;
export const INCREMENTAL_OVERLAP_DAYS = 45;
export const STATEMENTS_BACKFILLED_KEY = "statements_backfilled";
export const STATEMENT_BALANCES_BACKFILLED_KEY = "statement_balances_backfilled";

export function transactionDetailsRequest(input: {
  fromDate: string;
  toDate: string;
  typeCode: string;
}): { url: string; body: string } {
  const body = new URLSearchParams({
    formAction: "",
    accountCode: ACCOUNT_CODE,
    typeCode: input.typeCode,
    dateRangeType: "Custom",
    fromDate: auFormDate(input.fromDate),
    toDate: auFormDate(input.toDate),
    ShowInvestmentOptionDetail: "false",
  });
  return {
    url: `${LEGACY_ORIGIN}${TRANSACTION_DETAILS_PATH}`,
    body: body.toString(),
  };
}

function auFormDate(isoDate: string): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    return isoDate;
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function currentFinancialYear(today = new Date()): string {
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth() + 1;
  if (month >= 7) {
    return `${year}-${year + 1}`;
  }
  return `${year - 1}-${year}`;
}

export const HISTORY_START = "2000-01-01";

export function collectionWindow(today = new Date()): { fromDate: string; toDate: string } {
  return { fromDate: HISTORY_START, toDate: today.toISOString().slice(0, 10) };
}

export function transactionHtmlStart(today = new Date()): string {
  const current = currentFinancialYear(today);
  const startYear = Number(current.slice(0, 4));
  return `${startYear - 1}-07-01`;
}

export function statementsListUrl(page = 1): string {
  const params = new URLSearchParams({
    ItemsPerPage: String(STATEMENT_PAGE_SIZE),
    Page: String(page),
    OnlineDocumentTypeFilter: "Statement",
    accountCode: ACCOUNT_CODE,
  });
  return `${LEGACY_ORIGIN}${STATEMENTS_PATH}?${params.toString()}`;
}

export function documentDownloadUrl(documentId: string): string {
  const params = new URLSearchParams({
    documentId,
    isCdmsDocument: "True",
  });
  return `${LEGACY_ORIGIN}${DOCUMENT_DOWNLOAD_PATH}?${params.toString()}`;
}

export function shiftIsoDate(isoDate: string, days: number): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return isoDate;
  }
  const shifted = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return shifted.toISOString().slice(0, 10);
}

export function financialYearsFrom(startDate: string, today = new Date()): string[] {
  const startYear = Number(startDate.slice(0, 4));
  const startMonth = Number(startDate.slice(5, 7));
  const firstYear = startMonth >= 7 ? startYear : startYear - 1;
  const currentStart = Number(currentFinancialYear(today).slice(0, 4));
  const years: string[] = [];
  for (let year = currentStart; year >= firstYear; year -= 1) {
    years.push(`${year}-${year + 1}`);
  }
  return years;
}

export function financialYearWindow(financialYear: string): { fromDate: string; toDate: string } {
  const startYear = Number(financialYear.slice(0, 4));
  return { fromDate: `${startYear}-07-01`, toDate: `${startYear + 1}-06-30` };
}

import { logInfo } from "../log.js";
import type { SourceTransaction } from "../types.js";
import type { PortalPage } from "./page.js";
import { parseStatementsHtml } from "./parse-html.js";
import { isAnnualStatementDocument, parseStatementText } from "./parse-statement.js";
import { extractPdfText } from "./pdf-text.js";
import { STATEMENT_PAGE_SIZE, documentDownloadUrl, statementsListUrl } from "./urls.js";

export type PdfTextExtractor = (bytes: Uint8Array) => Promise<string>;

export async function collectStatementTransactions(
  page: PortalPage,
  extractText: PdfTextExtractor = extractPdfText,
): Promise<SourceTransaction[]> {
  const documents = await listStatementDocuments(page);
  const annual = documents.filter((document) => isAnnualStatementDocument(document.description, document.fileType));
  logInfo("statement list read", { documents: documents.length, annual: annual.length });
  const rows: SourceTransaction[] = [];
  let downloaded = 0;
  for (const document of annual) {
    const download = await page.fetchBytes(documentDownloadUrl(document.documentId));
    if (!download.ok || download.bytes.length === 0) {
      throw new Error("ART statement download failed");
    }
    const text = await extractText(download.bytes);
    rows.push(...parseStatementText(text));
    downloaded += 1;
    logInfo("statement parsed", { downloaded, remaining: annual.length - downloaded, rows: rows.length });
    await yieldToEventLoop();
  }
  return rows;
}

async function listStatementDocuments(page: PortalPage) {
  const documents = [];
  for (let pageNumber = 1; pageNumber <= 20; pageNumber += 1) {
    const result = await page.fetch(statementsListUrl(pageNumber), { method: "GET" });
    if (!result.ok) {
      throw new Error("ART GET failed for /MemberOnline/MemberPortal/Member/Statements");
    }
    const batch = parseStatementsHtml(result.text);
    documents.push(...batch);
    if (batch.length < STATEMENT_PAGE_SIZE) {
      break;
    }
  }
  return documents;
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

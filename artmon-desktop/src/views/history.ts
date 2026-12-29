import type { HistoryQuery, HistoryView, LedgerRow, PublicHistoryStatus, SeriesCoverage } from "../../electron/types.js";
import { renderCharts } from "./charts.js";

export function renderHistory(view: HistoryView, range: HistoryQuery): string {
  return `
    <section class="panel">
      <h2>History</h2>
      <form id="range-form" class="row">
        <label>From <input id="from-date" type="date" value="${range.fromDate}" /></label>
        <label>To <input id="to-date" type="date" value="${range.toDate}" /></label>
        <button type="submit">Apply range</button>
      </form>
      ${view.collectionError ? `<p class="error">${escapeHtml(view.collectionError)}</p>` : ""}
      ${renderPublicHistory(view.publicHistory)}
      ${renderSnapshot(view)}
      ${view.charts ? renderCharts(view.charts) : ""}
      ${renderLedger("Performance", view.performance)}
      ${renderLedger("Fees", view.fees)}
      ${renderLedger("Contributions", view.contributions)}
      ${renderRun(view)}
    </section>
  `;
}

export function bindRange(onRange: (range: HistoryQuery) => Promise<void>): void {
  document.getElementById("range-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const fromDate = (document.getElementById("from-date") as HTMLInputElement).value;
    const toDate = (document.getElementById("to-date") as HTMLInputElement).value;
    void onRange({ fromDate, toDate });
  });
}

export function bindPublicHistory(onDownload: () => Promise<void>): void {
  document.getElementById("download-public-history")?.addEventListener("click", () => {
    void onDownload();
  });
}

function renderPublicHistory(status: PublicHistoryStatus): string {
  return `
    <h3>Public history</h3>
    <p>CPI and RBA cash rates download from the Reserve Bank tables. This does not need an ART login.</p>
    <ul>
      <li>${coverageLine("Monthly CPI", status.cpiMonthly)}</li>
      <li>${coverageLine("Quarterly CPI", status.cpiQuarterly)}</li>
      <li>${coverageLine("Daily RBA cash rate", status.cashDaily)}</li>
      <li>${coverageLine("Monthly RBA cash rate", status.cashMonthly)}</li>
    </ul>
    ${status.error ? `<p class="error">${escapeHtml(status.error)}</p>` : ""}
    <button id="download-public-history" type="button">Download CPI and RBA history</button>
  `;
}

function coverageLine(label: string, coverage: SeriesCoverage | null): string {
  if (!coverage) {
    return `${escapeHtml(label)}: not downloaded yet`;
  }
  return `${escapeHtml(label)}: ${coverage.count} observations from ${escapeHtml(coverage.fromDate)} to ${escapeHtml(coverage.toDate)}`;
}

function renderSnapshot(view: HistoryView): string {
  if (!view.snapshot) {
    return `<p>No snapshot has been collected yet.</p>`;
  }
  const holdings = view.snapshot.holdings
    .map(
      (holding) => `
        <tr>
          <td>${escapeHtml(holding.optionName)}</td>
          <td>${escapeHtml(holding.units)}</td>
          <td>${escapeHtml(holding.unitPrice)}</td>
          <td>${escapeHtml(holding.value)}</td>
          <td>${escapeHtml(holding.allocation)}</td>
        </tr>
      `,
    )
    .join("");
  return `
    <h3>Latest snapshot</h3>
    <p>Balance ${escapeHtml(view.snapshot.accountBalance)} AUD as at ${escapeHtml(view.snapshot.balanceDate)}. Unit prices as at ${escapeHtml(view.snapshot.unitPriceDate)}. ART investment earnings ${escapeHtml(view.snapshot.investmentEarnings)} AUD.</p>
    <table>
      <thead><tr><th>Option</th><th>Units</th><th>Unit price</th><th>Value</th><th>Allocation</th></tr></thead>
      <tbody>${holdings}</tbody>
    </table>
  `;
}

function renderLedger(title: string, rows: LedgerRow[]): string {
  const body = rows
    .map(
      (row) => `
        <tr>
          <td>${escapeHtml(row.effectiveDate)}</td>
          <td>${escapeHtml(row.subtype)}</td>
          <td>${escapeHtml(row.description)}</td>
          <td>${escapeHtml(row.amount)}</td>
        </tr>
      `,
    )
    .join("");
  return `
    <h3>${title}</h3>
    <table>
      <thead><tr><th>Date</th><th>Type</th><th>Description</th><th>Amount</th></tr></thead>
      <tbody>${body || `<tr><td colspan="4">No rows in this range.</td></tr>`}</tbody>
    </table>
  `;
}

function renderRun(view: HistoryView): string {
  if (!view.lastRun) {
    return "";
  }
  const unclassified = view.lastRun.unclassified
    .map((row) => `<li>${escapeHtml(row.effectiveDate)} ${escapeHtml(row.description)} ${escapeHtml(row.amount)}</li>`)
    .join("");
  return `
    <h3>Last collection</h3>
    <p>${escapeHtml(view.lastRun.outcome)} at ${escapeHtml(view.lastRun.finishedAt)}</p>
    ${view.lastRun.errorMessage ? `<p class="error">${escapeHtml(view.lastRun.errorMessage)}</p>` : ""}
    ${unclassified ? `<p>Unclassified movements</p><ul>${unclassified}</ul>` : ""}
  `;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

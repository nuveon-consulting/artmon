import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { parseStatementsHtml } from "../electron/art/parse-html.js";
import { isAnnualStatementDocument, parseStatementBalances, parseStatementText } from "../electron/art/parse-statement.js";
import { extractPdfText } from "../electron/art/pdf-text.js";

test("parses statement list rows and download ids", () => {
  const rows = parseStatementsHtml(
    fs.readFileSync(path.join(__dirname, "fixtures", "statements.html"), "utf8"),
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].issuedDate, "2024-09-23");
  assert.equal(rows[0].description, "Annual statement");
  assert.equal(rows[0].documentId, "fixture-statement-1");
  assert.equal(isAnnualStatementDocument(rows[0].description, rows[0].fileType), true);
  assert.equal(isAnnualStatementDocument(rows[1].description, rows[1].fileType), false);
});

test("parses statement contributions, tax, fees, and insurance", () => {
  const rows = parseStatementText(
    fs.readFileSync(path.join(__dirname, "fixtures", "statement.txt"), "utf8"),
  );
  const employer = rows.find((row) => row.typeCode === "EMPCONTRIB" && row.date === "2023-08-15");
  const tax = rows.find((row) => row.typeCode === "STAX" && row.date === "2023-08-15");
  const member = rows.find((row) => row.typeCode === "MEMCONTRIB");
  const flatFee = rows.find((row) => row.description === "Administration fee - Flat fee");
  const percentageFee = rows.find((row) => row.description === "Administration fee - Percentage fee");
  const insurance = rows.find((row) => row.typeCode === "SINSPREM");
  assert.equal(employer?.amount, "500");
  assert.equal(tax?.amount, "-75");
  assert.equal(member?.amount, "200");
  assert.equal(flatFee?.date, "2023-07-31");
  assert.equal(flatFee?.amount, "-1.5");
  assert.equal(percentageFee?.amount, "-8.5");
  assert.equal(insurance?.amount, "-20");
  assert.equal(insurance?.date, "2023-07-31");
});

test("parses statement opening and closing balances", () => {
  const points = parseStatementBalances(
    fs.readFileSync(path.join(__dirname, "fixtures", "statement.txt"), "utf8"),
  );
  assert.deepEqual(points, [
    { date: "2023-07-01", amount: "1000" },
    { date: "2024-06-30", amount: "1800" },
  ]);
});

test("parses older opening and closing balance labels", () => {
  const points = parseStatementBalances(`
    Opening balance 01/07/2014 $2500.00
    Closing balance 30/06/2015 $3100.00
  `);
  assert.deepEqual(points, [
    { date: "2014-07-01", amount: "2500" },
    { date: "2015-06-30", amount: "3100" },
  ]);
});

test("ignores account-sized amounts next to statement fee headings", () => {
  const rows = parseStatementText(`
    Annual statement 1 July 2024 - 30 June 2025
    Administration fee $125000.00
    Insurance premiums $130000.00
  `);
  assert.equal(rows.filter((row) => row.typeCode === "SFEE" || row.typeCode === "SINSPREM").length, 0);
});

test("does not treat investment options or tax adjustments as roll-ins", () => {
  const rows = parseStatementText(`
    Transfers and roll-ins Date Description Amount
    14/04/2015 Roll-in from Example Super $20000.00
    30/06/2015 Lifecycle Investment Strategy Balanced Pool $12.00
    30/06/2015 Contribution tax adjustment $8.00
    30/04/2020 Compassionate grounds $1500.00
  `);
  assert.equal(rows.some((row) => row.typeCode === "STRANSFER" && /Roll-in from Example Super/.test(row.description)), true);
  assert.equal(rows.some((row) => /Balanced Pool/.test(row.description)), false);
  assert.equal(rows.some((row) => row.typeCode === "STRANSFER" && /tax adjustment/i.test(row.description)), false);
  assert.equal(rows.find((row) => row.typeCode === "SWITHDRAW")?.amount, "-1500");
});

test("extracts text from a fixture PDF", async () => {
  const pdf = `%PDF-1.1
1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj
2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj
3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources<< /Font<< /F1 5 0 R >> >> >>endobj
4 0 obj<< /Length 55 >>stream
BT /F1 12 Tf 20 100 Td (Employer contributions) Tj ET
endstream
endobj
5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000266 00000 n 
0000000371 00000 n 
trailer<< /Size 6 /Root 1 0 R >>
startxref
444
%%EOF`;
  const text = await extractPdfText(new TextEncoder().encode(pdf));
  assert.match(text, /Employer contributions/);
});

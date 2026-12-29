# Contributions

artmon keeps contributions as their own ledger so money entering the ART account can be reviewed separately from investment performance and from fees deducted from the account.

This note describes what belongs in that series, how collection classifies it, and how the desktop app stores it. Product behaviour is summarised in [`README.md`](README.md). Portal sources are recorded in [`docs/art-member-portal.md`](docs/art-member-portal.md).

## What belongs here

| Subtype | Typical ART source | Meaning |
| --- | --- | --- |
| `employer_sg` | `EMPCONTRIB` | Employer Superannuation Guarantee contributions |
| `salary_sacrifice` | `SSCONTRIB` | Salary sacrifice contributions |
| `member` | `MEMCONTRIB` | Member contributions |
| `co_contribution` | `GOVCOCONTIB` | Government co-contributions |
| `low_income` | `LISCONTRIBUTION` | Low-income super contributions |
| `ato_sg` | `SUPATO` | Superannuation guarantee amounts paid by the ATO |
| `rollover_in` | `STRANSFER` | Transfers and roll-ins from other funds |
| `contributions_tax` | `STAX` | Contributions tax linked to contribution activity |

Amounts are stored as signed AUD decimal strings. Contribution rows are usually positive. Contributions tax is usually negative, matching the portal posting.

These movements stay out of the contributions ledger:

| Movement | Where it goes |
| --- | --- |
| Unit-price and holdings changes | Performance |
| Administration fees and advice fees | Fees |
| Insurance premiums | Fees |
| Withdrawals, including compassionate-grounds payments | Withdrawals ledger, shown on the fees, contributions, and tax report |
| Insurance proceeds, roll-outs, and other unmatched items | Unclassified, visible in the collection run log |

Do not guess a classification. If a transaction does not match a known type code or description, leave it unclassified.

## Sources

Dated contribution rows come from ART transaction line items and, for older years, from annual and member statement PDFs. Member Online transaction line items cover only the current and previous financial years. The first collection, and any later collection before statement history is stored, also reads statements. Statement rows dated inside the transaction-HTML window are skipped so the same contribution is not stored twice. After local ledger history and statement backfill exist, collection requests only recent transaction rows.

The concessional contributions page exposes a financial-year summary. It is useful as a check against the portal, and it is not a substitute for dated ledger rows. Dashboard `contributions` and `contributionCap` fields are snapshot context, not ledger identity.

## Classification

Classification lives in `artmon-desktop/electron/classify.ts`.

1. Prefer the ART transaction type code.
2. If the type code is missing, classify from the description.
3. Refine some mapped rows from the description, for example contributions tax wording on an `STAX` row.

A row whose kind is `contribution` or `tax` is written to the `contributions` table.

## Storage

SQLite is the system of record. The `contributions` table holds both contribution rows and contributions-tax rows.

Ledger identity must stay stable across retries. Prefer an ART transaction identifier when one exists. Otherwise hash date, amount, type, and description. Writes use `INSERT OR IGNORE` on that `id`, so a repeat collection does not create a second row.

A snapshot is still written on every successful collection, even when no new contribution rows arrived. The collection watermark advances only after snapshot and ledger writes succeed.

Money stays a decimal string. Do not store contribution amounts as JavaScript `number` or SQLite `REAL`.

## Presentation

After collection, the Contributions data page and the fees, contributions, and tax report query SQLite. The selected date range filters `effective_date`. History export writes the contributions ledger, including contributions tax, as its own sheet or CSV file. Performance charts stay independent of contributions.

## Privacy

Contribution history is a personal financial record. Keep it in the local SQLite database. Do not commit the database, portal payloads, member numbers, or live amounts. Tests use invented figures, such as a `$500.00` employer contribution and `-$75.00` contributions tax.

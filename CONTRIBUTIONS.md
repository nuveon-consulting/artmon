# Contributions

artmon keeps contributions as their own ledger so money entering the ART account can be reviewed separately from investment performance and from fees deducted from the account.

This note describes what belongs in that series, how collection classifies it, and how the desktop app stores and presents it. Product behaviour is summarised in [`README.md`](README.md). Portal sources are recorded in [`docs/art-member-portal.md`](docs/art-member-portal.md).

## What the series is for

A Super Savings balance moves for three different reasons:

| Movement | Series | Why it is separate |
| --- | --- | --- |
| Units and unit prices change | Performance | Investment return, already net of investment fees and costs inside the unit price |
| Administration fees, insurance premiums, and similar costs leave the account | Fees | Cost of holding the account |
| Employer, member, government, and rollover amounts enter the account | Contributions | Money in, distinct from investment return |

Contributions tax is recorded with the contributions series because ART posts it against contribution activity. The history chart still draws tax as its own bars.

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
| Insurance proceeds, withdrawals, roll-outs, and other unmatched items | Unclassified, visible in the collection run log |

Do not guess a classification. If a transaction does not match a known type code or description, leave it unclassified.

## Sources

Dated contribution rows come from ART transaction line items. Member Online serves those line items as HTML on `secure.australianretirementtrust.com.au`, one type code at a time. Collection requests history from 1 January 2000 through the latest unit-price date. Member Online may still return only the current and previous financial years.

The concessional contributions page also exposes `GET /api/proxy/memberconscontributions?financialYear=YYYY-YYYY`. That payload is a financial-year summary (`totalAmount`, `contributionCap`, and description totals such as employer and salary sacrifice). It is useful as a check against the portal, and it is not a substitute for dated ledger rows.

Dashboard `contributions` and `contributionCap` fields describe the current concessional position. They are snapshot context, not ledger identity.

## Classification

Classification lives in `artmon-desktop/electron/classify.ts`.

1. Prefer the ART transaction type code.
2. If the type code is missing, classify from the description.
3. Refine some mapped rows from the description, for example contributions tax wording on an `STAX` row.

Known type codes:

| Code | Kind | Subtype | Table |
| --- | --- | --- | --- |
| `EMPCONTRIB` | `contribution` | `employer_sg` | `contributions` |
| `SSCONTRIB` | `contribution` | `salary_sacrifice` | `contributions` |
| `MEMCONTRIB` | `contribution` | `member` | `contributions` |
| `GOVCOCONTIB` | `contribution` | `co_contribution` | `contributions` |
| `LISCONTRIBUTION` | `contribution` | `low_income` | `contributions` |
| `SUPATO` | `contribution` | `ato_sg` | `contributions` |
| `STRANSFER` | `contribution` | `rollover_in` | `contributions` |
| `STAX` | `tax` | `contributions_tax` | `contributions` |

Description fallbacks include salary sacrifice, employer contribution, co-contribution, and contributions tax. A row whose kind is `contribution` or `tax` is written to the `contributions` table.

## Storage

SQLite is the system of record. The `contributions` table holds both contribution rows and contributions-tax rows:

- `id`
- `effective_date`
- `posted_at` (UTC)
- `kind` (`contribution` or `tax`)
- `subtype`
- `amount` (decimal string)
- `currency` (`AUD`)
- `option_name`
- `description`
- `raw_ref`

Ledger identity must stay stable across retries. Prefer an ART transaction identifier when one exists. Otherwise hash date, amount, type, and description. Writes use `INSERT OR IGNORE` on that `id`, so a repeat collection does not create a second row.

A snapshot is still written on every successful collection, even when no new contribution rows arrived. The collection watermark advances only after snapshot and ledger writes succeed.

Money stays a decimal string. Do not store contribution amounts as JavaScript `number` or SQLite `REAL`.

## Presentation

After collection, the Contributions data page and the fees, contributions, and tax report query SQLite. The selected date range filters `effective_date`.

- The Contributions table lists contribution and tax rows together, with date, subtype, description, and amount.
- The fees, contributions, and tax chart draws contribution totals and tax totals as separate bars. Each series uses its own scale. Those cash movements are not part of the unit-price charts.
- The earnings from contributions report is a stacked line chart. Each contribution and contributions-tax row is converted to units at the unit price on that date. The lower line is the cumulative net contribution. The upper line adds the later investment earnings on those units. The selected date range clips the displayed points, and earlier contributions still count toward the running units. Fees stay out of this chart.
- Performance charts stay independent of contributions. Unit-price series do not add contribution amounts back into investment return.

## Privacy

Contribution history is a personal financial record. Keep it in the local SQLite database. Do not commit the database, portal payloads, member numbers, or live amounts. Tests use invented figures, such as a `$500.00` employer contribution and `-$75.00` contributions tax.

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

Dated contribution rows come from ART transaction line items and, for older years, from annual and member statement PDFs. Member Online serves transaction line items as HTML on `secure.australianretirementtrust.com.au`, one type code at a time. Those line items cover only the current and previous financial years. The first collection, and any later collection before statement history is stored, requests that HTML for the current and last financial years and also reads statements from `/MemberOnline/MemberPortal/Member/Statements`. Statement opening and closing balances are stored in `balance_history`. If those balances have not yet been stored, the next collection reads the statements again. Statement rows dated inside the transaction-HTML window are skipped so the same contribution is not stored twice. Statement fee and insurance rows whose amounts are account-sized are discarded, and any such rows already stored are cancelled with compensating ledger records. After local ledger history and statement backfill exist, collection requests only recent transaction rows.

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
- History export writes the contributions ledger, including contributions tax, as its own sheet or CSV file. Contribution amounts stay decimal strings.
- The fees, contributions, and tax chart draws contribution totals and tax totals as separate bars. Each series uses its own scale. Those cash movements are not part of the unit-price charts.
- The earnings from contributions report is a stacked chart. All stored contribution, contributions-tax, and investment-earnings amounts are aggregated, then walked backwards from the current account value by subtracting later contributions and earnings. The stack is earnings at the top, then contributions, then a muted area for prior value from before the stored history. If contribution history starts from zero, the prior-value segment is omitted. Daily investment earnings are the change in reconstructed account value after removing contributions, contributions tax, and fees. Daily account value is reconstructed backwards from the latest snapshot, holdings, unit prices, and stored cash flows. The latest point is pinned to the snapshot balance. The selected date range clips the displayed points, and earlier contributions and earnings still count toward the aggregates. Fees reduce the reconstructed account value. Each line is drawn only across dates that have that series: the earnings line stops where reconstructed earnings are missing, and the contributions line starts at the first stored contribution and stops where contribution history ends. A missing series is omitted. Missing reconstructed earnings or prior value does not hide contributions or other available series. The contributions area is filled under the contributions line wherever that line has data, including dates before reconstructed earnings begin. Before reconstructed earnings begin, account value follows stored contributions, tax, and fees and compounds between stored historic balances, including statement opening and closing balances and Member Online year-end balances, so the estimated path meets each known balance and then the first reconstructed balance. Those earlier account-value and earnings points are estimates.
- The CPI-adjusted unit prices report draws each held option’s unit price and the same price in the purchasing power of the first date in the selected range. Each date uses the CPI in force on that date. Monthly CPI is used when it is available, and earlier dates use quarterly CPI. When prices rise, the adjusted line falls below the actual unit price.
- The RBA-adjusted unit prices report draws each held option’s unit price and the same price restated against the cash rate total return index of the first date in the selected range. When the cash-rate index rises, the adjusted line falls below the actual unit price.
- The CPI-adjusted portfolio value report draws the reconstructed account balance and the same balance in the purchasing power of the first date in the selected range. Each date uses the CPI in force on that date. Monthly CPI is used when it is available, and earlier dates use quarterly CPI. When prices rise, the adjusted line falls below the actual balance.
- The CPI-adjusted earnings report draws cumulative investment earnings and the same earnings in the purchasing power of the first date in the selected range. Each date uses the CPI in force on that date. Monthly CPI is used when it is available, and earlier dates use quarterly CPI. When prices rise, the adjusted line falls below the unadjusted earnings. A trend line shows the fitted earnings path. The legend shows the effective annual investment return after inflation.
- The RBA-adjusted earnings report draws cumulative investment earnings and the same earnings restated against the cash rate total return index of the first date in the selected range. When the cash-rate index rises, the adjusted line falls below the unadjusted earnings. A trend line shows the fitted earnings path. The legend shows the effective annual investment return after the cash rate.
- Performance charts stay independent of contributions. Unit-price series do not add contribution amounts back into investment return.

## Privacy

Contribution history is a personal financial record. Keep it in the local SQLite database. Do not commit the database, portal payloads, member numbers, or live amounts. Tests use invented figures, such as a `$500.00` employer contribution and `-$75.00` contributions tax.

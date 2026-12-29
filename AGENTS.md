# AGENTS.md

Instructions for coding agents working in this repository.

## Project

artmon monitors the owner’s Australian Retirement Trust (ART) super account. ART has no public API. History is stored so **investment performance**, **fees**, and **contributions** can be reviewed separately.

There is one program:

| Program | Responsibility |
| --- | --- |
| `artmon-desktop` | Electron desktop application written in TypeScript. It guides the owner through ART Member Online authentication, reads the member-portal backends, classifies movements, and writes history into an integrated local SQLite database. |

Read `README.md` before changing behaviour. The README is the product description; this file is the implementation contract. Discovered Member Online APIs and authentication are recorded in [`docs/art-member-portal.md`](docs/art-member-portal.md). The contributions ledger is recorded in [`CONTRIBUTING.md`](CONTRIBUTING.md).

This repository may still be documentation-only. When scaffolding, follow the layout in `README.md`. Local tool setup is `./scripts/setup-dev.sh`, which prefers Homebrew for Node.js, npm, TypeScript, and GitVersion. The **Debug artmon** profile builds the app and launches Electron. Packaged builds stamp the GitVersion into `artmon-desktop/package.json`.

## Non-negotiables

- Monitor only the account owner’s own ART membership.
- Do not add features that access another person’s account, bypass ART authentication or MFA, or scrape unrelated ART systems.
- artmon-desktop opens the official ART login page. The owner completes member number or email, password, and the SMS or email one-time code on ART’s own pages. Do not read a mailbox to obtain that code, and do not treat any stored secret as permission to skip MFA.
- Do not store ART passwords or one-time codes. Do not type them into an automated login form.
- Do not commit credentials, tokens, cookies, the local SQLite file, or captured portal payloads that contain personal or financial data.
- Do not log secrets, session tokens, MFA codes, balances, TFNs, or raw authenticated response bodies.
- Keep performance, fees, and contributions as separate ledgers and separate SQLite tables. Do not collapse them into a single “balance change” series.
- Store money as decimal strings. Do not use `f32` / `f64` / JavaScript `number` / SQLite `REAL` for AUD amounts.
- Treat ART portal APIs as unstable and unofficial. Isolate them behind `electron/art/`.
- SQLite is the system of record. History lives in the integrated local database.
- Application logic belongs in the Electron main process. The renderer presents views. The owner signs in on ART’s own login page.
- Keep the ART cookie session, SQLite access, ART HTTP, parsing, classification, and queries in the main process.
- Enable `contextIsolation`, disable `nodeIntegration`, and expose only a narrow preload bridge to the renderer.

## Stack

| Concern | Use |
| --- | --- |
| Language | TypeScript |
| Desktop host | Electron |
| System of record | SQLite integrated in the app |
| Desktop I/O | Main-process ART HTTP, SQLite, and the in-memory cookie session |
| Desktop UI | React renderer with shadcn/ui, via a narrow preload bridge |

Do not introduce a remote SQL server, object store, background collection service, Rust, or WebAssembly. SQLite is the local database and the system of record. Node.js is the runtime for the Electron app.

Desktop constraints:

- Keep the ART cookie session in the Electron main process. Do not put cookies, passwords, or one-time codes in the renderer or the SQLite database.
- Enable `contextIsolation`, disable `nodeIntegration`, and expose only a narrow preload bridge to the renderer.
- Keep ART URLs and payload shapes inside `electron/art/`.

## Module map

When code exists, keep these boundaries.

| Module | Responsibility |
| --- | --- |
| `electron/main.ts` | App lifecycle, window creation, IPC handlers, SQLite file location |
| `electron/preload.ts` | Narrow, typed bridge from renderer to main |
| `electron/auth.ts` | Login state machine, cookie session, session validity |
| `electron/chrome.ts` | ART login window and in-memory cookie session |
| `electron/collect.ts` | Collection orchestration after login |
| `electron/art/` | ART HTTP client, request/response types, JSON and HTML parsing |
| `electron/classify.ts` | Map ART transactions and snapshot deltas onto ledger kinds |
| `electron/db.ts` | SQLite schema, upserts, migrations |
| `electron/query.ts` | Range queries and separate view models |
| `electron/export.ts` | SQLite history export to an Excel workbook or CSV archive |
| `electron/zip.ts` | Zip writer used by history export |
| `electron/money.ts` | Decimal-string AUD amounts |
| `electron/preferences.ts` | Stored light/dark theme preference |
| `electron/log.ts` | Application log in the user-data directory |
| `electron/icon.ts` | App icon path and macOS Dock icon |
| `electron/update.ts` | GitHub Release check, download, digest verification, and install. Packaged builds read the release URL stamped from the repository Actions variables `RELEASE_SERVER_URL` and `RELEASE_REPOSITORY`. |
| `src/views/` | Data pages, report charts, and login status |

`electron/main.ts` wires IPC to these modules. It does not contain portal URLs, classification rules, or SQL. After ingest, views query SQLite.

## Domain rules

ART Super Savings accounts are unitised. Account value is units × unit price per investment option. Unit prices are generally struck each business day after investment fees, costs, and investment tax.

Classification:

- **Performance**: unit-price and holdings changes, investment earnings. Net of investment fees and costs that are already inside the unit price.
- **Fees**: administration fees, insurance premiums, advice fees, and other costs deducted from the account.
- **Contributions**: employer SG, salary sacrifice, personal contributions, co-contributions, rollovers in. Record contributions tax as `tax`, linked to the contribution when the portal distinguishes them.
- **Other**: anything that does not fit. Do not guess. Leave it unclassified and visible in the run log.

A snapshot is written on every successful collection, even when no new transactions arrived. Ledgers append only new, identified movements.

Ledger identity must be stable across retries. Prefer ART transaction identifiers. If none exist, hash date, amount, type, and description. Writes are idempotent: the same id must not create a second ledger row. SQLite uses that id as the unique key.

A local collection watermark may record the last successful collection time. Advance it only after snapshot and ledger writes succeed.

## Authentication

Follow [`docs/art-member-portal.md`](docs/art-member-portal.md). Member Online uses a cookie session, not a refresh token. Login is member number or email, password, then a 6-digit SMS or email code. Portal JSON calls use cookies and, for POSTs, `__RequestVerificationToken`.

- Open the official ART login page in an Electron window. The owner completes login, including any Imperva or captcha check and the one-time code, on ART’s pages.
- Do not automate the ART login form, hide browser automation, or bypass Imperva or MFA. If login does not complete, fail closed and return to login.
- SMS and email delivery are both acceptable because the owner is present.
- Do not log the one-time code, password, or cookies.
- Keep the session cookie jar in an in-memory Electron session for the current app run. The next launch asks the owner to sign in again.
- Reuse `GET /api/keepsessionalive` only as a weak session hint. Confirm login with a signed-in Member Online URL and a JSON dashboard read. Keep-alive can return `"Success"` before login.
- On auth failure, missing code, session expiry, or Imperva block, record a failed collection and return to login. Do not write a snapshot that looks successful.
- Do not implement MFA bypass, token theft, credential stuffing, or mailbox OTP extraction.
- Do not hard-code secrets. Do not put real portal responses in tests; use fixtures with invented figures.
- Prefer the documented read APIs for snapshots, holdings, contribution summaries, and transaction summaries. Transaction line items were HTML on `secure.australianretirementtrust.com.au`.

Keep discovered URLs and payload shapes inside `electron/art/`. Do not paste live tokens or member data into commits, issues, or docs.

## Persistence

The desktop database is local, integrated in the app, and the system of record. Suggested tables: `snapshots`, `holdings`, `performance`, `fees`, `contributions`, `runs`.

- Database file lives in the Electron user-data directory, outside the repo.
- Upserts are idempotent.
- Schema migrations live in `electron/db.ts`.
- Resetting the local database deletes local history. ART Member Online is not a substitute archive.
- The light/dark theme defaults to the system setting. An explicit Light or Dark choice is stored in the user-data directory, outside SQLite, and restored on the next launch.
- Application logs live in the user-data directory as `artmon.log`. Log collection metadata, request paths, durations, counts, and error classes. Do not log secrets, balances, TFNs, or raw authenticated response bodies.
- Use UTC timestamps in `captured_at` and `posted_at`. If a correction is required, write a compensating record; do not rewrite history in place.

## Collection

Collection exists to load ART portal data into SQLite. The owner starts it by signing in, and may refresh during the same session while the cookie session is valid.

- On startup, open SQLite and present existing history.
- After successful login, fetch the documented read APIs, parse the payloads, classify movements, and upsert SQLite.
- A snapshot is written on every successful collection.
- Ledger upserts are keyed by ledger `id`, so a repeat collection does not duplicate rows.
- If ART is unreachable, open the app on existing SQLite data and surface that collection failed.
- After collection, presentation queries SQLite. Views stay split: performance, fees, and contributions are not merged into one undifferentiated table.

## Testing

- `npm test` covers classification, identity, ART payload parsing, money handling, history export, update-release parsing, and SQLite ingest/query logic. These tests must not call ART or GitHub. Update tests use a fixture release feed rather than a hardcoded repository.
- SQLite tests use an in-memory or temporary database with fixture JSON and HTML.
- Fixture JSON and HTML use fake member numbers, fake names, and round amounts.
- Classification tests should include at least: employer contribution, contributions tax, admin fee, insurance premium, and a unit-price-only snapshot delta.
- Ingest tests should cover: first collection, duplicate ledger id ignored, and snapshot written when no new transactions arrived.
- After UI changes, run the Electron app and exercise login, collection, the side menu, the affected data pages and reports, and a date-range change against the local database.

## Code style

- Imports stay at the top of the module.
- TypeScript `switch` on unions uses a `never` default so new variants fail compilation until handled.
- Errors carry context (which step failed) and never include secret values.
- Prefer small modules. Keep ART I/O, classification, persistence, queries, Electron bootstrap, and views in separate files.

## Out of scope unless asked

- Public dashboards or unauthenticated read APIs
- Multi-member or adviser access
- Trading, switching investment options, or any write to the ART account
- Combining artmon data with other funds
- Financial advice, projections, or “should I switch” recommendations
- A remote SQL server, object store, or scheduled collection service
- Mailbox access or unattended MFA
- Storing ART passwords or remembering login across launches
- Rust, WebAssembly, or a separate backend service

artmon-desktop authenticates interactively to ART, writes history into local SQLite, and presents that history as a TypeScript Electron application.

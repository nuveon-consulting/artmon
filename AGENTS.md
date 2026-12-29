# AGENTS.md

Instructions for coding agents working in this repository.

## Project

artmon monitors the owner’s Australian Retirement Trust (ART) super account. ART has no public API. History is stored so **investment performance**, **fees**, and **contributions** can be reviewed separately.

Two programs:

| Program | Responsibility |
| --- | --- |
| `artmon-svc` | Rust Cloudflare Worker. Authenticates to the member-portal backends that drive Member Online, classifies movements, and writes R2. |
| `artmon-desktop` | Electron desktop application. On startup, the Rust/Wasm core syncs newer R2 files into an integrated local SQLite database and builds view models from SQLite. TypeScript is a thin Electron/host/UI binding. |

Read `README.md` before changing behaviour. The README is the product description; this file is the implementation contract. Discovered Member Online APIs and authentication are recorded in [`docs/art-member-portal.md`](docs/art-member-portal.md).

This repository may still be documentation-only. When scaffolding, follow the layout in `README.md`.

## Non-negotiables

- Monitor only the account owner’s own ART membership.
- Do not add features that access another person’s account, bypass ART authentication or MFA, or scrape unrelated ART systems.
- artmon-svc may read the owner’s configured target mailbox to extract an ART email one-time code. Filter by sender, subject, body, and sent time. Do not read unrelated mail, and do not treat mailbox access as permission to skip MFA.
- Do not commit credentials, tokens, cookies, `.dev.vars`, R2 keys, the local SQLite file, or captured portal payloads that contain personal or financial data.
- Do not log secrets, session tokens, mailbox credentials, MFA codes, matching email bodies, balances, TFNs, or raw authenticated response bodies.
- Keep performance, fees, and contributions as separate ledgers and separate SQLite tables. Do not collapse them into a single “balance change” series.
- Store money as decimal strings. Do not use `f32` / `f64` / JavaScript `number` / SQLite `REAL` for AUD amounts.
- Treat ART portal APIs as unstable and unofficial. Isolate them behind `artmon-svc`’s ART module.
- R2 is the system of record. `artmon-svc` is the only writer to R2. `artmon-desktop` is read-only against the bucket.
- `artmon-desktop` never authenticates to ART and never holds ART credentials.
- `artmon-desktop` updates local data when starting by reading newer object-store files into the integrated SQLite database. Presentation queries SQLite. Do not re-download unchanged objects on startup or ordinary refresh.
- Desktop application logic belongs in the Rust/Wasm core. Do not reimplement sync policy, parsing, ingest, money, SQL queries, or view-model assembly in TypeScript.
- TypeScript in `artmon-desktop` is limited to Electron bootstrap, IPC, host I/O adapters, and binding Wasm view models to the UI.
- JSON in R2 is the remote contract. Parse it with `artmon-model` in both programs.

## Stack

| Concern | Use |
| --- | --- |
| Shared types | `artmon-model` |
| artmon-svc | Rust + `workers-rs` (`worker` crate) |
| Service target | `wasm32-unknown-unknown` |
| Worker bundler | `worker-build` |
| Deploy / local Worker | Wrangler |
| Schedule | Cron Trigger → `#[event(scheduled)]` |
| System of record | R2 |
| Service secrets | Worker secrets / `.dev.vars` |
| artmon-desktop core | Rust + `wasm-bindgen` |
| Desktop Wasm build | `wasm-pack` |
| Desktop local store | SQLite integrated in the app |
| artmon-desktop host | Electron + minimal TypeScript |
| Desktop I/O | Main-process TypeScript adapters for R2 HTTP, SQLite, credentials |
| Desktop UI | Renderer binds Wasm view models queried from SQLite |

Do not introduce a remote SQL server. R2 JSON / JSON Lines is the remote store. SQLite is allowed, and required, as the desktop app’s local database. Node.js is in scope for the Electron shell, desktop host adapters, and Wrangler. Collection stays in the Rust Worker. Desktop domain logic stays in Rust/Wasm.

Workers constraints that affect `artmon-svc`:

- No local filesystem. Persist only through R2 (and secrets).
- `std::net`, native TLS stacks, and blocking I/O do not work. Use the `worker` fetch APIs.
- Keep the Wasm binary small: `lto = true`, `codegen-units = 1`. Do not set `strip = true`.
- Cron Triggers run in UTC. Convert Australia/Brisbane (`UTC+10`, no DST) explicitly when deciding business-day logic.
- Prefer cron intervals of one hour or more on Workers Paid so the longer CPU budget applies.
- Free-plan cron CPU (10 ms) is insufficient. Assume Workers Paid.

Desktop Wasm constraints:

- `artmon-desktop/core` must not depend on `workers-rs`.
- Wasm cannot open sockets or touch the disk by itself. Host adapters in TypeScript perform R2 HTTP and SQLite engine calls; Rust owns sync decisions, schema, ingest, and queries.
- If the Wasm target cannot link native SQLite, keep the engine in the host adapter and keep SQL, schema, and ingest in Rust.
- Keep `wasm-bindgen` exports small and coarse: startup sync, query a range, reset local database. Do not export one binding per internal helper.
- Enable `contextIsolation`, disable `nodeIntegration`, and expose only a narrow preload bridge to the renderer.

## Module map

When code exists, keep these boundaries.

### `artmon-model`

Snapshot, ledger, watermark, run-log, and money types. Shared by service and desktop core. No I/O.

### `artmon-svc`

| Module | Responsibility |
| --- | --- |
| `src/lib.rs` | Worker entrypoints only |
| `src/auth.rs` | Credential load, cookie session lifecycle, email OTP retrieval, re-auth |
| `src/art/` | HTTP client for ART portal backends; request/response types |
| `src/classify.rs` | Map ART transactions and snapshot deltas onto ledger kinds |
| `src/store.rs` | R2 key layout and idempotent writes |

`src/lib.rs` orchestrates a run. It does not contain portal URLs, classification rules, or R2 key formats.

### `artmon-desktop/core` (Rust → Wasm)

| Module | Responsibility |
| --- | --- |
| `src/lib.rs` | `wasm-bindgen` exports only |
| `src/store.rs` | R2 read plan and key layout |
| `src/sync.rs` | Watermark check, version compare, download decisions |
| `src/db.rs` | SQLite schema, upserts, migrations |
| `src/query.rs` | Range queries and separate view models |

The core reads `state/watermark.json` first, then requests only objects that are new or whose remote version changed. It never requests `state/session.json`. After ingest, views query SQLite.

### `artmon-desktop` TypeScript bindings

| Module | Responsibility |
| --- | --- |
| `electron/main.ts` | App lifecycle, window creation, IPC handlers, SQLite file location |
| `electron/preload.ts` | Narrow, typed bridge from renderer to main |
| `electron/host.ts` | R2 HTTP and SQLite adapters used by the Wasm core |
| `src/views/` | Render view models returned by the core |

Do not add TypeScript modules for sync policy, JSON ledger parsing, money arithmetic, schema, or query logic.

## Domain rules

ART Super Savings accounts are unitised. Account value is units × unit price per investment option. Unit prices are generally struck each business day after investment fees, costs, and investment tax.

Classification (service only):

- **Performance**: unit-price and holdings changes, investment earnings. Net of investment fees and costs that are already inside the unit price.
- **Fees**: administration fees, insurance premiums, advice fees, and other costs deducted from the account.
- **Contributions**: employer SG, salary sacrifice, personal contributions, co-contributions, rollovers in. Record contributions tax as `tax`, linked to the contribution when the portal distinguishes them.
- **Other**: anything that does not fit. Do not guess. Leave it unclassified and visible in the run log.

A snapshot is written on every successful poll, even when no new transactions arrived. Ledgers append only new, identified movements.

Ledger identity must be stable across retries. Prefer ART transaction identifiers. If none exist, hash date, amount, type, and description. Writes are idempotent: the same id must not create a second ledger row. Desktop ingest uses the same id as the SQLite unique key.

Watermark advances only after snapshot and ledger writes succeed. The watermark is the desktop app’s freshness signal and must name the latest snapshot key and any ledger months that may still be open.

## Authentication

### artmon-svc

Follow [`docs/art-member-portal.md`](docs/art-member-portal.md). Member Online uses a cookie session, not a refresh token. Login is member number or email, password, then a 6-digit SMS or email code. Portal JSON calls use cookies and, for POSTs, `__RequestVerificationToken`.

- Load ART credentials and mailbox access from Worker secrets.
- When ART sends the one-time code by email, read the configured target mailbox and extract the code only from messages that match sender, subject, body, and sent time.
- Use a sent-time window that starts at the login challenge. Ignore older codes.
- Submit the code to ART, then discard it. Do not log the code, mailbox credentials, or matching message bodies.
- Cache a session cookie jar only if needed, encrypted, and never in snapshot objects.
- Reuse `GET /api/keepsessionalive` only while the session is still valid.
- On auth failure, SMS-only MFA, missing email code, or Imperva block, write a failed run log and stop. Do not write a snapshot that looks successful.
- Do not implement MFA bypass, token theft, or credential stuffing.
- Do not hard-code secrets. Do not put real portal responses or real OTP emails in tests; use fixtures with invented figures.
- Prefer the documented read APIs for snapshots, holdings, contribution summaries, and transaction summaries. Transaction line items were HTML on `secure.australianretirementtrust.com.au`.

Keep discovered URLs and payload shapes inside `artmon-svc`’s ART module. Do not paste live tokens or member data into commits, issues, or docs.

### artmon-desktop

The desktop app authenticates to R2 with read-only credentials from the environment or a gitignored local config. Those credentials must not be able to write or delete bucket objects. Keep them in the main process. Do not put R2 secrets in the repository, the renderer, the Wasm module, or the SQLite database.

## Persistence

### R2

Follow the R2 layout in `README.md`:

```text
state/watermark.json
state/session.json
snapshots/YYYY/MM/DD/HHMMSSZ.json
ledgers/{performance,fees,contributions}/YYYY/MM.jsonl
runs/YYYY/MM/DD/HHMMSSZ.json
```

Use UTC timestamps in keys and in `captured_at` / `posted_at`. JSON Lines ledgers are append-only. If a correction is required, write a compensating record; do not rewrite history in place.

### SQLite

The desktop database is local and integrated in the app. Suggested tables: `sync_state`, `objects`, `snapshots`, `holdings`, `performance`, `fees`, `contributions`, `runs`.

- Database file lives in the Electron user-data directory, outside the repo.
- `objects` stores R2 key + version so unchanged objects are not downloaded again.
- Upserts are idempotent.
- Schema migrations live in the Rust core.
- Resetting the local database is allowed; the next startup re-syncs from R2.

## Desktop sync

Sync exists to load R2 history into SQLite and to limit downloads from object storage. The required trigger is application startup. Sync policy lives in the Rust core; TypeScript only performs the HTTP and SQLite calls the core requests.

- On startup, open SQLite, then catch up from the last ingested watermark by reading newer or changed files.
- Immutable objects (`snapshots/`, `runs/`) are downloaded and ingested once.
- Closed-month ledger files are revalidated by version and downloaded only when changed.
- Current-month ledgers and `state/watermark.json` are checked at startup; skip download when the version matches.
- A new or changed object is downloaded, parsed, and upserted. Do not re-fetch the whole bucket to render one view.
- A missing local row or unknown object version is a sync miss, not a hard failure: download and ingest again.
- If R2 is unreachable at startup, open the app on existing SQLite data and surface that sync failed.
- A refresh control may repeat the same catch-up. Default behaviour uses stored object versions.
- After startup sync, presentation queries SQLite. Views stay split: performance, fees, and contributions are not merged into one undifferentiated table.

## Testing

- `cargo test` covers `artmon-model`, service classification, identity, key layout, and desktop sync/SQLite ingest/query logic. These tests must not call ART or Cloudflare.
- Desktop SQLite tests use an in-memory or temporary database with fixture JSON.
- Desktop TypeScript tests, if any, cover only host adapters and IPC. They must not re-test sync policy already covered in Rust.
- Fixture JSON uses fake member numbers, fake names, and round amounts.
- Classification tests should include at least: employer contribution, contributions tax, admin fee, insurance premium, and a unit-price-only snapshot delta.
- Sync tests should cover: first ingest, unchanged ETag skip, changed current-month ledger re-download and upsert, duplicate ledger id ignored, and refusal to fetch `state/session.json`.
- After Worker or Wrangler changes, run `npx wrangler dev --test-scheduled` and trigger `/__scheduled` locally when credentials are available in `.dev.vars`.
- After desktop core changes, rebuild Wasm with `wasm-pack` before running Electron.
- After desktop UI changes, run the Electron app and exercise the affected views, including startup sync of newer files and a date-range change against the local database.

## Code style

- Imports stay at the top of the module.
- Rust `match` on ledger kinds and run outcomes is exhaustive; new variants fail compilation until handled.
- Any remaining TypeScript `switch` on unions uses a `never` default so new variants fail compilation until handled.
- Errors carry context (which step failed) and never include secret values.
- Prefer small modules. Keep the Worker, shared model, desktop core, and Electron bindings in separate trees.
- Keep `wasm-bindgen` surfaces coarse. New desktop behaviour goes into the Rust core first.

## Out of scope unless asked

- Public dashboards or unauthenticated read APIs
- Multi-member or adviser access
- Trading, switching investment options, or any write to the ART account
- Combining artmon data with other funds
- Financial advice, projections, or “should I switch” recommendations
- Letting artmon-desktop write to R2 or talk to ART
- A remote SQL server
- Moving desktop sync, parse, ingest, or query logic into TypeScript

artmon-svc collects and stores history in R2. artmon-desktop, on startup, reads newer files into local SQLite and presents that history, with Rust/Wasm doing the application work and TypeScript binding the Electron host.

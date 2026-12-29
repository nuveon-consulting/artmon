# artmon

artmon monitors an [Australian Retirement Trust](https://www.australianretirementtrust.com.au) (ART) member account and keeps a durable history of **investment performance**, **fees**, and **contributions** as separate series.

ART Member Online and the ART app show the current balance and recent activity. They do not expose a public API, and they do not keep a queryable archive of how the balance moved over time. artmon fills that gap.

The project has two programs:

| Program | Role |
| --- | --- |
| **artmon-svc** | Scheduled Cloudflare Worker, written in Rust. Authenticates as the account owner, reads the member-portal backends, classifies movements, and writes snapshots plus ledgers to object storage. |
| **artmon-desktop** | Electron desktop application. Core logic is Rust compiled to WebAssembly. A thin TypeScript layer binds Electron, host I/O, and the UI. On startup, reads newer object-store files into a local SQLite database integrated in the app, then presents performance, fees, and contributions from that database. |

This is a personal monitoring system for the account owner’s own ART membership. It is not affiliated with Australian Retirement Trust.

Discovered Member Online authentication and read APIs are documented in [`docs/art-member-portal.md`](docs/art-member-portal.md).

## What it tracks

ART Super Savings balances are unitised. The account value is units held in each investment option multiplied by that option’s unit price. Unit prices are generally declared each business day, after investment fees, costs, and investment tax. Contributions, administration fees, insurance premiums, and tax are posted as account transactions.

artmon records those movements in three ledgers so they can be analysed independently:

| Series | What belongs here | Why it is separate |
| --- | --- | --- |
| **Performance** | Unit prices, units held, option allocations, market-driven change in account value, investment earnings after investment fees and costs | Shows how the invested balance moved, independent of money in or fees taken from the account |
| **Fees** | Administration fees, insurance premiums, advice fees, and other costs deducted from the account | Makes the cost of holding the account visible over time |
| **Contributions** | Employer SG, salary sacrifice, personal contributions, government co-contributions, rollovers in, and contributions tax | Shows money entering the account, distinct from investment return |

A fourth **snapshot** series stores the full account state at each successful poll: balance, holdings, allocations, and the latest known unit prices. Snapshots are the source of truth for reconstructing a point-in-time view. The three ledgers are derived from classified transactions and snapshot deltas.

Investment fees and costs, and transaction costs, are usually deducted from investment returns before the unit price is declared. They therefore appear in the performance series as part of net unit-price movement, unless ART later reports them as explicit account transactions. Administration fees and insurance premiums are deducted from the account and belong in the fees series.

## Architecture

```text
                         artmon-svc
                    ┌─────────────────────────────────────┐
                    │  Cloudflare Worker (Rust / Wasm)    │
  Cron Trigger ───► │  scheduled handler                  │
                    │                                     │
                    │  1. authenticate, read email OTP    │
                    │  2. fetch balance, holdings, txns   │
                    │  3. classify performance/fees/in    │
                    │  4. write snapshot + ledgers        │
                    └──────────────┬──────────────────────┘
                                   │ write
                    ┌──────────────▼──────────────────────┐
                    │  R2 object storage                  │
                    │  snapshots / ledgers / run log      │
                    └──────────────┬──────────────────────┘
                                   │ startup: sync newer files
                    ┌──────────────▼──────────────────────┐
                    │  artmon-desktop (Electron)          │
                    │  Rust/Wasm: sync, parse, query      │
                    │  local SQLite: integrated store     │
                    │  TS bindings: Electron, I/O, UI     │
                    └─────────────────────────────────────┘
```

| Piece | Choice |
| --- | --- |
| Shared types | `artmon-model` Rust crate |
| artmon-svc language | Rust, compiled to WebAssembly with [`workers-rs`](https://github.com/cloudflare/workers-rs) (`worker` crate) |
| artmon-svc runtime | Cloudflare Worker |
| Schedule | Cron Trigger (`#[event(scheduled)]`) |
| System of record | Cloudflare R2 |
| artmon-svc secrets | Worker secrets (`wrangler secret put`) |
| artmon-desktop core | Rust, compiled to WebAssembly with `wasm-bindgen` |
| artmon-desktop local store | SQLite, integrated in the desktop app |
| artmon-desktop host | Electron; minimal TypeScript bindings |
| Upstream | ART member-portal backend APIs (no public API) |

Rust has first-class Workers support through `workers-rs`. The crate exposes fetch, cron, R2, and secrets as Rust APIs and compiles the Worker to Wasm.

artmon-desktop uses a different Wasm build. The desktop core is ordinary Rust compiled with `wasm-bindgen` for Electron. It does not use `workers-rs`. TypeScript exists to start Electron, expose a narrow IPC bridge, and provide host adapters for network, SQLite, and credentials. Sync policy, JSON parsing, ingest, money handling, SQL queries, and view-model assembly live in Rust.

artmon-svc is the only writer to R2. artmon-desktop is read-only against the bucket: it never authenticates to ART and never writes remote objects. It does write its own local SQLite database. Collection is driven by cron. Review and analysis happen in the desktop app against SQLite.

JSON object shapes in R2 are the remote contract. Both programs parse those shapes with `artmon-model`. The desktop app then stores the parsed rows in SQLite.

### Collection cycle (artmon-svc)

Each scheduled run:

1. Loads credentials, mailbox access, and any cached session material from Worker secrets / R2.
2. Authenticates to the ART member-portal backend. If ART sends an email one-time code, reads the target mailbox, extracts the code, and completes verification.
3. Fetches the current account snapshot and any transactions newer than the last successful watermark.
4. Classifies each new transaction into performance, fees, contributions, tax, insurance, or other.
5. Writes an immutable snapshot, appends ledger records, and advances the watermark.
6. Records the run outcome (success, auth failure, upstream change, partial write).

Runs are idempotent. Replaying a window must not duplicate ledger rows. Transaction identity comes from ART’s own identifiers when present; otherwise from a stable hash of date, amount, type, and description.

### Authentication (artmon-svc)

ART does not publish a member API. artmon-svc authenticates the same way Member Online does: member number or email, password, then a one-time code, then the JSON endpoints those pages use.

Credentials, mailbox access, and long-lived secrets live only in Cloudflare Worker secrets. Session cookies are short-lived, stored encrypted or in Worker memory for the duration of a run, and never written to logs or to snapshot objects.

When ART sends the one-time code by email, artmon-svc reads the configured target mailbox and extracts the code. It accepts a message only when all of these match:

- sender
- subject
- body pattern
- sent time, within a short window after the login challenge

The extracted code is submitted to ART and then discarded. Codes, message bodies, and mailbox credentials are never written to logs, snapshots, or the desktop cache.

If the code is sent by SMS, or no matching email arrives in time, collection pauses and the run log records that re-authentication is needed. The service does not attempt to bypass ART’s authentication controls. ART Member Online should be set to email delivery for unattended collection.

Portal backends can change without notice. The ART HTTP client is isolated behind a narrow interface so endpoint or payload drift is a contained change.

### Reading history (artmon-desktop)

artmon-desktop is an Electron shell around a Rust/Wasm core and an embedded SQLite database.

- The **Rust/Wasm core** decides what to fetch, whether a remote object is already ingested, how to parse snapshots and ledgers, how to upsert rows, and how to query SQLite for performance, fees, and contributions views.
- The **local SQLite database** is the desktop query store. The UI reads from SQLite after startup sync, so ordinary browsing does not re-download history from R2.
- The **TypeScript bindings** start the app, hold read-only R2 credentials in the main process, perform HTTP and SQLite host calls the Wasm module cannot make on its own, and render the view models the core returns.
- The **renderer** does not receive R2 secrets.

When the app starts, it opens the local database and syncs newer files from object storage before presenting current history:

1. Opens or creates the local SQLite database and applies any schema migrations.
2. Fetches `state/watermark.json` (small, always checked) to learn the latest successful poll.
3. Lists only the prefixes needed to catch up from the last ingested watermark.
4. Skips objects whose stored ETag (or equivalent object version) still matches.
5. Downloads an object only when it is new or the remote version has changed.
6. Parses the object and upserts snapshots, holdings, ledger rows, and run logs into SQLite.
7. Records the object key and version in SQLite so the next startup can skip it.
8. Queries SQLite and returns performance, fees, and contributions as separate view models, plus the latest snapshot.

If object storage is unreachable at startup, the app still opens and presents whatever history is already in SQLite, and records that the sync did not complete.

A later manual refresh may repeat the same catch-up. Startup sync is required; browsing after that reads the local database.

Sync rules:

- Snapshots and run logs are immutable once written. After ingest they are not downloaded again.
- Ledger files for closed months are append-only and then stable. Revalidate with ETag; download and upsert again only if the object changed.
- The current month’s ledger files and `state/watermark.json` are expected to change. Check them at startup; skip the download when the version is unchanged.
- Ledger upserts are keyed by ledger `id`, so replaying a month file does not duplicate rows.
- `state/session.json` is never downloaded by the desktop app.

The SQLite file lives on the local machine, outside the repository, integrated in the app’s user-data directory. A typical location is `~/Library/Application Support/artmon-desktop/artmon.sqlite` on macOS. Deleting the database only forces the next startup to sync from R2 again; it does not change the remote store.

artmon-desktop uses read-only R2 credentials. Those credentials are distinct from ART login secrets, which remain on the Worker.

## Data layout

### R2 (system of record)

Objects are JSON (or JSON Lines for append-only ledgers). Keys are date-partitioned so the service can write and the desktop app can sync without a remote database.

```text
artmon/
  state/
    watermark.json              # last successful poll, last seen transaction
    session.json                # encrypted session cache, if used (svc only)
  snapshots/
    YYYY/MM/DD/HHMMSSZ.json     # full account snapshot for that run
  ledgers/
    performance/YYYY/MM.jsonl
    fees/YYYY/MM.jsonl
    contributions/YYYY/MM.jsonl
  runs/
    YYYY/MM/DD/HHMMSSZ.json     # run log: timings, counts, errors
```

Suggested snapshot fields:

- `captured_at` (UTC)
- `account_balance`
- `holdings[]`: option name, units, unit price, value, allocation
- `source`: portal payload version / client version

Suggested ledger fields:

- `id`, `effective_date`, `posted_at`
- `kind`: `performance` | `fee` | `contribution` | `tax` | `insurance` | `other`
- `subtype`: for example `employer_sg`, `salary_sacrifice`, `admin_fee`, `insurance_premium`, `unit_price_move`
- `amount`, `currency` (`AUD`)
- `option` when the movement is option-specific
- `raw_ref`: pointer back to the snapshot or source transaction

Money is stored as decimal strings, never as IEEE floats.

`state/watermark.json` is the desktop app’s freshness signal. It should include at least `last_success_at`, the latest snapshot key, and the ledger months that may still be open.

### SQLite (desktop local store)

SQLite holds the ingested history the UI queries. Suggested tables:

| Table | Contents |
| --- | --- |
| `sync_state` | Last ingested watermark and sync timestamps |
| `objects` | R2 key, ETag/version, ingested_at |
| `snapshots` | One row per successful poll |
| `holdings` | Option, units, unit price, value, allocation per snapshot |
| `performance` | Performance ledger rows |
| `fees` | Fee ledger rows |
| `contributions` | Contribution ledger rows |
| `runs` | Service run logs |

Keep performance, fees, and contributions in separate tables. Store money as `TEXT` decimal strings. Index ledger tables by `effective_date` and unique ledger `id`.

## Schedule

Cron Triggers use UTC and can fire at most once per minute. ART unit prices are a business-day series, so a useful default is a small number of polls on Australian business days, plus a catch-up after the daily unit price is typically available.

A reasonable starting schedule (UTC):

```toml
[triggers]
# 07:00 and 18:00 Australia/Brisbane (UTC+10, no DST) on weekdays
crons = ["0 21 * * SUN-THU", "0 8 * * MON-FRI"]
```

Adjust once the portal’s posting times are known. Prefer an interval of one hour or more so each run has the longer Cron Trigger CPU budget on Workers Paid.

## Repository layout

The repository is currently documentation-only. Implementation is expected to follow this layout:

```text
artmon/
  README.md
  AGENTS.md
  Cargo.toml                   # workspace
  artmon-model/
    Cargo.toml
    src/lib.rs                 # snapshot, ledger, watermark, money types
  artmon-svc/
    Cargo.toml
    wrangler.toml
    src/
      lib.rs                   # Worker entrypoints: scheduled
      auth.rs                  # cookie session and email OTP
      art/                     # ART portal HTTP client
      classify.rs              # transaction → ledger mapping
      store.rs                 # R2 writes
  artmon-desktop/
    package.json
    core/                      # Rust crate compiled to Wasm
      Cargo.toml
      src/
        lib.rs                 # wasm-bindgen exports
        store.rs               # R2 read plan and key layout
        sync.rs                # download decisions and ingest
        db.rs                  # SQLite schema, upserts, queries
        query.rs               # range queries and view models
    electron/
      main.ts                  # app lifecycle, IPC, host adapters
      preload.ts               # narrow renderer bridge
      host.ts                  # R2 HTTP + SQLite adapters for Wasm
    src/
      views/                   # bind Wasm view models to the UI
    pkg/                       # wasm-bindgen output (generated)
```

`artmon-model` is shared by the Worker and the desktop core. `artmon-svc` targets Workers Wasm through `workers-rs`. `artmon-desktop/core` targets Electron Wasm through `wasm-bindgen`. TypeScript in `artmon-desktop` stays limited to Electron bootstrap, IPC, host I/O, and view binding.

## Prerequisites

| Tool | Purpose |
| --- | --- |
| Rust (stable) | Build artmon-svc, artmon-model, and the desktop core |
| `wasm32-unknown-unknown` target | Worker and desktop Wasm builds |
| `worker-build` | Bundle the Worker |
| `wasm-bindgen` / `wasm-pack` | Build the desktop Wasm package |
| Node.js + npm | Wrangler CLI and the Electron shell |
| SQLite | Embedded in artmon-desktop; no separate server |
| Cloudflare account | Worker, Cron Trigger, R2 |
| ART Member Online access | Account owner credentials for artmon-svc |
| Target mailbox access | Read ART email one-time codes for artmon-svc |
| R2 read credentials | artmon-desktop access to the bucket |

```bash
rustup target add wasm32-unknown-unknown
cargo install worker-build
cargo install wasm-pack
npm install -g wrangler
```

Workers Paid is the practical plan: Free-plan Cron Triggers are limited to 10 ms CPU, which is not enough for authenticated HTTPS collection and JSON classification.

## Configuration

### artmon-svc

`artmon-svc/wrangler.toml` binds the Worker to R2 and the cron schedule. Secrets are never committed.

```toml
name = "artmon-svc"
main = "build/index.js"
compatibility_date = "2026-12-29"

[build]
command = "worker-build --release"

[[r2_buckets]]
binding = "ARTMON"
bucket_name = "artmon"

[triggers]
crons = ["0 21 * * SUN-THU", "0 8 * * MON-FRI"]
```

```bash
npx wrangler secret put ART_USERNAME
npx wrangler secret put ART_PASSWORD
npx wrangler secret put ART_MFA_MAILBOX
# plus mailbox API credentials and any additional portal secrets the service needs
```

Mailbox filters (`ART_MFA_SENDER`, `ART_MFA_SUBJECT`, `ART_MFA_BODY_PATTERN`, and the allowed sent-time window) may be Worker vars. They are not secrets, but they should stay out of logs that also contain message content.

Local development uses `.dev.vars` (gitignored) for the same secret names.

### artmon-desktop

The desktop app reads R2 with read-only credentials supplied through the environment or a local config file that is gitignored. Credentials stay in the Electron main process and are passed to host adapters, not into the renderer. The app does not receive ART usernames, passwords, or session tokens.

The SQLite path is chosen by the app at startup inside its user-data directory. It is not committed and is not stored in R2.

## Local development

Service:

```bash
npx wrangler dev --test-scheduled --config artmon-svc/wrangler.toml
```

Trigger a scheduled run:

```bash
curl "http://localhost:8787/__scheduled?cron=0+21+*+*+SUN-THU"
```

Desktop:

```bash
wasm-pack build artmon-desktop/core --target bundler --out-dir ../pkg
cd artmon-desktop
npm install
npm start
```

Each desktop launch syncs newer objects from R2 into SQLite, then presents history from the local database. Later startups download only new or changed files.

`cargo test` covers shared model types, service classification, and desktop sync/SQLite query logic. Those tests must not call ART or Cloudflare. After UI changes, run the Electron app and exercise the affected views.

## Deploy

```bash
npx wrangler r2 bucket create artmon
npx wrangler deploy --config artmon-svc/wrangler.toml
```

After deploy, confirm the first cron run wrote a snapshot and a run log. Cron Trigger changes can take up to 15 minutes to propagate.

artmon-desktop is packaged and installed locally as an Electron app, with the Rust core shipped as Wasm and SQLite embedded in the app. It is not deployed to Cloudflare.

## Security and privacy

- Monitor only the account owner’s own ART membership.
- Keep ART credentials, tokens, cookies, mailbox credentials, MFA codes, and matching email bodies out of git, logs, snapshots, the SQLite database, and error reports.
- Read only the configured target mailbox, and only messages that match the ART sender, subject, body, and sent-time filters.
- Give artmon-desktop read-only R2 credentials. Do not reuse Worker write credentials in the desktop app.
- Keep R2 credentials in the Electron main process. Enable `contextIsolation` and disable `nodeIntegration` in the renderer.
- Treat R2 objects and the local SQLite database as sensitive financial records. The bucket is private.
- Log run metadata (counts, durations, error classes). Do not log response bodies that contain balances, TFNs, or personal details.
- Fail closed on authentication errors. Do not fall back to anonymous or cached stale writes that look like a successful poll.
- Respect ART’s terms of use and rate limits. Poll on a schedule measured in hours, not seconds.

## Status

Product docs and the Member Online discovery record are in place. artmon-svc, artmon-desktop, the shared model crate, classifiers, R2 readers/writers, and the desktop SQLite store are not implemented yet.

## Disclaimer

artmon is an independent personal tool. Australian Retirement Trust, Member Online, and related marks belong to their owners. Figures collected by artmon are for personal record-keeping and analysis. They are not financial product advice.

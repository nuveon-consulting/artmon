# artmon

artmon monitors an [Australian Retirement Trust](https://www.australianretirementtrust.com.au) (ART) member account and keeps a durable history of **investment performance**, **fees**, and **contributions** as separate series.

ART Member Online and the ART app show the current balance and recent activity. They do not expose a public API, and they do not keep a queryable archive of how the balance moved over time. artmon fills that gap.

artmon is a single Electron desktop application written in TypeScript. It guides the account owner through ART Member Online authentication, reads the member-portal backends, classifies movements, and stores history in a local SQLite database integrated in the app.

This is a personal monitoring system for the account owner’s own ART membership. It is not affiliated with Australian Retirement Trust.

Discovered Member Online authentication and read APIs are documented in [`docs/art-member-portal.md`](docs/art-member-portal.md). The contributions ledger is documented in [`CONTRIBUTING.md`](CONTRIBUTING.md).

## What it tracks

ART Super Savings balances are unitised. The account value is units held in each investment option multiplied by that option’s unit price. Unit prices are generally declared each business day, after investment fees, costs, and investment tax. Contributions, administration fees, insurance premiums, and tax are posted as account transactions.

artmon records those movements in three ledgers so they can be analysed independently:

| Series | What belongs here | Why it is separate |
| --- | --- | --- |
| **Performance** | Unit prices, units held, option allocations, market-driven change in account value, investment earnings after investment fees and costs | Shows how the invested balance moved, independent of money in or fees taken from the account |
| **Fees** | Administration fees, insurance premiums, advice fees, and other costs deducted from the account | Makes the cost of holding the account visible over time |
| **Contributions** | Employer SG, salary sacrifice, personal contributions, government co-contributions, rollovers in, and contributions tax | Shows money entering the account, distinct from investment return |

A fourth **snapshot** series stores the full account state at each successful collection: balance, holdings, allocations, and the latest known unit prices. Snapshots are the source of truth for reconstructing a point-in-time view. The three ledgers are derived from classified transactions and snapshot deltas.

Investment fees and costs, and transaction costs, are usually deducted from investment returns before the unit price is declared. They therefore appear in the performance series as part of net unit-price movement, unless ART later reports them as explicit account transactions. Administration fees and insurance premiums are deducted from the account and belong in the fees series.

## Architecture

```text
                    artmon-desktop (Electron / TypeScript)
               ┌─────────────────────────────────────┐
  Owner login  │  Open ART login                     │
  ───────────► │  owner signs in on the official     │
               │  Member Online page, including MFA  │
               │                                     │
               │  main process: ART login window,    │
               │                ART HTTPS, SQLite,   │
               │                auth, parse,         │
               │                classify, query      │
               │  local SQLite: system of record     │
               └──────────────────┬──────────────────┘
                                  │ read
                    ┌─────────────▼───────────────────┐
                    │  ART Member Online backends     │
                    │  cookie session, JSON and HTML  │
                    └─────────────────────────────────┘
```

| Piece | Choice |
| --- | --- |
| Application | `artmon-desktop` Electron app |
| Language | TypeScript |
| System of record | SQLite, integrated in the desktop app |
| Desktop host | Electron main process |
| Desktop UI | React renderer with shadcn/ui, via a narrow preload bridge |
| Upstream | ART member-portal backend APIs (no public API) |

artmon-desktop is an Electron application with an embedded SQLite database.

- The **main process** owns the login state machine, the ART login window, ART HTTPS, cookie session, payload parsing, classification, SQLite schema, ingest, money handling, queries, view-model assembly, history export, the stored light/dark theme preference, and GitHub Release update checks.
- The **local SQLite database** is the system of record. History accumulates on this machine across successful collections. The UI reads from SQLite.
- The **preload bridge** exposes a narrow IPC surface from renderer to main.
- The **renderer** shows login status, data pages, and reports from a side menu. It does not receive ART passwords, one-time codes, or session cookies. The window follows the system light or dark appearance until the owner chooses Light or Dark; that choice is stored in the app’s user-data directory and restored on the next launch.

Collection happens when the owner signs in, and again on an in-session refresh. Review and analysis happen in the desktop app against SQLite.

### Collection cycle

Each successful collection:

1. Uses the authenticated ART cookie session held in the Electron main process.
2. Fetches the current account snapshot. The first collection, and any later collection before statement history is stored, reads Member Online transaction line items for the current and last financial years and annual and member statements for older dated contributions, tax, fees, insurance, and opening and closing balances. After that local history exists, collection requests only recent transactions and unit prices, with a short overlap so late postings are not missed. If statement balances have not yet been stored, the next collection reads the statements again for those balances.
3. Classifies each new transaction into performance, fees, contributions, tax, insurance, or other.
4. Writes a snapshot, upserts ledger records, and records the collection outcome.
5. Fetches daily public unit prices for the held options and stores them for the unit prices chart. The first collection loads the full published history. Later collections request prices from the latest stored date, with a short overlap.
6. Downloads current monthly CPI and historic quarterly CPI from the Reserve Bank of Australia tables that republish the ABS all-groups index.
7. Downloads daily and monthly RBA cash rates, and the cash rate total return index used to offset unit prices and earnings against historic cash rates.

Collections are idempotent. Replaying a window must not duplicate ledger rows. Transaction identity comes from ART’s own identifiers when present; otherwise from a stable hash of date, amount, type, and description.

The Collection page shows when a collection is running, the current collection step, whether the last run succeeded, how many new ledger rows were stored, and the stored contribution and fee date coverage. A later refresh waits for any collection already in progress rather than starting a second overlapping download.

If ART is unreachable, the app still opens on existing SQLite history and records that collection failed.

### Authentication

ART does not publish a member API. artmon-desktop authenticates the same way Member Online does: member number or email, password, then a one-time code, then the JSON endpoints those pages use.

The app opens the official Member Online login in an Electron window. The owner completes the whole login there:

1. The app opens an Electron window on the official ART login page.
2. If ART shows an Imperva or captcha check, the owner completes it in that window.
3. The owner enters a verified email address or member number, the password, and the 6-digit SMS or email code on ART’s own pages.
4. When Member Online reaches the signed-in account, the app keeps the cookie session in the main process, closes the login window, and starts collection in a background window.
5. When collection finishes, the background window closes. The in-memory cookie session remains available for refresh until the app quits. A later refresh reopens that window in the background, collects, and closes it again.

artmon does not type the password or one-time code, and it does not drive the login form with browser automation. Those values stay on ART’s pages and are not stored in SQLite, logs, or a local config file. Session cookies stay in an in-memory Electron session for the current app run. The next launch asks the owner to sign in again.

SMS and email delivery are both usable, because the owner is present to enter the code. The app does not read a mailbox, and it does not attempt to bypass ART’s authentication controls.

Portal backends can change without notice. The ART HTTP client is isolated behind a narrow interface so endpoint or payload drift is a contained change.

### Reading history

When the app starts, it opens the local database and presents whatever history is already in SQLite:

1. Opens or creates the local SQLite database and applies any schema migrations.
2. Downloads historic monthly and quarterly CPI, daily and monthly RBA cash rates, and the cash rate total return index. The same download can be run from the Collection page without signing in to ART. If holdings are already stored, it also fetches daily public unit prices for those options and upserts them into SQLite. The Public history page shows the stored date coverage for CPI and cash rates. Login, ART refresh, public-history download, and collection errors stay on the Collection page.
3. Queries SQLite from 1 January 2000 by default and returns performance, fees, and contributions as separate view models, plus the latest snapshot and chart series for those same ranges. The side menu opens Data pages for the snapshot, ledgers, public history, export, and collection log, and Reports pages for the charts. The unit prices chart is the daily unit price of each held option, independent of contributions and account fees, with a trend line and effective annual growth rate. The CPI-adjusted unit prices chart draws those unit prices and the same prices in the purchasing power of the first date in the selected range, with a trend line. The RBA-rate-adjusted unit prices chart draws those unit prices and the same prices restated against the cash rate total return index of the first date in the selected range, with a trend line. Fees, contributions, and tax share one report as separate bars. The earnings from contributions report stacks earnings at the top, then contributions, then a muted prior-value area, walked backwards from the current account value. If contribution history starts from zero, the prior-value segment is omitted. Each line is drawn only where that series has data. Missing reconstructed earnings or prior value does not hide contributions or other available series. The contributions area is filled under the contributions line wherever that line has data, including dates before reconstructed earnings begin. Before reconstructed earnings begin, account value follows contributions and compounds between stored historic balances, including statement opening and closing balances and Member Online year-end balances, so the estimated path meets each known balance and then the first reconstructed balance. The CPI-adjusted portfolio value report draws the reconstructed account balance and that balance in the purchasing power of the first date in the selected range. The CPI-adjusted earnings report draws cumulative investment earnings and the same earnings in the purchasing power of the first date in the selected range, with a trend line and the effective annual investment return after inflation. The RBA-adjusted earnings report draws cumulative investment earnings and the same earnings restated against the cash rate total return index of the first date in the selected range, with a trend line and the effective annual investment return after the cash rate.
4. If the owner signs in from Collection, collects from ART and upserts the new snapshot and ledger rows.
5. Queries SQLite again so the views and charts show the updated history.

A later refresh during the same session may repeat collection while the cookie session is valid. After collection, presentation queries SQLite.

The Export page writes the selected date range from SQLite to an Excel workbook or a CSV archive. Performance, fees, and contributions stay in separate sheets or files. Amounts are written as decimal strings. The owner chooses the destination with a save dialog. Export reads the local database and does not need an ART session.

The SQLite file lives on the local machine, outside the repository, integrated in the app’s user-data directory. A typical location is `~/Library/Application Support/artmon-desktop/artmon.sqlite` on macOS. Deleting the database removes local history. ART Member Online still holds only the current and recent portal view; artmon’s durable archive is this SQLite file.

The same directory holds `artmon.log`. The main process writes startup, login, collection, ART request, public-history, and update events there, including collection steps, request paths, durations, counts, and error classes. The log rotates to `artmon.log.1` after it reaches 1 MB. It does not record passwords, one-time codes, cookies, session tokens, balances, TFNs, or raw authenticated response bodies.

## Data layout

SQLite holds the collected history the UI queries. Suggested tables:

| Table | Contents |
| --- | --- |
| `snapshots` | One row per successful collection |
| `holdings` | Option, units, unit price, value, allocation per snapshot |
| `balance_history` | ART historical balances from Member Online and annual statement opening and closing balances |
| `unit_price_history` | Daily unit prices for held options, used for the unit prices chart |
| `cpi_history` | Monthly and quarterly all-groups CPI index values, used to offset unit prices and earnings |
| `cash_rate_history` | Daily and monthly RBA cash rate targets |
| `cash_index_history` | Cash-rate index used to offset unit prices and earnings: monthly compounded rates before the daily total return index, then the official daily index |
| `performance` | Performance ledger rows |
| `fees` | Fee ledger rows |
| `contributions` | Contribution ledger rows |
| `runs` | Collection run logs |

Keep performance, fees, and contributions in separate tables. Store money as `TEXT` decimal strings. Index ledger tables by `effective_date` and unique ledger `id`.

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

Money is stored as decimal strings, never as IEEE floats or JavaScript `number`.

Use UTC timestamps in `captured_at` and `posted_at`. If a correction is required, write a compensating record; do not rewrite history in place.

## Repository layout

Implementation follows this layout:

```text
artmon/
  README.md
  AGENTS.md
  CONTRIBUTING.md              # Contributions ledger, classification, and storage
  GitVersion.yml               # Automatic semantic versions for packaged builds
  .github/workflows/
    build.yml                  # macOS Apple Silicon and Windows Electron builds
  scripts/
    setup-dev.sh               # Homebrew-first local tool setup
    apply-gitversion.js        # Stamp the packaged app version from GitVersion
  .vscode/
    launch.json                # Debug artmon profile
    tasks.json                 # Build task for debug
  artmon-desktop/
    package.json
    tsconfig.json
    build/
      icon.svg                 # macOS app icon source, squircle on the system grid
      icon.png                 # macOS and Linux icon used by Electron and packaged builds
      icon.icns
      icon-win.svg             # Windows app icon source
      icon-win.png
      icon.ico
    scripts/
      write-update-feed.js     # Writes the packaged GitHub Release feed
    electron/
      main.ts                  # app lifecycle, IPC, SQLite file location
      preload.ts               # narrow renderer bridge
      auth.ts                  # login state machine and cookie session
      chrome.ts                # ART login window and in-memory session
      collect.ts               # collection orchestration
      art/                     # ART portal HTTP client, JSON and HTML parsing
      cpi.ts                   # RBA CPI table fetch and parse
      rba-rates.ts             # RBA cash-rate and cash-index fetch and parse
      public-history.ts        # CPI and RBA cash-rate download into SQLite
      classify.ts              # transaction → ledger mapping
      db.ts                    # SQLite schema, upserts, migrations
      query.ts                 # range queries and view models
      export.ts                # SQLite history export to xlsx or csv
      zip.ts                   # zip writer for xlsx and csv archives
      money.ts                 # decimal-string AUD amounts
      preferences.ts           # stored light/dark theme preference
      log.ts                   # application log in the user-data directory
      icon.ts                  # App icon path and macOS Dock icon
      update.ts                # GitHub Release check, download, and install
    src/
      App.tsx                  # side menu shell, data pages, and reports
      components/              # shadcn/ui components and the app sidebar
      views/                   # data tables, report charts, and range controls
```

ART URLs and payload shapes stay in `electron/art/`. The renderer talks to the main process only through the preload bridge.

## Prerequisites

| Tool | Purpose |
| --- | --- |
| Homebrew | Preferred installer for local development tools |
| Node.js + npm | Electron shell and TypeScript build |
| TypeScript | Compile the desktop app |
| GitVersion | Determine the packaged app version from git history and tags |
| Electron | Desktop application runtime and ART login window |
| SQLite | Embedded in artmon-desktop; no separate server |
| ART Member Online access | Account owner signs in through the desktop app |

Install and verify the local tools with:

```bash
./scripts/setup-dev.sh
```

The script prefers Homebrew for Node.js, npm, TypeScript, and GitVersion. GitVersion stamps packaged versions into `artmon-desktop/package.json` before electron-builder runs. Electron is installed with npm, because the Homebrew `electron` cask is disabled by Gatekeeper. When `artmon-desktop/package.json` exists, the script runs `npm install` in that directory so Electron is a project dependency. ART login uses an Electron window.

## Local development

```bash
./scripts/setup-dev.sh
cd artmon-desktop
npm start
```

Use the **Debug artmon** run profile to launch a local debug session. That profile builds the app and starts Electron. The committed `artmon-desktop/package.json` keeps a placeholder version. Packaged builds, including local `npm run pack:mac` and `npm run pack:win`, stamp the GitVersion into `package.json` before packaging.

Each launch opens the local SQLite database and presents stored history. After the owner completes interactive ART login, the app collects from the portal and updates SQLite.

`npm test` covers classification, identity, HTML/JSON/statement parsing, CPI and cash-rate parsing, money handling, history export, update-release parsing, and SQLite ingest/query logic. Those tests must not call ART, the live RBA tables, or GitHub. After UI changes, run the Electron app and exercise login, collection, the side menu, the affected data pages and reports, and a date-range change.

## Packaged builds

GitHub Actions builds installable Electron artifacts for macOS on Apple Silicon and for Windows:

- macOS: `.dmg` for `arm64`, built on an Apple Silicon runner
- Windows: NSIS installer `.exe` for `x64`

The workflow runs on pushes to `master` and `main`, and on pull requests, when application code, tests, packaging, GitVersion, or the workflow itself change. Documentation and other non-code changes do not start a build. The workflow can also be started manually. GitVersion calculates the build version from git history and release tags, starting at `0.1.0`, and stamps that version into the packaged app and artifact names. The release pipeline also stamps the packaged GitHub Release URL from the repository Actions variables `RELEASE_SERVER_URL` and `RELEASE_REPOSITORY`. Successful `master` and `main` builds are published to [GitHub Releases](https://github.com/nuveon-consulting/artmon/releases/latest). Pull-request builds stay on the workflow run as Actions artifacts. These CI builds are unsigned.

A packaged app checks that stamped GitHub Release URL on launch and every six hours. When a newer version is published, artmon shows an update notification. **Update now** downloads the matching package, checks the release `SHA256SUMS` file, and installs it: the macOS `.dmg` replaces the running `.app`, and a Windows install runs the newer `.exe`. The app then restarts. Unpackaged `npm start` builds do not check for updates. Successful `master` and `main` releases publish `SHA256SUMS` with the install packages.

Local packaging uses the same electron-builder configuration. `npm run pack:mac` and `npm run pack:win` run GitVersion first and write that SemVer into `artmon-desktop/package.json` so the packaged app reports the same version as the artifact name:

```bash
cd artmon-desktop
npm run pack:mac    # Apple Silicon Mac
npm run pack:win    # Windows x64, from a Windows machine
```

Packaged output is written to `artmon-desktop/release/`. SQLite stays in the Electron user-data directory, outside the app bundle.

## Security and privacy

- Monitor only the account owner’s own ART membership.
- Keep ART credentials, cookies, and MFA codes out of git, logs, SQLite, and error reports.
- Keep the ART cookie session in the Electron main process. Enable `contextIsolation` and disable `nodeIntegration` in the renderer.
- Treat the local SQLite database as a sensitive financial record.
- Log collection metadata (counts, durations, error classes). Do not log response bodies that contain balances, TFNs, or personal details.
- Fail closed on authentication errors. Do not write a snapshot that looks successful after a failed login.
- Respect ART’s terms of use and rate limits. Collect when the owner signs in or refreshes, on a cadence measured in hours rather than seconds.

## Status

The initial artmon-desktop MVP is in place: official ART login in an Electron window, collection, SQLite history, and separate performance, fees, and contributions views with interactive charts. History in the selected date range can be exported as an Excel workbook or a CSV archive. The unit prices chart shows the daily unit-price series for held options, independent of contributions and account fees. The CPI-adjusted unit prices chart draws those unit prices and the same prices in the purchasing power of the first date in the selected range. The RBA-rate-adjusted unit prices chart draws those unit prices and the same prices restated against the cash rate total return index of the first date in the selected range. Fees, contributions, and tax are drawn together as separate bars. The earnings from contributions report stacks earnings at the top, then contributions, then a muted prior-value area, walked backwards from the current account value. If contribution history starts from zero, the prior-value segment is omitted. Each line is drawn only where that series has data. Missing reconstructed earnings or prior value does not hide contributions or other available series. The contributions area is filled under the contributions line wherever that line has data, including dates before reconstructed earnings begin. Before reconstructed earnings begin, account value follows contributions and compounds between stored historic balances, including statement opening and closing balances and Member Online year-end balances, so the estimated path meets each known balance and then the first reconstructed balance. The CPI-adjusted portfolio value report draws the reconstructed account balance and that balance in the purchasing power of the first date in the selected range. The CPI-adjusted earnings report draws cumulative investment earnings and the same earnings in the purchasing power of the first date in the selected range, with a trend line and the effective annual investment return after inflation. The RBA-adjusted earnings report draws cumulative investment earnings and the same earnings restated against the cash rate total return index of the first date in the selected range, with a trend line and the effective annual investment return after the cash rate. Packaged builds notify when a newer GitHub Release is available and can install that update from the app.

## Disclaimer

artmon is an independent personal tool. Australian Retirement Trust, Member Online, and related marks belong to their owners. Figures collected by artmon are for personal record-keeping and analysis. They are not financial product advice.

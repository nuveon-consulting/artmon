# artmon

artmon monitors an [Australian Retirement Trust](https://www.australianretirementtrust.com.au) (ART) member account and keeps a durable history of **investment performance**, **fees**, and **contributions** as separate series.

ART Member Online and the ART app show the current balance and recent activity. They do not expose a public API, and they do not keep a queryable archive of how the balance moved over time. artmon fills that gap.

artmon is a single Electron desktop application written in TypeScript. It guides the account owner through ART Member Online authentication, reads the member-portal backends, classifies movements, and stores history in a local SQLite database integrated in the app.

This is a personal monitoring system for the account owner’s own ART membership. It is not affiliated with Australian Retirement Trust.

Discovered Member Online authentication and read APIs are documented in [`docs/art-member-portal.md`](docs/art-member-portal.md). The contributions ledger is documented in [`CONTRIBUTING.md`](CONTRIBUTING.md).

## What it tracks

ART Super Savings balances are unitised. The account value is units held in each investment option multiplied by that option’s unit price. Unit prices are generally declared each business day, after investment fees, costs, and investment tax. Contributions, administration fees, insurance premiums, and tax are posted as account transactions.

artmon records those movements in separate ledgers so they can be analysed independently:

| Series | What belongs here | Why it is separate |
| --- | --- | --- |
| **Performance** | Unit prices, units held, option allocations, market-driven change in account value, investment earnings after investment fees and costs | Shows how the invested balance moved, independent of money in or fees taken from the account |
| **Fees** | Administration fees, insurance premiums, advice fees, and other costs deducted from the account | Makes the cost of holding the account visible over time |
| **Contributions** | Employer SG, salary sacrifice, personal contributions, government co-contributions, rollovers in, and contributions tax | Shows money entering the account, distinct from investment return |
| **Withdrawals** | Benefit payments and other money leaving the account, including compassionate-grounds withdrawals | Shows money leaving the account, distinct from fees and investment return |

A **snapshot** stores the full account state at each successful collection: balance, holdings, allocations, and the latest known unit prices. Snapshots are the source of truth for reconstructing a point-in-time view. The ledgers are derived from classified transactions and snapshot deltas.

Investment fees and costs, and transaction costs, are usually deducted from investment returns before the unit price is declared. They therefore appear in the performance series as part of net unit-price movement, unless ART later reports them as explicit account transactions. Administration fees and insurance premiums are deducted from the account and belong in the fees series.

## Architecture

| Piece | Choice |
| --- | --- |
| Application | `artmon-desktop` Electron app |
| Language | TypeScript |
| System of record | SQLite, integrated in the desktop app |
| Desktop host | Electron main process |
| Desktop UI | React renderer with shadcn/ui, via a narrow preload bridge |
| Upstream | ART member-portal backend APIs (no public API) |

- The **main process** owns login, the ART login window, ART HTTPS, the cookie session, parsing, classification, SQLite, queries, export, theme preference, and update checks.
- The **local SQLite database** is the system of record. History accumulates on this machine across successful collections. The UI reads from SQLite.
- The **preload bridge** exposes a narrow IPC surface from renderer to main.
- The **renderer** shows login status, data pages, and reports from a side menu. It does not receive ART passwords, one-time codes, or session cookies.

Collection happens when the owner signs in, and again on an in-session refresh. Review and analysis happen in the desktop app against SQLite.

### Collection cycle

Each successful collection uses the authenticated ART cookie session, fetches the current snapshot, classifies new transactions, writes a snapshot, and upserts ledger records. The first collection, and any later collection before statement history is stored, also reads older dated movements and opening and closing balances from annual and member statements. Later collections request recent transactions and unit prices, with a short overlap so late postings are not missed.

Collections also store daily public unit prices for the held options, RBA CPI tables, and RBA cash rates used by the charts.

Collections are idempotent. Replaying a window must not duplicate ledger rows. Transaction identity comes from ART’s own identifiers when present; otherwise from a stable hash of date, amount, type, and description.

If ART is unreachable, the app still opens on existing SQLite history and records that collection failed.

### Authentication

ART does not publish a member API. The app opens the official Member Online login in an Electron window. The owner completes member number or email, password, any Imperva or captcha check, and the 6-digit SMS or email code on ART’s own pages.

When Member Online reaches the signed-in account, the app keeps the cookie session in the main process and starts collection. Session cookies stay in an in-memory Electron session for the current app run. The next launch asks the owner to sign in again.

artmon does not type the password or one-time code, and it does not drive the login form with browser automation. Those values stay on ART’s pages and are not stored in SQLite, logs, or a local config file. The app does not read a mailbox, and it does not attempt to bypass ART’s authentication controls.

Portal backends can change without notice. The ART HTTP client is isolated behind a narrow interface so endpoint or payload drift is a contained change.

### Reading history

When the app starts, it opens the local database and presents whatever history is already in SQLite. Public CPI, cash-rate, and unit-price history can be downloaded without signing in to ART. After login, collection updates SQLite and the views query it again.

The side menu opens Data pages for the snapshot, ledgers, public history, export, and collection log, and Reports pages for the charts. Reports include unit prices, CPI-adjusted and cash-rate-adjusted unit prices and earnings, reconstructed portfolio value, and fees, contributions, tax, and withdrawals.

The Export page writes the selected date range from SQLite to an Excel workbook or a CSV archive. Performance, fees, and contributions stay in separate sheets or files. Amounts are written as decimal strings. Export reads the local database and does not need an ART session.

The SQLite file lives on the local machine, outside the repository, in the app’s user-data directory. A typical location is `~/Library/Application Support/artmon-desktop/artmon.sqlite` on macOS. Deleting the database removes local history.

The same directory holds `artmon.log`. The log records collection metadata, request paths, durations, counts, and error classes. It does not record passwords, one-time codes, cookies, session tokens, balances, TFNs, or raw authenticated response bodies.

## Data layout

SQLite holds the collected history the UI queries:

| Table | Contents |
| --- | --- |
| `snapshots` | One row per successful collection |
| `holdings` | Option, units, unit price, value, allocation per snapshot |
| `balance_history` | ART historical balances from Member Online and annual statement opening and closing balances |
| `unit_price_history` | Daily unit prices for held options |
| `cpi_history` | Monthly and quarterly all-groups CPI index values |
| `cash_rate_history` | Daily and monthly RBA cash rate targets |
| `cash_index_history` | Cash-rate index used to offset unit prices and earnings |
| `performance` | Performance ledger rows |
| `fees` | Fee ledger rows |
| `contributions` | Contribution ledger rows |
| `withdrawals` | Withdrawal ledger rows |
| `runs` | Collection run logs |

Keep performance, fees, contributions, and withdrawals in separate tables. Store money as `TEXT` decimal strings. Index ledger tables by `effective_date` and unique ledger `id`. Use UTC timestamps in `captured_at` and `posted_at`. If a correction is required, write a compensating record; do not rewrite history in place.

## Local development

Install and verify the local tools with `./scripts/setup-dev.sh`. The script prefers Homebrew for Node.js, npm, TypeScript, and GitVersion, then installs Electron with npm.

```bash
./scripts/setup-dev.sh
cd artmon-desktop
npm start
```

Use the **Debug artmon** run profile to launch a local debug session. That profile builds the app and starts Electron.

`npm test` covers classification, identity, parsing, money handling, history export, update-release parsing, and SQLite ingest/query logic. Those tests must not call ART, the live RBA tables, or GitHub. After UI changes, run the Electron app and exercise login, collection, the side menu, the affected data pages and reports, and a date-range change.

## Packaged builds

GitHub Actions builds installable Electron artifacts for macOS on Apple Silicon (`.dmg`, `arm64`) and Windows (NSIS `.exe`, `x64`). Successful `master` and `main` builds are published to [GitHub Releases](https://github.com/nuveon-consulting/artmon/releases/latest). Mac CI builds are signed with the Developer ID Application certificate stored in the repository Actions secrets `MAC_CSC_LINK` and `MAC_CSC_KEY_PASSWORD`. Windows CI builds are signed with the Authenticode certificate stored in the repository Actions secrets `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD`.

GitVersion calculates the build version from git history and release tags. The release pipeline stamps the packaged GitHub Release URL from the repository Actions variables `RELEASE_SERVER_URL` and `RELEASE_REPOSITORY`. A packaged app checks that URL for a newer version on launch, every 30 minutes while it is running, and when the window is focused. It verifies `SHA256SUMS` and can install the update. Unpackaged `npm start` builds do not check for updates.

Local packaging:

```bash
cd artmon-desktop
npm run pack:mac    # Apple Silicon Mac
npm run pack:win    # Windows x64, from a Windows machine
```

A local Windows pack signs when `WIN_CSC_LINK` points at the Authenticode `.pfx` and `WIN_CSC_KEY_PASSWORD` is that file’s password. Keep the certificate and password out of git.

Packaged output is written to `artmon-desktop/release/`. SQLite stays in the Electron user-data directory, outside the app bundle.

## Security and privacy

- Monitor only the account owner’s own ART membership.
- Keep ART credentials, cookies, and MFA codes out of git, logs, SQLite, and error reports.
- Keep the ART cookie session in the Electron main process. Enable `contextIsolation` and disable `nodeIntegration` in the renderer.
- Treat the local SQLite database as a sensitive financial record.
- Log collection metadata (counts, durations, error classes). Do not log response bodies that contain balances, TFNs, or personal details.
- Fail closed on authentication errors. Do not write a snapshot that looks successful after a failed login.
- Respect ART’s terms of use and rate limits. Collect when the owner signs in or refreshes, on a cadence measured in hours rather than seconds.

## Disclaimer

artmon is an independent personal tool. Australian Retirement Trust, Member Online, and related marks belong to their owners. Figures collected by artmon are for personal record-keeping and analysis. They are not financial product advice.

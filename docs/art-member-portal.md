# ART Member Online: discovered APIs and authentication

Discovery record for artmon. Observations were made on 29 December 2026 against the account owner’s own Member Online session.

This is an unofficial description of the backends that drive [Member Online](https://member.secure.australianretirementtrust.com.au/login). ART does not publish these APIs. Paths, payloads, and auth behaviour can change without notice.

No live member numbers, balances, names, contact details, cookies, tokens, or CSRF values are recorded here.

## Hosts and entry points

| Host | Role |
| --- | --- |
| `https://member.secure.australianretirementtrust.com.au` | Member Online shell, login, dashboard, investments, JSON APIs |
| `https://secure.australianretirementtrust.com.au` | Legacy Member Portal pages loaded in an iframe for transaction history |
| `https://www.australianretirementtrust.com.au` | Public ART site |
| `https://api.art.com.au/integration/publicweb/v1` | Public unit-price APIs used by ART’s published performance graphs |

Useful Member Online pages:

| Page | Path |
| --- | --- |
| Login | `/login` |
| Dashboard | `/` |
| Investments | `/your-account/investments` |
| Transaction history | `/your-account/transaction-history` |
| Statements and letters | `/your-account/statements-and-letters` |
| Concessional contributions | `/contributions/concessional-contributions` |
| Logout | `/logout` |

The transaction history page embeds:

```text
https://secure.australianretirementtrust.com.au/MemberOnline/MemberPortal/Account/TransactionSummary?accountCode=SOL
```

`SOL` was the observed product code for the Super Savings accumulation account.

## Authentication

### Observed login sequence

```mermaid
sequenceDiagram
  participant Browser
  participant MOL as MemberOnline
  participant MFA as AccountMfa

  Browser->>MOL: GET /login
  Note over Browser,MOL: Imperva bot check may run first
  Browser->>MOL: Submit verified email or member number
  Browser->>MOL: Submit password
  Browser->>MFA: POST /Account/SendCode
  MFA-->>Browser: One-time code by SMS or email
  Browser->>MFA: POST /Account/VerifyCode with 6-digit otp
  MOL-->>Browser: Session cookies, redirect to /
```

Observed login facts:

- First screen asks for verified email address or member number, then Continue.
- Login analytics on the dashboard recorded `method=password`.
- The account owner confirmed a one-time code was sent by SMS or email.
- Client code posts JSON to `/Account/SendCode` with `VerificationMode: "Email"` in the email path, and posts `/Account/VerifyCode` with a 6-digit numeric `otp`.
- After success, the browser lands on `/` with `#login-success` set to `true`.

The exact HTTP bodies for the password step were not captured in network logs. The sequence above combines the login form, owner confirmation, and the SendCode/VerifyCode client code.

### Session mechanism

Member Online uses a **cookie session**. It does **not** issue a refresh token for portal API access.

Evidence:

- Authenticated JSON calls succeed with browser cookies (`credentials: "include"` / `withCredentials: true`).
- Portal JavaScript does not send `Authorization: Bearer`.
- Portal JavaScript contains no `refresh_token`, `grant_type=refresh`, or `offline_access` usage.
- Session lifetime is extended with `GET /api/keepsessionalive`, which returned JSON string `"Success"`.
- After login, a ForgeRock/OpenAM-style session cookie named `iPlanetDirectoryPro` was visible to page JavaScript, along with `ahsid` and `ahrid`. Cookie values were not recorded.
- Imperva cookies such as `incap_ses_*` and `reese84` are also set. The first unauthenticated visit showed an Imperva “Pardon Our Interruption” interstitial.

The React bundle includes a ForgeRock SDK with OAuth path templates (`/oauth2/{realm}/access_token`, `/oauth2/{realm}/token/revoke`) and a `REFRESH_TOKEN` action name. That is library surface. During this session those OAuth token endpoints were not used to keep Member Online logged in.

### CSRF and required headers

Authenticated pages include a hidden `__RequestVerificationToken` field.

JSON POSTs observed from the portal send:

```text
content-type: application/json;charset=UTF-8
X-Requested-With: XMLHttpRequest
__RequestVerificationToken: <page token>
```

GET JSON calls used cookies and `Accept: application/json`.

### Session lifetime and re-auth

- The portal shows a session-expiry modal: “Your session is about to expire”.
- Unauthenticated error pages configured that modal with a 20 minute timeout and `logoutUrl: /logout`.
- Continue-session calls `GET /api/keepsessionalive`.
- On 29 December 2026, `GET /api/keepsessionalive` returned `"Success"` even on the unauthenticated login and Imperva challenge pages. Treat a signed-in Member Online URL plus a JSON dashboard read as the login check. Keep-alive alone is not proof of a member session.
- There is no refresh token. When the cookie session expires, artmon-desktop must ask the owner to log in again.
- MFA is still required. It is not bypassed.
- ART delivers the one-time code by SMS or email. The owner enters that code on ART’s login page.
- Imperva bot checks may also block non-browser clients.

Implications for artmon-desktop:

- Open the official login page in an Electron window so the owner can complete any Imperva or captcha check and the full login, including the one-time code.
- Do not drive that login with browser automation. ART denied a Chrome session that showed it was controlled by automated test software.
- Keep the session cookie jar in an in-memory Electron session for the current app run, never in snapshots, SQLite, or logs.
- Do not store passwords or codes.
- SMS and email delivery are both usable because the owner is present.
- On auth failure, a missing code, session expiry, or Imperva block, record a failed collection and return to login.
- Do not attempt to bypass MFA, Imperva, or other ART controls.

## Read APIs used by artmon

All paths below are on `https://member.secure.australianretirementtrust.com.au` unless noted. Successful JSON responses used `status: "success"` or `"Success"`.

### Account snapshot and dashboard

#### `GET /api/proxy/memberdashboard`

Feeds: snapshot, performance, contributions.

Observed fields:

- `membershipNumber`
- `preferredName`
- `investmentEarnings`, `investmentEarningsFromDate`, `investmentEarningsToDate`
- `contributions`, `contributionCap`
- `lastTransactions[]`: `accountName`, `accountNumber`, `productCode`, `transactionDate`, `transactionDescription`, `transactionAmount`, `transactionType`
- `memberNumbers[].accounts[]`: `accountName`, `accountNumber`, `productCode`, `accountType`, `balanceAmount`, `balanceDate`, `historicalBalances[]` (`balanceDate`, `balanceAmount`), branding fields, `bPayReference`

On 29 December 2026, `balanceDate` was `2026-12-23`. Earnings ran from `2025-12-24` to `2026-12-23`.

#### `GET /api/proxy/memberaccounts`

Feeds: snapshot.

Observed fields: `membershipNumber`, `age`, `hasReachedPreservationAge`, `accounts[]` with `accountName`, `accountNumber`, `productCode`, `accountType`, `dateJoinedAccount`, `balanceAmount`, `balanceDate`, flags such as `isDefinedBenefit`.

#### `GET /api/proxy/memberprofile`

Not required for ledgers. Contains personal profile data. Do not persist this payload.

### Holdings, unit prices, performance

#### `GET /api/proxy/memberinvestment`

Feeds: snapshot, performance.

Observed fields:

- `accounts[].balanceAmount`, `balanceDate`
- `accounts[].accountUnitHoldings[]`:
  - `investmentStrategyCode`, `investmentStrategyDescription`
  - `investmentOptionCode`, `investmentOptionDescription`
  - `numberOfUnits`, `marketValueAmount`
  - allocation percentages
  - `unitPrice.unitPriceDate`, `buyPrice`, `sellPrice`, `stockPrice`
  - `returns[]` (`period`, `return`)
  - `returnsDate`, `fytdAsAt`, `performanceAsAt`

On 29 December 2026, `balanceDate` and `unitPrice.unitPriceDate` were `2026-12-23`.

#### `GET /feature/investments/api/investmentdetails`

Feeds: snapshot, performance. This is the investments page API.

Observed fields:

- `investmentDetails.accounts[].investmentSummaries[]`: option `code`/`name`, `balance`, `units`, `sellPrice`, `percent`, `unitPriceDate`
- `investmentOptionsTotal.balanceAmount`, `totalAllocation`
- `assetMix[]`, `investmentStrategies[]`, `switchTransactions[]`
- `fundRebalanceFrequency`

`unitPriceDate` values were `2026-12-23T00:00:00`.

Member Online does not expose a daily unit-price history. Dashboard `historicalBalances[]` is a short annual series. Daily unit prices for a held option are published on ART’s public graphs and read APIs:

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/investment/unit-price/fund/effective-dates?fundCodes={code}&hasTenYearLimit=false` | Available date range for a public fund code |
| GET | `/investment/unit-price/history?fundCodes={code}&fromDate=&toDate=&pageSize=&pageNumber=` | Daily `buyPrice`, `sellPrice`, and `date` |

The member holding `investmentOptionCode` matched the public fund code for the observed Super Savings option. These public reads do not use the Member Online cookie session. artmon stores `sellPrice` as the unit price.

### Contributions

#### `GET /api/proxy/memberconscontributions?financialYear=YYYY-YYYY`

Feeds: contributions.

The concessional contributions page requested `financialYear=2026-2027`.

Observed fields:

- `totalAmount`, `contributionCap`, `difference`
- `contributions[]`: `description`, `amount`, `informationAsAt`, `displayOrder`, `reviewedNTC`

Observed `description` values:

- Employer contributions
- Salary sacrifice contributions
- Employer funded premiums
- Employer funded fees
- Other concessional contributions

This endpoint is a financial-year summary, not a dated transaction ledger.

### Transactions, fees, tax, insurance premiums

#### `POST /feature/transactions/api/gettransactionsummary`

Feeds: performance, fees, contributions, tax, insurance. This returns a **summary**, not line items.

Request body observed from the React client:

```json
{
  "memberNumber": "<member-number>",
  "accountCode": "SOL",
  "startDate": "YYYY-MM-DD",
  "endDate": "YYYY-MM-DD",
  "channelCode": "SVM",
  "transactionDisplayLevel": 1,
  "transactionFilterLevel": 1,
  "includeEmployer": false
}
```

The response is a list of `{ "Key", "Value" }` pairs, not a plain object. After decoding, observed fields were:

- `status`, `roleId`, `memberNumber`, `accountCode`, `fromDate`, `toDate`
- `canDisplayTransactions`, `isFormerDefinedBenefit`, `isDefinedBenefit`, `balanceDate`
- `accounts[].accountDetails.accountSummaryItems[]`: `transactionType`, `subAccount`, `amount`
- `accounts[].accountDetails.earningsInfo[]`
- `accounts[].accountDetails.openingBalanceInfo[]`
- `accounts[].accountDetails.closingBalanceInfo[]`
- `accounts[].transactionType[]`: `label`, `level2Descriptions[]`

Observed summary `transactionType` labels:

- Employer contributions
- Transfers and roll-ins
- Taxes
- Fees
- Insurance premiums
- Net investment earnings
- Opening balance
- Closing balance

`transactionDisplayLevel: 2` returned the same summary shape, not line items.

`GET /feature/transactions/api/gettransactionsummarycontent` returned HTTP 500 when called without the page’s expected context.

#### Transaction line items (HTML)

Line-item history is served by the legacy host as HTML, not JSON. The detail page is a POST form:

```text
POST https://secure.australianretirementtrust.com.au/MemberOnline/MemberPortal/Account/TransactionDetails
  formAction=
  accountCode=SOL
  typeCode=<code>
  dateRangeType=Custom
  fromDate=DD/MM/YYYY
  toDate=DD/MM/YYYY
  ShowInvestmentOptionDetail=false
```

A GET with ISO query dates returned the empty form, not line items. The form dates use `DD/MM/YYYY`. On 29 December 2026 the form rejected a `toDate` later than the last unit price update. Detail-table dates were observed as `DD Mon YYYY`, for example `15 Dec 2026`.

Observed `typeCode` values:

| Code | Label | artmon series |
| --- | --- | --- |
| `EMPCONTRIB` | Employer contributions | contributions |
| `LISCONTRIBUTION` | Low-income super contributions | contributions |
| `MEMCONTRIB` | Member contributions | contributions |
| `GOVCOCONTIB` | Government co-contributions | contributions |
| `SSCONTRIB` | Salary sacrifice contributions | contributions |
| `SUPATO` | Superannuation guarantee payments from the ATO | contributions |
| `STRANSFER` | Transfers and roll-ins from other funds | contributions |
| `SINSPROC` | Insurance proceeds | other |
| `SFEE` | Fees | fees |
| `SINSPREM` | Insurance premiums | fees |
| `STAX` | Tax | tax |
| `SWITHDRAW` | Withdrawals and roll-outs to other funds | other |
| `SADDITIONAL` | Additional items | other |

The fees detail table columns were Date, Description, Amount. Observed fee descriptions included `Administration fee - Flat fee` and `Administration fee - Percentage fee`.

Date-range presets on the summary page: Current financial year, Last financial year, Last 6 months, Since 01 July 2025, Custom. The page states that only the current and last financial years are available online; older history is in statements.

artmon-desktop parses this HTML for recent line items. Older dated contributions, contributions tax, administration fees, and insurance premiums are read from statement PDFs.

### Statements and letters

The statements page embeds the legacy list:

```text
GET https://secure.australianretirementtrust.com.au/MemberOnline/MemberPortal/Member/Statements?ItemsPerPage=&Page=&OnlineDocumentTypeFilter=Statement&accountCode=SOL
```

Each statement row includes an issued date, a description, a file type, and a download link:

```text
GET https://secure.australianretirementtrust.com.au/MemberOnline/MemberPortal/Document/Download?documentId=&isCdmsDocument=True
```

Annual Statement, Member Statement, and Annual statement notification PDFs contain the older history. Observed statement layouts list employer contributions with a received date, contribution amount, and contribution tax, plus monthly or annual administration fees and insurance premiums. Recent ART annual statements also show a starting balance on 1 July, a finishing balance on 30 June, and the same balances in the account summary. Older statements may label those figures as opening balance and closing balance. Statement PDFs are parsed in memory and are not stored in SQLite. Live document ids and statement contents are not recorded here.

### Other authenticated endpoints seen

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/proxy/memberinsurance` | Cover and premium schedule. Useful for expected insurance fees, not a posted ledger. |
| GET | `/api/proxy/membermessagescount` | Message count only. |
| GET | `/api/keepsessionalive` | Session keep-alive. |
| GET | `/logout` | Ends the session. |

Write APIs for switches, nominations, and insurance changes exist in the React bundle and are out of scope.

## Field mapping to artmon series

| ART source | artmon series |
| --- | --- |
| `balanceAmount`, `balanceDate`, `historicalBalances[]`, unit holdings, unit prices, `investmentEarnings`, `Net investment earnings` | performance / snapshot |
| Public daily unit-price history for held option codes | unit prices chart |
| `SFEE`, Administration fee descriptions, summary `Fees` | fees |
| `SINSPREM`, summary `Insurance premiums` | fees |
| `EMPCONTRIB`, `SSCONTRIB`, `MEMCONTRIB`, `GOVCOCONTIB`, `LISCONTRIBUTION`, `SUPATO`, `STRANSFER` | contributions |
| `STAX`, summary `Taxes`, contributions-tax level-2 labels | tax |
| Annual and member statement PDFs | older contributions, tax, fees, insurance, and opening and closing balances |
| `memberconscontributions` descriptions | contributions summary, not a substitute for dated ledger rows |

Dashboard `lastTransactions[].transactionType` was numeric. Prefer the transaction-history type codes and descriptions for classification.

## Balance freshness

These screens show the latest valued balance ART has published. They are not intra-day.

On 29 December 2026:

- Dashboard `balanceDate`: `2026-12-23`
- Investment `unitPriceDate`: `2026-12-23`
- Transaction summary closing balance date: `2026-12-23`

23 December 2026 was the last business day before the Christmas break. artmon snapshots should store `balanceDate` and `unitPriceDate`. A later collection can repeat the same balance until ART publishes the next unit price.

## Gaps and open questions

- Password-step request URL and body were not captured in network logs. Rediscover that step through the desktop login flow, with the owner present.
- Whether `/Account/SendCode` can also use SMS (`VerificationMode` other than `Email`) was not confirmed.
- No JSON line-item transaction API was confirmed; line items were HTML on `secure.australianretirementtrust.com.au`.
- Cookie flags (`HttpOnly`, `Secure`, `SameSite`) were not fully enumerated. `iPlanetDirectoryPro` was visible to `document.cookie` after login.
- Headless Chrome and visible Puppeteer Chrome were both denied by ART. Visible Puppeteer Chrome showed “Chrome is being controlled by automated test software” and ART’s page “Sorry, you can’t access our website right now.” Imperva behaviour for a non-automated Electron login window still needs a live check with the owner present.
- `GET /api/feature/mfa/config` returned 404 when fetched directly; the session-expiry markup referenced that path as `continueUrl`.

## Safety

- Use only the account owner’s own membership.
- Do not commit credentials, cookies, CSRF tokens, HAR files, or raw authenticated responses.
- Do not log balances, member numbers, TFNs, or contact details.
- Treat these endpoints as unstable and unofficial.

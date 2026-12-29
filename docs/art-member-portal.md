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

Useful Member Online pages:

| Page | Path |
| --- | --- |
| Login | `/login` |
| Dashboard | `/` |
| Investments | `/your-account/investments` |
| Transaction history | `/your-account/transaction-history` |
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
- There is no refresh token. When the cookie session expires, artmon-svc must log in again.
- MFA is still required. It is not bypassed.
- If ART delivers the one-time code by email, artmon-svc can complete MFA unattended by reading the owner’s configured target mailbox.
- The mailbox reader accepts a message only when sender, subject, body, and sent time all match, and the sent time falls in a short window after the login challenge.
- SMS delivery cannot be completed unattended.
- Imperva bot checks may also block non-browser clients.

Implications for artmon-svc:

- Cache only a short-lived session cookie jar if needed, encrypted, never in snapshots or logs.
- Prefer email delivery of the ART one-time code so cron runs can finish MFA.
- Extract the code from the matching email, submit it, and discard it. Do not store codes or message bodies.
- On auth failure, SMS-only MFA, or a missing email code, write a failed run log and wait for the owner to re-authenticate.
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

Line-item history is served by the legacy host as HTML, not JSON:

```text
GET https://secure.australianretirementtrust.com.au/MemberOnline/MemberPortal/Account/TransactionDetails
  ?accountCode=SOL
  &fromDate=YYYY-MM-DD
  &toDate=YYYY-MM-DD
  &typeCode=<code>
  &pageSize=20|50|100|0
  &page=<n>
```

`pageSize=0` is the “All” pager option.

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

A later artmon-svc client will need either to parse this HTML or find a JSON equivalent. No JSON line-item endpoint was confirmed in this iteration.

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
| `balanceAmount`, `balanceDate`, unit holdings, unit prices, `investmentEarnings`, `Net investment earnings` | performance / snapshot |
| `SFEE`, Administration fee descriptions, summary `Fees` | fees |
| `SINSPREM`, summary `Insurance premiums` | fees |
| `EMPCONTRIB`, `SSCONTRIB`, `MEMCONTRIB`, `GOVCOCONTIB`, `LISCONTRIBUTION`, `SUPATO`, `STRANSFER` | contributions |
| `STAX`, summary `Taxes`, contributions-tax level-2 labels | tax |
| `memberconscontributions` descriptions | contributions summary, not a substitute for dated ledger rows |

Dashboard `lastTransactions[].transactionType` was numeric. Prefer the transaction-history type codes and descriptions for classification.

## Balance freshness

These screens show the latest valued balance ART has published. They are not intra-day.

On 29 December 2026:

- Dashboard `balanceDate`: `2026-12-23`
- Investment `unitPriceDate`: `2026-12-23`
- Transaction summary closing balance date: `2026-12-23`

23 December 2026 was the last business day before the Christmas break. artmon snapshots should store `balanceDate` and `unitPriceDate`. A later poll can repeat the same balance until ART publishes the next unit price.

## Gaps and open questions

- Password-step request URL and body were not captured in network logs.
- Whether `/Account/SendCode` can also use SMS (`VerificationMode` other than `Email`) was not confirmed.
- No JSON line-item transaction API was confirmed; line items were HTML on `secure.australianretirementtrust.com.au`.
- Cookie flags (`HttpOnly`, `Secure`, `SameSite`) were not fully enumerated. `iPlanetDirectoryPro` was visible to `document.cookie` after login.
- Imperva behaviour for a non-browser Worker client is unknown and must be treated as a blocker until tested carefully with the owner present.
- Email OTP retrieval depends on ART continuing to send a filterable message to the configured target mailbox. SMS delivery remains unattended-incompatible.
- `GET /api/feature/mfa/config` returned 404 when fetched directly; the session-expiry markup referenced that path as `continueUrl`.

## Safety

- Use only the account owner’s own membership.
- Do not commit credentials, cookies, CSRF tokens, HAR files, or raw authenticated responses.
- Do not log balances, member numbers, TFNs, or contact details.
- Treat these endpoints as unstable and unofficial.

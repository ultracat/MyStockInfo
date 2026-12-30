# @ultracat/korea-broker-api

[한국어](README.md) | English

An **unofficial** TypeScript library for Korean brokerage Open APIs. It **reads** accounts, holdings, trade history, quotes and dividend source data (there is no order API).

- Zero runtime dependencies (Node's built-in `fetch` and `node:crypto`), **Node.js 22 or later**, CommonJS with type definitions (`.d.ts`)
- Handles each broker's different authentication, token-issuance limits, rate limits, pagination and number formats internally, and returns the same shape through a common `BrokerAdapter`
- Compares against the official specs every week and flags changes (`spec/` in the repository, [spec-watch notes](notes/명세감시.en.md))

## Supported brokers and verification status

| Broker | id | Accounts, holdings, trade history | Verification status |
|---|---|---|---|
| Toss Securities | `toss` | ✅ | Verified against the live server |
| Korea Investment & Securities (KIS), domestic | `kis` | ✅ | Verified against the live server |
| Korea Investment & Securities (KIS), US | `kis` | ✅ | Request format checked only — **not verified with real data** |
| NH Investment & Securities (NH, Namuh) | `nh` | ✅ (including paper trading) | Request format checked only — **not verified with real data** |
| Kiwoom Securities | `kiwoom` | ✅ | **Not tried with real keys** (tested only against the official spec examples) |
| LS Securities | `ls` | ✅ | **Not tried with real keys** |
| DB Securities | `db` | ✅ | **Not tried with real keys** |
| KB Securities | `kb` | Holdings and trade history (one account) | Verified against the live server (not yet with an account that has holdings and trades) — via the `kb` functions, not a `BrokerAdapter` |

Confirming any of these with real keys would help a lot — see [CONTRIBUTING.md](CONTRIBUTING.md).

**Real (production) app keys only** — paper-trading app keys don't work (KIS and Kiwoom use separate paper-trading servers that this library doesn't call; LS and DB haven't been checked).
NH paper-trading accounts are listed with a real app key via `listAccounts({ includePaper: true })` (`paper: true`).

### Where to get keys (official developer portals)

| Broker | Portal | Notes |
|---|---|---|
| Toss Securities | https://developers.tossinvest.com | Keys are issued in the Toss Securities web trading system (WTS) under settings > Open API; allowed IPs are registered on the same screen |
| KIS | https://apiportal.koreainvestment.com | |
| NH Investment & Securities | https://www.nhplug.com | |
| Kiwoom Securities | https://openapi.kiwoom.com | Register the IPs of the machines you'll call from |
| LS Securities | https://openapi.ls-sec.co.kr | |
| DB Securities | https://openapi.dbsec.co.kr | |
| KB Securities | https://openapi.kbsec.com | |

## Documentation

- **[Try it with your own keys first](docs/try.en.md)** — check that your keys work before wiring them into an app: run `npm run try -- <broker>` in a clone of the repository, or install the npm package and run a single script
- **[Developer guide](docs/usage.en.md)** — `configureBrokers`, `BrokerAdapter`, per-broker functions, error handling, constraints and testing

## Installation

```bash
npm install @ultracat/korea-broker-api
```

## Usage

Call `configureBrokers` **once**, before any broker function, to supply credentials and token stores.
The examples assume top-level `await` in ESM (`.mjs`, `.mts` or `"type": "module"`) — if you compile to CommonJS, wrap them in `async function main() { … }`.

```ts
import { configureBrokers, getAdapter } from '@ultracat/korea-broker-api';
import { createEncryptedFileStore, createPlainFileStore } from '@ultracat/korea-broker-api/stores';

const creds: Record<string, Record<string, string>> = {
  kis: {
    appKey: process.env.KIS_APP_KEY!,
    appSecret: process.env.KIS_APP_SECRET!,
    accountNumber: '12345678', // fake value — first 8 digits of the account number (CANO)
    accountProductCode: '01',
  },
};

configureBrokers({
  credentials: {
    get: async (broker) => creds[broker] ?? null,
    has: (broker) => broker in creds,
  },
  // Tokens are encrypted to files — the key is 32 bytes (a Buffer or a base64 string)
  secretStore: createEncryptedFileStore({ dir: './tokens', key: process.env.TOKEN_KEY! }),
  // Caches that can simply be refetched (market holidays, etc.) — not secret, so plaintext
  cacheStore: createPlainFileStore({ dir: './cache' }).cacheStore,
});

const kis = getAdapter('kis');
const [account] = await kis.listAccounts();
if (!account) throw new Error('no kis credentials');
const portfolio = await kis.getPortfolio(account.id); // this is where wrong keys show up (see listAccounts below)
console.log(portfolio.positions.length);
```

- The credential fields each broker needs are in `CREDENTIAL_FIELDS[broker]` (you can build an input form from it).
- For KIS and DB, `listAccounts` **does not call the broker** — it echoes the account from the credentials (KIS returns `[]` without credentials; DB returns its single account even without them).
  Check connectivity with `getPortfolio`.
- Per-broker functions are available two ways: as a namespace (`import { toss } from …` → `toss.fetchTossPrices`) or by their plain names (`fetchTossPrices`).
- A second entry point, `@ultracat/korea-broker-api/util`, provides Korean dates (`kstToday`, `kstMonthsAgo` and friends), log redaction (`redactText`, `shapeForLog`) and `fetchWithTimeout`.
- Any other deep path (`…/dist/…`) is blocked by `exports`.
- The JSDoc in the type declarations (`.d.ts`) that your editor shows starts with an English paragraph, with the Korean original below it.

### Token stores

- `createEncryptedFileStore({ dir, key })` — AES-256-GCM (a random IV per file, authentication tag verified), files 0600, atomic writes. The folder is created 0700 only if it doesn't exist (an existing folder's permissions are left alone).
  The key is 32 bytes, as a Buffer or a **standard base64** string — if you read it from a file, trim the trailing newline (`.trim()`). A missing key or a key that is not 32 bytes is an error (it never silently falls back to plaintext). If the key changed or a file is corrupted, it is treated as "no token" and a new one is issued (a warning is logged; the value is never printed).
  - Generate a key: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
  - **Keep the key in an environment variable or a secrets manager — not next to the token files.**
- `createPlainFileStore({ dir })` — **plaintext**. Provides a `secretStore` for testing and development and a `cacheStore` for caches.
- You can also write your own: `secretStore(fileName)` returns `{ read(): Promise<T|null>, write(v): Promise<void>, remove(): void | Promise<void> }`, and `cacheStore(fileName, initial)` returns `{ read(): T, write(v): void }`.

## ⚠ Things to know

- **`configureBrokers` is process-global** — calling it again means the last values win, and one process cannot use two accounts of the same broker at once.
  If a process ends up with two copies of this package (duplicated dependencies), the configuration is split between them.
- **Token constraints** (broker rules):
  - Toss Securities allows **one valid token per account** — using the same account from another program (for example another app) at the same time makes each one revoke the other's token.
    This library does not persist Toss tokens, so it **fetches a new one every time the process starts**.
  - KIS limits **token issuance to once per minute** (`EGW00133`) and asks you not to reissue tokens (valid for about 24 hours) often — always use a persistent token store.
  - NH Investment & Securities **sends the account holder a security notification every time a new token is issued**.
  - Kiwoom only accepts IPs registered in its portal. If the token-issuing IP differs from the request IP (error 8010), the token is reissued once automatically; if it keeps failing, check the IP registration in the portal.
  - DB Securities limits **token issuance to once per minute** (per its official guide — not yet confirmed with real keys). Reissuing within the validity period returns the same token.
- **Rate limits** differ by broker and API (1 to 20 requests per second); requests are queued internally, and rate-limit responses are backed off and retried. For brokers that report limits in response headers (Toss), those values are used.
- Query results are cached briefly — 5 seconds by default; 30 seconds for holdings, cash balances, exchange rates and most trade histories (Toss and KIS domestic trade history: 5 seconds);
  1 hour for cash-flow summaries (Toss, NH); account lists 30 seconds to 1 hour depending on the broker (NH 10 minutes, Kiwoom 1 hour). Some quote and extra lookups use their own durations.
  Pass `{ forceRefresh: true }` to fetch fresh data. The KB functions are not cached and take no `forceRefresh`.
- When pagination hits the page cap (200), it **throws an error** (Toss, KIS, NH, Kiwoom, LS, DB, including the KIS domestic balance) — it never returns a truncated list as if it were complete.
  If the same cursor comes back, Toss and KIS throw, while NH, Kiwoom, LS and DB stop there (the same as NH's official SDK — it may be the normal end signal; not yet confirmed with real keys).
  The KIS dividend schedule (`fetchKisDividendSchedule`) has no continuation key in its responses, so it throws at 10 pages — shorten the period or pass a symbol.
  **KB Securities trade history fetches a single page and throws `KbHasMorePagesError` (`from`, `to`) if a next page exists** (pagination not implemented — split the period and query again,
  [developer guide](docs/usage.en.md#kb-securities)). Ledger rows that aren't trades (deposits, withdrawals, etc.) are skipped. If a KB response has no result (`dataBody`), it throws instead of returning an empty list.
- If only the overseas query fails, `getPortfolio` returns the domestic part with `failedMarkets: ['US']` (KIS, NH, Kiwoom, LS, DB). For KIS, NH and DB, `getTradeHistory`
  returns domestic trades only when the overseas part fails — pass the `onFailedMarkets` option to be told (called with `['US']`; a warning is logged too).
- **Logging**: the library writes `console.warn`, `console.error` and `console.debug` itself (prefixed like `[kis]` or `[toss]`; responses are logged only as shapes without values, and long digit runs in error text are masked).
  There is no logger injection yet.
- **Strings the library returns are in Korean** — adapter `displayName`, `CREDENTIAL_FIELDS[].label`, `BrokerCredentialsMissingError.label`/`fields`, `BrokerAccount.accountType` (use `paper` to detect paper trading), error messages and log lines.
  For an English UI, build your own text from the `broker` ids and the field `key`s ([developer guide](docs/usage.en.md#returned-text-is-in-korean)).
- Toss amount fields are strings in the raw API, but this library returns them as numbers. Dividend amounts are **after tax**, and `tax` is the withholding tax.
- **Test-only exports**: `resetBrokersConfigForTest`, `setNhMaxPagesForTest` and `setDefaultFetchTimeoutForTest` (`/util`) exist for tests and are **outside the semver guarantee**.
- While on 0.x, a minor version may contain breaking changes — see [CHANGELOG.en.md](CHANGELOG.en.md).
- The **`@ultracat/source`** export condition in `package.json` is for development setups that use this repository's source directly as a workspace (the npm package ships no source, so it has no effect there).
  Regular users don't need to care about it.

## Live-server checks (from the repository)

These are development tools that run from this repository and are not in the npm package. They call **read-only APIs only** and never print account numbers, amounts or holdings (only field names, counts, summary texts and ratios).

```bash
npm ci && npm run build
export KBA_TOKEN_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")  # changing it every time forces new tokens — keep it fixed
export KBA_KIS_APPKEY=... KBA_KIS_APPSECRET=... KBA_KIS_ACCOUNTNUMBER=12345678 KBA_KIS_ACCOUNTPRODUCTCODE=01
npm run check:kis            # add -- --record to save the response shape (no values) to spec/snapshots/kis-live.json
```

- Credentials come from environment variables `KBA_<BROKER>_<FIELD>` (the field is the `CREDENTIAL_FIELDS` key in upper case) or from `live-check.credentials.json` at the repository root
  (e.g. `{ "kis": { "appKey": "...", "appSecret": "...", "accountNumber": "12345678", "accountProductCode": "01" } }` — it is gitignored).
- Tokens are stored encrypted in `.live-check/tokens/`. Because of the token constraints above, we recommend **an app key separate from your other programs**. The Toss check asks for confirmation before it starts.
- The NH, Kiwoom, LS and DB checks also print **counts per summary text** (the broker's transaction description, 적요) to confirm how buys, sells and dividends are recognized. The texts are printed as the broker sends them — read them once before pasting the output into an issue.

## Development

```bash
npm ci
npm run verify       # before a PR — the same checks as CI (build, lint, typecheck:test, test, generated types up to date, kis:verify --offline, package verification; not npm audit) + pre-publish checks
npm run smoke:pack   # package only: install the npm pack output into an empty project and check require, import and types
npm run try -- kis   # try it with your own keys (docs/try.en.md)
npm run spec:check   # compare against the latest official specs
```

Tests run against fake servers, so no real keys are needed. For structure and pitfalls, see [CLAUDE.md](CLAUDE.md) and `notes/`.

## Security

Report vulnerabilities privately through GitHub, not in a public issue — see [SECURITY.md](SECURITY.md). It also describes what token files contain and where credentials are sent.

## License

The code is [MIT](LICENSE). However, `spec/snapshots/`, `spec/kis-catalog.json` and `test/fixtures/*-spec-examples.json` in the repository are excerpts from each broker's official documentation and specs;
they are **not covered by the MIT license**, and the rights belong to the respective brokers ([NOTICE](NOTICE)). These materials are not included in the npm package.

## Disclaimer

- This is not an official product of any brokerage and is not affiliated with any of them. To use a broker's API, follow that broker's terms of service.
- The accuracy of query results is not guaranteed. **This is not investment advice**, and you are responsible for any decisions made using this library.

# Developer guide

[한국어](usage.md) | English

How to add `@ultracat/korea-broker-api` to your app (a Node.js server, a desktop app's main process, a CLI, etc.).
To check your own keys before wiring it in, see [try.en.md](try.en.md).

- [Installation and minimal example](#installation-and-minimal-example)
- [configureBrokers — passing credentials and stores](#configurebrokers--passing-credentials-and-stores)
- [BrokerAdapter — common queries across brokers](#brokeradapter--common-queries-across-brokers)
- [KB Securities](#kb-securities)
- [Broker-specific functions](#broker-specific-functions)
- [Returned text is in Korean](#returned-text-is-in-korean)
- [Error handling](#error-handling)
- [Caching and refetching](#caching-and-refetching)
- [Constraints you must know](#constraints-you-must-know)
- [In your app's tests](#in-your-apps-tests)
- [/util — dates, log redaction, timed requests](#util--dates-log-redaction-timed-requests)
- [API reference](#api-reference)

## Installation and minimal example

```bash
npm install @ultracat/korea-broker-api
```

Node.js 22 or later, no runtime dependencies. CommonJS + type definitions (`.d.ts`); it can also be loaded with `import` from ESM.
**Do not use it in the browser** — it would expose your app key and secret, and the broker APIs do not allow CORS. Call it from the server side.
The examples assume top-level `await` in ESM (`.mjs`/`.mts` or `"type": "module"`) — if you compile to CommonJS, wrap them in `async function main() { … }`.
For TypeScript `moduleResolution`, `node16`, `nodenext` or `bundler` is recommended (the older `node10` also finds the types for all three entry points (`.`, `/util`, `/stores`)).
TypeScript users should also install `@types/node` (`npm install -D @types/node`) — the type definitions use Node's `Buffer`, `RequestInit`, `URL` and `Response` (so they check even without `skipLibCheck`).

```ts
import { configureBrokers, getAdapter } from '@ultracat/korea-broker-api';
import { createEncryptedFileStore, createPlainFileStore } from '@ultracat/korea-broker-api/stores';

configureBrokers({
  credentials: {
    get: async (broker) => (broker === 'kis'
      ? { appKey: process.env.KIS_APP_KEY!, appSecret: process.env.KIS_APP_SECRET!, accountNumber: '12345678', accountProductCode: '01' }
      : null),
    has: (broker) => broker === 'kis',
  },
  secretStore: createEncryptedFileStore({ dir: './data/tokens', key: process.env.TOKEN_KEY! }),
  cacheStore: createPlainFileStore({ dir: './data/cache' }).cacheStore,
});

const kis = getAdapter('kis');
for (const account of await kis.listAccounts()) {
  const p = await kis.getPortfolio(account.id);
  console.log(account.id, p.positions.length, p.totalMarketValueKrw);
}
```

## configureBrokers — passing credentials and stores

Call it **once** before calling any broker function. Calling a broker function before configuration throws `BrokersNotConfiguredError`.
The library does not know where your keys and tokens live — you pass in three things.

| Item | Shape | Purpose |
|---|---|---|
| `credentials.get(broker)` | `Promise<Record<string,string> \| null>` | Credentials for that broker. `null` if none |
| `credentials.has(broker)` | `boolean` (sync) | Used by `adapter.isConfigured()` |
| `secretStore(fileName)` | `{ read(): Promise<T\|null>, write(v): Promise<void>, remove(): void \| Promise<void> }` | **Token** storage — must be persistent and secret |
| `cacheStore(fileName, initial)` | `{ read(): T, write(v): void }` | Caches that can be refetched (market holidays, etc.) — plain text is fine |
| `tokenRevocation` (optional) | `Partial<Record<ApiBrokerId, 'reissue' \| 'throw'>>` | Per-broker policy for a token rejected before its expiry — `'reissue'` for all when absent ([below](#token-revocation-policy--tokenrevocation)) |
| `fetch` (optional) | `typeof fetch` | HTTP implementation for every request the library makes (e.g. a native HTTP client in a WebView) — `globalThis.fetch` when absent. An implementation that ignores the time-limit `signal` loses the time limit |

### Credential fields

Each broker needs different values. They are defined in `CREDENTIAL_FIELDS[broker]` — `key`, `label`, `secret` (whether it is secret), `placeholder`, `kind: 'account'` (account-number-like fields).
If you render your input form from this array, you won't need to change form code when brokers are added.

```ts
import { CREDENTIAL_FIELDS } from '@ultracat/korea-broker-api';
for (const f of CREDENTIAL_FIELDS.toss) console.log(f.key, f.label, f.secret ? '(secret)' : '');
// clientId Client ID / clientSecret Client Secret (secret)
```

The list of values per broker is also in [the table in try.en.md](try.en.md#3-run).

### Token store

- `createEncryptedFileStore({ dir, key })` — AES-256-GCM, files 0600, atomic writes. The folder is created 0700 only if it doesn't exist (an existing folder's permissions are left alone).
  The key is 32 bytes (a Buffer or a **standard base64** string) — if you read it from a file, trim the trailing newline (`.trim()`).
  If the key has changed or a file is corrupted or tampered with, it is treated as "no token" and a new one is issued (a warning is logged; values are never printed).
  To create a key: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` — **do not keep the key next to the token files** (use an environment variable, the OS keychain, or a secrets manager).
- `createPlainFileStore({ dir })` — plain text. A `secretStore` for tests and development, and a `cacheStore` for caches.
- You can also write your own (a database, a keychain, etc.). If saving (`write`) fails, the library logs a warning and keeps using the in-memory token for the rest of the run (no reissue — at most one extra issuance on the next run).
  Token file names are `<broker>-token.json` — changing the storage location means fetching new tokens (see constraints below), so pick one and keep it.
  Toss Securities tokens are not stored (a new one is fetched each time the process starts — see constraints below).

When credentials change, discard that broker's tokens and caches: `await invalidateBrokerTokens(broker)` (async — it awaits the store's `remove()` and rethrows its error; cached responses are dropped before that).

### Token revocation policy — tokenRevocation

When one key is used in several places (another device or process), some brokers kill the other place's token the moment one side issues a new one (Toss Securities).
The default (`'reissue'`) issues a new token and retries on a rejection (401, etc.), as before — so the two places keep killing each other's tokens.
With `'throw'`, **a rejection of a token that has not expired yet** throws `BrokerTokenRevokedError` (`broker`) instead of issuing.

- After that, calls for that broker throw the same error right away, without reading credentials or touching the network (requests rejected at the same time all get the same error).
- To reconnect, `await invalidateBrokerTokens(broker)` — it clears the revoked state and the next call issues a new token. Call it when the user asks (calling it right away pushes the other place out).
- A rejection after our own expiry time is a real expiry and is reissued regardless of the policy.
- The policy is read on every call — calling `configureBrokers` again takes effect immediately. Brokers not listed use `'reissue'`.

```ts
import { configureBrokers, getAdapter, invalidateBrokerTokens, BrokerTokenRevokedError, type BrokerDeps } from '@ultracat/korea-broker-api';

declare const deps: Omit<BrokerDeps, 'tokenRevocation'>; // credentials, secretStore and cacheStore from above
declare function askReconnect(): Promise<boolean>; // your app's prompt — "Disconnected because it is in use elsewhere. Reconnect?"

configureBrokers({ ...deps, tokenRevocation: { toss: 'throw' } });
try {
  await getAdapter('toss').listAccounts();
} catch (err) {
  if (err instanceof BrokerTokenRevokedError && (await askReconnect())) await invalidateBrokerTokens(err.broker);
  else throw err;
}
```

## BrokerAdapter — common queries across brokers

`getAdapter(broker)` gives the same shape for Toss Securities, Korea Investment & Securities (KIS), NH Investment & Securities (NH), Kiwoom Securities, LS Securities and DB Securities (`broker`: `'toss' | 'kis' | 'nh' | 'kiwoom' | 'ls' | 'db'`).
The `ApiBrokerId` type also includes `'kb'`, but KB Securities has no adapter, so `getAdapter('kb')` throws — use the [KB Securities](#kb-securities) functions below.

| Method | Returns |
|---|---|
| `isConfigured()` | Whether credentials exist (sync) |
| `listAccounts({ includePaper? })` | `BrokerAccount[]` — `id` (pass to other methods), `accountNumber`, `accountType` (the broker's display text, in Korean), `paper` |
| `getPortfolio(accountId)` | `PortfolioOverview` — totals (KRW and USD), cash balance, `positions: HoldingPosition[]`, and `failedMarkets` if some markets failed |
| `getTradeHistory?(accountId, { from, to })` | `TradeRecord[]` — dates are `YYYY-MM-DD` (inclusive range). `settlementDate` and `filledAt` (fill time) are set only when the response states it (Toss for now). The method is absent for brokers that don't support it |
| `getExchangeRate?(base, quote)` | `ExchangeRate` — only brokers that provide it |
| `isPaperAccount?(accountId)` | Whether it is a paper-trading account (NH) |

Values to know:
- Amounts are numbers (converted to numbers even for brokers that send strings). Amounts in `HoldingPosition` are in that stock's currency (`currency`).
- `previousClose` (previous close) and `dailyProfitLossAmount` (the day's P/L as the broker reports it) are optional — filled only for brokers whose holdings response carries the value
  (Toss: daily P/L; KIS domestic: previous close). Otherwise they are `undefined`/`null`; don't fill them by guessing.
- `profitLossRate` is a ratio — `0.1077` = 10.77%.
- **If `failedMarkets` is present, the result is partial** (e.g. domestic succeeded, overseas holdings failed → `['US']`). If you store results, do not delete existing records for that market —
  it must not be read as "all US stocks were sold".
- Paper-trading accounts (NH) are only returned with `listAccounts({ includePaper: true })` and have `paper: true`. Exclude them from real asset totals. Detect paper trading with `paper`, not the `accountType` text.
- For KIS and DB, `listAccounts` **does not call the broker** — it echoes the account from the credentials (KIS returns `[]` without credentials; DB returns its single account even without them).
  Check that the keys work with `getPortfolio`.
- If only the overseas query fails, `getPortfolio` adds `failedMarkets: ['US']` (KIS, NH, Kiwoom, LS, DB). For KIS, NH and DB, `getTradeHistory` returns domestic trades only
  when the overseas part fails. To detect a partial result, use `getTradeHistory(accountId, range, { onFailedMarkets: (markets) => … })` — it is called once with `['US']` (never for a complete result).

## KB Securities

At KB Securities the app key is bound to a single account and there is no account-list API, so it is not a `BrokerAdapter`. Use the functions.

```ts
import { kb } from '@ultracat/korea-broker-api';
if (kb.isKbConfigured()) {
  const positions = await kb.fetchKbPortfolio();                       // HoldingPosition[]
  const trades = await kb.fetchKbTradeHistory('2026-01-01', '2026-01-31'); // TradeRecord[]
  const accountId = await kb.getKbLinkedAccountId();                   // accountId from the credentials (for display)
}
```

Trade history fetches one page at a time (continuation is not implemented). If a next page exists, it throws `KbHasMorePagesError` (`from`, `to`) instead of returning a truncated list — split the period and call again.

```ts
import { fetchKbTradeHistory, KbHasMorePagesError, type TradeRecord } from '@ultracat/korea-broker-api';
import { addDays } from '@ultracat/korea-broker-api/util';

async function kbTrades(from: string, to: string): Promise<TradeRecord[]> {
  try {
    return await fetchKbTradeHistory(from, to);
  } catch (err) {
    if (!(err instanceof KbHasMorePagesError) || from === to) throw err;
    const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
    const mid = new Date((ms(from) + ms(to)) / 2).toISOString().slice(0, 10); // halve the period
    return [...(await kbTrades(from, mid)), ...(await kbTrades(addDays(mid, 1), to))];
  }
}
```

The KB functions are not cached and take no `forceRefresh`. If a response has no result (`dataBody`) — an error envelope — they throw instead of returning an empty list.

## Broker-specific functions

Queries outside the common adapter (quotes, daily candles, dividend source data, stock info, etc.) use broker-specific functions. Both styles work.

```ts
import { kis, fetchKisDomesticPrice } from '@ultracat/korea-broker-api';
const a = await kis.fetchKisDomesticPrice('005930');  // namespace
const b = await fetchKisDomesticPrice('005930');      // plain name (broker prefix avoids collisions)
```

To see which functions exist, use editor autocompletion (`toss.`, `kis.`, …) or the `.d.ts` files. They include each function's parameter and return types.

## Returned text is in Korean

Strings the library returns are in Korean: the adapter's `displayName`, `CREDENTIAL_FIELDS[].label`, `BrokerCredentialsMissingError.label`/`fields`,
`BrokerAccount.accountType` (use `paper` to detect paper trading), error messages, and log lines. (The JSDoc in the `.d.ts` files — what your editor shows on hover — is English first, with the Korean original below.) For an English UI, build your own text from the `broker` ids (`'toss'`, `'kis'`, …) and the field `key`s in `CREDENTIAL_FIELDS`
(for example, map `'kis'` to "Korea Investment & Securities" and `appKey` to "App key" in your own code) — as the example below does.

## Error handling

| Error | When | What to do |
|---|---|---|
| `BrokersNotConfiguredError` | Called before `configureBrokers` | Configure first at startup |
| `BrokerCredentialsMissingError` | No credentials for that broker — `broker`, `label`, `fields` | Ask the user to enter keys — build the message yourself (`label` and `fields` are Korean; for English use `broker` and the `CREDENTIAL_FIELDS` keys) |
| `FetchTimeoutError` (`/util`) | No response within the time limit — `status` is 0 | Retry later. It also matches `isBrokerApiError`, so check `isFetchTimeoutError(err)` **first** |
| Broker API error | The broker returned an error response — `status`, `body` (the class is not exported) | Detect with `isBrokerApiError(err)` |
| Broker API error with `status` 0 | Connection failure of an NH, LS or DB data request (timeouts arrive as `FetchTimeoutError`, as with the other brokers) | Check the network or broker maintenance hours, then retry |
| Broker API error with an empty `body` | A failure decided by the library — NH/Kiwoom/LS/DB page cap, KB next page or missing `dataBody` | Read `err.message` |
| `BrokerTokenRevokedError` | A token not yet expired was rejected for a broker whose `tokenRevocation` is `'throw'` (pushed out by a new issuance elsewhere) — `broker`. It has no `status`/`body`, so `isBrokerApiError` is `false` | Tell the user; to reconnect, call `invalidateBrokerTokens(broker)` ([token revocation policy](#token-revocation-policy--tokenrevocation)) |
| `KbHasMorePagesError` | KB Securities trade history has a next page — `from`, `to` (it is also a broker API error) | Split the period and retry ([KB Securities](#kb-securities)) |
| `TypeError` (`fetch failed`) | Connection failure at Toss, KIS, Kiwoom or KB, or during LS/DB token issuance — Node's `fetch` error comes through as is | Check the network, then retry |
| Plain `Error` | Toss/KIS page cap or repeated cursor, unexpected response shape | Read `err.message` (a shorter period often helps) |

```ts
import { CREDENTIAL_FIELDS, getAdapter, isBrokerApiError, BrokerCredentialsMissingError } from '@ultracat/korea-broker-api';
import { isFetchTimeoutError, redactText } from '@ultracat/korea-broker-api/util';

declare function showMessage(text: string): void; // your app's message function

try {
  await getAdapter('toss').listAccounts();
} catch (err) {
  if (err instanceof BrokerCredentialsMissingError) {
    // err.label and err.fields are Korean — use the broker id and field keys instead
    const keys = CREDENTIAL_FIELDS[err.broker].map((f) => f.key).join(', ');
    showMessage(`Enter your credentials for "${err.broker}" (${keys})`);
  } else if (isFetchTimeoutError(err)) showMessage('The broker is responding slowly. Please try again shortly.');
  else if (isBrokerApiError(err)) console.error(err.status, redactText(err.body)); // redact — the body may contain account numbers
  else throw err;
}
```

When logging broker response bodies, **redact them with `redactText` / `shapeForLog`**. They may contain account numbers and amounts.

## Caching and refetching

Query results are cached briefly — 5 seconds by default; 30 seconds for holdings, cash balance, exchange rates and most trade histories (Toss and KIS domestic trade history: 5 seconds); 1 hour for cash-flow summaries (Toss, NH);
account lists 30 seconds to 1 hour depending on the broker (NH 10 minutes, Kiwoom 1 hour). Some quote and extra lookups use their own durations. The KB functions are not cached.
Even if several screens make the same query, the broker is called only once.
To fetch fresh data, pass `{ forceRefresh: true }` (`getPortfolio(id, { forceRefresh: true })`).

## Constraints you must know

- **`configureBrokers` is process-global.** You cannot use two accounts of the same broker at once in one process, and if two copies of the package end up installed (duplicate dependencies), the configuration is split between them.
- **Token rules** (broker policies) — keep the token store persistent.
  - Toss Securities: one valid token per account — using the same account concurrently with another program makes the two revoke each other's tokens. Toss tokens are not stored, so a new one is fetched each time the process starts.
  - Korea Investment & Securities: token issuance is limited to once per minute (`EGW00133`), and tokens are valid for about 24 hours — KIS asks you not to reissue often, so don't clear the store or change its location.
  - NH Investment & Securities: the account holder gets a security notification every time a new token is issued.
  - Kiwoom Securities: tokens are issued and requests accepted only from IPs registered in the portal. If the token-issuing IP differs from the request IP (error 8010), the token is reissued once automatically;
    if it keeps failing, check the IP registration in the portal.
  - DB Securities: token issuance is limited to once per minute (per its official guide — not yet confirmed with real keys), and reissuing within the validity period returns the same token.
- **Rate limits** are queued internally by the library, which backs off and retries on rate-limit responses. Using the same key from multiple processes splits this throttling, so avoid it.
- If continuation queries hit the page limit (200), the library **throws** (Toss, KIS, NH, Kiwoom, LS, DB, including the KIS domestic balance) — it never returns a truncated list as if it were a normal result.
  If the same cursor comes back, Toss and KIS throw, while NH, Kiwoom, LS and DB stop there (the same as NH's official SDK — it may be the normal end signal; not yet confirmed with real keys).
  The KIS dividend schedule (`fetchKisDividendSchedule`) has no continuation key in its responses, so it throws at 10 pages — shorten the period or pass a symbol.
  **KB Securities trade history fetches a single page and throws `KbHasMorePagesError` if a next page exists** ([KB Securities](#kb-securities)). Ledger rows that aren't trades (deposits, withdrawals, etc.) are skipped.
- **Logging**: the library writes `console.warn`, `console.error` and `console.debug` itself (prefixed like `[kis]` or `[toss]`; responses are logged only as shapes without values, and long digit runs in error text are masked).
  There is no logger injection yet. A broker error's `body` is the raw response — redact it with `redactText` before logging it yourself.
- Dividend source amounts are **after tax**; `tax` is the withheld tax.
- During 0.x, a minor version may mean breaking changes — check [CHANGELOG.en.md](../CHANGELOG.en.md) when upgrading.

## In your app's tests

To test without real keys, pass in in-memory stores and either intercept `fetch` for broker calls or swap the adapter on your code's side.

```ts
import { configureBrokers, resetBrokersConfigForTest } from '@ultracat/korea-broker-api';

const tokens = new Map<string, unknown>();
configureBrokers({
  credentials: { get: async () => ({ appKey: 'test', appSecret: 'test' }), has: () => true },
  secretStore: (name) => ({
    read: async () => (tokens.get(name) as any) ?? null,
    write: async (v) => void tokens.set(name, v),
    remove: () => void tokens.delete(name),
  }),
  cacheStore: (_name, initial) => ({ read: () => initial, write: () => {} }),
});
// To clear the configuration between tests: resetBrokersConfigForTest()
```

`resetBrokersConfigForTest`, `setNhMaxPagesForTest` and `setDefaultFetchTimeoutForTest` (`/util`, changes the default request time limit) are for tests only and are **outside the semver guarantee**.

### Other exports (advanced — may change during 0.x)

- `isBrokersConfigured()` — whether `configureBrokers` has been called.
- `API_BROKER_IDS` — the list of `ApiBrokerId` values (includes `'kb'`, which has no adapter).
- `withCache(key, ttlMs, fetcher, opts)` — the short cache plus in-flight sharing the library uses. Keys start with `'<broker>:'`. Closer to internal.
- `invalidateCacheByPrefix(prefix)` — drops cached entries whose keys start with the prefix. When credentials change, use `invalidateBrokerTokens(broker)` instead (tokens and caches).

## /util — dates, log redaction, timed requests

```ts
import { kstToday, kstMonthsAgo, redactText, shapeForLog, fetchWithTimeout } from '@ultracat/korea-broker-api/util';
kstToday();                 // 'YYYY-MM-DD' — the Korean date regardless of the server time zone
kstMonthsAgo(3);            // 'YYYY-MM' — 3 months ago by the Korean date (0 = this month)
redactText('account 12345678901'); // string with long digit runs masked
shapeForLog(response);      // shape only (keys and types), no values — for inspecting response structure in logs
await fetchWithTimeout(url, { timeoutMs: 10_000, label: 'price lookup' }); // FetchTimeoutError on timeout
```

## API reference

Every name exported from `@ultracat/korea-broker-api`, `/util` and `/stores`; hover in your editor for full JSDoc, which is English first and Korean below.
Broker functions are also available as namespaces (`toss.fetchTossPrices`, `kis.…`). Names marked test-only are outside the semver guarantee.

### Common (configuration, adapters, stores, errors, types)

| Name | Kind | Description |
|---|---|---|
| `configureBrokers` | function | Injects your credentials, token store and cache store; call it once at startup before any broker function (calling again replaces them). |
| `isBrokersConfigured` | function | Returns `true` once `configureBrokers` has been called. |
| `BrokersNotConfiguredError` | class | Thrown when a broker function runs before `configureBrokers` has been called. |
| `resetBrokersConfigForTest` | function | Test-only: clears the injected dependencies so the package is unconfigured again; outside semver. |
| `BrokerDeps` | type | What `configureBrokers` takes: `credentials`, `secretStore` (tokens), `cacheStore` (re-fetchable data) and optional `tokenRevocation` (token revocation policy). |
| `CredentialProvider` | type | Supplies each broker's credentials (`get` async, `has` sync); field names per broker are listed in `CREDENTIAL_FIELDS`. |
| `AsyncKeyValueStore` | type | Async store for one secret value (access tokens); how it is stored or encrypted is up to you. |
| `KeyValueStore` | type | Sync store for one re-fetchable cache value (e.g. market holidays); losing it is harmless. |
| `getAdapter` | function | Returns the `BrokerAdapter` for `toss`, `kis`, `nh`, `kiwoom`, `ls` or `db`; KB has no adapter, so call its functions directly. |
| `CREDENTIAL_FIELDS` | const | The credential fields each broker needs — enough to render an input form and validate input. |
| `CredentialFieldSpec` | type | One credential input field: `key`, `label`, whether it is `secret`, an optional placeholder and `kind: 'account'` marker. |
| `withCache` | function | Advanced: caches a fetcher's result under a key for a TTL and shares in-flight calls; failures are not cached, keys start with `'<broker>:'`. |
| `invalidateCacheByPrefix` | function | Advanced: drops cached responses whose keys start with a prefix; after credential changes use `invalidateBrokerTokens` instead. |
| `invalidateBrokerTokens` | function | Await it after saving or deleting a broker's credentials: discards its tokens (memory and secret store) and its cached responses. Also clears the revoked state (`BrokerTokenRevokedError`) — i.e. reconnects. |
| `ApiBrokerId` | type | Broker id: `toss`, `kis`, `nh`, `kiwoom`, `ls`, `db` or `kb` (KB has sync functions only, no `BrokerAdapter`). |
| `API_BROKER_IDS` | const | All `ApiBrokerId` values as a runtime list (including `'kb'`), e.g. for validating input. |
| `DividendSyncKind` | type | Kind of a dividend candidate: `dividend`, `etfDistribution` or `taxRefund` (foreign tax refund). |
| `BrokerAccount` | type | One brokerage account as returned by `BrokerAdapter.listAccounts`. |
| `HoldingPosition` | type | One holding; monetary fields are in the position's `currency` (KRW for domestic, USD for US stocks). |
| `PortfolioOverview` | type | Account summary plus holdings from `getPortfolio`; `*Krw` totals are KRW, `*Usd` totals USD or `null`. |
| `ExchangeRate` | type | An exchange rate quoted by a broker (`BrokerAdapter.getExchangeRate`). |
| `TradeRecord` | type | One executed trade (fill) from `BrokerAdapter.getTradeHistory`. |
| `FetchOpts` | type | Common options for adapter methods: `forceRefresh` bypasses the response cache. |
| `TradeHistoryOpts` | type | Options for `getTradeHistory`: `FetchOpts` plus `onFailedMarkets` (called when some markets could not be fetched). |
| `BrokerAdapter` | type | Common interface every broker implements (accounts, portfolio, trades, …); optional methods are absent when the broker's API lacks the data. |
| `isBrokerApiError` | function | Type guard for broker API errors (numeric `status`, string `body`); `FetchTimeoutError` matches too. |
| `BrokerApiError` | type | Shared shape of broker API errors: HTTP `status` and the raw response `body`. |
| `BrokerCredentialsMissingError` | class | Thrown when no credentials are stored for a broker; `broker`, `label` and `fields` let you build your own guidance. |
| `BrokerTokenRevokedError` | class | Thrown under the `'throw'` token revocation policy when a token is rejected before its expiry (pushed out by a new issuance elsewhere). Cleared by `invalidateBrokerTokens(broker)`. |

### Toss Securities

| Name | Kind | Description |
|---|---|---|
| `isTossConfigured` | function | Returns whether Toss credentials are stored (sync existence check — nothing is decrypted). |
| `hasUsableTossToken` | function | Returns whether an unexpired Toss token for the current credentials is held in memory (`minRemainingMs` sets how long it must still be valid). Never issues a token or uses the network — for background jobs that must not invalidate a token in use elsewhere. |
| `fetchTossPrices` | function | Fetches current prices for KR and US symbols in one call (up to 200, not account-scoped); cached 5 seconds. |
| `fetchTossStockInfo` | function | Fetches basic stock information (names etc.) for KR and US symbols in one call (up to 200, not account-scoped). |
| `fetchTossExchangeRate` | function | Fetches the Toss exchange rate for a currency pair (e.g. USD→KRW) as numbers; cached 30 seconds. |
| `tossDisplayName` | function | Returns the name to show for a Toss security: `name`, or `englishName` when `name` is just the ticker. |
| `fetchTossDailyCandles` | function | Fetches daily candles (actual traded prices) for the last `days` days, oldest first; up to 3 pages, each cached 4 hours; throws on failure. |
| `fetchTossPreviousClose` | function | Returns the previous trading day's close for a daily change rate; returns null instead of throwing on any failure. |
| `fetchTossLatestMonthlyCloses` | function | Builds month-end closes (actual prices) from the latest page of daily candles (about 9 months); throws on failure. |
| `fetchTossMonthlyClosesBack` | function | Pages back through daily candles to collect month-end closes for the last `months` months; `reachedStart` means no older data. |
| `tossMonthlyCloseList` | function | Converts a month → close map into a list sorted by month ascending (pure function). |
| `fetchTossMarketCalendar` | function | Fetches the KR or US market calendar: previous, current and next business day with session times (KST); cached 10 minutes. |
| `fetchTossIndicatorDailyCandles` | function | Fetches daily candles of KOSPI, KOSDAQ or a KR_BOND_* series (no US indices), newest first, up to `pages` pages; cached 4 hours. |
| `fetchTossStockWarnings` | function | Fetches the buy warnings for one symbol (empty array when none); cached 30 minutes. |
| `fetchTossSectors` | function | Fetches Toss's own three-level industry sector list; not cached. |
| `fetchTossSectorStocks` | function | Fetches the common stocks in a sector (sub-sectors included, no ETFs); not cached. |
| `fetchTossSectorEtfs` | function | Fetches the ETFs filed under a sector (sub-sectors not included); not cached. |
| `fetchTossCashFlows` | function | Summarizes invested principal (bank deposits, withdrawals, transfers) for every Toss account from full history; cached 1 hour, throws if incomplete. |
| `fetchTossDividendCandidates` | function | Fetches and classifies dividend candidates for every Toss account (after tax); not cached, throws if any list is incomplete. |
| `tossHeldShareClass` | function | Picks the symbol to store for a Toss dividend, since Toss pays preferred-share dividends under the common-share code (pure function). |
| `TossDailyCandle` | type | One daily candle with actual (unadjusted) prices as numbers; `date` is the trading day. |
| `MonthlyCloseMap` | type | Map from month (`YYYY-MM`) to the close of that month's last trading-day candle. |
| `MonthlyClosePrice` | type | Closing price of a month: the close of its last trading day. |
| `TossExchangeRateResponse` | type | Toss exchange rate for a currency pair, with numeric fields converted to numbers. |
| `TossIndicatorCandle` | type | One daily candle of a market indicator; values are kept as Toss's strings. |
| `TossSector` | type | A sector in Toss's own industry classification. |
| `TossStockWarning` | type | A buy warning on a stock (e.g. liquidation trading, short-term overheating, investment warning, VI). |
| `TossPriceItem` | type | Current price of one symbol, converted from Toss's decimal string to a number. |
| `CashFlowSummary` | type | Invested-principal summary of one account: only cash that crossed the account boundary; transfers are counted, not valued. |
| `CashFlowYear` | type | One calendar year (by settlement date) of external cash flows, in each currency. |
| `TossAccountCashFlowsBase` | type | `CashFlowSummary` of one Toss account keyed by `accountSeq`; account aliases are up to you. |

### Korea Investment & Securities (KIS)

| Name | Kind | Description |
|---|---|---|
| `isKisConfigured` | function | Returns whether KIS credentials are stored (sync; no key validation or token issuance). |
| `getKisAccountId` | function | Returns the KIS account id `CANO-productCode` (e.g. `12345678-01`) from the stored credentials; throws if not configured. |
| `fetchKisDomesticPrice` | function | Returns the current KRW price of a Korean stock or ETF by 6-digit code (no account needed), or null; domestic only. |
| `fetchKisDomesticBasePrice` | function | Returns a Korean stock's base price for the day's change rate (usually the previous KRX close), or null; cached 10 minutes. |
| `fetchKisStockName` | function | Looks up a Korean stock or ETF name by 6-digit code from master data, or null; not cached. |
| `fetchKisStockValuation` | function | Returns a Korean stock's valuation fields (PER, PBR, EPS, BPS, market cap, 52-week range, foreign ownership), or null; cached 1 minute. |
| `fetchKisFinancialRatio` | function | Returns annual financial ratios for a Korean stock, newest first; KIS's finance endpoints were failing as of 2026-11-17, so it may fail with a broker API error (check with `isBrokerApiError(err)`). |
| `fetchKisInvestOpinion` | function | Returns analysts' opinions and target prices for a Korean stock within a date range; cached 6 hours. |
| `fetchKisNewsTitles` | function | Returns the latest news and disclosure titles for a Korean stock (first page only); cached 10 minutes. |
| `fetchKisEtfPrice` | function | Returns a Korean ETF/ETN quote (NAV, tracking error, net assets, distribution cycle), or null; cached 1 minute. |
| `fetchKisEtfComponents` | function | Returns a Korean ETF's summary and component stocks with weights; cached 6 hours. |
| `fetchKisBusinessDays` | function | Returns a date → business-day map for the Korean market; stored for the day and reused, throws at the page cap. |
| `fetchKisDividendSchedule` | function | Fetches the market-wide Korean dividend schedule by record date (optionally one stock); throws after 10 pages. |
| `fetchKisPeriodRights` | function | Fetches all of the account's rights rows (dividends, ETF distributions) in a date range; throws rather than return a truncated list. |
| `fetchKisPeriodTradeProfit` | function | Fetches KIS-computed realized profit per domestic sell in a date range (KRW strings, sum the rows); throws at the page cap. |
| `fetchKisOverseasPeriodProfit` | function | Fetches KIS-computed realized profit per US sell (KRW basis) in a date range; throws at the page cap. |
| `fetchKisOverseasPriceDetail` | function | Returns US stock details (price, PER, PBR, market cap, 52-week range), trying NAS, NYS, then AMS; null if none; cached 10 minutes. |
| `fetchKisOverseasDividendRights` | function | Fetches dividend rights for one US symbol by local record date, remembering which product type code works. |
| `fetchKisOverseasIceRights` | function | Fetches the ICE rights calendar (incl. announced future dividends) for one US symbol; single request, at most 50 rows. |
| `fetchKisDividendCandidates` | function | Fetches and classifies the KIS account's domestic dividend candidates (since 2000, KRW); returns `{ accountId, candidates, upcoming }`. |
| `KisOverseasIceRight` | type | One row of the ICE rights calendar: dates as YYYYMMDD, Korean right type `ca_title`, no per-share amount. |
| `KisOverseasPeriodRight` | type | One row of overseas period rights: per-share USD dividend, local record date, `dfnt_yn` N = not final. |
| `KisRow` | type | Row type of a KIS TR response block, e.g. `KisRow<'TTTC8434R', 'output1'>`; amounts and quantities are strings. |

### NH Investment & Securities

| Name | Kind | Description |
|---|---|---|
| `isNhConfigured` | function | Returns whether NH credentials are stored (sync; no token issuance — each issuance sends the holder a security alert). |
| `fetchNhAccounts` | function | Lists NH accounts linked to the app key (real only unless `includePaper`); cached 10 minutes. |
| `fetchNhDomesticTradingPnl` | function | Fetches NH's official domestic realized P&L per stock for a date range (KRW, the domestic part of the combined domestic/overseas API — rows have the `Output_0` shape); throws at the page cap. |
| `fetchNhOverseasTradingPnl` | function | Fetches NH's official overseas (US) realized P&L per stock for a date range (converted to KRW, the overseas part of the combined API — `iem_cd` is the ticker); throws at the page cap. |
| `fetchNhCashFlows` | function | Summarizes invested principal for every real NH account from history since 2000; cached 1 hour. |
| `fetchNhDividendCandidates` | function | Fetches KRW and USD dividend candidates for every real NH account (bypassing caches); throws if either query fails. |
| `nhDomesticSymbol` | function | Normalizes an NH Korean stock code (strips the `A` prefix, e.g. `A005930` → `005930`). |
| `nhNum` | function | Parses an NH numeric field that may be a number or a string with zeros, commas or a sign; 0 if unreadable. |
| `setNhMaxPagesForTest` | function | Test-only: overrides the NH continuation page cap (default 200); outside semver. |
| `NhAccount` | type | An NH account: `accountNo` and `type` (`01` regular, `02` order agent, `03` paper trading). |
| `NhAccountCashFlowsBase` | type | Principal summary of one NH account (KRW) plus `accountSeq`/`accountNo`; display labels are up to you. |

### Kiwoom Securities

Not yet verified with real keys.

| Name | Kind | Description |
|---|---|---|
| `isKiwoomConfigured` | function | Returns whether Kiwoom credentials are stored (sync; no key validation or token issuance). |
| `fetchKiwoomAccountNo` | function | Returns the single 10-digit account number bound to the Kiwoom app key; cached 1 hour. |
| `fetchKiwoomTransactions` | function | Fetches consolidated transaction history by kind (`tp`) and product (`gdsTp`), split into yearly windows; cached 30 seconds. |
| `fetchKiwoomDomesticRealized` | function | Fetches Kiwoom's official domestic realized P&L per sell for a date range (KRW); not cached. |
| `fetchKiwoomUsRealized` | function | Fetches Kiwoom's official US realized P&L per sell for a date range (requested in KRW); not cached. |
| `fetchKiwoomDividendCandidates` | function | Fetches the account number and KRW/USD dividend candidates from deposit rows since 2015 (bypassing caches). |
| `KiwoomDividendCandidate` | type | One dividend candidate from `fetchKiwoomDividendCandidates` (symbol, KRW/USD, after-tax amount, tax, paid date, kind). |
| `mapKiwoomDomesticRealized` | function | Maps domestic realized P&L rows to `{ date, symbol, name, quantity, sellAmount, buyAmount, realized, fee, tax }` (after costs). |
| `mapKiwoomUsRealized` | function | Maps US realized P&L rows to the same shape; `realized` is assumed to be after costs, `tax` is 0. |
| `summarizeKiwoomCashFlows` | function | Builds a KRW principal summary from cash in/out rows, with transfer counts from securities in/out rows. |

### LS Securities

Not yet verified with real keys.

| Name | Kind | Description |
|---|---|---|
| `isLsConfigured` | function | Returns whether LS credentials are stored (sync; no key validation or token issuance). |
| `fetchLsDividendCandidates` | function | Fetches the account number (`accountId`) and KRW dividend candidates from the ledger since 2015 (no USD dividends; bypassing caches). |
| `LsDividendCandidate` | type | One dividend candidate from `fetchLsDividendCandidates` (KRW only for now). |

### DB Securities

Not yet verified with real keys.

| Name | Kind | Description |
|---|---|---|
| `isDbConfigured` | function | Returns whether DB credentials are stored (sync; no key validation or token issuance). |
| `fetchDbDomesticBalance` | function | Fetches only the domestic balance (totals and items, raw broker fields). A single request path, so checking whether a key works issues at most one token. |
| `fetchDbDividendCandidates` | function | Fetches the account id and KRW/USD dividend candidates from the domestic and overseas ledgers since 2015 (bypassing caches). |
| `DbDividendCandidate` | type | One dividend candidate from `fetchDbDividendCandidates` (KRW/USD). |

### KB Securities

| Name | Kind | Description |
|---|---|---|
| `isKbConfigured` | function | Returns whether KB credentials are stored (sync existence check). |
| `getKbLinkedAccountId` | function | Returns the `accountId` label stored with the KB credentials, or null — a label only, never sent to KB. |
| `fetchKbPortfolio` | function | Fetches the holdings of the single account bound to the KB app key; not cached, field mapping not yet checked with real holdings. |
| `fetchKbTradeHistory` | function | Fetches buy/sell trades in a date range from one ledger page; throws `KbHasMorePagesError` if there is a next page. |
| `fetchKbStockName` | function | Looks up a stock's Korean name by code; returns null on any failure instead of throwing. |
| `KbHasMorePagesError` | class | Thrown by `fetchKbTradeHistory` when more pages exist; `from`/`to` give the range to split and retry. |

### `/stores`

Node-only (uses the file system) — don't import this subpath from phone or bundler targets.

| Name | Kind | Description |
|---|---|---|
| `createEncryptedFileStore` | function | Creates an AES-256-GCM encrypted file store for `BrokerDeps.secretStore`; an undecryptable file reads as `null`, so the token is re-issued. |
| `createPlainFileStore` | function | Creates unencrypted JSON file stores (`secretStore`, `cacheStore`) — for tests, development, or the cache store only. |
| `EncryptedFileStoreOptions` | type | Options for `createEncryptedFileStore`: the token folder `dir` and the 32-byte `key`. |
| `PlainFileStore` | type | Return type of `createPlainFileStore`: `secretStore` and `cacheStore` functions. |

### `/util`

| Name | Kind | Description |
|---|---|---|
| `kstToday` | function | Korean (KST) date of `now` as `YYYY-MM-DD`, regardless of the machine's time zone. |
| `kstTodayCompact` | function | Korean (KST) date of `now` as `YYYYMMDD`, the format broker APIs expect. |
| `kstHour` | function | Hour of day (0–23) of `now` in KST. |
| `kstWeekday` | function | Day of week of `now` in KST (0 = Sunday … 6 = Saturday). |
| `kstMinuteOfDay` | function | Minutes since midnight (0–1439) of `now` in KST, e.g. for market-hours checks. |
| `kstMonthsAgo` | function | The month `n` months before today's KST date, as `YYYY-MM` (`0` = this month). |
| `addDays` | function | Adds days (may be negative) to a `YYYY-MM-DD` or `YYYYMMDD` date and returns `YYYY-MM-DD`. |
| `weekdayOf` | function | Day of week of a `YYYY-MM-DD` or `YYYYMMDD` date (0 = Sunday … 6 = Saturday). |
| `daysInMonth` | function | Number of days in a month (`month` is 1–12). |
| `compactYmd` | function | Converts `YYYY-MM-DD` to `YYYYMMDD`. |
| `describeShape` | function | Returns only the shape of a value (keys, types, lengths) with all values dropped, for logging. |
| `shapeForLog` | function | `describeShape(value)` as a JSON string for one log line. |
| `maskDigitRuns` | function | Masks runs of at least `minDigits` (default 6) digits (account numbers, amounts, dates, codes) with `#`. |
| `redactText` | function | Redacts free text such as an error body for logs: masks digit runs and truncates (default 500 characters). |
| `fetchWithTimeout` | function | `fetch` with a time limit (default 15 s) covering the whole body; throws `FetchTimeoutError` on timeout. |
| `isFetchTimeoutError` | function | Type guard for `FetchTimeoutError`. |
| `FetchTimeoutError` | class | Thrown by `fetchWithTimeout` on timeout; `status` 0 and `body` `''`, and the message never contains the URL. |
| `FetchWithTimeoutInit` | type | `RequestInit` plus `timeoutMs` and a `label` for error messages. |
| `DEFAULT_FETCH_TIMEOUT_MS` | const | Default time limit of `fetchWithTimeout`, in milliseconds (15 s). |
| `setDefaultFetchTimeoutForTest` | function | Test-only: overrides the default time limit (`null` restores 15 s); outside semver. |

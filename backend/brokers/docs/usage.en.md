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

## Installation and minimal example

```bash
npm install @ultracat/korea-broker-api
```

Node.js 22 or later, no runtime dependencies. CommonJS + type definitions (`.d.ts`); it can also be loaded with `import` from ESM.
**Do not use it in the browser** — it would expose your app key and secret, and the broker APIs do not allow CORS. Call it from the server side.
The examples assume top-level `await` in ESM (`.mjs`/`.mts` or `"type": "module"`) — if you compile to CommonJS, wrap them in `async function main() { … }`.
For TypeScript `moduleResolution`, `node16`, `nodenext` or `bundler` is recommended (the older `node10` also finds the types for both entry points).

```ts
import { configureBrokers, createEncryptedFileStore, createPlainFileStore, getAdapter } from '@ultracat/korea-broker-api';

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
| `secretStore(fileName)` | `{ read(): Promise<T\|null>, write(v): Promise<void>, remove(): void }` | **Token** storage — must be persistent and secret |
| `cacheStore(fileName, initial)` | `{ read(): T, write(v): void }` | Caches that can be refetched (market holidays, etc.) — plain text is fine |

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

When credentials change, discard that broker's tokens and caches: `invalidateBrokerTokens(broker)`.

## BrokerAdapter — common queries across brokers

`getAdapter(broker)` gives the same shape for Toss Securities, Korea Investment & Securities (KIS), NH Investment & Securities (NH), Kiwoom Securities, LS Securities and DB Securities (`broker`: `'toss' | 'kis' | 'nh' | 'kiwoom' | 'ls' | 'db'`).
The `ApiBrokerId` type also includes `'kb'`, but KB Securities has no adapter, so `getAdapter('kb')` throws — use the [KB Securities](#kb-securities) functions below.

| Method | Returns |
|---|---|
| `isConfigured()` | Whether credentials exist (sync) |
| `listAccounts({ includePaper? })` | `BrokerAccount[]` — `id` (pass to other methods), `accountNumber`, `accountType` (the broker's display text, in Korean), `paper` |
| `getPortfolio(accountId)` | `PortfolioOverview` — totals (KRW and USD), cash balance, `positions: HoldingPosition[]`, and `failedMarkets` if some markets failed |
| `getTradeHistory?(accountId, { from, to })` | `TradeRecord[]` — dates are `YYYY-MM-DD` (inclusive range). The method is absent for brokers that don't support it |
| `getExchangeRate?(base, quote)` | `ExchangeRate` — only brokers that provide it |
| `isPaperAccount?(accountId)` | Whether it is a paper-trading account (NH) |

Values to know:
- Amounts are numbers (converted to numbers even for brokers that send strings). Amounts in `HoldingPosition` are in that stock's currency (`currency`).
- `profitLossRate` is a ratio — `0.1077` = 10.77%.
- **If `failedMarkets` is present, the result is partial** (e.g. domestic succeeded, overseas holdings failed → `['US']`). If you store results, do not delete existing records for that market —
  it must not be read as "all US stocks were sold".
- Paper-trading accounts (NH) are only returned with `listAccounts({ includePaper: true })` and have `paper: true`. Exclude them from real asset totals. Detect paper trading with `paper`, not the `accountType` text.
- For KIS and DB, `listAccounts` **does not call the broker** — it echoes the account from the credentials (KIS returns `[]` without credentials; DB returns its single account even without them).
  Check that the keys work with `getPortfolio`.
- If only the overseas query fails, `getPortfolio` adds `failedMarkets: ['US']` (KIS, NH, Kiwoom, LS, DB). For KIS, NH and DB, `getTradeHistory` returns domestic trades only
  when the overseas part fails and just logs a warning (a `TradeRecord[]` can't flag a partial result).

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
`BrokerAccount.accountType` (use `paper` to detect paper trading), error messages, and log lines. The JSDoc in the `.d.ts` files (what your editor shows on hover) is Korean too. For an English UI, build your own text from the `broker` ids (`'toss'`, `'kis'`, …) and the field `key`s in `CREDENTIAL_FIELDS`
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

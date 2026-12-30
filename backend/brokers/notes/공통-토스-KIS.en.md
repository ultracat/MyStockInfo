# Shared modules, Toss Securities, Korea Investment & Securities (domestic and US)

[한국어](공통-토스-KIS.md) | English

> Broker knowledge notes for this package. For the map and a summary of pitfalls, see [../CLAUDE.md](../CLAUDE.md).

## Shared (`src/`)

- `types.ts` — `BrokerAdapter` (`isConfigured`, `listAccounts`, `getPortfolio`, optional `getExchangeRate`/`getTradeHistory`), `FetchOpts.forceRefresh`, `ApiBrokerId`.
- `registry.ts` — `getAdapter`. **KB Securities is not in here** — its app key is bound to a single account, which doesn't fit the `listAccounts`/`getPortfolio(accountId)` model of handing over multiple accounts,
  so `kb/kbClient.ts` is used directly ([notes/KB증권.en.md](KB증권.en.md)).
- `credentialFields.ts` — per-broker credential field spec (`CREDENTIAL_FIELDS`). The consumer can read it to build an input form. `secret` says whether to mask the input,
  `kind: 'account'` marks "not secret, but identifies an account" (account number).
- `responseCache.ts` — `withCache(key, ttlMs, fetcher, opts)`: default 5-second TTL (holdings, cash, current exchange rate, the Toss and LS account lists and most trade-history sources (NH, Kiwoom, LS, DB, KIS overseas) use 30 seconds, `PORTFOLIO_TTL_MS` — Toss and KIS domestic trade history 5 seconds; cash-flow summaries (Toss, NH principal) and NH deposit/withdrawal history 1 hour; the NH account list 10 minutes, the Kiwoom account number 1 hour; some quote and extra lookups set their own. The KB functions are not cached) +
  **in-flight request sharing** (calls with the same key arriving almost simultaneously make only one real request). This keeps duplicate calls — such as a UI framework's double execution — from leaking out as errors
  that look unrelated to the broker's rate limit (Toss `account-not-found`, etc.). Wrap new clients with it too.
  - Deleting the in-flight entry and writing to the cache happen **only when the in-flight request is still this one** (there was a race where, if `forceRefresh` cut in, the late result of the earlier request overwrote the new value).
  - Keys **must start with `'<broker>:'`** — when credentials change, `invalidateCacheByPrefix` discards them.
  - `ttlMs` can also be a function that decides based on the value, and 0 or less means don't cache — don't cache failed or partially successful results with a long TTL.
- `rateLimiter.ts` — `RateLimiter` (serial scheduling + `learnFromHeaders` self-calibration + `penalizeUntil`), `withRateLimitRetry`.
- `tokenManager.ts` — `createTokenManager`: shares concurrent issuance, retries only once via `getToken(staleToken)`, detects key changes via `keyHash`. **New brokers use this too.**
  Tokens are kept in the `secretStore('<broker>-token.json')` received through `configureBrokers` (Toss only in memory). The file holds only `accessToken`, `expiresAt` and `keyHash` (first 16 hex chars of the app key's sha256).
  **If saving the file fails after issuance, the call does not fail** — it logs `console.warn` and keeps using the in-memory token. Failing would throw the new token away and reissue,
  which revokes the previous token at Toss and sends a security alert per issuance at NH (one extra issuance on the next run is the better trade-off).
- `util/fetchWithTimeout.ts` — **use this instead of `fetch` for new external requests.** Default 15 seconds, merged with the caller's signal via `AbortSignal.any`, and it reads **the body too** within the time limit,
  returning a Response with the same status and headers (it also cuts off cases where the body stalls after the headers — for JSON APIs only, not for large downloads). A timeout is `FetchTimeoutError` (status 0,
  **no URL in the message** — the NH token request has the app key in its query). It calls `globalThis.fetch` every time, so test fake servers work as-is (`setDefaultFetchTimeoutForTest`).
  Back when there was no limit, a hanging token issuance stalled all of that broker's requests for minutes.
- `util/kstDate.ts` — Korean dates and times (`kstToday`, `kstTodayCompact`, `kstHour`, `kstWeekday`, `kstMinuteOfDay`, `kstMonthsAgo`, `addDays`, `weekdayOf`, `daysInMonth`, `compactYmd`).
  **Korean dates come only from here** — don't use `getDate`/`getDay` (OS time zone — off by one day on a PC in an overseas time zone) or an inline `+9*3600_000`.
- `util/logRedact.ts` — when logging broker responses use `shapeForLog`/`redactText` (raw bodies can contain account numbers). Don't log `JSON.stringify(raw)`.
- `errors.ts` — error classes and `isBrokerApiError`. This package knows nothing about HTTP frameworks — turning errors into HTTP responses is the consumer's job.
- **Stays on TypeScript 6.0** — 7.0 is the compiler rewritten in Go and has no JS API, and `typescript-eslint`, which runs the type-aware lint rules, only supports `typescript <6.1.0`
  (Dependabot blocks `>=6.1.0`). `openapi-typescript` (spec:types) has a peer of `typescript ^5`, so this repository's `package.json` has `overrides` to make it use the project's TypeScript —
  without it a clean `npm ci` fails with ERESOLVE (a dev-dependency issue; it doesn't affect anyone installing this package). When upgrading, check peer conflicts first with `rm -rf node_modules && npm ci`.
  The same source with the same TypeScript must produce the same `dist` (the premise for the byte comparison against the published package) — pin the version exactly.

## Splitting the entry files

`toss/tossClient.ts` and `kis/kisClient.ts` are **entry files that only re-export** (both were around 1,000 lines, so they were split). The real code is in the same folder:
`tossCore` (response types, number conversion, token, requests), `tossAccount`, `tossMarketInfo`, `tossOrders`, `tossQuotes`, `tossMonthlyClose`, `tossNames`,
and `kisCore` (base URL, rate limit, token file cache, `kisGet`), `kisDomestic`, `kisStockDetail`, `kisOverseas`. Module state such as the token cache lives in one place, each `*Core.ts`.
Put new functions in the right file and don't touch the entry files (`export *` exports them automatically).

## Toss Securities (`src/toss/`)

- OAuth2 client_credentials. **One valid token per client (account)** — getting a new one invalidates the token of any other program using the same key. Tokens are kept in memory only.
  If the issuance response isn't JSON or has no `access_token`, it throws `TossApiError` (so an empty token is never stored and every following request doesn't fail with 401).
- **All amount, quantity and ratio fields are strings** (`{type:"string",format:"decimal"}`, official OpenAPI) — `toNum()`/`parsePrice()` convert them to number at the client boundary, so
  code outside gets real numbers. If a string leaks out, `+` does string concatenation and things break silently (this actually happened).
- Rate limits are in `rateLimitGroups.ts` (tps per endpoint group, calibrated by `X-RateLimit-*` headers — ASSET 5 tps = holdings, ORDER_HISTORY 5 tps = trade history, ACCOUNT 1 tps).
- Trade history uses `status=CLOSED` cursor pagination, then keeps only `filledQuantity > 0`. `TradeRecord.name` is always `null` (not in the Order schema — the consumer displays the symbol instead).
- Daily candles are requested with **`adjusted=false`** (actual traded prices). The start date of `fetchTossDailyCandles` is a Korean date (`addDays(kstToday(), -days)`) — cutting in UTC gave a day too early between 00:00 and 09:00 KST.
- If continuation repeats the same cursor or hits the page cap (200), it **throws** — so that a truncated list never wholesale replaces something like dividend records. This applies to both
  transactions (`fetchTossTransactions`) and orders/trade history (`fetchTossOrders`, which used to stop silently at 50 pages). The error is a plain `Error`, not `TossApiError`.

## Korea Investment & Securities, domestic (`src/kis/`)

- Token issuance uses a JSON body (unlike Toss). Errors are judged by `rt_cd`/`msg_cd` in the body, not the HTTP status.
  If the issuance response isn't JSON or has no `access_token`, it throws `KisApiError`. `msg1` in error messages goes through `redactText` (the raw text stays in `body`).
- **An expired token comes not only as 401 but also as HTTP 200 + `msg_cd` `EGW00123`** (the official example `legacy/rest/current_price_samle.py` reissues on this code) — it is treated like a 401:
  reissue once per call and retry. That way a stored token that became invalid before its expiry time doesn't keep failing until then.
- **The `msg_cd` check comes before the `res.ok` check** — per the docs KIS sends EGW00201/EGW00215 (rate limit) in an HTTP 200 body, but under load it **also sends them as HTTP 500** (observed).
  Checking `res.ok` first throws before reaching the retry and defeats the limiter.
- Two limiters: `kisLimiter` (4 tps, shared by token and balance), `kisDailyCcldLimiter` (1 tps, trade history only — it hits the rate limit far more easily than balance).
- Tokens are persisted in `kis-token.json` (secretStore) — reissuing on every restart hits the **issuance limit of once per minute (`EGW00133`)**, and KIS asks you not to reissue often within the validity period (about 24 hours).
- There is no account list API, so CANO (8 digits) and product code (2 digits) are taken as credentials. Only live trading is supported.
- Trade history (`inquire-daily-ccld`) uses a different TR_ID depending on whether the query period is within or beyond 3 months (`TTTC0081R`/`CTSC9215R`) and needs continuation (`tr_cont` + `ctx_area_*`), so
  `kisGet` takes `limiter`/`maxRetries` to use different pacing and retry budgets per TR (default 3 retries; this TR gets 5 + 1/2/4/8/16-second backoff).
- The domestic execution id is `{ord_dt}-{odno}` (`kisDomesticTradeId`) — order numbers are reassigned every business day, so `odno` alone collides between executions on different days (observed: it is common for the next trading day's numbers
  to be smaller than the previous day's maximum).
- If continuation comes back to an already-received `ctx_area_nk*` or hits `MAX_PAGES` (200), it **throws** (rights status, realized P&L, executions, overseas, market holidays, overseas rights) — rights status is the dividend source and must not be truncated.
  The error is a plain `Error`, not `KisApiError` (`isBrokerApiError` doesn't match it).
  - **The stock balance (`TTTC8434R`) has continuation too** (`CTX_AREA_FK100/NK100` + `tr_cont` M/F → next request `N`, official spec and examples) — it used to fetch only the first page, so in accounts
    with many holdings the missing ones could look "sold". It now pages to the end and uses the summary (`output2`) from the first page.
    A stock fully sold that day can remain with `hldg_qty` 0 — it is left out of the positions (totals and cash come from `output2`, so they don't change).
  - Market holidays (`CTCA0903R`): caching a partially fetched range as today's would leave those dates "unknown" for a day — on the cap or a repeated key it throws **without writing the cache**.
  - Dividend schedule (`HHKDB669102C0`) responses carry no continuation key (only the request CTS), so repeats can't be detected — it throws at a 10-page cap (shorten the period or pass a symbol).

## Korea Investment & Securities, overseas (US) (`kisOverseas.ts`, `kisAdapter.ts`)

**⚠ Not verified with real data** — confirmed only up to the request format (`rt_cd 0`, empty result). Fields follow COLUMN_MAPPING in the official examples `examples_llm/overseas_stock/*` as-is — verify by running
`check:kis -- --record` on an account with overseas trades.
- **US (USD) only** — exchange `NASD` (= all of the US); rows in other currencies are filtered out.
- Balance: present balance by execution (`CTRP6504R`, `WCRC_FRCR_DVSN_CD=02` foreign currency, `NATN_CD=840`) — output1 holdings (`cblc_qty13`, `avg_unpr3`, `ovrs_now_pric1`, `frcr_pchs_amt`,
  `frcr_evlu_amt2`, `evlu_pfls_amt2`, `evlu_pfls_rt1`); `frcr_dncl_amt_2` in output2's USD row is the dollar cash. `TTTS3012R` (balance) has no cash, so it isn't used.
- Executions: order/execution history (`TTTS3035R`, `PDNO=%`, `CCLD_NCCS_DVSN=01` executed only, `FK200/NK200` continuation, 1 tps). Dates are the local order date. id is `ovrs-{ord_dt}-{odno}` (so it doesn't collide with domestic).
- `kisAdapter` calls it **independently** of domestic — if overseas fails, domestic holdings and trade history are unaffected (warning log only). If there are overseas holdings, `totalXxxUsd` is filled in; otherwise null.
  If the overseas balance fails, `failedMarkets: ['US']` is set. Trade history (a `TradeRecord[]`) returns domestic only and reports it through the `onFailedMarkets(['US'])` option (plus a warning log).
- There is no account-based API for overseas dividends.

# Changelog

[한국어](CHANGELOG.md) | English

This package follows [Semantic Versioning](https://semver.org/). While on 0.x, a minor version may contain breaking changes.

## 0.7.1 — 2027-01-02

- Fixed: rate limiting — a call already waiting for its turn ignored a longer wait set in the meantime (limit exceeded, few requests left)
- Fixed: the NH cash-flow summary didn't pass `forceRefresh` on to the deposit/withdrawal query. `fetchNhDepositWithdrawals` takes an optional `opts`

## 0.7.0 — 2026-12-31

- Added: `TradeRecord.settlementDate` (optional) — the settlement date stated in the broker's trade response. Never estimated; currently filled by Toss only (`execution.settlementDate`, Korean date). It can be an expected date before settlement, and is `null` when Toss sends none. Absent for the other brokers
- Added: `TradeRecord.filledAt` (optional) — the fill time exactly as the broker states it (ISO 8601 with offset; the last fill of an order filled in parts). Currently filled by Toss only (`execution.filledAt`). `executedAt` (date) is unchanged

## 0.6.0 — 2026-12-31

- Added: `hasUsableTossToken({ minRemainingMs })` — tells whether an unexpired Toss token for the current credentials is held in memory, without issuing one or using the network
- Added: `getTradeHistory` option `onFailedMarkets` (type `TradeHistoryOpts`) — called once with `['US']` when only the overseas trades failed and domestic trades alone are returned (KIS, NH, DB). The return value, and the behaviour without the option, are unchanged
- Added: `fetchDbDomesticBalance` — fetches only the DB Securities domestic balance (totals and items, raw broker fields)

## 0.5.1 — 2026-12-30

- Fixed: balance rows with zero quantity (for example a stock fully sold that day) are no longer returned as positions — KIS domestic (`TTTC8434R`) and `fetchKbPortfolio` (`SSQM2952`). Rows whose quantity is missing or not a number are kept; totals and cash are unchanged

## 0.5.0 — 2026-12-28

- Added: `HoldingPosition.previousClose` (previous trading day's close per share, actual traded price) and `HoldingPosition.dailyProfitLossAmount` (the day's P/L as the broker reports it) —
  both optional, filled **only from fields present in the broker's holdings response**. Toss: `dailyProfitLoss.amount` → `dailyProfitLossAmount` / KIS domestic (`TTTC8434R`): current price `prpr` −
  day-over-day change `bfdy_cprs_icdc` → `previousClose` (`null` when it disagrees with the row's change rate `fltt_rt`).
  Nothing is filled for the other brokers (their holdings responses have no such field, or it has not been verified with real keys)
- Changed: the type of `TossHoldingsItem.dailyProfitLoss` went from `unknown` (optional) to `{ amount: number; rate: number } | null` — converted to numbers, `null` when missing or not numeric

## 0.4.0 — 2026-12-22

The main entry point can now be used from bundlers and WebViews (browser-like runtimes) — **breaking change**: the file stores moved to a subpath.

- **Breaking**: `createEncryptedFileStore` and `createPlainFileStore` (and their types) moved to `@ultracat/korea-broker-api/stores` (Node-only).
  Migration: just change the import path from `@ultracat/korea-broker-api` to `@ultracat/korea-broker-api/stores`
- Added: `BrokerDeps.tokenRevocation` — per-broker policy for when a not-yet-expired token is rejected (`'reissue'` | `'throw'`). The default stays `'reissue'`, same as before
- Added: `BrokerTokenRevokedError` — thrown under the `'throw'` policy when the token was invalidated by a new issue elsewhere. Cleared with `invalidateBrokerTokens`
- Added: optional `BrokerDeps.fetch` — inject the HTTP implementation (e.g. a WebView's native HTTP)
- Changed: the credential key hash uses Web Crypto instead of `node:crypto`. No Node-only module is used outside `src/stores`
- Changed: if credentials are invalidated while a token is being issued, the call restarts instead of using a token issued with the old key

## 0.3.0 — 2026-12-21

- Added `fetchNhOverseasTradingPnl` — NH's official overseas (US) realized P&L per stock (the overseas part of the combined `/common/inquiry/v1/tradingPnl`, converted to KRW, `iem_cd` is the ticker).
  The old overseas period P&L (per order date) had no per-stock values. NH's official docs: computed from assumed fee rates, so it can differ from the actual figures
- Updated the NH real-response record: confirmed with real keys that the combined P&L APIs answer with a list `Output_0` (array) and totals `Output_1` (object) (list rows not measured yet)

## 0.2.0 — 2026-12-21

Follows NH Investment & Securities moving its domestic and overseas P&L APIs to combined APIs — **breaking**: the field names of the rows `fetchNhDomesticTradingPnl` returns changed.

- `fetchNhDomesticTradingPnl`: queries the combined domestic/overseas `/common/inquiry/v1/tradingPnl` for domestic only, replacing the removed `/krstock/inquiry/v1/tradingPnl`.
  Row fields follow the new spec — e.g. `sll_qty`→`sll_dcp_cns_qty`, `sll_amt`→`sll_dcp_cns_amt`, `pls_amt`→`rzt_pls_amt` (realized P&L).
  There is no separate tax field anymore (`sll_xns_amt` sell costs, `sdr_xps1` total costs). NH's official docs: computed from assumed fee rates, so it can differ from the actual figures
- Spec watch (`spec/watch.json`) NH list: `krstockInquiryTradingPnl` and `gbstockInquiryPeriodPnl` → `commonInquiryTradingPnl` and `commonInquiryPeriodPnl`

## 0.1.1 — 2026-12-09

Release process changes only — the library code and public API are the same as 0.1.0.

- First version published through GitHub Actions trusted publishing (OIDC), with provenance. 0.1.0 was published locally by the owner
- The release workflow (`release.yml`) creates a GitHub Release from that version's CHANGELOG section after publishing to npm (write permission only in that job, which never runs npm).
  It stops before publishing to npm if the CHANGELOG has no section for that version

## 0.1.0 — 2026-12-09

First public release.

- Open API clients for Toss Securities, Korea Investment & Securities (domestic and US), NH Investment & Securities, Kiwoom Securities, LS Securities, DB Securities and KB Securities, with the common adapter (`BrokerAdapter`) and `configureBrokers` injection
- Two entry points: `@ultracat/korea-broker-api` and `@ultracat/korea-broker-api/util`
- Token stores `createEncryptedFileStore` (AES-256-GCM) and `createPlainFileStore` (plaintext, for testing and development)
- Live-server check tool `npm run check:<broker>` (a development tool in the repository, not in the npm package)
- Repository development tools (not in the npm package): `npm run try -- <broker>` (try it with your own keys, `docs/try.en.md`), `npm run verify`, `npm run smoke:pack`
- Docs: `docs/usage.en.md` (developer guide) and `docs/try.en.md` (test your keys with `npm run try` in the repository, or with a single script after installing the npm package)
- Type declarations (`.d.ts`) include JSDoc descriptions, so editors show function and field docs (English first, Korean original below; the JS output has no comments)
- An API reference in the usage guide (`docs/usage.en.md`) listing every public name, grouped by broker
- `kstMonthsAgo(n, now?)` in `/util` — the `YYYY-MM` n months ago by the Korean date
- Broker function names carry the broker name (e.g. `tossDisplayName`, `fetchKisDomesticPrice`), so plain imports never collide without a namespace; date helpers are in `/util`
- Missing credentials raise `BrokerCredentialsMissingError` (`broker`, `label`, `fields`) — use these values to write your own message for users
- Truncated lists are never returned as complete results: pagination throws when it hits the page cap (Toss, KIS, NH, Kiwoom, LS, DB) or when the same cursor comes back (Toss, KIS).
  The KIS domestic balance is paged through to the end as well
- KB Securities trade history throws `KbHasMorePagesError` (`from`, `to`) when a next page exists — split the period and call again. A KB response without a result (`dataBody`) throws instead of returning an empty list
- If only the overseas balance fails, `getPortfolio` returns the domestic part with `failedMarkets: ['US']` (KIS, NH, Kiwoom, LS, DB)
- If saving a token file fails, the call still succeeds — a warning is logged and the in-memory token is used for the rest of the run (no reissue)
- LS and DB also read gateway error codes (invalid token `IGW00121`/`IGW00123`, rate limit `IGW00201`) to reissue the token or retry. LS overseas balance is also fetched to the end via continuation
- Continuation that says "more" with an empty next key is an error (Kiwoom, LS, DB). Failures that arrive as HTTP 200 (unparseable response, business error, etc.) carry `status` 502
- Dividend candidate functions (Kiwoom, LS, DB) all return `{ accountId, candidates }`, and the candidate types `KiwoomDividendCandidate`, `LsDividendCandidate`, `DbDividendCandidate` are exported
- `invalidateBrokerTokens` is async (`Promise<void>`); the secret store's `remove()` may be `void | Promise<void>`
- DB US trade ids are built from the fill's own fields (order date, order number, settlement date, quantity, price) — the same fill keeps its id across query ranges and row orders (only fully identical rows get `-2`, …)
- The spec auto-update workflow (`spec-watch.yml`) is split into two jobs: the one that installs and runs dependencies is read-only; the one that opens the PR never runs npm and applies only a patch limited to allowed paths. The release workflow (`release.yml`) also separates the verify job from the publish (OIDC) job
- Toss market info (warnings, indicator candles, sectors) throws instead of returning an empty list when the response shape is unexpected
- Security policy `SECURITY.md` in the repository (private vulnerability reporting)
- Zero runtime dependencies, Node 22 or later

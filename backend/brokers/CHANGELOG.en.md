# Changelog

[한국어](CHANGELOG.md) | English

This package follows [Semantic Versioning](https://semver.org/). While on 0.x, a minor version may contain breaking changes.

## 0.1.0 — 2026-12-08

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
- Security policy `SECURITY.md` in the repository (private vulnerability reporting)
- Zero runtime dependencies, Node 22 or later

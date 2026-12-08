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
- Type declarations (`.d.ts`) include JSDoc descriptions, so editors show function and field docs (the JS output has no comments)
- `kstMonthsAgo(n, now?)` in `/util` — the `YYYY-MM` n months ago by the Korean date
- Public naming rule: broker functions and helpers carry the broker name (e.g. `tossDisplayName`, `tossHeldShareClass`, `tossMonthlyCloseList`); generic date helpers live in `/util`
- Missing credentials raise `BrokerCredentialsMissingError` (`broker`, `label`, `fields`) — its message does not assume any particular UI on the consumer's side, so build user-facing guidance from these values
- Zero runtime dependencies, Node 22 or later

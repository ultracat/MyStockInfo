# backend

Express server. Imported directly as `@mystock/backend` from `electron/` and run inside the Electron main
process (not a separate process). It can also run standalone (`npm run dev`), but then it can't use
`Electron safeStorage`, so credentials are stored unencrypted — a dev/test-only fallback.

Details and history live in `notes/` (**in Korean**) — read the note for the topic of the file you're changing first. **Knowledge of the brokerage APIs themselves** (auth·rate limits·fields·TRs·spec watching)
lives in the public package's [brokers/CLAUDE.md](brokers/CLAUDE.md)·`brokers/notes/`; the notes here only cover how the app uses the results.
This file holds only the map and pitfalls that span multiple tasks. `notes/X.md` paths inside notes are relative to this folder.

## Notes

| Topic | Doc | When to read |
|---|---|---|
| Entry point·secret storage·JsonStore·token management | [Foundation, entry point](notes/기반-진입점.md) | When changing `index.ts`·`server.ts`·`secureStorage.ts`·`credentials.ts`·`secretJsonStore.ts`·`jsonStore.ts`·`paths.ts`·`brokerSetup.ts`, or adding `await` to keychain functions |
| How the app uses broker adapters·routes | [Broker adapters](notes/증권사-어댑터.md) | `knownBrokers`·`brokerIds`·`brokerSetup`, Toss·KIS routes, Express 5·TypeScript versions, route error handling |
| KB Securities sync·per-account cash | [KB Securities](notes/KB증권.md) | `routes/kb.ts`, KB sync, cash tile |
| Kiwoom·NH·LS·DB Securities (app side) | [Kiwoom, NH, LS, DB](notes/키움-NH-LS-DB.md) | The matching `routes/*Reports.ts`, how far paper-trading accounts are exposed in the app |
| Local stores·write-through·CSV import | [Local stores, CSV](notes/로컬저장소-CSV.md) | `db/holdingsStore.ts`·`db/tradesStore.ts`, `routes/holdings*.ts`·`trades*.ts`, imports, row ownership (`rowOwnership.ts`) |
| Dividend records·sync·upcoming dividends·KIS official realized P&L | [Dividends](notes/배당.md) | `db/dividends.ts`, `dividendSync/`, `upcomingDividends.ts`, `routes/kisReports.ts`, market holiday calendars |
| Toss invested principal·market info·asset snapshots·monthly closes | [Market info, extras](notes/시장정보-부가기능.md) | `cashFlows/toss.ts`, `marketInsights.ts`·`routes/marketInfo.ts` (incl. sectors; phase-1 paths in `core/routes/marketSettings.ts`), `portfolioSnapshots`, `dailyNetWorth.ts`·`shared/netWorth.ts` (net-worth math shared with the frontend — must import nothing), `fetchTossMonthlyClosePrices`·`monthlyCloseCache.ts` |
| Account aliases·tax types | [Account aliases, tax types](notes/계좌-별칭-세금유형.md) | `db/accountLabels.ts`·`db/accountTaxTypes.ts`, display account numbers |
| Stock links·watchlist·automatic stock-name lookup | [Stocks, watchlist, names](notes/종목-관심종목-종목명.md) | `db/stockLinks.ts`·`db/watchlist.ts`·`db/stockNames.ts`·`stockNameResolver.ts`·`routes/stockInfo.ts`, daily candles·change rates, `dayQuotes.ts`·`marketSession.ts`·`routes/quotes.ts` (quotes that fill gaps in today's P&L), `lastPrices.ts` (last prices of sold stocks) |
| Exchange rates (Toss·Korea Eximbank·monthly average) | [Exchange rates](notes/환율.md) | `exchangeRateResolver.ts`, `fx/*` (auth key·cache·monthly average) |
| Google Sheets integration | [Google Sheets](notes/Google-Sheets.md) | `src/google/*`, `routes/google.ts`, OAuth·re-login·full-replace import |
| Backup/restore·automatic local backup | [Backup](notes/백업.md) | `backup.ts`·`backupCrypto.ts`·`autoBackup.ts`·`routes/backup.ts`, when adding a new data file or secret file |
| Plans·alerts·report PDF·new-version notice·app info | [Plans, alerts, app info](notes/계획-알림-앱정보.md) | `db/planner.ts`·`alerts.ts`·`lastBuyDay.ts`·`dividendChange.ts`·`dart/*`·`dividendSyncAll.ts`·`routes/report.ts`·`updateCheck.ts`·`routes/about.ts`·`generate-app-info.cjs` |
| AI connection (local read-only MCP server) | [AI connection](notes/AI-연결.md) | `src/aiConnection/*`, `routes/aiConnection.ts`, `shared/realizedSales.ts`; before adding a field to any tool |
| Verification·spec watch·automated tests (app side) | [Verification, spec watch, tests](notes/검증-명세감시-테스트.md) | MyStock's `check:*` wrappers (app-only checks), `test/`, CI |
| Backend core split (mobile) | [Core split](notes/코어-분리.md) | `src/core/**` (routes·Platform·memory Platform·`index.ts` entry), moving a route into the core, `test/coreNeutral.test.ts` failures |

## File map

App code is in `backend/src/`. Brokerage code is `backend/brokers/` = public package `@ultracat/korea-broker-api` (workspace, always built from source) — the app imports it only by package name
(`@ultracat/korea-broker-api`·`/util`). The package knows nothing about the app (`brokers/CLAUDE.md`).

- `src/index.ts` — `startServer(port = 4317, apiToken?)`, handles listen `'error'`, starts the backup·alert schedules.
- `src/server.ts` — `createApp({ apiToken })`: registers routers, `/api/*` Bearer token check, CORS, final error handler, `express.json` 20mb.
- `src/secureStorage.ts` — single source of the keychain envelope (`sealJson`/`openJson`) and `getSecureStorageState`.
- `src/credentials.ts` — brokerage keys (`hasCredential` doesn't throw / `getCredentialFields` decrypts).
- `src/secretJsonStore.ts` — envelope store for brokerage access tokens (`<broker>-token.json`); `src/sealedValueStore.ts` — user-entered keys (exchange-rate key·OpenDART key·Google client).
- `src/jsonStore.ts` — `JsonStore<T>` (atomic write, corruption quarantine, memory cache). `src/paths.ts` — `getDataDir()`.
- `src/routes/` — routes. `asyncRoute.ts`, `brokerApiError.ts` (`handleBrokerApiError`), `importResult.ts`.
- `src/db/` — local stores (holdings·trades·dividends·aliases·tax types·links·watchlist·stock-name SQLite·snapshots·planner·monthly-close cache).
- `src/rowOwnership.ts` — decides which API·sync rows imports must not touch.
- `src/dividendSync/`, `src/dividendSyncAll.ts`, `src/upcomingDividends.ts`, `src/dividendHistory.ts` (multi-year per-share history), `src/krMarketCalendar.ts`·`src/usMarketCalendar.ts` — dividends.
- `src/stockNameResolver.ts`, `src/exchangeRateResolver.ts`, `src/fx/` — stock name·current price·exchange-rate fallbacks.
- `src/google/` — Sheets integration. `src/phoneFile.ts`·`routes/phoneFile.ts` — passphrase-encrypted phone file (same content as the phone sheet; **WebCrypto only, core-neutral** — the phone opens it; [Google Sheets](notes/Google-Sheets.md)). `src/backup.ts`·`backupCrypto.ts`·`autoBackup.ts` — backup. `src/alerts.ts` — OS notifications (pure parts: `lastBuyDay.ts`, `dividendChange.ts`). `src/dart/`·`routes/dart.ts` — OpenDART disclosures (desktop only; the key is in the request URL — never log URLs or raw fetch errors). `src/updateCheck.ts` — new-version check.
- `src/aiConnection/` — AI connection: a second listener (own port 24317·own token, off by default) for AI apps. **Tools read stored values only and must never call a broker, issue a token or write**; every new field needs a weights-only decision ([AI connection](notes/AI-연결.md)).
- `src/desktopSettings.ts`·`routes/desktopSettings.ts` — desktop app behavior (`desktop-settings.json`: tray residency, first-run guide dismissed) + `DesktopShell`, the handle the Electron main passes to `startServer` for OS-side work
  (tray, login item, opening the window on notification click). Start-at-login is not stored — the OS login item is the truth.
- `src/brokerSetup.ts` — `ensureBrokersConfigured()`: injects credentials·token store (`SecretJsonStore`)·cache into the package (`configureBrokers`). Safe to call repeatedly;
  stores are created fresh on each call so `getDataDir()` is called late. Called from ① the top of `createApp()` ② `credentials.ts` (before token invalidation)
  ③ `scripts/lib/live-check.cjs` ④ `test/setup.ts`. **Any new entry point that uses broker functions must call it first** (otherwise `BrokersNotConfiguredError`).
- `src/core/platform.ts` — `Platform` injection point (stores·stock-name cache·credentials·secrets·notify); db modules use only `appStore(...)`. `src/desktopPlatform.ts` — `ensureDesktopPlatform()`
  (JsonStore·SQLite·keychain·OS notify + desktop-only side effects: trades id migration, legacy monthly-close file removal), called from the same ①③④ entry points (otherwise `PlatformNotConfiguredError`).
  Core-side code reads credentials·the Eximbank key only via `platform().credentials`/`.secrets` (incl. `brokerSetup`'s supply to the package); `credentials.ts` keeps the side effects (token invalidation etc.).
- `src/core/index.ts` — core entry (`phase1Routes`, Platform, `matchRoute`·`parseQuery`, `createMemoryPlatform`; `@mystock/backend/core`) bundled by the mobile app. **Files reachable from it must not import `node:*`·`electron`·`express`·`cors`·`adm-zip` or use `Buffer`·`process`·`__dirname` — `test/coreNeutral.test.ts`** ([Core split](notes/코어-분리.md)).
- `src/brokerIds.ts` — the app's `BrokerId = ApiBrokerId | 'samsung' | 'mirae'` (+`isApiBrokerId`·`getBrokerAdapter`·`invalidateTokensFor`·`invalidatesTokensOnSave` — the save-time invalidation rule shared by desktop `credentials.ts` and the mobile CredentialsPort). The package only knows API brokerages (`ApiBrokerId`).
  `src/knownBrokers.ts` — single source of brokerage ids·display names (CSV-only·KB hybrid policy). `samsung: []`·`mirae: []` in the settings response and `HoldingPosition.memo` (CSV-only) are app extensions.
- Everything that touches local stores is app code (`sync*` in `dividendSync/*`, `cashFlows/*`, `tossMonthlyClose.ts`, `rowOwnership.ts`). Response → dividend-candidate conversion (`classify*`·
  `fetch*DividendCandidates`)·pure calculations·API queries are in the package (they're brokerage knowledge).
- `test/` (app)·`brokers/test/` (brokerages) — `node:test` + `tsx --test`.

## ⚠ Pitfalls that span multiple tasks

**Async·keychain**
- Every function that goes through the keychain is **async** (async safeStorage API only, 2026-11-16) — `getCredentialFields`·`SecretJsonStore.read/write`·`SealedValueStore`·`getKisAccountId` etc.
- ⚠ **A missing `await` isn't caught by type checking** — `x() !== null`, `res.json({ configured: f() })`, `try { setX() } catch` silently go wrong. Check `await` on new calls (lint `no-floating-promises` catches some).
- Inside Electron without safe encryption (incl. `basic_text` on Linux without a keyring), **saving is refused** (409). Plaintext storage only outside Electron.

**Stores**
- A holding's `updatedAt` = last **content change**, not last fetch (unchanged fetches skip the write) — for age use `holdingFetchTimes()` ([Google Sheets](notes/Google-Sheets.md)).
- `JsonStore.read()` returns an object shared with the cache — **never mutate in place**; `write`/`update` with a new array/object.
- Corrupt files are quarantined and block reads·writes (default `onCorrupt: 'block'`). **If a new store is a cache, use `{ onCorrupt: 'reset' }`**.
- Data folder 0700, `JsonStore` files 0600 (2026-11-16).
- Never `JSON.parse` token files directly — use `SecretJsonStore` (tests: `readSecretJson`/`readStoredSecret`).
- New broker tokens: **name `<broker>-token.json` + `SecretJsonStore`** — backup excludes them by that naming rule.

**External requests·logs** (all three from `@ultracat/korea-broker-api/util`)
- New external requests use **`fetchWithTimeout`** instead of `fetch` (2026-11-26 — no bare `fetch(` remains). Not for large downloads.
- When logging brokerage responses, use **`shapeForLog`/`redactText`** — no `JSON.stringify(raw)` (2026-11-16). 502·500 response messages also go through `redactText`.
- Korean dates **only via `kstDate`** — no `getDate`/`getDay`·inline `+9*3600_000` (2026-11-26). Exception: file names in `autoBackup.ts`.

**Tokens·cache** (pitfalls of token management·caching·response parsing are in `brokers/CLAUDE.md`)
- KIS token issuance is limited to once per minute (`EGW00133`) and a token lasts ~24h — KIS asks you not to reissue often; NH sends the account holder a security alert on every reissue; Toss allows one token per account (reissuing invalidates the previous one) — don't cause unnecessary reissues.
- ⚠ **Token file names·location·envelope format (`<broker>-token.json`, `SecretJsonStore`) are byte-for-byte the same as before the package split** — breaking this forces reissues after an update (constraints above).
  `test/brokerStorage.test.ts` checks this with a real `SecretJsonStore` (don't remove it).

**Save·sync rules**
- A query where only some markets failed carries `failedMarkets` and calls `replaceSnapshot(..., { keepMarkets })` — never turn a failure into a deletion.
- Paper-trading accounts (NH 03) are excluded from write-through·dividend sync·principal·realized P&L.
- Row ownership: CSV·Sheets imports skip rows of API·synced accounts (`skipped`). For dividends, `isDividendSyncOwned` (per brokerage; KIS·LS KRW only).
- Dividend `amount` is **after tax**, `tax` is withholding (pre-tax = sum). For ISA·pension savings·IRP, after-tax = pre-tax and tax is 0 (`isTaxDeferredAccount`).
- `replaceSyncedDividends` doesn't delete existing records on a 0-row response.
- A Sheets import changes nothing if even one row fails (`aborted: true`).
- In holdings CSV, `lastPrice`/`marketValue` prefer API quotes; `profitLossAmount`/`profitLossRate` are always recalculated (CSV values ignored).

**Express·TypeScript**
- **Express 5** (2026-11-26): `server.ts` normalizes an empty `req.body` to `{}`; path syntax changed (`/*splat`, `{/:x}`).
- **Stay on TypeScript 6.0** (`typescript-eslint` supports only `typescript <6.1.0`, and 7.0 has no JS API for type-aware lint rules; Dependabot blocks `>=6.1.0`). When upgrading, first resolve peer conflicts with `rm -rf node_modules && npm ci`.

**Tests**
- **Import `test/setup.ts` first in every test file** — otherwise tests write to the real data in `backend/data/`. It also blocks `fetch` to any non-local host (stub `globalThis.fetch` to fake outside replies).
- Tests run outside Electron, so `sealJson` produces a plaintext envelope — old-format backups build `{ data, encrypted: true }` by hand.
- Brokerage tests (`brokers/test/`) live inside the package — they don't import app code (the package's lint blocks it).

## Don't touch / decided against

- **Don't register KB Securities in `registry.ts`** — its app key is bound to one account so it doesn't fit `BrokerAdapter`; `routes/kb.ts` only syncs, calling the package's KB functions (`fetchKbPortfolio`·`fetchKbTradeHistory`) directly; trade history is split by month when KB reports a next page (`src/kbTradeHistory.ts`). KB cash·dividends are not integrated.
- Per-account cash is for API brokerages only — don't build a separate store·import for CSV-only brokerages (user decision, 2026-08-19).
- No KIS overseas current-price fallback (don't guess exchange codes). KIS overseas dividends are manual since there's no per-account API.
- No automatic update installation (no code signing) — **notify only** about new versions.
- Automatic spec-update PRs are opened in the library repo (received via `brokers:pull`) and **don't change app code**; never guess and switch fields at runtime.
- Never hand-edit generated files (`*Spec.gen.ts`·`liveFields.gen.ts` in `brokers/`, `src/generated/appInfo.ts`).
- Don't convert Toss `accountSeq` in the local DB into real account numbers — convert only for display·export.
- Tax-law limit defaults follow the enacted law effective 2027-01-01 — don't make proposed amendments the defaults.
- No native addon dependencies (assumes `asar: true` + `npmRebuild: false`) — stock-name cache uses `node:sqlite`, zip uses `adm-zip`.

## Change together

- New brokerage (API): the package procedure (`brokers/CLAUDE.md` "New broker / new API") + the app's `knownBrokers.ts`·`brokerIds.ts` + MyStock check wrapper `scripts/<broker>-live-check.cjs`.
  After merging, `npm run brokers:push` (→ library PR — **the commit messages are public too**).
- New brokerage (CSV-only): one line in `knownBrokers.ts`.
- When starting to use a new API (TR), add one line to `brokers/spec/watch.json` + `npm run spec:update` (the package's `specCoverage.test.ts` checks this).
- New frontend `fetch` paths must carry `AUTH_HEADER` (like `downloadBackup`, which is outside `request<T>`).
- Keep the holdings Sheets header (`HOLDINGS_SHEET_HEADER` etc. in `sheetSchemas.ts`) and the frontend `HOLDINGS_CSV_HEADER` in sync on column names·order.
- New secret file → handle it in `backup.ts`'s `KEYCHAIN_FILES`·`secrets.enc.json`. New data files matching `SAFE_FILENAME_RE` are backed up automatically.
- New runtime dependency → same version in the root `package.json` too (electron-builder packages from it).
- The app version lives only in the root `version.json`.
- If you change the storage format of `upcoming-dividends.json`, bump `SNAPSHOT_VERSION`.
- Each year around June, when the next year's exchange calendar is published, add a year to `src/krMarketCalendar.ts`.

## Rebuild·restart

- `tsconfig.json` `include` is `src` only — `npm run build` builds the package (`@ultracat/korea-broker-api`) first. Type-check tests with `npm run typecheck:test`.
- Restart the app after a backup restore (open `stockNames.sqlite` handle) — packaged builds use `requestRestart`; dev doesn't pass it.
- Live-server checks `check:<broker>` (`-- --record` records response shapes) run under Electron. `check:toss` won't start while the app is running (one token).
- Kiwoom·LS·DB have never been called with real keys — once keys arrive, start with `check:<broker> -- --record`.

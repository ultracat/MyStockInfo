# korea-broker-api — Korean brokerage Open API library

`@ultracat/korea-broker-api` (MIT, public on npm). A TypeScript (CommonJS + `.d.ts`) library that fetches accounts, holdings, trade history, quotes and
dividend source data from the Open APIs of Toss Securities, KIS, NH, Kiwoom, LS, DB and KB Securities. Zero runtime dependencies (Node built-in `fetch`, `node:crypto`), Node 22+.
This file holds only the map and pitfalls that span several tasks — details live in `notes/`. The Korean notes are the originals; links below go to the English versions.

| Topic | Notes |
|---|---|
| Shared modules (cache, limiter, tokens, `fetchWithTimeout`, `kstDate`), Toss Securities, KIS domestic & US | [Shared, Toss & KIS notes](notes/공통-토스-KIS.en.md) |
| KB Securities (app key = one account, outside the adapter) | [KB Securities notes](notes/KB증권.en.md) |
| Kiwoom, NH (incl. paper trading), LS, DB (`xingFamily.ts`) | [Kiwoom, NH, LS & DB notes](notes/키움-NH-LS-DB.en.md) |
| Official spec watch, KIS verification bundle, response-shape records, live-server checks, automated tests | [Spec watch notes](notes/명세감시.en.md) |

## ⚠ This folder exists identically in two repositories

The root of the public repo `ultracat/korea-broker-api` = `backend/brokers/` in the MyStock repo (two-way git subtree sync). MyStock is this library's **test application**
(where it is checked with real keys). Therefore:
- **Don't write about consuming programs (MyStock included) in this folder** — comments and docs say "the consumer". `test/publicText.test.ts` blocks app words and
  `test/pathNeutral.test.ts` blocks the `backend/brokers` path notation. All paths are relative to the package root (`src/…`, `spec/…`).
  This `CLAUDE.md` itself is exempt from both checks — it is the maintainers' map and names the mirror repo.
- **It is a public repo** — never put real account numbers, amounts, holdings or real data counts in code, comments, docs, tests or **commit messages** (the sync makes MyStock commit messages public too).
  Examples use fake values (`123-45-678901`). gitleaks (`.gitleaks.toml`) only looks for key shapes.
- The version (`package.json` version) is decided by the library repo. Publishing: `v*` tag → `release.yml` (trusted publishing, provenance; the tagged commit must be on `main`,
  and a version already on npm is skipped — 0.1.0 is published locally by the owner first). Three jobs: `verify` (no OIDC — `npm ci`, `npm run verify`, `npm pack` → artifact;
  also stops if `CHANGELOG.md` has no `## <version> — ` section), `publish` (`id-token: write` only here — no checkout, install or cache; publishes that tarball)
  and `github-release` (`contents: write` only here — never runs npm; GitHub Release from that CHANGELOG section, skipped if it exists). Keep install scripts and caches out of the OIDC job.
  `spec-watch.yml` is split the same way: `check` (read-only, no token, runs npm → patch artifact) and `open-pr` (write permissions, applies the patch, never runs npm/Node).

## Documentation languages

- Korean originals + English versions `<name>.en.md` (README, CHANGELOG, `docs/`, `notes/`, `spec/`). Each links to the other on line 3. Change both **in the same commit** —
  `test/docsLanguages.test.ts` checks that every pair exists and cross-links.
- `CONTRIBUTING.md`, `SECURITY.md` and this `CLAUDE.md` are English-only (no `.en.md`; the test rejects Hangul outside code and link targets).

## Layout

```
src/        index.ts(public entry) util/index.ts(second entry — kstDate, logRedact, fetchWithTimeout) config.ts(injection) registry.ts types.ts errors.ts
            tokenManager.ts responseCache.ts rateLimiter.ts responseShape.ts stores/(encrypted & plain file stores) toss/ kis/ nh/ kiwoom/ ls/ db/ kb/
test/       node:test + tsx, fake servers (no real keys), helpers.ts(useMemoryBrokers)
spec/       watch.json, kis-catalog.json, snapshots/(official spec snapshots + <broker>-live.json response shapes) — not MIT-licensed (NOTICE)
scripts/    spec-watch.cjs, kis-verify.cjs, lib/kis-catalog.cjs, live-check/(live-server checks — core, per broker, cli), try/(try-it tool), verify.cjs, smoke-pack.cjs
docs/       usage.md(developer guide — examples type-checked by test/docsExamples.test.ts), try.md(try with your own keys)
```

## Public API and boundaries

- Only the three entries in `package.json` `exports`: `@ultracat/korea-broker-api` (= `src/index.ts`), `/util` and `/stores` (Node-only file stores). Node blocks deep paths (`ERR_PACKAGE_PATH_NOT_EXPORTED`).
- Broker names work both ways: `export * as toss from './toss'` (namespace) **and** flat (`fetchTossPrices`). Prefix names with the broker so they don't collide —
  tsc reports collisions as TS2308.
- Each broker's `index.ts` exports **only the names the consumer needs** (widen when needed).
- **Test-only exports** (`resetBrokersConfigForTest`, `setNhMaxPagesForTest`, and `setDefaultFetchTimeoutForTest` in `/util`) are outside the semver guarantee (stated in the README).
- Dev export condition `@ultracat/source` (→ `src/*.ts`): lets tests and type checks in a repo that uses this folder as a workspace see the source instead of dist. The published package has no `src`, so it's irrelevant there.
- During 0.x a minor may mean a breaking change — record renamed or removed public names in the CHANGELOG.

## Injection — `configureBrokers(deps)` (`src/config.ts`)

`BrokerDeps` = `credentials` (`get` async, `has` sync — `isConfigured()` is sync) + `secretStore(fileName)` (tokens — async `read`/`write`, `remove`) +
`cacheStore(fileName, initial)` (re-fetchable cache — sync, empty when corrupted). Not rewritten to be instance-based — it is **module-level global config**, so one process
can't use two accounts at once, and two copies of the package get split config.
- ⚠ Calling a broker function before configuring throws `BrokersNotConfiguredError`. Call `brokerDeps()` **inside functions** (at module load it isn't configured yet).
- ⚠ **Don't change the token file name `<broker>-token.json` (`tokenFileName(broker)`) or its storage format** — if the consumer's saved token can't be read, a reissue happens:
  Toss allows one token per account (other connections drop), KIS limits issuance to once per minute (`EGW00133`) and asks you not to reissue often, NH sends the account holder a security alert on every reissue.
- Ready-made stores: `createEncryptedFileStore({ dir, key })` (AES-256-GCM, files 0600 / folder 0700, atomic writes, 32-byte key — wrong length is an error, decryption failure = "no token" + warning) and
  `createPlainFileStore({ dir })` (plain text — tests and development, also `cacheStore`). `src/stores/`, exported only from the `/stores` subpath (Node-only, kept off the main entry).

## ⚠ Pitfalls that span several tasks

- New outbound requests use **`fetchWithTimeout`**, not `fetch`. When logging responses use **`shapeForLog`/`redactText`** (raw bodies can contain account numbers).
- Korean dates **only via `util/kstDate.ts`** — no `getDate`/`getDay`, no inline `+9*3600_000`.
- All tokens go through **`createTokenManager`** (shares concurrent issuance, retries once, detects key changes). `withCache` keys **start with `'<broker>:'`**. Don't cache failures or partial successes with a long TTL.
- Toss amounts, quantities and ratios are **strings** — convert at the client boundary with `toNum()`/`parsePrice()`. For KIS, **check `msg_cd` before `res.ok`** (rate limits can also come as HTTP 500).
- Continuation queries **throw** at the page cap (200) (Toss, KIS — incl. the domestic balance `TTTC8434R`, NH, Kiwoom, LS, DB — Toss and KIS also throw on a repeated cursor; NH, Kiwoom, LS and DB
  deliberately stop on a repeated key, as NH's official SDK does — it may be the normal end signal, unverified with real keys) — so a truncated list is never returned as if it were complete.
  New loops follow the same rule (no silent `for (page < N)` stop). KB: `kbPost` throws when a 200 response has no `dataBody` (error envelope — `?? []` would read as "0 holdings");
  trade history fetches one page and throws the exported `KbHasMorePagesError` (`from`/`to`) if `nxt_key` exists (continuation not implemented); it skips ledger rows that aren't trades.
- KIS reports an expired token as HTTP 200 + `msg_cd` `EGW00123` too, not only 401 — treated like a 401 (reissue once, retry). Token responses without `access_token` (or non-JSON) throw (KIS, Toss).
- Toss daily candles use **`adjusted=false`** (actual traded prices).
- JS is built with `removeComments: true` (`tsconfig.json`), but declarations are built separately **with comments** (`tsconfig.types.json`; `npm run build` runs both) —
  so **src JSDoc ships in the npm package's `.d.ts` and is public text** (never put real data or consumer-specific wording in it). `smoke:pack` checks that `.d.ts` has JSDoc and JS has none.
  The build deletes `dist` first (so stale files don't get published).
- Public names carry the broker prefix (`tossDisplayName`, not `displayNameOf`); generic date helpers live in `/util` (`kstMonthsAgo`) — `test/publicApi.test.ts`.
- Every public export needs a JSDoc whose **first paragraph is English** (Korean original below it) and a row in the API reference tables of `docs/usage.md` and `docs/usage.en.md` — `test/publicDocs.test.ts`. Start the JSDoc with what it returns or does, not background.
- TypeScript is **pinned exactly** (currently 6.0.3) — same source + same version = same `dist` (the consumer can byte-compare against the npm package). `typescript-eslint` 8.x supports only `<6.1.0` (its peer range), so Dependabot ignores `typescript >=6.1.0` (`.github/dependabot.yml`) — lift both together.
- Don't hand-edit generated files (`*Spec.gen.ts`, `liveFields.gen.ts`) — `npm run spec:types`; CI checks with `git diff`.
- Confirm broker API fields and endpoints **against the official docs** — never guess. Don't pull in the official Python libraries ([spec watch notes](notes/명세감시.en.md)).

## New broker / new API

1. Client and adapter in `src/<broker>/` (`BrokerAdapter`, `src/types.ts`) — `createTokenManager`, `withCache`, `fetchWithTimeout`, `brokerDeps()`.
2. Register in `src/registry.ts`, add to `ApiBrokerId`. Credential fields in `src/credentialFields.ts`.
3. Exported names in `src/<broker>/index.ts`; `export * as <broker>` and `export *` in `src/index.ts`.
4. One line per API used in `spec/watch.json` + `npm run spec:update` (checked by `test/specCoverage.test.ts`).
5. Live-server check `scripts/live-check/<broker>.cjs` (`run(ctx)`, `ctx.require('<broker>/<file>')`) + `check:<broker>` in `package.json`.
6. README's supported-brokers table and CHANGELOG (both Korean and `.en.md`).

## Commands

`npm run verify` (before a PR — same steps as CI: build, lint, typecheck:test, test, `spec:types` + `git diff --exit-code` on generated files, `kis:verify --offline`, then `audit:public --auto-only` + `smoke:pack`; keep `scripts/verify.cjs` and `ci.yml` in step), `smoke:pack` (packs the package locally with `npm pack`, installs that tarball into an empty project and checks it),
`try -- <broker>` (developers try it with their own keys — `scripts/try/`, not in the npm package, `docs/try.md`), `spec:check|update|types`, `kis:verify|catalog|types|record`,
`check:<broker>` (live server — mind real keys and tokens, [spec watch notes](notes/명세감시.en.md)), `audit:public` (pre-publication check).

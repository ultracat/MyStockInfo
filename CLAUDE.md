# MyStock

> **🔎 To first check how existing app behavior is implemented, search this repo's qmd index first** (user instruction, 2026-12-03)
> — MCP `qmd-mystock` (CLI `qmd --index mystock …`). Collections `mystock-code` (backend·frontend·electron·scripts sources) · `mystock-docs` (CLAUDE.md·`*/notes/`·README·manual·CHANGELOG).
> Config is `~/.config/qmd/mystock.yml` (outside the repo, per PC). On commit·pull·push a local git hook (`.git/hooks/qmd-reindex.sh`, not committed)
> runs update → embed → cleanup in the background (log `~/.cache/qmd/mystock-hook.log`). For uncommitted work in progress: `qmd --index mystock update && qmd --index mystock embed`.

An Electron desktop app that connects several brokerages' Open APIs to show holdings, cost basis, P&L, weights and dividends on one screen.
API integrations: **Toss Securities**, **Korea Investment & Securities (KIS, domestic + US)**, **NH Investment & Securities (Namuh, incl. paper trading)**, **Kiwoom·LS·DB Securities (none of the three verified with real keys)**.
**KB Securities** is in between — its app key is bound to a single account (no account-list API), so it only auto-syncs, filling a CSV-only store via the API
([KB Securities](backend/notes/KB증권.md)). New brokerage: API integration → "Broker extension points" below; CSV-only → one line
`hasApiIntegration: false` in `backend/src/knownBrokers.ts`.

## Where to read

npm workspaces monorepo. Each folder's `CLAUDE.md` holds only **a map + pitfalls that span multiple tasks**; details and history live in the same folder's `notes/*.md`
(**notes are in Korean**) — read the note for the topic of the file you're changing first (the notes table is at the top of each folder's CLAUDE.md).
**Write newly learned details·history·measurements into the relevant `notes/`**, and add only cross-task pitfalls to the folder CLAUDE.md in a line or two (split on 2026-12-03 — so folder docs don't swell back to 1,000+ lines). Don't say the same thing in both root and folder docs (the root is always loaded too).

| Folder | Doc | Contents |
|---|---|---|
| `backend/` | [backend/CLAUDE.md](backend/CLAUDE.md) | Express server — encrypted credential storage, local stores (holdings·trades·dividends etc.), routes, exchange rates·Sheets·backup·verification |
| `backend/brokers/` | [backend/brokers/CLAUDE.md](backend/brokers/CLAUDE.md) | Brokerage API integration = public npm package `@ultracat/korea-broker-api` (MIT, subtree-synced with repo `ultracat/korea-broker-api` — see "Broker extension points" below) |
| `frontend/` | [frontend/CLAUDE.md](frontend/CLAUDE.md) | React + Vite renderer UI, screen zoom, shared components |
| `electron/` | [electron/CLAUDE.md](electron/CLAUDE.md) | Main process — runs the backend in the same process, distribution builds·releases·security hardening |
| `mobile/` | [mobile/CLAUDE.md](mobile/CLAUDE.md) | Capacitor app for Android and iOS (read-only) — core bundled into the WebView, in-app transport, file/secure storage, native HTTP; CI builds `mobile-android.yml`·`mobile-ios.yml`, releases by `mobile-v*` tag (`mobile-release.yml`: signed APK/AAB + unsigned IPA, always draft + pre-release) |
| `docs/` | `docs/user-manual.md`, `docs/user-manual.en.md` | User manual (Korean original + English version) + screenshots (`images/`). Per-version changes are in the root `CHANGELOG.md`/`CHANGELOG.en.md` |

- The `AGENTS.md` in each folder is a symlink to `CLAUDE.md` (so other agents read the same instructions) — **edit only `CLAUDE.md`.**
- Build output·dependencies·local user data are listed in `.claudeignore` — don't read or search them (especially `backend/data/`, which is real data).
- **Docs languages**: public docs (README, CHANGELOG, CLA, docs/user-manual) are Korean originals with `.en.md` English versions — change both in the same commit;
  CONTRIBUTING.md and every CLAUDE.md are English-only; `*/notes/` stay Korean-only. `backend/test/docsLanguages.test.ts` checks this.
- **If you change user-visible behavior, update `docs/user-manual.md` and `README.md` — and their `.en.md` versions — in the same commit** (all are public user docs).
  Manual screenshots: **before capturing amounts·stocks·accounts·emails, replace the DOM text with fake characters and overlay a blur, then confirm with OCR
  that no real data is readable** (in a separate instance launched on a copy of the user data, `--user-data-dir` + `--remote-debugging-port`, with the main app
  closed since Toss allows one token per account). Don't keep raw captures in the repo. Screens that show one stock large, like watchlist detail, may be shot after
  replacing the copy's watchlist·trade history with **public stocks the user doesn't hold and fake accounts** (2026-11-19 — pick them against the holdings list, still check with OCR).
  Mobile screenshots (`docs/images/16-mobile-*.png`): the released APK's built-in sample data on an emulator started with `-read-only` (nothing is saved), after turning off the app's
  capture blocking in Settings; crop the status bar, 540 px wide.
- **Manual style**: one idea per sentence, action first, `name — explanation` bullets, tables for per-broker differences, each fact once (link instead of repeating). Headings are link targets (tested).

## Why the backend runs inside the Electron main process

API key encryption (`Electron safeStorage`, backed by the OS keychain) only works in the Electron main process. `electron/src/main.ts`
`import`s `@mystock/backend` directly and calls `startServer()` in the same process — don't "improve" this into a separate server process.

## Development workflow

```bash
npm install
npm run build:backend   # needed once first, since electron requires dist/src/index.js
npm run dev              # runs frontend (Vite) + electron together
```

- **During `npm run dev`, editing `backend/src/**`·`electron/src/**` rebuilds and relaunches Electron automatically** (`scripts/dev-electron.cjs` —
  whenever `tsc -w` reports 0 errors; with errors it keeps the current app. Each relaunch gets a fresh Toss token). `frontend/src/**` uses Vite HMR.
  Using the backend outside dev (live-server checks `check:*` etc.) still needs `npm run build:backend`.
- The backend listens on `127.0.0.1` only; ports aren't fixed — [electron/CLAUDE.md](electron/CLAUDE.md) "Ports are not fixed".
- Verify the full build with `npm run build` (backend → frontend → electron; the mobile web bundle is separate: `npm run build:mobile`).
- `npm test` (backend + frontend pure functions + Electron log redaction), `npm run lint` (ESLint — not style; only missing `await`·Promise conditions·React hook
  rules·banning `toISOString().slice` in the frontend, `eslint.config.mjs`), `npm run typecheck:test` (type-checks tests too — `tsx --test` doesn't check types).
  **On every push·PR, `.github/workflows/ci.yml` runs build → lint → typecheck:test → test → `npm audit --omit=dev`** (+ full-history gitleaks).
  CI's Node is set by **`.nvmrc` alone (24 — same major as Electron's bundled Node)**. When bumping the Electron major, bump `.nvmrc`·`@types/node` too.
- **Watching brokerages' official specs**: `spec:check`/`spec:update`/`spec:types` (APIs in use: `backend/brokers/spec/watch.json`; generated types `*Spec.gen.ts`
  are never hand-edited), for KIS `kis:verify`/`kis:record`, live-server checks `-- --record`. The weekly update PR is opened by **the library repo's `spec-watch.yml`**
  and MyStock receives it with `brokers:pull` (running it on both sides makes generated files conflict).
  Everything on spec watching·automated tests: [Verification, spec watch, tests](backend/notes/검증-명세감시-테스트.md).
- **The app icon's single source is `build/icon.svg`** — after editing, `npm run generate:icons`; never edit the generated files ([App icon](electron/notes/앱-아이콘.md)).
- **Screen zoom is magnifier zoom (CSS `transform: scale`), not page zoom** — [frontend/CLAUDE.md](frontend/CLAUDE.md) "Screen zoom".
- **Releases run on GitHub Actions** (Apple Silicon can't cross-build Windows·Linux): bump only `version.json`, then `npm run release:tag` →
  `release:build` (builds for three OSes + a **draft** release, notes from `CHANGELOG.md`). Local artifacts: `npm run package:mac|linux|win`. No code signing →
  Gatekeeper·SmartScreen warnings — [Releases](electron/notes/릴리스.md)·[Distribution builds](electron/notes/배포-빌드.md).

## Broker extension points

1. Implement the adapter in `backend/brokers/src/<broker>/` (`BrokerAdapter` interface, `backend/brokers/src/types.ts`)
2. Register it in `backend/brokers/src/registry.ts`
3. Declare credential fields in `backend/brokers/src/credentialFields.ts` → the Settings screen form renders automatically (no frontend change needed)

Routes/frontend depend only on `BrokerAdapter`, so they're reused as-is. **`backend/brokers/` is the public package `@ultracat/korea-broker-api` (MIT)**, and
the app imports it only by package name (`@ultracat/korea-broker-api`·`/util`) (workspace — always built from source). Injection (`configureBrokers`)·procedures: `backend/brokers/CLAUDE.md`.
- ⚠ **That folder has the same content as the public repo** — don't write about the app there (a test blocks it), and commits touching brokers are **public down to the message**,
  so don't mention real data·app internals. Keep them in separate commits from app changes. After merging, `npm run brokers:push` (→ library PR); library-side changes come in with `brokers:pull`;
  status via `brokers:sync-status`. **Gate before `release:tag`** (`brokers:release-check`): source identical to library main · that version is on npm · source-built dist = published build.

## Good to know

- **For each brokerage API, check the actual official docs/repo and follow them** — don't guess field names·endpoints·error handling
  (Toss: developers.tossinvest.com/docs, KIS: github.com/koreainvestment/open-trading-api).
- **Never commit API credentials. No secrets go into the build** — external service keys (Google OAuth client, Korea Eximbank exchange rates, OpenDART) are entered by the user
  in Settings. **The single exception is the public iOS OAuth client ID** (`mobile/ios/App/App/GoogleAuthPlugin.swift`; iOS clients have no secret — owner decision
  2026-12-23). Android needs no ID; desktop stays user-entered ([Exchange rates](backend/notes/환율.md)·[Google Sheets](backend/notes/Google-Sheets.md)).
  The real storage location is Electron userData (`app.getPath('userData')`); `backend/data/` is a fallback for standalone runs outside Electron (dev/tests) — excluded in `.gitignore`.
- **The commit author is the repo owner alone** (`ultracat <ultracat.lcw@gmail.com>`) — don't add Claude co-author trailers. External changes go
  fork → PR (`.github/CODEOWNERS` assigns reviewers). **The repo is public** (switched 2026-11-09). Settings applied:
  - Protection rules for `main`/`v*` tags (rulesets, defined in `.github/rulesets/*.json`) — `main` requires PR·review, no force push·deletion; tags cannot be created·updated·deleted.
    `tags.json` also covers `mobile-v*` (2026-12-31), which takes effect only once that JSON is applied to GitHub (command below).
    **The admin role always bypasses**, so the owner can push·tag `main` directly. When editing the JSON, also update GitHub with
    `gh api -X PUT repos/ultracat/MyStockInfo/rulesets/<id> --input <json>` (editing the file alone changes nothing).
  - External contributors' PRs need owner approval before Actions run; secret scanning + push protection; private vulnerability reporting; Actions default token read-only (only the release job has `contents: write`).
- **License is AGPL-3.0 + commercial (dual)** — `LICENSE` (verbatim GNU text, never edit it), `package.json` `"AGPL-3.0-only"`, README "License".
  `LICENSE-EXCEPTION.md` (ko/en) adds a section 7 permission for Google Play services libraries (the Android app's `play-services-auth`, user decision 2026-12-22).
  External PRs are merged only with `CLA.md` agreement (PR template checkbox) (right to relicense commercially). New dependencies must have AGPL-3.0-compatible licenses.
- **Never put personal data — real account numbers·amounts·holdings·real data counts — in code·comments·docs·examples·tests** — use fakes like `123-45-678901`.
  ⚠ On 2026-11-26 an "e.g." value in a comment was a real Toss account number and **shipped in the installers** → the whole history was rewritten to remove it and comments
  are now stripped from the build (`removeComments`). gitleaks (CI `secrets` job, `.gitleaks.toml`) only sees key·token shapes, so humans must stop personal data.
- Dividends: **for Toss·KIS·NH·Kiwoom·LS·DB Securities the API is the source** — entering the Dividends screen replaces that account's dividend records wholesale with the API data
  (no manual edits·imports, **except KIS·LS USD dividends, which are manual**); other brokerages are entered manually — [Dividends](backend/notes/배당.md), amount/tax fields: `backend/CLAUDE.md`.
- Account-independent **API extras** (market status·buy warnings·indices·sectors, upcoming dividends, KIS official realized P&L, stock info·ETF composition, Toss·NH·Kiwoom invested principal) and
  **KIS overseas stocks·NH (unverified with real data, paper trading excluded from totals)·Kiwoom (unverified with real keys)**: see the matching note in the `backend/CLAUDE.md` notes table.
- **User plans·target values (monthly dividend goal·ISA/pension contributions and limits·high-dividend marks and other tax base·target weights incl. the `@CASH` cash target·manual assets·alerts·target prices·retirement simulation·installment buying) live in one `planner.json`**;
  OS notifications and report PDFs are produced by the backend in the main process — [Plans, alerts, app info](backend/notes/계획-알림-앱정보.md). Tax-law limit defaults follow the enacted law effective 2027-01-01.
- **New screens·cards use the shared screen components** — list and rules in [frontend/CLAUDE.md](frontend/CLAUDE.md).
- **Security hardening** (CSP·fuses·remote-debugging block) — bringing external resources into the renderer breaks **only in packaged builds** ([Security hardening](electron/notes/보안-하드닝.md)).
- Per-broker details (auth·rate limits·constraints) are in `README.md` and `backend/notes/`. Integration checks: `npm test` (fake servers) + `npm run check:<broker>` (live servers).

## Decided against

- **No Samsung Securities·Mirae Asset Securities adapters** — managed via CSV only (final decision).
- Don't embed developer keys in the build (see "credentials" above — the public iOS OAuth client ID is the only exception). Never edit the `LICENSE` text.

## Next steps (not implemented)

- **Verify Kiwoom·LS·DB with real keys** (once keys arrive, `check:kiwoom`/`check:ls`/`check:db -- --record` first), verify KIS overseas·NH with real data (`check:kis`/`check:nh`), KIS paper trading
- Code signing/notarization for distribution builds (Mac Apple Developer ID, Windows code-signing certificate — currently shipped unsigned)

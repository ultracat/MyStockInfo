# electron

Electron main process. It `import`s `@mystock/backend` directly and runs the Express server in the same process
(not a separate process), then opens the renderer window.

**Details and history live in `notes/` (written in Korean) — read the note for the topic you're changing first.** This file is loaded automatically
whenever a file in this folder is read, so it holds only a summary and pitfalls — write new details and measurements in the relevant note.

| Topic | Doc | When to read |
|---|---|---|
| Main process (`main.ts`) | [Main process](notes/메인-프로세스.md) | Changing `setName`, ports, single instance, window creation, `webPreferences`, external links, menus |
| Per-platform distribution builds | [Distribution builds](notes/배포-빌드.md) | Touching `package.json` `"build"`, `afterPack.cjs`, Mac/Linux/Windows packaging, size, signing |
| GitHub Actions releases | [Releases](notes/릴리스.md) | `release.yml`, `release:tag`/`release:build`, provenance attestation, version bumps |
| App icon | [App icon](notes/앱-아이콘.md) | Changing the logo, `generate:icons`, runtime icon |
| OS notifications and PDF, logging, screen zoom | [Logging, notifications, zoom](notes/로그-알림-줌.md) | Notifications and PDF saving, `logging.ts`/`redact.ts`, crash handling, zoom menu and pinch |
| Security hardening | [Security hardening](notes/보안-하드닝.md) | Touching CSP, fuses, remote debugging, env vars, hardened runtime, Dependabot; bringing external resources into the renderer |

## Key files

- `src/index.cjs` — **dev-only** entry point (registers `tsx/cjs` → requires `main.ts`). Separate from `package.json` `"main"` (`dist/main.js`, see "Dev/build" below).
- `src/main.ts` — the real logic. At the top `app.setName` → `setupFileLogging()` → launch-blocking check (`blockedLaunchReason()`, `UNSAFE_NODE_ENV`)
  → single-instance lock → `startApp()` in `whenReady()` (`findFreeBackendPort()` → `startServer()` → `createWindow()`). Details: [Main process](notes/메인-프로세스.md).
- `src/trayPolicy.ts` (test `test/trayPolicy.test.ts`) — pure decisions for tray residency / start at login; the Tray and login-item calls are in `main.ts` ([Main process](notes/메인-프로세스.md), section `트레이 상주`).
- `src/logging.ts`·`src/redact.ts` (test `test/redact.test.ts`) — log file and redaction. [Logging, notifications, zoom](notes/로그-알림-줌.md).
- `assets/icon.png` — runtime icon (generated). Packaging config is `"build"` in the root `package.json`, the hook is root `scripts/afterPack.cjs`,
  Mac entitlements are `build/entitlements.mac.plist`, dev entry is `scripts/dev.cjs`·`scripts/dev-electron.cjs`.

### Ports are not fixed

(2026-11-09) The backend listens on `127.0.0.1` only. For the backend, `findFreeBackendPort()` picks a free port among 20 starting at 4317 and passes it to the renderer in the URL hash (`#token=…&port=…`);
for dev Vite, `scripts/dev.cjs` picks one starting at 5173 and passes it as `MYSTOCK_VITE_PORT` to both Vite and Electron. The dev origin is added to CORS via `extraOrigins`.
⚠ Giving Vite only `strictPort: false` still leaves Electron opening 5173 (someone else's app). ⚠ The free-port check must cover **both** 127.0.0.1 and **::1**.
Full text: [Main process](notes/메인-프로세스.md).

## ⚠ Pitfalls that span many tasks

- **`app.setName('@mystock/electron')` runs first, at the very top of the file** — without it, depending on how the app is launched, `userData` becomes `"Electron"`
  and a real regression happened where all holdings and dividend records disappeared. It keeps the existing folder name, so no migration is needed. The log folder follows this name too.
- **Tray residency closes the window, it doesn't hide it** (2026-12-24) — a hidden renderer keeps its 1-minute broker refresh running (more Toss single-token push-outs). `window-all-closed` only decides whether to quit;
  on Windows/Linux the app stays only if the setting is on **and** the tray icon was actually created. Settings reach the main process through the backend (`DesktopShell` passed to `startServer`) — no preload/IPC.
- **One app at a time** — a second instance that fails `requestSingleInstanceLock()` exits without a backend or window. If the window was destroyed, check `isDestroyed()` and open a new one.
- **Always handle `'error'` (EADDRINUSE etc.) on the server returned by `startServer()`** — otherwise the API fails for no visible reason or the main process shows an error popup.
- **The window uses `show: false` + `show()` on `ready-to-show`** — prevents a white flash. If the load itself fails the window may never appear (no timeout).
- **CSP is only in packaged builds** — violations don't show in dev. When bringing external resources into the renderer, change `CSP` in `frontend/vite.config.ts` and verify **in a packaged build**.
- **The packaged app calls `app.exit(1)` immediately when `--remote-debugging-*` is passed** → the packaged app can't be verified via CDP (in dev, `loadFile` the `vite build` output instead).
  ⚠ When testing `eval` with CDP `Runtime.evaluate`, use `allowUnsafeEvalBlockedByCSP: false`.
- **Distributed builds carry no comments** (2026-11-26, `removeComments`) — an "e.g." value in a comment was real data and shipped inside app.asar. Use only fake example values.
- **The View zoom items in the Mac menu are removed on purpose**, and `setZoomFactor(1)` runs on every `did-finish-load` — page zoom and the CSS scale **multiply** (page zoom is remembered on disk per origin).
- **No `new Notification` in the renderer** — `denyAllPermissions()` rejects it. Notifications and PDF are done by the backend via `require('electron')` (no separate IPC).
- **The digit-run rule for log redaction is changed only in the library's `maskDigitRuns`** (`backend/brokers/src/util/logRedact.ts`, imported via `@ultracat/korea-broker-api/util`; after changing it, `npm run brokers:push`). `test:electron` reads the source (`@ultracat/source`), so no build is needed.
- **No secrets are baked into builds** — v1.0.0–v1.2.2 were template builds because Secrets weren't registered, and nobody noticed because it only left a `::warning::`. If secrets are ever added again, check the run log warnings too.
- **Pushing a tag doesn't run the build** (2026-11-09) — run `npm run release:build` separately. A manual run uses the workflow file **of that ref**.
- **No Windows/Linux cross-builds on Apple Silicon** (`rcedit` and `mksquashfs` are x86_64) — build on CI runners.
- **`afterPack.cjs` order: apply fuses → delete locales → ad-hoc re-sign** — reversing it breaks the signature, and other Macs report the app as "damaged".
- **Don't remove `disable-library-validation` from the Mac entitlements** — ad-hoc signing has no Team ID, so Electron Framework fails to load (measured).
  Not adding `allow-dyld-environment-variables` is what blocks dylib injection.
- **Linux: `deb` is needed because of the Ubuntu 23.10+ userns restriction** (2026-11-30) — `--no-sandbox` is not added automatically. For running from source, use `scripts/setup-linux-sandbox.sh`.
- **Linux dock / Alt+Tab icon depends on app_id ↔ `.desktop`** — with only one of `desktopName` and `linux.syncDesktopName: true`, they mismatch (gear icon).

## Don't touch

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` in `webPreferences` — don't relax them.
- Don't switch to spawning the backend as a separate child process (see "Relationship to credential encryption" below).
- **Don't enable the `EnableCookieEncryption` fuse** (in the ad-hoc app, renderer fetches stall until a keychain permission dialog is answered — measured). **Keep `GrantFileProtocolExtraPrivileges` on** (the UI is `file://`).
- The **intentional duplicate declaration** of `express`/`cors` in the root `package.json` — removing it drops `node_modules` entirely from the packaged app.
- Don't add `build/` to `.gitignore` — the icons silently drop out of commits.
- Don't hand-edit generated icons (`build/icon.*`, `build/icons/`, `assets/icon.png`, `assets/tray*.png`, `frontend/public/icon.svg`) — the source is `build/icon.svg`.
- If ads or external widgets are ever added, don't widen this window's CSP; put them in a separate `WebContentsView`.
- Don't hand-edit `app.asar` after packaging — the asar integrity check stops the app from launching (Mac and Windows, intended).

## Change together

- **When bumping the Electron major**: `.nvmrc` and `@types/node` (`ELECTRON_RUN_AS_NODE=1 npx electron -p process.versions.node`), minimum macOS (install tables in README and manual),
  and make sure the synchronous safeStorage API hasn't come back (removed in 46).
- **Version bump**: `version.json` (single source) + `package-lock.json` + top section of `CHANGELOG.md` and `CHANGELOG.en.md` + the manual's `vX.Y.Z 기준` ("as of vX.Y.Z") line
  and the "covers vX.Y.Z" line in `docs/user-manual.en.md` + the "latest vX.Y.Z" line in `README.md`/`README.en.md` (`최신 vX.Y.Z`) + `docs/images/10-about.png` — [Releases](notes/릴리스.md).
- **External resources in the renderer**: `CSP` in `frontend/vite.config.ts`. **Logo**: `build/icon.svg` → `npm run generate:icons`.
- **Runtime icon**: `APP_ICON_PATH` in `main.ts` + `electron/assets/**/*` in the root `build.files`.
- **Adding an external action to a workflow**: pin it to a commit hash (`@<sha> # vX.Y.Z`) — `dependabot.yml` updates it.

## Dev/build

- The dev entry is `src/index.cjs` (tsx, dev only); the packaged app and `electron .` use `"main"`'s `dist/main.js` (emitted by `tsc`) — kept separate on purpose.
- Auto rebuild/restart in the root `npm run dev` is `scripts/dev-electron.cjs` (root CLAUDE.md). Running the `electron` workspace alone or live-server checks needs `npm run build:backend` first.
  Full text (handling changes during a restart, `pendingReason`, etc.): [Main process](notes/메인-프로세스.md), section `개발/빌드`.

## Distribution, release, security essentials

- Packaging: `electron-builder`, config in root `package.json` `"build"`, `asar: true`, `npmRebuild: false` (no native modules), no signing/notarization on any of the three OSes.
  Mac requires macOS 13+ (Electron 45), `mac.identity: null` + ad-hoc re-sign in `afterPack.cjs` → [Distribution builds](notes/배포-빌드.md).
- Release: `release.yml` plan → package → release (a **draft**, only for tag refs) → [Releases](notes/릴리스.md).
- The icon is set in two places: at build time (electron-builder) and at runtime (`APP_ICON_PATH`) → [App icon](notes/앱-아이콘.md).
- Security hardening (isolation, CSP, fuses, remote-debugging block, env-var block, hardened runtime). Windows and Linux have no injection blocking → [Security hardening](notes/보안-하드닝.md).

## Relationship to credential encryption

If the backend runs outside this process (plain Node), `credentials.ts` can't use safeStorage and credentials are not encrypted — this is why this folder exists (root CLAUDE.md).
safeStorage is used **through its async API only** (Electron 45 announced deprecation of the sync API, 46 removed it — [Foundation and entry points](../backend/notes/기반-진입점.md), `secureStorage.ts`). When upgrading Electron, check that the sync API hasn't been reintroduced.

## Known limitations

- No code signing/notarization on any of the three platforms. The Windows NSIS installer (`MyStock Setup *.exe`) hasn't been verified through the full install wizard flow ([Distribution builds](notes/배포-빌드.md)).
- Dev auto-restart works only from the root `npm run dev`.

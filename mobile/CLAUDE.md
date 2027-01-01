# mobile

Capacitor 9 app for Android and iOS (`io.github.ultracat.mystock`, "MyStock"). A Vite + React web bundle that runs **inside the WebView with no server**:
screens come from `frontend/src` (alias `@frontend`), and the backend core (`@mystock/backend/core`, built from source via the `@ultracat/source`
condition) is bundled in and called directly through an in-app transport. Step 6 built the skeleton; step 7 added the four read-only screens
(Settings, Overview, Holdings, Dividends) and the bottom tab bar.

**Details and history live in `notes/` (written in Korean) — read the note for the topic you're changing first.** This file holds only a map and
pitfalls that span tasks; write new details and measurements in the note.

| Topic | Doc | When to read |
|---|---|---|
| Skeleton: structure, boot order, storage, native HTTP, CI, real-device checklist; step 7 shell and screens (routes checked, empty states) | [Mobile skeleton](notes/모바일-골격.md) | Touching anything under `mobile/`, the Android/iOS projects, `mobile-android.yml`·`mobile-ios.yml`, or adding a Capacitor plugin |

## Map

- `src/main.tsx` — renders the app only after `boot()` resolves (`StartupGate`); on failure shows the recovery screen (no raw error text — it can contain file contents or keys).
- `src/boot.ts` — **boot order, do not reorder** (pinned by `test/boot.test.ts`): load all store files into memory → `setPlatform` → `configureBrokers` (native `fetch`)
  → `setTransport(inAppTransport)` → "PC basis" providers → render. Flushes pending writes on the Capacitor `pause` event.
- `src/inAppTransport.ts` — routes `frontend/src/api.ts` requests to core `phase1Routes` without HTTP. Same rules as the desktop Express adapter;
  routes the phone lacks return 404 `{ error: '모바일에서는 지원하지 않는 기능입니다.' }`, a few silent background calls (`MOBILE_SILENT_SKIPS`) return 204 for writes or the route's exact empty shape for optional reads.
- `src/platform/fileStore.ts` — in-memory stores backed by Capacitor Filesystem (`Directory.Data/mystock/`), per-file serial write queue, tmp + rename.
- `src/platform/secureCredentials.ts` — broker keys in `capacitor-secure-storage-plugin` (Keystore-encrypted normally; see the plaintext-fallback pitfall), keys `cred:<broker>`; broker tokens `secret-file:<file>`. **iOS uses the in-app plugin `MyStockKeychain` instead** (`iosKeychain.ts` + `ios/App/App/KeychainPlugin.swift`, picked in `deviceStorage.ts`).
- `src/platform/nativeFetch.ts` — `fetch` over `CapacitorHttp.request` with a 15 s native timeout and AbortSignal support, injected into the broker library.
- `src/platform/googleAuth.ts` + `android/.../GoogleAuthPlugin.java` — in-app plugin `MyStockGoogleAuth` (Play services `AuthorizationClient`, `spreadsheets.readonly`, no client ID/secret in the build — package + SHA-1; registered in `MainActivity` before `super.onCreate`); access token cached in JS memory only (55 min), no refresh tokens on Android.
  iOS: `ios/App/App/GoogleAuthPlugin.swift`, same JS name plus `signOut` (`ASWebAuthenticationSession` + PKCE, no SDK; refresh token only in the native keychain).
- `src/platform/mobilePlatform.ts` — the core `Platform` for mobile (no secrets, no OS notifications).
- `src/sheets/` — read-only Sheets import: `sheetsClient.ts` (one `values:batchGet` over native HTTP; 401 → `invalidateSheetsToken` + one non-interactive retry; missing tab → 400 → re-read only existing tabs),
  `sheetImport.ts` (apply only if Meta `schemaVersion`=1 and `exportedAt` set; bad/missing tab = skip that tab, keep local; API-broker holdings → `sheetFallback.json` for step-4 task 5; `FxMonthly` → `sheetFxMonthly.json`; API-broker trades → `sheetTrades.json`, never `trades.json`; `Watchlist` → `watchlist.json` + `sheetWatchlist.json`, absent tab = old PC app, not a skip),
  `sheetsSync.ts` (state in `googleSheets.json`, auto on start/resume at most every 5 min without a consent UI, manual = interactive), `useSheetsSync.ts` (singleton + hook). UI: `pages/GoogleSheetsCard.tsx` in Settings.
  `fallbackProvider.ts` injects "PC basis" rows/FX into `@frontend/allHoldings`·`fxLoader` at boot (ignored when no sheet is connected); `sheetEvents.ts` + `src/useSheetApplied.ts` make visible screens reload after an import.
  Labels: `view/pcBasis.ts`. Broker visibility includes sheet-only brokers (`view/holdings.ts` `sheetBrokerIds`).
  Row validation/mapping is the core's (`importRows.ts`, `sheetRows.ts`) — don't re-implement it here.
  **File import (no Google)**: `sheets/phoneFileImport.ts` + `pages/PhoneFileCard.tsx` — a plain `<input type="file">` (no plugin, no permission), the passphrase-encrypted file from the desktop
  (core `phoneFile.ts`, WebCrypto) → the same `applySheetSnapshot`; one-shot, state in `phoneFile.json`, source id `'file'`. `currentPcSource` picks sheet vs file (latest applied) for the PC exchange rate;
  the holdings and `FxMonthly` caches are each validated by their **own** stored source (`isPcSourceValid`), because an import may skip a tab and leave the previous source's data.
  Auto sheet import never overwrites a newer file with an older sheet export (`skipIfOlderThan`); a file import calls `sheetsSync().forgetApplied()`.
- `src/lastLive/lastLiveCache.ts` — "last fetched" cache (`lastLive.json`, per broker + account): `boot.ts` wraps the transport with `withLastLiveCache`, which keeps
  successful live holdings responses and erases a broker's entries when its key is saved or deleted. `lastLiveRate.ts` does the same for the live USD/KRW rate (`lastLiveRate.json`, not account data — kept on key changes). Precedence live > last fetched (if newer than the PC's own fetch time, Meta `holdingsFetchedAt.<broker>`; export time only when absent) > PC basis
  is decided in `sheets/fallbackProvider.ts`; label `@frontend/lastLive` `lastLiveText`.
- `capacitor.config.ts` — app id/name, `webDir: 'dist'`, `loggingBehavior: 'none'`, `CapacitorHttp.enabled: false`. `vite.config.ts` — `@frontend` alias, Node-builtin ban, build-only CSP `<meta>`.
- `android/` — generated by `npx cap add android`, committed (build outputs are ignored by its own `.gitignore`). Hand edits: `AndroidManifest.xml`
  (backup off, cleartext off, no FileProvider, `USE_BIOMETRIC`), `res/xml/data_extraction_rules.xml`, `app/build.gradle` `versionName` + `play-services-auth`, `MainActivity.java`, wrapper `distributionSha256Sum`.
- `ios/` — generated by `npx cap add ios` (Swift Package Manager, no CocoaPods), committed incl. the `CapApp-SPM/symlinks/capacitor-ios` symlink. Hand edits:
  `App/App/AppDelegate.swift` (backup exclusion of Documents·Application Support·WebKit·Cookies·HTTPStorages, URLSession cache and cookies off), `App/App/KeychainPlugin.swift` and `GoogleAuthPlugin.swift` (added to `project.pbxproj` by hand),
  `AppLockPlugin.swift` (same), `MainViewController` in `CapacitorView.swift` (registers in-app plugins), `MARKETING_VERSION` in `project.pbxproj`, `arm64` and `NSFaceIDUsageDescription` in `Info.plist`.
  `App/App/PrivacyInfo.xcprivacy` (privacy manifest, in the app target's Resources phase — it also declares what manifest-less plugins use, e.g. Filesystem's file timestamps) and `ITSAppUsesNonExemptEncryption` in `Info.plist`.
  CI: `.github/workflows/mobile-ios.yml` (ad-hoc signed simulator build, artifact `mystock-ios-simulator-app`; the workflow was disabled on GitHub for runner capacity 2026-12-22…24 and re-enabled 2026-12-25 — if it is off again, build locally). Platform differences: `src/view/platform.ts`.
- Releases: tag `mobile-v<version>` → `.github/workflows/mobile-release.yml` → **draft pre-release** with a signed APK/AAB, an **unsigned** IPA (users re-sign with their own Apple ID), and checksums. The version must match in
  `package.json`, `build.gradle` and `MARKETING_VERSION` (`scripts/mobile-version-check.cjs`). The signing key is created once by the owner (`npm run mobile:release-key`, asks for a password — never run it for them).
  **Never attach a locally signed iOS build** — it carries the owner's team ID and device UDIDs. Details: note `출시용 빌드`.
- iOS text size and keyboard: in-app plugin `MyStockTextScale` (`CapacitorView.swift`) → `platform/iosTextScale.ts` sets `--text-scale`; every `font-size` in `mobile.css` is `calc(Nrem * var(--text-scale, 1))`. While a text field has focus, `Shell.tsx` `useIosTextEntry` hides the tab bar (focus, not window height).
- `src/App.tsx` → `src/Shell.tsx` — first tab: dashboard if any broker key or sheet-imported brokers to show, dividends if only records, else Settings (`view/shell.ts` `initialTab`); then shell: `RevokedBanner` + tabs kept mounted under `PageActivity` +
  bottom tab bar (Trade History and Watchlist are segments inside the Holdings tab, `pages/HoldingsTab.tsx`); Capacitor `resume` = desktop window focus (`reconnectRevoked`), `backButton` (always through `src/useBackButton.ts`, which ignores it while locked) via `view/shell.ts` `backAction`. `src/mobile.css` holds the desktop color variables (same names·values — keep in sync).
- App lock and screen hiding: in-app plugin `MyStockAppLock` (`android/.../AppLockPlugin.java`, `ios/App/App/AppLockPlugin.swift`, JS `platform/appLockPlugin.ts`) → state machine `src/appLock.ts`
  (singleton + Capacitor `pause`/`resume` in `useAppLock.ts`) → `LockGate.tsx` (wraps `StartupGate` in `main.tsx`; **started locked = app tree not rendered; locked after use = kept mounted but `display: none` + `inert` + `PageActivity` inactive**, so no polling and no broker calls, and a picked file or half-typed key survives) and Settings `pages/AppLockCard.tsx`.
  Pure rules and texts: `view/appLock.ts`. Settings live natively (SharedPreferences / UserDefaults), not in the data folder.
- `src/pages/*.tsx` — screens (narrow layouts; reuse desktop hooks/calc/small parts via `@frontend`, never desktop page files). Screen math lives in
  `src/view/*.ts` pure functions (tested). `__MOBILE_VERSION__` (from `package.json`, Vite `define`, `src/globals.d.ts`) is build-only — keep it out of `view/`.
- `src/useKeyedBrokers.ts` + `src/KeyStatusGate.tsx` — the shared "which brokers have keys" outer layer of Overview/Holdings/Dividends
  (first-read failure = error + retry, never "no keys"; failed resume read keeps the old value — transitions in `view/keyStatus.ts`).
- `src/pages/Dividends.tsx` — read-only: received dividends (local records, empty until Sheets import) + desktop `useUpcomingDividends`; no sync/edit/import.
  The monthly card (`components/DividendMonthsCard.tsx`, math in `view/dividendMonths.ts`: year or next 12 months, received + expected after tax) is shared with Overview.
  The "add keys in Settings" empty state shows only when there are no keys **and** no records (records must stay visible without keys).
- `src/view/dashboard.ts` + `src/components/DashboardCharts.tsx` + `src/usePullToRefresh.ts` — phone-first dashboard (top holdings, stacked broker bar, net-worth periods, pull-to-refresh); hand-written div/SVG charts, no chart library.
- `src/demo/` — **sample-data mode (the `예시 데이터로 둘러보기` button; ships in the build)** + first-run guide (`pages/Onboarding.tsx`, conditions/texts in `view/onboarding.ts`, picked in `App.tsx`).
  `demoSession.ts` (flags: demo = `sessionStorage`, "guide seen" = `localStorage`; entering/leaving **reloads the page**), `demoBoot.ts` (`bootOrDemo` from `main.tsx` → real `boot()` with
  all-in-memory `BootDeps` from `memoryDeps.ts` + throwing broker fetch, seeded via `applySheetSnapshot(demoSnapshot())`), `demoTransport.ts` (wraps the transport: non-GET → 403, broker reads answered with fake values),
  `demoData.ts` (fake data only), `DemoBanner.tsx`·`DemoSettings.tsx` (in `Shell.tsx`)·`DemoEntryCard.tsx` (in Settings). **`devDemo.ts` is the one dev-only file** (`npm run dev -w mobile` →
  `http://localhost:5173/?demo=1`, no-key variant `?demo=nokey` — fake key + fake sheet to see the "PC basis" paths; tree-shaken from builds).
- `test/*.test.ts` — `tsx --test` with fakes for the plugins (run by root `npm test`; types by root `npm run typecheck:test`).
  `hardening.test.ts` pins the security settings by reading the files (Capacitor config, manifest, backup rules, CSP, dev-only demo strings absent from `dist`, Info.plist,
  privacy manifest, the Swift keychain wipe-flag lines, scope allowlists, input attributes, FLAG_SECURE / app-lock lines, `NSFaceIDUsageDescription`); `boot.test.ts` pins the boot order through `BootWiring`; `demoMode.test.ts` pins sample-data mode (no network, no device storage, no residue).
  Swift/Java are not executed by any test — a failing static check means read the pitfall below before touching the test.

## Pitfalls

- **Hide amounts** — the top bar's eye toggle (`Shell.tsx`) uses the desktop's `@frontend/format` mask + `@frontend/hideAmounts`; toggling only re-renders (no remount, no broker calls) — view-model money text is memoized with `useAmountMemo`, not `useMemo` (scanned by the test).
  Format money and quantities only with the shared formatters (`frontend/test/hideAmounts.test.ts` scans `mobile/src` too). Note: [skeleton](notes/모바일-골격.md), section `앱 셸`.
- **Builds come from CI only.** The owner installed Android Studio (2026-12-22) for the **emulator and adb** — run the emulator, install the CI APK
  (`mystock-debug-apk`), inspect over CDP. Don't build the Android app locally, don't commit Android Studio/Gradle output or changed generated files, and
  don't install or upgrade SDK packages yourself. The build of record is `.github/workflows/mobile-android.yml` (wrapper validation, temurin 21,
  `npx cap sync android`, `./gradlew assembleDebug`). Root `npm run build` is desktop-only; `npm run build:mobile` builds this bundle. Push the branch and watch that run.
  Never put real broker keys into an emulator.
- **Never enable the global `CapacitorHttp` patch.** The patched `fetch` ignores `signal` and timeouts on POST, so an unresponsive broker server
  would hang forever. Broker HTTP goes only through the injected `nativeFetch`. The WebView itself makes no network calls (CSP `connect-src 'self'`).
- **Keys and data never leave the device**: `allowBackup="false"`, `fullBackupContent="false"`, and `dataExtractionRules` excluding every domain from
  both cloud backup and device transfer. Don't add analytics/crash SDKs or new plugins (all deps must be MIT; ask first — the one approved exception is `play-services-auth`, Google SDK license).
- **On iOS, `Directory.Data` is the Documents folder, which iCloud/computer backup copies unless excluded** — `AppDelegate.swift` excludes the parent
  folders at every launch (covers everything inside). A new storage location needs the same. Keep Info.plist free of ATS exceptions and file sharing
  (`UIFileSharingEnabled`, `LSSupportsOpeningDocumentsInPlace`).
- **iOS keychain items must be `ThisDeviceOnly` and non-synchronizable** (backup·device transfer would move them) — don't switch iOS back to
  `capacitor-secure-storage-plugin` (no such option). Keychain items **survive app deletion**, so `KeychainPlugin.swift` wipes our services
  right before the first plugin call, with a `mystock.keychainWiped.<service>` UserDefaults flag per service (a successful `set` also marks our own, so saved keys
  are never wiped; while ours is unmarked, `get`/`keys` answer empty). A new keychain service must be added to a wipe list (`DeviceKeychain(name:staleServices:)`),
  owned by exactly one instance. The Google refresh token has its own service so JS can't read it through `MyStockKeychain`.
- **The only developer key in any build is the public iOS OAuth client ID** (`GoogleOAuth.clientID` in `GoogleAuthPlugin.swift`, owner decision 2026-12-23; iOS clients
  have no secret). Don't add others; Android needs none and desktop stays user-entered. The iOS refresh token must never reach JS or logs.
- **CI is the build of record for iOS.** The owner's Mac has Xcode and a simulator runtime, but agents still don't install Xcode components or SDKs and don't build
  locally — simulator testing installs the CI artifact (`mystock-ios-simulator-app`). Exception while GitHub's macOS job is disabled (it was off 2026-12-22…24, re-enabled 2026-12-25 —
  check `gh workflow list` before relying on either): a local simulator build is allowed, with `-derivedDataPath` outside the repo; don't commit what it generates (`swiftpm/Package.resolved`). The CI app is ad-hoc signed; an unsigned build loses keychain entitlements.
- **Neither platform persists cookies** (iOS: `HTTPCookieStorage` accept policy `.never` in `AppDelegate`; Android: `CapacitorCookies.disabled` in `capacitor.config.ts` — `enabled: false` alone still stores them) — don't add a feature that relies on server cookies.
- **iOS rename is delete-then-move** (not atomic) — `loadStores` recovers a lone `<name>.json.tmp`; keep that.
- **Core store reads are synchronous**, so every store file is read into memory at boot. Store files are not fsynced, so a file can end up empty or corrupt —
  **the phone never blocks on that** (unlike desktop `JsonStore` `'block'`; the phone has no backup restore and all its data can be fetched again): a corrupt or unreadable
  file is quarantined alone, the store starts empty, and `FileStores.recovered()` feeds a visible notice (`StoreRecoveryNotice.tsx`). Use `onCorrupt: 'reset'` (silent) only for data that refills by itself; the PC-value caches (`view/recovery.ts` `PC_VALUE_CACHES`) are also reported when the source is an imported file. Don't reintroduce blocking, and
  don't point phone users at "backup/restore".
- **Sample-data mode must never touch the device or the network.** It runs on memory-only `BootDeps` (no Filesystem/secure-storage plugin calls — the user's real keys and records are neither read nor written),
  its transport refuses every non-GET, and Settings is replaced by `DemoSettings` (no key entry, Sheets, file import or reset). Don't switch real ↔ sample inside one run — module-level caches
  (`setPlatform`, `allHoldings`, `sheetsSync`) would leak; always go through `demoSession.enter()/exit()` (reload). Screens read `isDemoRun()` (fixed once by `bootOrDemo`), never the storage flag. A new broker-backed read used by a screen needs a fake answer in `demoTransport.ts`.
  `demoData.ts` ships in the build: fake values only (public stocks, invented quantities, `123-45-678901`-style accounts). Only `devDemo.ts` is dev-only (`hardening.test.ts` checks `dist` for its markers).
- **Recovery exits** — `startup.ts` + `StartupGate.tsx` (boot failure → retry / reset records), Settings `DeviceDataCard.tsx`; both call `boot.ts` `resetDeviceData`
  (`platform/deviceReset.ts`: freeze stores → clear the data folder → write back only the sheet ID, even on failure; on failure `thaw()` rewrites the in-memory values so saving keeps working). It must never touch secure storage (keys, tokens) or Google sign-in.
  After a reset the page reloads (memory no longer matches the files). Never show or log raw error text on these screens.
- **A failed secure-storage `keys()` at boot means "unknown", not "no keys"** — `ensureListed()` re-reads on every transport request (`keyListGuard` in `boot.ts`);
  while still unreadable, key-status routes answer 503 (screens show error + retry) instead of an empty list.
- **Security settings are pinned by `test/hardening.test.ts`** — when you change one on purpose (new permission, CSP directive, keychain service, a new
  required-reason API in Swift → `PrivacyInfo.xcprivacy`), change the test in the same commit and say why in the note.
- **App lock rules** (details in the note's app-lock section, dated 2026-12-24): Android applies `FLAG_SECURE` in `MainActivity` *before* `super.onCreate` (default on); the lock is enabled only inside the native
  auth-success callback; time away comes from a native monotonic clock (`takeAway`, `null` = never backgrounded — auth prompts must not count, or "immediately" loops); native keeps the **earliest untaken** start (cleared only by `takeAway` in the foreground and by a successful auth — never in pause/stop),
  and `appLock.ts` carries an unused answer into the next decision; the hidden tree stays mounted while locked, so **any new timer, listener or portal in a screen must respect `usePageActive`** (portals to `document.body` would show over the lock); the shell's resume work
  goes through `appLock().onResumed`, never a direct Capacitor `resume` listener (it would call brokers while locked). Android has two permissions now (`INTERNET`, `USE_BIOMETRIC`);
  iOS needs `NSFaceIDUsageDescription`. With the default setting, emulator/device screenshots are black — turn the setting off first.
- **Both Google plugins accept exactly one scope** (`spreadsheets.readonly`; Android `ALLOWED_SCOPE`, iOS `GoogleOAuth.allowedScope`, JS `SHEETS_READONLY_SCOPE`) and reject anything else as `INVALID` —
  a new scope means changing all three plus the Cloud consent screen.
- **Keep `loggingBehavior: 'none'`.** Capacitor's debug default logs plugin call options and results to logcat — secure-storage values (API keys),
  HTTP headers (tokens) and file contents. Never commit it switched back on.
- **Secure storage is not guaranteed encrypted.** If Keystore init fails, the plugin silently falls back to Base64 (plaintext) SharedPreferences, and its
  Android `set` swallows errors — so `secureStorageFromPlugin.set` reads the value back and throws on mismatch. Don't remove that check.
- **No Node built-ins in the bundle** — `vite.config.ts` fails the build if the core graph pulls one in. Fix the leak in the core, don't polyfill.
- **The CSP goes into `dist/index.html` only at build time** (dev uses inline React Refresh). Changing it: update the note and check on a device.
- **App icons and splash screens are generated** from `build/icon.svg` (root `npm run generate:icons`) — never edit the PNGs, `app_background.xml` or `AppBackground.colorset`
  ([App icon note](../electron/notes/앱-아이콘.md), mobile section).
- **`npx cap sync` regenerates** `capacitor.settings.gradle`, `app/capacitor.build.gradle`, iOS `CapApp-SPM/Package.swift`, and the ignored assets/config JSON — don't hand-edit those.
  Adding a Capacitor plugin = `npm install` in this workspace + `npx cap sync android` and `ios` + commit the regenerated Gradle/SPM files.
- **Versions are separate from desktop**: `package.json` `version` and Android `versionCode`/`versionName` in `android/app/build.gradle`, iOS `MARKETING_VERSION` in `project.pbxproj`.
  The release workflow fails before building if they disagree or did not increase over the last `mobile-v*` tag (`scripts/mobile-version-check.cjs`).
  Never touch the root `version.json` for mobile. Mobile changes go in `mobile/CHANGELOG.md` (+`.en.md`), never the root `CHANGELOG.md`
  (desktop `release.yml` cuts notes from one `## v` heading to the next). A `mobile-v*` tag push creates a draft pre-release (`--latest=false`)
  with the APK/AAB (`publish` job, the only job with `contents: write`); it must never become latest — desktop 1.7.0 and older read `releases/latest`
  (newer desktop picks `vX.Y.Z` from the release list). Play listing and owner checklist: `docs/store/play-listing.md`.
- **The desktop installer must not ship mobile deps.** Mobile deps are hoisted to the root `node_modules`, but electron-builder collects only the
  root app's production dependency graph — checked on an unpacked build (no `@capacitor/*`, `react`, or `mobile/` in `app.asar`). Re-check after
  changing root `build.files`.
- **"PC basis" fallback replaces a broker only when the whole broker failed or has no key on the phone** — never mix live and sheet rows of one broker
  (Toss sheet rows use the display account number, live rows use accountSeq → double counting). Desktop never sets the providers; keep it that way.
  The same provider also serves the "last fetched" rows and must return **one** source per broker (last fetched or PC basis, never both); last-fetched rows are
  written only from complete successful responses, served only when **every** non-paper account of the broker's last account list is cached (never a subset),
  and never used for a broker without a key.
- **"PC basis" rows are stored with the sheet's display account number but handed out with the internal account id** (`fallbackProvider.ts`
  `toInternalAccountIds`, via the account-label `accountNumber`) — dividends, aliases and tax types match on the internal id, so raw rows silently drop
  a broker's dividends from "P&L incl. dividends". Any new consumer of PC rows (like core upcoming dividends, `setUpcomingHoldingsFallback`) must take them from the provider, not from `sheetFallback.json`.
- **Auto import skips an export it already applied in full** (`googleSheets.json` `appliedKey` + Meta `exportedAt`); a manual import always applies. It applies again
  when a store was emptied after a failed read (`recoveredCount` ← fileStore `recovered()`), so the sheet refills it.
  A new input that changes what an import writes (like the phone's KB account number) must go into `appliedKey`; when the import rules themselves change, bump `IMPORT_RULES_VERSION` (`sheetsSync.ts`).
- **The file-import `<input type="file">` must never offer the camera** — the app has no camera usage description (iOS would kill it). Keep `phoneFileAccept` free of image/video types,
  never add `capture`, and don't add file-sharing keys to Info.plist. The passphrase is never stored or logged; a failed open changes nothing.
- **Sheets import never empties local data on a bad read** — no valid Meta = no change; a tab that is missing, header-less or has any bad row is skipped whole
  (exceptions, dropped one by one and counted: bad API-broker trade/holding rows, and sold-out holdings with quantity 0; if no API-broker trade row is valid, the previously imported ones are kept).
  Disconnect keeps imported data. The phone never writes to the sheet.
- **The phone has no Korea Eximbank key** (`mobilePlatform` secrets = null) — monthly-average USD rates come from the sheet's `FxMonthly` tab, served by
  `sheets/fxMonthlyRoute.ts` ahead of the core route (same source check, `isPcSourceValid`). Months not covered fall back to the current rate and are labelled (`USD_CURRENT_RATE_TEXT`).
- Changes that only exist on a phone (header casing, form bodies, file rename semantics, Keystore) are on the **real-device checklist** in the note.
  Android: most items were run on a real phone (2026-12-22, marked `[x]`/`[~]` there); the unchecked ones are still open. iOS: simulator, plus install, launch and Google Sheets import on a real iPhone (2026-12-27); most items are still open.

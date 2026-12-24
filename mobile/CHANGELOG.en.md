# Mobile app changelog

[한국어](CHANGELOG.md) | English

Changes in each version of the MyStock Android app (`mobile/`). It is versioned separately from the desktop app, whose changes are in the [root CHANGELOG](../CHANGELOG.en.md).
APKs are published on [GitHub Releases](https://github.com/ultracat/MyStockInfo/releases) as `mobile-v<version>` releases. For install, first run and removal, see
[section 16 of the user manual](../doc/user-manual.en.md#16-mobile-app-android-preview).

## Mobile 0.1.0 — release in preparation

The first preview version (Android 8.0 or later). It only views data.

- **Screens** — Dashboard (total assets, P&L, dividends this year, brokerage weights, net-worth trend), Holdings (pick brokerage and account, market value and P&L per stock),
  Dividends (received by year, upcoming), Settings (enter or delete brokerage keys, connect a Google sheet). Move with the bottom tabs; Back returns to the Dashboard and then minimizes the app.
- **Phone-first screens** — the Dashboard shows a large total-assets summary card (P&L and return, P&L including dividends, dividends this year), bars for the top holdings by weight
  (5, or 10 when expanded — tap to open Holdings), a stacked bar of brokerage weights, this year's monthly dividend bars with the monthly average, and the net-worth trend (1M, 3M, 1Y, All).
  Pull down on the Dashboard to refresh. Holdings rows use two lines (name and value / code, quantity and P&L), and dividend records are grouped by month with that month's total.
  Screen titles stay at the top while you scroll.
- **Pull to refresh** — switching tabs mid-drag no longer leaves the indicator half open when you come back.
- **Google Sheets in Settings** — shown as a card like the brokerage list, with the connected sheet, import times and exchange rate on one row each.
- **Stock names** — a KB Securities balance that comes back without a name is filled in by lookup, and holdings imported from the PC sheet use the PC's stock name (even with no trade records), so you no longer see only the code. For the sheet, the PC app needs to be the new version too.
- **Brokerages** — enter Toss Securities, Korea Investment & Securities, NH Investment & Securities, Kiwoom, LS, DB and KB Securities keys on the phone separately and query them directly (keys aren't shared with the PC).
  Toss Securities can be queried only on Wi-Fi whose IP you registered — when it's blocked, the reason is shown too.
- **Seeing PC data** — connect the "MyStock (휴대폰용)" (phone) sheet that the PC exports automatically to Google Sheets (read-only permission) to match the PC for CSV accounts'
  holdings and trades, dividends, account aliases, monthly net worth, and monthly average rates for dollar dividends. Brokerages that have no key on the phone or can't be queried
  at all right now show the PC's values instead, marked "PC basis · <export time>".
- **Holdings refresh failure** — if a refresh fails while you're viewing live values, the last values stay with a short notice and "Last live fetch · <time>" (the original error is under "More").
- **Recovery exits** — a damaged stored file (for example, power lost while saving) no longer locks that data for good: only that file is cleared, the app starts, and a notice at the
  top says what was cleared (before, the only way out was uninstalling the app). If the app cannot start, a screen offers **Retry** and **Reset records only (keep keys)**.
  Settings gains **Reset this device's data (keep keys)**, which deletes only imported records and fetched values (brokerage keys and the Google connection stay — also the way to
  delete data left after disconnecting the sheet). If the device's secure storage cannot be read briefly at startup, keys no longer look missing; they show again once it can be read.
- **App lock and screen hiding** — Settings gains a **화면 보호** (screen protection) section. With **앱 잠금** (app lock, off by default) on, the app asks for device
  authentication (fingerprint, face, or the device PIN/pattern/password; on iOS Face ID, Touch ID or the passcode) when it starts and when you come back to it (immediately, after
  30 seconds or after 5 minutes — 30 seconds by default). While locked, no screen is drawn and no brokerage is queried. Turning it on requires one successful authentication, and it
  cannot be turned on if the device has no screen lock.
  **화면 캡처·최근 앱 미리보기 막기** (block screenshots and the recent-apps preview, on by default) keeps amounts out of the recent-apps preview, screenshots and screen recordings —
  turn it off in Settings when you need a screenshot. On iOS it is named **앱 전환 화면에서 내용 가리기** and only covers the app switcher (iOS cannot block screenshots).
- **Security** — keys are in secure storage encrypted with the Android Keystore and records only in the app's folder; both are excluded from device backup and transfer, plain HTTP
  is blocked, and there are no analytics, ad or crash-reporting tools. The Google access token is kept only in memory. The only permissions are Internet and the device authentication prompt (for the app lock — never asked at install, and no fingerprint or face data reaches the app).
  Key and sheet-address fields are marked to skip autocomplete, autocorrect, auto-capitalization and spell check (whether a keyboard app honors these hints depends on the keyboard). The app can only ask Google for the Sheets read-only permission.
- **App icon and splash screen** — the MyStock icon replaces the default artwork (Android and iOS). The splash screen shows a small icon on the app's background color (light or dark mode). Android 13+ themed icons (single-color icons that follow the wallpaper) are supported.
- **License** — an AGPL-3.0 section 7 [additional permission](../LICENSE-EXCEPTION.en.md) covers the Google Play services library used for the Google consent screen.
- **iOS (in development, not released)** — added an iOS project with the same screens. It cannot be downloaded yet. Google Sheets can be connected on iOS too by signing in (read-only; the refresh token stays in a this-device-only keychain). Disconnecting only deletes the token on this device (PC and Android stay connected); to remove access entirely, delete MyStock under your Google Account's connected apps, which disconnects the PC and Android too. Data is excluded from iCloud and computer backups, broker keys stay in a this-device-only keychain (not moved by backup or device transfer), and keys left over after deleting the app are erased on reinstall. It follows the iPhone text size setting (up to 1.5x), and while you type it hides the bottom tabs and moves the field above the keyboard.

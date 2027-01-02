# Mobile app changelog

[한국어](CHANGELOG.md) | English

Changes in each version of the MyStock mobile app (Android and iOS, `mobile/`). It is versioned separately from the desktop app, whose changes are in the [root CHANGELOG](../CHANGELOG.en.md).
The installers (an Android APK and an unsigned IPA for iOS) are published on [GitHub Releases](https://github.com/ultracat/MyStockInfo/releases) as `mobile-v<version>` releases. For install, first run and removal, see
[section 16 of the user manual](../docs/user-manual.en.md#16-mobile-app-android-and-ios-preview).

## Mobile 0.5.1 — 2027-01-02

- Fixed expected dividends in ISA, pension savings and IRP accounts having the 15.4% Korean tax subtracted. Update the PC app too, then export the phone spreadsheet or file once more.
- Fixed expected dividends showing as 0 won when they had never been fetched.
- Korean and US stocks that pay once or twice a year now appear in the forecast.

## Mobile 0.5.0 — 2027-01-01

- **Monthly dividends by year, plus what's expected** — in monthly dividends on the Dashboard and the Dividends tab you can pick a year or "Next 12 months". Expected dividends (faded bars, after tax) are stacked on
  those received (dark bars), and this year's total includes what is expected through December. The Dividends tab also lists expected amounts by month and by stock. Expected dividends need a Korea Investment & Securities key.

## Mobile 0.4.0 — 2027-01-01

- Fixed a dividend being counted twice in upcoming dividends when a stock with record dates around the 1st had one announced at the end of the previous month because of a holiday.

## Mobile 0.3.0 — 2026-12-31

- Net worth over time on the dashboard can switch between **Stocks / Total assets** when the PC app has recorded total assets.
- Saving a brokerage key now checks the connection once and shows the number of accounts or the reason it failed. The key is kept either way, and the reason also stays in the brokerage list. Until it is verified, the status reads "키 저장됨" (key saved).
- Fixed Toss dividends already received still being listed as upcoming.
- Dollar shares with zero cost are now included in the holdings total.
- If every API-brokerage row in the trades tab is broken, previously imported trades are kept, and the app says only those trades are from the earlier import.
- Muted text and blue buttons are easier to read in light mode.
- Android: cookies from broker responses are no longer stored on the device; cookies left by earlier versions are cleared once.

## Mobile 0.2.0 — 2026-12-30

- **Dashboard summary card**: "총자산" (total assets) is now **총 평가금액** (total market value), as on the PC. The calculation is unchanged. Total assets on the PC is a different figure that adds cash and manual assets.
- **When every brokerage query fails**: holdings received earlier stay on screen with their time instead of being cleared.
- **PC data**: the app receives and stores the total-assets records newly added to the phone sheet and file. They aren't shown yet. Sheets and files made by an older PC app still work.
- **Trade History** — open it from the switch at the top of the **Holdings** tab. Trades exported by the PC are listed newest first and grouped by month. Filter by brokerage, account and buy/sell, or search for a stock. Each month shows buy and sell totals (won and dollars separately).
  API brokerages' trades are now imported too. The phone doesn't ask brokerages for them, so the PC's export time is shown.
- **Watchlist** — shows the list and target prices from the PC (with two targets, how far the nearer one is), with current prices and changes fetched with the keys on the phone. When Toss Securities doesn't work (on mobile data, for example), Korean stocks use the Korea Investment & Securities key instead. If a price can't be refreshed, the last one stays with its time; if there is none, you see "-". **The PC app must also be a version that exports the watchlist** — with an older one, you are asked to update it.
- **Back button** — from Trade History or Watchlist, Back first returns to the holdings list.
- **Fixed — holdings that stopped updating**: if the PC's export contained even one stock fully sold that day (quantity 0), the holdings of every brokerage kept their old values. Now only that row is left out, and the app tells you how many were. This also works with sheets and files made by an older PC app.
- **Fixed — times and rate after changing the sheet**: after you connected a different sheet but before it was imported, the old sheet's times and exchange rate looked like the new sheet's. They are now marked "이전 시트" (previous sheet).

## Mobile 0.1.0 — 2026-12-28

The first preview version (Android 8.0 or later, iOS 16 or later). It only views data.

- **Screens** — Dashboard (total assets, P&L, dividends this year, brokerage weights, net-worth trend), Holdings (pick brokerage and account, market value and P&L per stock),
  Dividends (received by year, upcoming), Settings (enter or delete brokerage keys, connect a Google sheet). Move with the bottom tabs; Back returns to the Dashboard and then minimizes the app.
- **First-run guide** — on a first run with no keys and no imported data, a short guide comes up instead of the Settings screen: what the app shows, that your data stays on this phone
  (no server), how to connect (brokerage API keys / the PC app's phone Google sheet / the phone file exported by the PC app), and two buttons — **예시 데이터로 둘러보기** (look around with sample data) and **시작하기 (설정으로)** (start — go to Settings). Once you pass it, it doesn't come back.
- **Look around with sample data** — without any keys, view the Dashboard, Holdings and Dividends screens with a made-up portfolio (public stocks with invented quantities and prices). While it is on,
  a bar reading "예시 데이터 — 실제 계좌가 아닙니다 [끝내기]" (sample data — not a real account [End]) stays at the top, the app makes no network calls, and nothing is saved on the phone (keys and records you already have are untouched).
  Key entry, Google Sheets and file import in Settings are available after you end the sample. You can open it again any time from **Settings → 둘러보기** (look around), and fully closing the app ends it too.
- **Phone-first screens** — the Dashboard shows a large total-assets summary card (P&L and return, P&L including dividends, dividends this year), bars for the top holdings by weight
  (5, or 10 when expanded — tap to open Holdings), a stacked bar of brokerage weights, this year's monthly dividend bars with the monthly average, and the net-worth trend (1M, 3M, 1Y, All).
  Pull down on the Dashboard to refresh. Holdings rows use two lines (name and value / code, quantity and P&L), and dividend records are grouped by month with that month's total.
  Screen titles stay at the top while you scroll.
- **Today's P&L (vs. previous close)** — the Dashboard summary card shows today's P&L with the % against the previous day, and each top-holding row shows "오늘 +amount (%)". Only holdings queried live on the phone
  from brokerages that provide a previous close (Toss Securities, Korea Investment & Securities domestic) are calculated; "PC 기준" (PC basis) and "마지막 조회" (last fetched) holdings and other brokerages show "—" and are left out of the total (with a "일부 제외" — partly excluded — note).
- **Hide amounts** — tap the eye icon at the top of the screen to replace amounts and quantities held with `•••••` (stock names, returns and weights stay). The setting is kept when you reopen the app.
- **Pull to refresh** — switching tabs mid-drag no longer leaves the indicator half open when you come back.
- **Google Sheets in Settings** — shown as a card like the brokerage list, with the connected sheet, import times and exchange rate on one row each.
- **Stock names** — a KB Securities balance that comes back without a name is filled in by lookup, and holdings imported from the PC sheet use the PC's stock name (even with no trade records), so you no longer see only the code. For the sheet, the PC app needs to be the new version too.
- **Brokerages** — enter Toss Securities, Korea Investment & Securities, NH Investment & Securities, Kiwoom, LS, DB and KB Securities keys on the phone separately and query them directly (keys aren't shared with the PC).
  Toss Securities can be queried only on Wi-Fi whose IP you registered — when it's blocked, the reason is shown too.
- **Seeing PC data** — connect the "MyStock (휴대폰용)" (phone) sheet that the PC exports automatically to Google Sheets (read-only permission) to match the PC for CSV accounts'
  holdings and trades, dividends, account aliases, monthly net worth, and monthly average rates for dollar dividends. Brokerages that have no key on the phone or can't be queried
  at all right now show the PC's values instead, marked "PC basis" with the time the PC got them from the brokerage ("PC 기준 · … 조회").
- **Last fetched values kept** — holdings fetched from a brokerage are kept on the phone and shown, marked "last fetched 14:05 (3 hours ago)" ("마지막 조회 14:05 (3시간 전)"),
  when that brokerage can't be queried at all (Toss Securities outside the allowed IP, no network, in use on another device — even after restarting the app). No Google Sheets needed.
  Live values are always used when the query works; otherwise only one of the last-fetched values and PC basis is used, whichever was got from the brokerage more recently (never counted twice), and only when every account of that brokerage has been fetched. Changing or deleting that
  brokerage's key, or **Reset this device's data (keep keys)**, erases the kept values.
  The last dollar exchange rate received is kept too: without a live rate, the more recent of it and the PC's exported rate is used, labelled like "Rate: last fetched 14:05 (3 hours ago)" ("환율: 마지막 조회 14:05 (3시간 전)").
- **Accuracy of PC-basis values** — when a brokerage such as Toss Securities is shown on "PC basis", P&L "including dividends" still counts that account's dividends and account aliases still attach (before, that brokerage's dividends were dropped entirely).
  Upcoming (expected) dividends now include holdings of PC-basis brokerages and leave out old holdings of a brokerage whose key you deleted. A KB Securities account number entered on the phone that differs from the PC's only in notation (with or without hyphens)
  is matched to the same account when the sheet is imported, so it is no longer counted twice. When you switch between sheet and file imports and the holdings tab is skipped, the PC-basis holdings imported earlier no longer disappear.
  Holdings the PC got days ago no longer count as new just because the PC exported them again, pushing out newer values the phone fetched itself: the phone now compares, and shows, the time the PC got them from the brokerage (the PC app must be the new version too; older sheets and files still use the export time).
  After you change a key to another account, the old account's holdings no longer produce expected dividends. After an import, a Dashboard that was still loading reads once more, and the Dividends screen gets today's rate again. Automatic import no longer rewrites stored records when the PC hasn't exported anything new.
- **Import from file (without Google)** — pick the passphrase-encrypted phone file (`.mystock`) exported by the PC app in **Import from file** ("파일에서 가져오기") in Settings and enter the passphrase; it is applied
  by the same rules as a sheet import (CSV accounts, dividends, account aliases, monthly net worth, exchange rates) and also feeds "PC basis" values. No Google account or permission is needed. A wrong passphrase changes nothing, and the passphrase is not stored.
  It is a one-time snapshot with no automatic updates; the card shows "File basis <PC export time>" ("파일 기준 …"). The file contains your holdings, so delete it from the phone when you're done. The PC app must also be a version with this feature.
- **Holdings refresh failure** — if a refresh fails while you're viewing live values, the last values stay with a short notice and "Last live fetch · <time>" (the original error is under "More").
- **Recovery exits** — a damaged stored file (for example, power lost while saving) no longer locks that data for good: only that file is cleared, the app starts, and a notice at the
  top says what was cleared and what to do about it, including reconnecting the sheet or importing the file again (before, the only way out was uninstalling the app). If the app cannot start, a screen offers **Retry** and **Reset records only (keep keys)**.
  Settings gains **Reset this device's data (keep keys)**, which deletes only records imported from the sheet or a file and fetched values (brokerage keys and the Google connection stay — also the way to
  delete data left after disconnecting the sheet). If the device's secure storage cannot be read briefly at startup, keys no longer look missing; they show again once it can be read.
- **App lock and screen hiding** — Settings gains a **화면 보호** (screen protection) section. With **앱 잠금** (app lock, off by default) on, the app asks for device
  authentication (fingerprint, face, or the device PIN/pattern/password; on iOS Face ID, Touch ID or the passcode) when it starts and when you come back to it (immediately, after
  30 seconds or after 5 minutes — 30 seconds by default). While locked, no app content is shown and no brokerage is queried. If the app locked while in use, unlocking returns to the screen you were on (including a picked file or a half-typed key). Turning it on requires one successful authentication, and it
  cannot be turned on if the device has no screen lock.
  **화면 캡처·최근 앱 미리보기 막기** (block screenshots and the recent-apps preview, on by default) keeps amounts out of the recent-apps preview, screenshots and screen recordings —
  turn it off in Settings when you need a screenshot. On iOS it is named **앱 전환 화면에서 내용 가리기** and only covers the app switcher (iOS cannot block screenshots).
- **Android Back button** — Back also minimizes the app on the first-run guide and the "could not start" screen.
- **Security** — keys are in secure storage encrypted with the Android Keystore and records only in the app's folder; both are excluded from device backup and transfer, plain HTTP
  is blocked, and there are no analytics, ad or crash-reporting tools. The Google access token is kept only in memory. The only permissions are Internet and the device authentication prompt (for the app lock — never asked at install, and no fingerprint or face data reaches the app).
  Key and sheet-address fields are marked to skip autocomplete, autocorrect, auto-capitalization and spell check (whether a keyboard app honors these hints depends on the keyboard). The app can only ask Google for the Sheets read-only permission.
- **App icon and splash screen** — the MyStock icon replaces the default artwork (Android and iOS). The splash screen shows a small icon on the app's background color (light or dark mode). Android 13+ themed icons (single-color icons that follow the wallpaper) are supported.
- **License** — an AGPL-3.0 section 7 [additional permission](../LICENSE-EXCEPTION.en.md) covers the Google Play services library used for the Google consent screen.
- **iPhone and iPad** — an iOS app with the same screens. Download `mystock-<version>-ios-unsigned.ipa` from the release and sign it with your own Apple ID to install it (a free Apple ID must renew every 7 days — [how to install](../docs/user-manual.en.md#installing-on-iphone-and-ipad)). Google Sheets can be connected on iOS too by signing in (read-only; the refresh token stays in a this-device-only keychain). Disconnecting only deletes the token on this device (PC and Android stay connected); to remove access entirely, delete MyStock under your Google Account's connected apps, which disconnects the PC and Android too. Data is excluded from iCloud and computer backups, broker keys stay in a this-device-only keychain (not moved by backup or device transfer), and keys left over after deleting the app are erased on reinstall. It follows the iPhone text size setting (up to 1.5x), and while you type it hides the bottom tabs and moves the field above the keyboard.

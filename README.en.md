<p align="center">
  <img src="build/wordmark.png" alt="MyStock" width="420">
</p>

<p align="center"><a href="README.md">한국어</a> | English</p>

# MyStock

A desktop app (macOS · Windows · Linux) that shows the holdings, purchase prices, profit and loss, weights and dividends of accounts
spread across several brokerages on one screen. There is also a [mobile app (Android and iOS)](#mobile-app-android-and-ios).
There is no server — all data is stored only on your own devices.

> The app's UI is in Korean only. Screen and button names below are given in English, with the Korean label in quotes the first time.

| Brokerage | Integration |
|---|---|
| **Toss Securities** | Open API — live accounts, holdings and trade history, **automatic dividend sync** |
| **Korea Investment & Securities (KIS)** | Open API — live Korean and US stock holdings and trade history, **automatic sync of Korean dividends** |
| **NH Investment & Securities (NH, Namuh)** | Open API — live Korean and US stock holdings and trade history across several accounts (including paper-trading accounts), **automatic dividend sync** (not yet verified with real data) |
| **Kiwoom Securities** | REST API — live Korean and US stock holdings and trade history for the one account tied to the app key, **automatic dividend sync** (⚠ **not yet confirmed with a real key**) |
| **LS Securities** | REST API — live Korean and US stock holdings and trade history for the one account tied to the app key, automatic sync of Korean dividends (US-dollar dividends are entered by hand) (⚠ **not yet confirmed with a real key**) |
| **DB Securities** | REST API — live Korean and US stock holdings and trade history for the one account tied to the app key, automatic sync of Korean and US dividends (⚠ **not yet confirmed with a real key**) |
| **KB Securities** | Automatic sync of holdings and trade history only for the one account connected through the Open API; other accounts and dividends via CSV or manual entry |
| **Samsung Securities · Mirae Asset Securities** | No API integration — holdings and trade history managed by CSV, dividends entered by hand |

## Mobile app (Android and iOS)

A **read-only** app for seeing your portfolio on your phone (preview).

| Dashboard | Dashboard (bottom) | Holdings | Dividends |
|---|---|---|---|
| <img src="docs/images/16-mobile-dashboard.png" width="200" alt="Mobile Dashboard — stock market value, P&amp;L, top holdings"> | <img src="docs/images/16-mobile-dashboard-c.png" width="200" alt="Mobile Dashboard — monthly dividends and net worth"> | <img src="docs/images/16-mobile-holdings.png" width="200" alt="Mobile Holdings — stocks and P&amp;L by brokerage"> | <img src="docs/images/16-mobile-dividends.png" width="200" alt="Mobile Dividends — yearly total and monthly chart"> |

<sub>Taken with the sample data built into the app (not a real account).</sub>

- **Dashboard, Holdings, Dividends** — total market value and P&L, today's P&L, stock and brokerage weights, dividends received by year and expected over the next 12 months. The Holdings tab also shows the trade history and watchlist exported by the PC app. Editing, CSV import and the other screens stay in the PC app.
- **Connecting data** — enter brokerage API keys on the phone, or bring in the PC app's data as a passphrase-encrypted file or through a Google sheet. You can also look around with sample data first.
- **No server** — keys stay only in the phone's secure storage (Android Keystore · iOS Keychain) and are left out of device backups. There is an app lock (fingerprint, face or device passcode) and a hide-amounts button.

| | File | Installing |
|---|---|---|
| **Android** 8.0 or later | `mystock-<version>.apk` | Download and open it on the phone, and allow installing from unknown sources |
| **iPhone and iPad**, iOS 16 or later | `mystock-<version>-ios-unsigned.ipa` | It is not an App Store app, so you **sign it with your own Apple ID** to install it (AltStore, Sideloadly, etc.). A free Apple ID has to re-sign it **every 7 days** |

On [GitHub Releases](https://github.com/ultracat/MyStockInfo/releases), look for a **release whose tag starts with `mobile-v`** (marked Pre-release) — "Latest" is the PC app.
For installation steps and usage see ["Mobile App" in the manual](docs/user-manual.en.md#16-mobile-app-android-and-ios-preview); for changes per version, the [mobile changelog](mobile/CHANGELOG.en.md).
Toss Securities can be queried only on Wi-Fi whose IP you registered. [Privacy policy](PRIVACY.en.md) · [AGPL-3.0 additional permission](LICENSE-EXCEPTION.en.md) for the Google Play services library

## Download and usage

- **Installers**: download the file for your OS from [GitHub Releases](https://github.com/ultracat/MyStockInfo/releases).
  - macOS (Apple silicon, macOS 13 or later) `.dmg`, Windows `.exe` (64-bit), Linux `.deb` (Ubuntu/Debian family; use this one on Ubuntu 23.10 and later) · `.AppImage` (x86_64)
  - Every release ships a `SHA256SUMS.txt` — to check that the file you downloaded is genuine, see
    ["Checking the downloaded file" in the manual](docs/user-manual.en.md#checking-the-downloaded-file-optional).
    Since v1.6.2, every release file also comes with a GitHub build provenance attestation, so you can check with `gh attestation verify <file> --repo ultracat/MyStockInfo`.
- **User manual**: [`docs/user-manual.en.md`](docs/user-manual.en.md) — how to use each screen, getting API keys (brokerages, Google, Korea Eximbank), backup/restore, troubleshooting.
- **Changelog**: [`CHANGELOG.en.md`](CHANGELOG.en.md) — new features and fixes per version (latest v1.11.1). Your data and API keys stay when you install a new version over the old one
  (["Updating to a new version" in the manual](docs/user-manual.en.md#updating-to-a-new-version)).
- **Mobile app (Android and iOS, preview)**: see [Mobile app](#mobile-app-android-and-ios) above.
- ⚠ The installers are **not signed with OS code-signing certificates**, so macOS and Windows block them on first launch.
  For how to allow them on each OS (from macOS 15, right-click → Open no longer works), see
  ["Appendix. Running an unsigned app for the first time" in the manual](docs/user-manual.en.md#appendix-running-an-unsigned-app-for-the-first-time).

## Features

- **Dashboard** ("대시보드") — purchase and market value across all brokerages and accounts, P&L (excluding and including dividends), today's P&L (vs. previous close — from Toss or KIS quotes where the brokerage doesn't provide one), holding and sector weights, monthly dividends, monthly returns (compared with KOSPI and KOSDAQ), net-worth trend, total assets including broker cash, manual assets and loans,
  the stock-price and exchange-rate effects in the P&L of US-dollar assets, and effective holding weights with ETF constituents expanded.
- **Holdings** ("보유 종목") — P&L and weights per brokerage and account, P&L including dividends, deposit-based invested principal and annualized return (XIRR; Toss, NH, Kiwoom), trading caution notices and market status.
- **Per-stock returns** ("종목별 수익") — the same stock across several accounts combined into one row of invested amount, market value, cumulative dividends and total return.
- **Dividends** ("배당금") — dividends and yields by month and brokerage (after tax), automatic sync for API brokerages, upcoming dividends, a 12-month forecast and a monthly dividend goal (needs a KIS key),
  a dividend calendar (can be saved as a calendar file), yield on cost (YOC) per stock, and year-by-year growth in dividends per share.
- **Trade history · Realized P&L** ("매매내역 · 실현손익") — monthly buys/sells, realized P&L by the moving-average method and a reference estimate of capital gains tax on foreign stocks with a CSV of filing data (settlement-date rates, FIFO or moving average), comparison with the brokerage's official realized P&L, the sale price of stocks you sold next to their current price, a year-end tax-saving helper, ISA tax-exemption and contribution limits (with carryover) and pension tax-credit limit tracking, a comparison of separate taxation for high-dividend companies, and regular-investment plan tracking.
- **Analysis** ("분석") — performance against indices (KOSPI, KOSDAQ, S&P 500, Nasdaq-100), time-weighted return including stocks you've sold, profit contribution by stock (price, currency, dividends), volatility, maximum drawdown, beta and correlation, a portfolio check against limits you set, diversification by currency, asset class and account type, fee and tax costs, and retirement/target-asset simulation.
- **Rebalancing · Reports** ("리밸런싱 · 보고서") — target weights per stock (starting from the current weights, optional cash target) and the buys/sells needed to reach them (including allocating new money), and monthly/annual reports saved as PDF.
- **Watchlist · Stock links** ("관심종목 · 종목 링크") — current price, change and target-price alerts, stock details (daily chart with moving averages, volume and your own trades marked, period returns and 52-week range, return comparison with indices and other watchlist stocks,
  dividend history and next dividend, an "if I bought now" calculator, notes), valuation metrics (PER, PBR, etc.), financials, analyst opinions and ETF constituents for Korean stocks, and PER and market cap for US stocks (needs a KIS key).
- **Settings** ("설정") — API keys (encrypted with the OS keychain), exchange-rate API key, account aliases and tax types, backup/restore (including a daily automatic backup), Google Sheets integration (experimental — turn on automatic export in Settings to overwrite a separate "MyStock (휴대폰용)" phone sheet when data changes, and paste that sheet's ID into the phone app; the "MyStock" sheet you edit and import by hand is left alone).
- **AI connection** — ask Claude Desktop or Claude Code about your portfolio (a read-only MCP server inside this PC). It is off at first, and by default sends only weights in 5% ranges, no amounts. ⚠ Whatever the AI reads is sent to the company that makes it.
- **Notifications** — dividend deposits, watchlist target prices, new trading caution notices on your holdings, the last day to buy for a dividend, per-share dividend changes, important disclosures on your Korean stocks (needs an OpenDART key), and a weekly summary on Fridays (in the OS notification center, while the app is running — it can stay in the tray and keep checking after you close the window, tells you once if another device cuts off Toss Securities, and can optionally start at login).
- **Conveniences** — quick stock search (⌘K), hide amounts (⌘⇧H — amounts and quantities become •••••, weights and returns stay; OS notifications leave out amounts while it is on), column sorting in the Holdings and Per-stock returns tables, screens kept as you left them, zoom in/out, jump links and one-line explanations (with details) on long screens, new-version notice, per-screen error isolation, log files (with personal data masked).

For detailed usage of each screen, see the [user manual](docs/user-manual.en.md).

## Notes per brokerage

How to get and register keys is in the [manual's appendix](docs/user-manual.en.md#appendix-getting-api-keys).

| Brokerage | Notes |
|---|---|
| **Toss Securities** | You must **register allowed IPs** in the Open API settings of the WTS. There is only one access token per account, so getting one elsewhere invalidates the app's token — to avoid the two sides cutting each other off, the app doesn't fetch a new one right away but shows an "in use on another device" banner and notification, and fetches a new one when you click **Reconnect** or click back into the app window. |
| **Korea Investment & Securities** | There is no account-list API, so you **enter the account number and product code yourself**. Live trading only; overseas stocks are US only. Dividends on US stocks are recorded by hand. |
| **NH Investment & Securities** | No account number needed; paper-trading accounts are shown too (excluded from totals). NH sends a security alert each time a token is issued. ⚠ Not yet verified with real data |
| **Kiwoom Securities** | The app key is tied to one account; you must **register allowed IPs**. ⚠ Not yet confirmed with a real key — once you register a key, start with `npm run check:kiwoom`. |
| **LS Securities** | Register for xingAPI, then apply for the OPEN API; the app key is tied to one account. ⚠ Not yet confirmed with a real key — start with `npm run check:ls`. |
| **DB Securities** | One app key per account (up to 3 accounts, reissued every year); account numbers are entered by hand. ⚠ Not yet confirmed with a real key — start with `npm run check:db`. |
| **KB Securities** | Only the one account connected through the API is synced automatically. IRP, pension savings and older general accounts, and dividends, go through CSV or manual entry. |
| **Samsung · Mirae Asset** | No API — managed by CSV (or Google Sheets), dividends entered by hand. |

- Dividends received through an API (Toss, KIS, NH, Kiwoom, LS, DB) cannot be edited by hand (except US-dollar dividends at KIS and LS Securities).
- If the exchange rate can't be fetched, US-dollar amounts are not forced into the totals; they are shown as "exchange rate not applied" ("환율 미적용").
- **Security**: keys and tokens are encrypted with the OS keychain and stored only on your computer, and no keys are built into the app. The app's screens load no external code (CSP),
  and the installed app blocks tampering with the executable and remote debugging. For details, see [chapter 15 of the manual](docs/user-manual.en.md#15-convenience-features-and-troubleshooting).

---

## For developers

```
backend/    Express server — brokerage API calls, encrypted credential storage, local storage
  brokers/  Brokerage Open API integrations — the public npm package @ultracat/korea-broker-api (MIT, synced with git subtree)
frontend/   React + Vite UI (pages/ screens, pages/<screen>/ cards and hooks, calc/ calculations + test/)
electron/   Electron main process — runs the backend in the same process
mobile/     Mobile app (Capacitor, Android and iOS) — screen parts and the backend core bundled into the app, no server
docs/       User manual and screenshots
```

- Why the backend runs inside the Electron main process: API key encryption (`safeStorage`) works only in the main process.
  The backend listens only on `127.0.0.1` and accepts requests only with an API token that changes on every launch.
- **Adding a brokerage**: implement `BrokerAdapter` (`backend/brokers/src/types.ts`) → register it in `registry.ts` → declare its key fields in `credentialFields.ts`. The brokerage code is a self-contained folder that does not import app code — for the procedure and boundary rules, see `backend/brokers/CLAUDE.md`.
  To support a brokerage through CSV only, add one line with `hasApiIntegration: false` to `knownBrokers.ts`.
  Commits that change brokerage code are also sent to the library repository with `npm run brokers:push` after merging (commit messages become public too, so don't put real data in them). Changes made on the library side come in with `npm run brokers:pull`.
- Design reasons, pitfalls and brokerage API details (TR codes, etc.) are in each folder's `CLAUDE.md` (= `AGENTS.md`, map and pitfalls) and in the `notes/` folder next to it (details; written in Korean).

### Running and checking

Use the Node version in `.nvmrc` (24 — the same major version as the Node bundled in the app's Electron).

```bash
npm install
npm run build:backend   # once at first (electron uses backend/dist)
npm run dev              # frontend (Vite) + electron
npm test                 # automated tests (backend, UI, Electron — fake servers, no keys needed)
npm run lint
npm run typecheck:test   # type-check including test files (CI runs build → lint → typecheck:test → test → npm audit in that order)
npm run check:toss       # live-server check (read-only, uses the saved keys) — check:kis / check:nh / check:kb / check:kiwoom / check:ls / check:db
                         # add `-- --record` to record the shape of real responses (field names only, no values)
npm run spec:check       # whether a brokerage's official spec changed (compares only the field structure of the endpoints we use)
npm run kis:verify       # KIS: compare official examples, recorded real responses and code (kis:record records response shapes — no values kept)
```

- Double-click launchers: macOS `start-mac.command`, Windows `start-windows.bat`, Linux `./start.sh`.
  On Ubuntu 23.10 and later, the first run asks to set up AppArmor for the Electron sandbox (`scripts/setup-linux-sandbox.sh`, sudo).
  On Linux it also installs an icon in your user folder so the logo shows in the dock and Alt+Tab (`scripts/setup-linux-desktop.sh`, no sudo needed).
- During `npm run dev`, editing the backend rebuilds it and relaunches Electron automatically, and frontend changes apply immediately.
- On every push and PR, GitHub Actions runs build → lint → tests. The brokerages' official specs (Toss, NH, Kiwoom, KB, LS, DB, KIS examples) are checked weekly
  by the library repository, which opens an update PR when they change; MyStock receives it with `npm run brokers:pull`.
- `check:toss` disconnects the app's token, so **close the app** before running it. Check results show no account numbers or amounts.
- The installed app and dev use the same data folder: macOS `~/Library/Application Support/@mystock/electron/data/`,
  Windows `%APPDATA%\@mystock\electron\data\`, Linux `~/.config/@mystock/electron/data/`.

### Build and release

- Local builds: `npm run package:mac` / `package:linux` / `package:win` → `release/`. An Apple Silicon Mac can't build for Windows or Linux, so official releases are built with GitHub Actions.
- Release: bump the version in `version.json` + add a new section to `CHANGELOG.md` → push to main → `npm run release:tag` → `npm run release:build` (draft release) →
  after checking, `gh release edit vX.Y.Z --draft=false --latest`. The detailed procedure is in `electron/notes/릴리스.md` (Korean). Before `release:tag`, the brokerage package gate (`brokers:release-check`) runs and stops if `backend/brokers` differs from the library's main or the version published on npm.
- Mobile release: set the same version in three places (`mobile/package.json`, `build.gradle`, the Xcode project) and push a `mobile-v<version>` tag; the APK, AAB and an unsigned IPA are attached to a draft release. The procedure is in `mobile/notes/모바일-골격.md` (Korean).
- No secrets are built in (keys for external services are entered by the user in Settings). The only developer key is the public iOS OAuth client ID, which is not a secret.
- The logo has a single source, `build/icon.svg` — `npm run generate:icons` generates the icons for each OS.
  (The white **M** stands for My Stock and is also a rising and falling price line; the green dot is the **i** for information.)

### Next steps (not implemented)

- Confirm Kiwoom, LS and DB with real keys, verify NH and KIS overseas with real data, KIS paper trading
- Code signing/notarization, an installer for Intel Macs

## Privacy

There is no developer-run server; keys and records are stored only on your own device — [privacy policy](PRIVACY.en.md).

## License

MyStock is distributed under a **dual license**.

- **AGPL-3.0 (open source)** — anyone may use, modify and distribute it under the terms of [`LICENSE`](LICENSE).
  If you distribute a modified version **or let others use it as a network service, you must release its complete source under the same AGPL-3.0**.
- **Commercial license** — commercial use that cannot follow the AGPL-3.0 terms, such as including it in a product or service without releasing the source,
  requires permission from the copyright holder (a separate commercial license). Please contact [ultracat.lcw@gmail.com](mailto:ultracat.lcw@gmail.com).

Contributions are accepted via fork → Pull Request, and so that contributed code can also be distributed under both licenses,
you must agree to the [Contributor License Agreement (CLA)](CLA.en.md) — see [CONTRIBUTING.md](CONTRIBUTING.md).

An [additional permission](LICENSE-EXCEPTION.en.md) under section 7 of AGPL-3.0 allows distribution combined with the Google Play services libraries used by the Android app.

However, `backend/brokers/` (the brokerage integration library [@ultracat/korea-broker-api](https://github.com/ultracat/korea-broker-api)) is under the **MIT License** ([backend/brokers/LICENSE](backend/brokers/LICENSE)). The copies of brokerages' official specs in that folder are not covered by the MIT License; their rights belong to each brokerage ([NOTICE](backend/brokers/NOTICE)). Please send contributions to that folder to the library repository.

Copyright © 2026 ChangWoo Lee

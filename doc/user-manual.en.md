# MyStock User Manual

[한국어](user-manual.md) | English

MyStock is a desktop app that brings together the holdings, profit and loss, dividends and trade history of accounts at several brokerages on one screen.

> The screenshots in this manual are of the real app, but **all amounts, stock names, stock codes, account numbers and email addresses
> were replaced with fake characters and then blurred**. The watchlist detail screenshots use public stocks the author doesn't hold, with fake trades and accounts.
> Use them only to see the layout and where the buttons are.
> The app's interface is in Korean, so the screenshots are in Korean; this manual gives the English meaning of each label and the Korean
> label in quotes the first time it appears.
>
> This manual covers **v1.8.0**. For changes by version, see the [changelog (CHANGELOG.en.md)](../CHANGELOG.en.md).

## Contents

1. [Getting Started](#1-getting-started)
2. [Connecting Your Brokerages (Settings)](#2-connecting-your-brokerages-settings)
3. [Dashboard](#3-dashboard)
4. [Holdings](#4-holdings)
5. [Returns by Stock](#5-returns-by-stock)
6. [Dividends](#6-dividends)
7. [Trade History](#7-trade-history)
8. [Realized Gains](#8-realized-gains)
9. [Analysis](#9-analysis)
10. [Rebalancing](#10-rebalancing)
11. [Reports](#11-reports)
12. [Watchlist](#12-watchlist)
13. [Stock Links](#13-stock-links)
14. [Data Backup, Restore, and Google Sheets](#14-data-backup-restore-and-google-sheets)
15. [Convenience Features and Troubleshooting](#15-convenience-features-and-troubleshooting)
16. [Mobile App (Android and iOS, Preview)](#16-mobile-app-android-and-ios-preview)
- [Appendix. Getting API Keys](#appendix-getting-api-keys)
  - [Brokerage API keys](#brokerage-api-keys)
  - [Setting up a Google API key (OAuth client)](#setting-up-a-google-api-key-oauth-client) — for the Google Sheets integration
  - [Korea Eximbank exchange rate API key](#korea-eximbank-exchange-rate-api-key) — for exchange rates on dollar dividends
- [Appendix. Running an Unsigned App for the First Time](#appendix-running-an-unsigned-app-for-the-first-time) — when macOS, Windows or Linux blocks the app

---

## 1. Getting Started

### Running the installer
Download the file for your OS from GitHub Releases and install it.

| OS | File | Supported systems |
|---|---|---|
| macOS | `MyStock-<version>-arm64.dmg` | Macs with Apple silicon (M1 or later), **macOS 13 (Ventura) or later**. There is no installer for Intel Macs. |
| Windows | `MyStock.Setup.<version>.exe` | 64-bit Windows. Installs for the current user account only. |
| Linux | `MyStock-<version>.deb` | 64-bit (x86_64) Ubuntu/Debian-based — **use this on Ubuntu 23.10 and later** |
| Linux | `MyStock-<version>.AppImage` | 64-bit (x86_64) other distributions (runs without installing) |

(`<version>` in file names means the version number.)

> ⚠ **The MyStock installers are not signed with OS code-signing certificates.** So it is expected that macOS and Windows
> block the app the first time you run it. Follow [Allowing the OS warning on first launch](#allowing-the-os-warning-on-first-launch) below to allow it once.
> But allow it **only for files you downloaded directly from this repository's GitHub Releases**. Don't run a file with the same name from anywhere else.

### Checking the downloaded file (optional)

Each release includes `SHA256SUMS.txt` alongside the installers. If the SHA-256 of the installer you downloaded matches the value in this file,
it is the very file uploaded to GitHub Releases (not altered during download and not a file from somewhere else). Since the app isn't signed yet, this is how
you check that the file is genuine.

| OS | Run in a terminal |
|---|---|
| macOS | `shasum -a 256 ~/Downloads/MyStock-<version>-arm64.dmg` |
| Windows (PowerShell) | `Get-FileHash $HOME\Downloads\MyStock.Setup.<version>.exe -Algorithm SHA256` |
| Linux | `sha256sum MyStock-<version>.deb` (or `.AppImage`) (if `SHA256SUMS.txt` is in the same folder: `sha256sum -c --ignore-missing SHA256SUMS.txt`) |

Compare the result with the line for the same file in `SHA256SUMS.txt` (upper/lower case doesn't matter). If they differ, don't install it — download it again.

**Checking build provenance (optional)** — Since v1.6.2, every release file comes with a GitHub build provenance attestation. If you have the [GitHub CLI](https://cli.github.com/),
`gh attestation verify <downloaded file> --repo ultracat/MyStockInfo` also confirms that "this file was built by this repository's GitHub Actions"
(a checksum only tells you the file wasn't changed during download; a provenance attestation also tells you who built it and where).

### Allowing the OS warning on first launch

Because the app isn't signed, the OS blocks it the first time. Allow it as shown below; detailed steps for each case are in
[Appendix. Running an Unsigned App for the First Time](#appendix-running-an-unsigned-app-for-the-first-time).

| OS | How to allow it |
|---|---|
| macOS | Move it to the Applications folder and open it → click **Done** in the "Not Opened" window → **System Settings → Privacy & Security → Open Anyway**. In the keychain access prompt, click **Always Allow** |
| Windows | In the "Windows protected your PC" window, click **More info → Run anyway** |
| Linux | For `.deb`, `sudo apt install ./MyStock-<version>.deb`; for AppImage, `chmod +x MyStock-<version>.AppImage` and then run it |

### Updating to a new version
The app does not install updates automatically. When a new version is out, a **new version notice** appears at the bottom of the sidebar (you can turn it off in [About the app](#about-the-app)),
and you download the installer from [GitHub Releases](https://github.com/ultracat/MyStockInfo/releases) and install it over the old one yourself. You can see what changed in the release notes or in the repository's
[changelog (CHANGELOG.en.md)](../CHANGELOG.en.md). Check the version you are using under **About** ("정보") in the sidebar.

1. Quit MyStock completely. On macOS press `⌘Q`; on Windows and Linux choose **Quit** ("종료") from the MyStock tray icon's menu (if you turned off [keep running in the tray](#keep-running-in-the-tray-and-start-at-login), just close the window).
2. Install the new file for your OS.
   - **macOS**: Open the `.dmg`, drag `MyStock` into the Applications folder, and choose **Replace** for the existing app.
   - **Windows**: Run the new `MyStock.Setup.<version>.exe`. It installs over the existing installation.
   - **Linux**: For `.deb`, install the new file with `sudo apt install ./MyStock-<version>.deb` (it goes on top of the existing installation).
     For AppImage, make the new file executable (`chmod +x`) and run it. You can delete the old file.
3. The OS warning may appear again on first launch. Allow it the same way as in [Allowing the OS warning on first launch](#allowing-the-os-warning-on-first-launch).
   macOS may ask for keychain access again; click **Always Allow** then too.

Your holdings, trade history, dividend records, saved API keys and settings live in a user data folder outside the app, so **they stay as they are when you update.**
If you'd still like to be safe, download a backup file from **Settings → Data Backup/Restore** ("데이터 백업/복원") before updating.

**Things to know when updating from v1.2.2 or earlier**
- **macOS 13 (Ventura) or later** is required. If you're on an older version, first update macOS via System Settings → General → Software Update.
- The monthly average exchange rate for dollar dividends and the Google Sheets integration now work only **after you enter keys you obtained yourself in Settings**
  (in older installers these two features were turned off). If you need them, follow [Appendix. Getting API Keys](#appendix-getting-api-keys). You don't need to re-enter your brokerage API keys.

### Running from source
Use the launcher files in the repository root; on first run they also install what's needed automatically.

| OS | How |
|---|---|
| macOS | Double-click `start-mac.command` in Finder (or run `./start.sh` in a terminal) |
| Linux | Run `./start.sh` in a terminal (Ubuntu 23.10 and later asks about sandbox setup once — see below) |
| Windows | Double-click `start-windows.bat` |

- Only one copy of the app runs at a time. If it's already running, the existing window is brought to the front instead of opening a new one.
- If another program is using the default ports (4317, 5173), the app automatically moves to a free port.
- On **Ubuntu 23.10 and later (including 24.04)**, the AppArmor policy makes the app quit immediately with a "SUID sandbox helper ..." error unless it's configured.
  `./start.sh` detects this in advance and asks whether to run `scripts/setup-linux-sandbox.sh` (needs your administrator password, once).
  It installs an AppArmor profile that allows only this repository's Electron, and keeps the security sandbox on. To remove it, run `./scripts/setup-linux-sandbox.sh --remove`.
- **Linux dock / Alt+Tab icon**: each time `./start.sh` runs, it installs an icon into your user folder (`~/.local/share`) so the app logo shows (no administrator rights needed).
  It may show as a gear at first; log out and back in. To remove it, run `./scripts/setup-linux-desktop.sh --remove`.

### Supported brokerages

| Brokerage | Connection | What you can do |
|---|---|---|
| Toss Securities | Open API | Live view of accounts, holdings and trade history; automatic dividend sync (including domestic ETF distributions and foreign tax refunds) |
| Korea Investment & Securities (KIS) | Open API | Live view of Korean and US stock holdings and trade history; automatic sync of domestic dividends |
| Kiwoom Securities | REST API | Live view of Korean and US stock holdings and trade history for the one account tied to the app key; automatic sync of Korean and US dividends — ⚠ **not yet confirmed with a real Kiwoom account** |
| LS Securities | REST API | Live view of Korean and US stock holdings and trade history for the one account tied to the app key; automatic sync of domestic dividends — ⚠ **not yet confirmed with a real LS Securities account** |
| DB Securities | REST API | Live view of Korean and US stock holdings and trade history for the one account tied to the app key; automatic sync of Korean and US dividends — ⚠ **not yet confirmed with a real DB Securities account** |
| NH Investment & Securities (Namuh) | Open API | Live view of Korean and US stock holdings and trade history for every account linked to the app key (including paper-trading accounts); automatic sync of Korean and US dividends — **not yet verified with real trading data** |
| KB Securities | Open API (one account) + CSV | Holdings and trade history of the one account registered for the API sync automatically when you open the screen; other accounts use CSV; dividends are entered by hand |
| Samsung Securities · Mirae Asset Securities | CSV only | Import and manage holdings and trade history via CSV; dividends are entered by hand |

Dividends are **synced automatically via the API for Toss Securities, KIS, NH, Kiwoom, LS and DB Securities** (except US stock dividends at KIS and LS Securities); for other brokerages you **record them yourself** ([6. Dividends](#6-dividends)).

---

## 2. Connecting Your Brokerages (Settings)

![Settings screen — brokerage connection status and API key registration](images/09-settings.png)

This is done in **Settings** ("설정") in the sidebar.

1. Check whether each brokerage is connected in the **Brokerage connection status** ("증권사 연동 상태") table. CSV-only brokerages show as "CSV only" ("CSV 전용").
2. In **Register API key** ("API 키 등록"), pick a brokerage and the fields it needs appear automatically. At first a brokerage you haven't connected yet is selected; brokerages already connected show "(Connected)" ("(연결됨)") next to their name.
   The shortcut buttons at the top of the Settings screen jump straight down to each card (brokerage connections, API keys, exchange rate, notifications, app behavior, Google Sheets, phone file, account nicknames & tax types, backup).

   | Brokerage | What to enter |
   |---|---|
   | Toss Securities | Client ID, Client Secret |
   | KIS | App key, app secret, account number (8 digits), product code (2 digits) |
   | NH | App key, app secret (account numbers are found automatically through the account list API) |
   | Kiwoom Securities | App key, secret key (the API tells you the account number — one account per key) |
   | LS Securities | App key, secret key (the API tells you the account number — one account per key) |
   | DB Securities | App key, secret key, and the account number the key was issued for (the API doesn't return the account number, so you enter it for display — one account per key) |
   | KB Securities | appKey, appSecret, the account number linked to the API |

3. Click **Save** ("저장") and you're done. Keys are stored only on this computer with OS-keychain-based encryption and are never sent anywhere.
   - For NH, after saving, the accounts it found appear in the account info column of **Brokerage connection status**, with their type (regular, trading agent, **paper trading**).
   - For Kiwoom Securities, you must **register the IP of the PC running MyStock** in the Kiwoom portal before queries work. If your internet IP changes, register it again.
     ⚠ The Kiwoom connection hasn't been confirmed with a real Kiwoom account yet. If the numbers differ from the Kiwoom app, please let us know.
   - With LS Securities and DB Securities too, one key is tied to one account (DB Securities issues a separate key per account and you reissue it every year).
     ⚠ Neither connection has been confirmed with a real account yet. If the numbers differ from the brokerage's app, please let us know.
   - NH sends a **security notification** every time a new access token is issued. The app stores the token for 24 hours and reuses it, so you get about one a day.

![Settings screen — Korea Eximbank exchange rate API key, USD/KRW exchange rate, Google Sheets integration](images/09-settings-b.png)

Further down the same screen you also set the following.

- **Korea Eximbank exchange rate API key** ("한국수출입은행 환율 인증키") (required if you have dollar dividends): used to convert dollar dividends at **the average exchange rate of the month they were received**, and to get
  a fallback exchange rate from Korea Eximbank when the Toss Securities rate isn't available. **Everyone gets their own key** and enters it (free, for exchange rate lookups only — no account access).
  See ["Korea Eximbank exchange rate API key" in the appendix](#korea-eximbank-exchange-rate-api-key) for how to get one.
  1. Paste the key and click **Verify and save** ("확인 후 저장"). The app makes one query to Korea Eximbank to check that the key works, then saves it.
  2. When the label next to the title changes to **Saved** ("저장됨"), you're done. The key is encrypted with this PC's OS keychain and isn't shown on screen again.
  - Without a key, **Input needed** ("입력 필요") shows next to the title, and a notice also appears at the top of the Dividends screen. Dollar dividends are then converted at today's rate (or the manual rate below).
  - If a notice says "today's call limit has been reached", the key was saved and lookups start working the next day.
- **USD/KRW exchange rate**: enter an exchange rate to use when the live rate can't be fetched. If you enter one, it takes priority over the live rate.
- **Google Sheets integration** (experimental): first enter your own Google OAuth client (Client ID/Secret) and click **Save client** ("클라이언트 저장") → **Connect Google account** ("Google 계정 연결"). See [chapter 14](#google-sheets-integration) and the [appendix](#setting-up-a-google-api-key-oauth-client).
- **Phone file** ("휴대폰용 파일"): to move data to the phone app without a Google account, set a passphrase and click **Export phone file** ("휴대폰용 파일로 내보내기"). See [chapter 14](#phone-file-send-to-your-phone-without-google).
- **Account nicknames · tax type** ("계좌 별칭 · 세금 유형"): give each account an easy-to-recognize name (nickname), a display account number, and a tax type (regular/ISA/pension savings/IRP).
  - The nickname is used in the account picker on every screen and in the account column of tables (small text under the account number).
  - The tax type is used to calculate [realized gains](#8-realized-gains) (ISA and pension accounts are excluded from the capital gains tax calculation on foreign stocks).
  - **It's also used for dividends.** ISA, pension savings and IRP accounts don't have tax withheld from dividends right away, so API dividends for accounts set to these types are recorded with **zero tax, as the amount received** (even if the brokerage API reports a calculated tax, it isn't actually withheld). After changing the type, open the Dividends screen and they're re-synced.
  - Toss Securities accounts show their account number as something like "1", so it helps to enter the real account number here for display.
  - NH paper-trading accounts are labeled "(Paper trading)" ("(모의투자)") and their tax type is "Not applicable" ("해당 없음") (they aren't included in realized gains). You can still give them a nickname.

### When "In use on another device" appears (Toss Securities)

Toss Securities allows only one access token per key. **If another PC or device using the same key (MyStock running elsewhere, your own program, etc.) gets a new token,**
this app's token becomes invalid. MyStock then does not fetch a new token right away — doing so would cut off the other side, which would fetch again and cut this side off,
in an endless back-and-forth. Instead it tells you:

- A banner at the top of the screen says **"Disconnected from Toss Securities because it is in use on another device."** ("다른 기기에서 사용 중이라 토스증권 연결이 끊어졌습니다."), and a **Disconnected** ("연결 끊김") notification
  appears once in your computer's notification center (only once until you reconnect, and with this wording even when **Hide stocks and amounts in notifications** ("알림에 종목·금액 숨기기") is on — it contains no stocks or amounts).
- While disconnected, Toss Securities holdings and account queries show as failed, and the 1-minute auto refresh doesn't send requests to Toss Securities either.
- To use it on this PC again, click **Reconnect** ("다시 연결") in the banner. **Coming back to the MyStock window and clicking it (giving it focus)** also reconnects automatically.
  Reconnecting makes this PC get a new token, so this time the other device is cut off.
- Saving the Toss Securities key in Settings (even unchanged) or deleting it also clears the disconnected state.

---

## 3. Dashboard

![Dashboard — summary cards and holdings weights](images/01-dashboard.png)

**Dashboard** ("대시보드") in the sidebar is the first screen you see when you open the app: a summary of **all brokerages and all accounts combined**.

> **On first run**: with no brokerage connected and no records, a **Getting started** guide ("MyStock 시작하기") appears instead of an empty dashboard. It points you to ① adding a brokerage API key in Settings,
> ② importing a CSV on the Holdings screen for brokerages without an API (Samsung, Mirae Asset, KB, etc.), and ③ (optional) connecting Google Sheets and your phone. It goes away when you press **Close the guide and show the dashboard** ("안내 닫고 대시보드 보기") or once a key or a record exists, and never comes back.
The shortcuts at the top of the screen (today's P&L, holdings weights, sector weights, dividends, price, currency effect, effective ETF weights, returns, net worth trend) jump straight down to the card you want.

- **Top cards** — every small % under an amount is **relative to the total purchase amount (the money invested in your current holdings)**.
  Cards that include dividends show their period in a badge to the right of the title: **Cumulative** ("누적", everything so far) or **year N** ("N년", that year only).
  - **Total purchase amount / total market value**: shown side by side in one card. Under the market value you see how many % it's up (or down) versus cost.
  - **Total P&L (excluding dividends)**: market value − purchase amount. The return is shown below.
  - **Today's P&L (vs. previous close)** ("오늘 손익 (전일 대비)"): for each stock, **(current price − previous close) × the quantity you hold now**, added up in KRW. The % below it is **relative to the previous day's market value** (this card alone uses a different base).
    - The previous close comes **only from values the brokerage provides**. For Toss Securities the app uses Toss's own "daily P&L" as is; for Korea Investment & Securities (domestic) it is calculated from the previous close in the holdings response.
    - Holdings with no previous close available — CSV-managed brokerages (Samsung, Mirae Asset, etc.), Korea Investment & Securities overseas, NH, Kiwoom, LS, DB and KB Securities — show "—" and are left out of the total.
      The card then shows **"일부 제외 — N종목은 전일 종가 없음"** (partly excluded — N stocks have no previous close), so the amount is the sum of the calculated stocks only, not of everything. If nothing can be calculated, "—" is shown instead of an amount.
    - Shares bought today are also counted from the previous close, not from your purchase price (for Toss, as Toss calculates it). Stocks sold completely today aren't included.
    - US-dollar stocks are converted at the current exchange rate — the part caused by the rate moving during the day isn't included. Prices are actual traded prices (not adjusted).
    - Before the market opens you may see the previous trading day's change. The **Today's P&L — by stock** ("오늘 손익 — 종목별") card right below lists the amount and % per stock (largest moves first; "전체 보기" (show all) when there are more than 10).
  - **Total P&L (including dividends)**: the value above plus the dividends your current holdings received **in that account**. Dividends from stocks you've sold completely aren't included.
    Below it you see the unrealized P&L and the cumulative dividends added to it (one line each), the return including dividends and the share of it that comes from dividends, and "based on accounts you hold now" ("지금 보유 중인 계좌 기준"; hover over ⓘ for an explanation).
  - **Dividends received this year (year N)** ("올해 받은 배당금"): the dividend total for the year selected in the **Monthly dividends** card below (this year by default). It includes every account and stocks you've sold completely; the period is shown in small text below ("Jan 1 – today"). If you pick a past year, the title becomes "Dividends received in year N". The "% of investment" below it is based on your **current** investment,
    so if you pick a past year it may differ from the return on what you actually had invested that year.
- **Holdings weights, all accounts**: a donut of the top holdings by market value and the rest ("Other"). Click the **number in the middle** of the donut (total market value) to open a breakdown by stock/account.
  The dividend weights donut and monthly dividend bars open details the same way when clicked.
![Dashboard — sector weights (including ETFs)](images/01-dashboard-c.png)

- **Sector weights**: a donut grouping your holdings by Toss Securities' sector classification (top level: semiconductors, automobiles, financials, etc.) (Toss API key required).
  - A stock that belongs to several sectors has its market value split evenly, and **preferred shares follow the sector of the common share**.
  - **ETFs are split into sectors too.**
    - **Domestic ETFs** (KIS API key required) are split by their constituent weights. For example, a KOSPI 200 ETF is split into some % semiconductors, some % financials, and so on.
      KIS only reports the top 30 constituents by weight, so the remaining weight is "Unclassified".
    - ETFs that can't be split by constituents (US ETFs, domestic ETFs holding US assets, etc.) go into **the sector Toss Securities assigned** (e.g. a semiconductor ETF → semiconductors).
    - ETFs not classified anywhere (US index and covered-call ETFs, etc.) and bond/cash weights form a gray **"Unclassified"** ("분류 안 됨") slice.
  - The classification tables are refreshed once a day. The first time you open it each day, stock sectors take tens of seconds and **ETF sector classification takes about 2 minutes**; once everything is in, the donut redraws on its own.

![Dashboard — dividend weights and monthly return charts](images/01-dashboard-b.png)

Scroll down for yearly **Monthly dividends**, **Dividend weights**, **Cumulative return (month-end, relative to investment)**, **Monthly total investment and total value (market value)**, and **Net worth trend** charts.
The investment in cumulative return and monthly investment is **each stock's average cost (purchase amount across all accounts ÷ quantity) × the quantity held that month** — if you hold the same stock in several accounts, the average cost combines all of them.
**Net worth trend** is scaled to the recorded range (lowest to highest), with amount ticks on the left — it doesn't start at 0, so read the ticks to judge the size.

- **Dollar asset P&L: price effect · currency effect** (collapsed card; expand to calculate): splits the won P&L of US stocks into **price effect** (current price − average cost, at today's exchange rate) and
  **currency effect** (dollar principal × (today's rate − purchase rate)). The purchase rate is calculated from the average rate of the month of each buy in your trade history, so stocks without a complete trade history are left out.
- **Effective holdings weights including ETFs** (KIS API key required, collapsed card): expands the domestic ETFs you hold into their constituents (top 30 by weight) and combines them with the same stocks you hold directly.
  For example, if you hold Samsung Electronics 5% directly and 7% through various ETFs, it shows you actually have 12%. US ETFs have no constituent data, so they're treated as a single stock.
- **Monthly return — compared with indices**: in the table under the "Cumulative return" card, see your holdings' return each month side by side with the **KOSPI and KOSDAQ** returns (Toss API key required).
  Your holdings' return is an approximation that excludes new money invested that month. The Toss API doesn't provide US indices, so only domestic indices are compared.

- Dollar dividends are converted to won at **the average exchange rate of the month** they were received (when you have a [Korea Eximbank exchange rate API key](#korea-eximbank-exchange-rate-api-key) — otherwise today's rate).
- This screen doesn't refresh automatically while it's open. Click **Refresh** ("새로고침") at the top right. If you go to another menu and come back after more than 30 seconds,
  the content you see stays while new data is fetched in the background ([Screens stay as you left them when you switch menus](#screens-stay-as-you-left-them-when-you-switch-menus)).

---

## 4. Holdings

![Holdings — brokerage/account picker, summary cards, holdings table](images/02-holdings.png)

In **Holdings** ("보유 종목") in the sidebar, pick one brokerage and account to see that account's holdings in detail.

1. Choose a **brokerage**, then an **account**. Choosing **All accounts** ("전체 계좌") at the bottom of the account list combines all of that brokerage's accounts and adds an "Account" column to the table.
2. Top cards: cash balance, total purchase amount/total market value, **total P&L (excluding/including dividends)**, return. If you hold dollar assets, these are split into won, dollars and the combined (converted) total.
   - KIS, NH, Kiwoom, LS and DB Securities show **Korean and US stocks** together (US stocks in dollars, including the dollar cash balance). Overseas markets other than the US aren't supported.
   - **NH paper-trading accounts** also appear in the account list as "(Paper trading)". Choosing one shows a notice that these are virtual assets, and they appear only on this screen and in trade history —
     they aren't included in **All accounts** (renamed "All accounts (excluding paper trading)"), the dashboard, returns by stock, dividends, realized gain totals or the net worth record.
3. Columns of the holdings table

   | Column | Meaning |
   |---|---|
   | Stock | Stock code (click for the stock link) with the market in small text beside it, and the full stock name in small text below |
   | Quantity ("수량") | Number of shares held |
   | Average price / current price | Current price under the average purchase price — in the stock's currency (won or USD) |
   | Purchase amount / market value / unrealized P&L (return below) | Values reported by the brokerage |
   | **P&L including dividends** | Unrealized P&L + dividends received **from this stock in this account** (the dividend part in small text below). Dividends from the same stock in other accounts aren't mixed in. |
   | Weight | Share of market value within this account (or all accounts) |

   - Click a column header (stock, purchase amount, market value, unrealized P&L, P&L including dividends, and account when viewing all accounts) to sort by it; click the small **return** under "Unrealized P&L" to sort by the percentage.
     The default is **largest market value first**. Dollar stocks are converted to won so they compare with the rest, and dollar stocks with no available exchange rate go last. Your chosen sort stays when you change brokerage or account.

- API-linked accounts (Toss, KIS, NH, Kiwoom, LS and DB Securities) **refresh automatically every minute**; to update right away, click **Refresh** (once every 10 seconds).
- If only the US stock balance fails to load, you see "Couldn't load the US balance, so US stocks were left out of this query" — the past records saved on this PC
  aren't deleted, so refresh again in a moment. In the meantime, the dashboard doesn't record that day's net worth.
  - The **Korean and US market status** (e.g. "Korea regular session · US day market", "Korea closed") is shown at the top of the screen. **When both markets are closed, automatic refresh pauses** (prices aren't moving). Manual refresh always works.
- The red badge next to a stock name is a **purchase caution**: liquidation trading, short-term overheating, investment warning, investment risk, VI triggered, stock warrants (Toss API key required). Hover over it to see the period.
- KB Securities API-linked accounts are updated in the background when you open the screen.
![Holdings — deposit-based invested principal and return (Toss Securities)](images/02-holdings-b.png)

- **Deposit-based invested principal and return (Toss Securities, NH, Kiwoom Securities)**: in the card above the table, compare the money you moved in from and out to your bank (net deposits) with your current account assets (market value + cash)
  to see your **actual return and return rate**. Unlike P&L based on purchase amount, this includes gains locked in by selling, dividends and interest, and taxes and fees.
  Expand it to see deposits and withdrawals by year.
  - **Annualized return (XIRR)**: an annual return that also accounts for **when** you put money in and took it out. The return above ignores timing, so it looks low if you recently added a lot; this one doesn't.
  - Currency exchange only changes the currency inside the account, so it isn't counted as principal; deposits tied to a stock, such as ETF distributions and foreign tax refunds, aren't counted either.
  - **Shares transferred in from another brokerage have no amount, so they aren't counted as principal** — if there are transfers in, the card tells you how many, and your return may look larger by that much.
  - For NH, deposits and withdrawals in the deposit/withdrawal history count as principal (excluding dividend, interest and tax movements; won only). Paper-trading accounts don't have this card.
  - KIS has no deposit/withdrawal history API, so it doesn't have this card. Accounts at LS Securities, DB Securities and the CSV-managed brokerages (KB, Samsung, Mirae Asset) don't have this card either.
- Clicking a stock name opens the web page set in [Stock Links](#13-stock-links) (default: the Toss Securities stock page) in your browser.

### Managing holdings with CSV (Samsung, Mirae Asset, KB, etc.)
The CSV and Google Sheets buttons are in the **Import/Export ▾** ("가져오기·내보내기 ▾") menu at the top right of the screen (the same on the Trade History and Dividends screens).
- **Export CSV (all)** ("CSV 내보내기 (전체)"): downloads the holdings of every saved brokerage and account in one file. You can edit this file and import it again as is.
- **Import CSV** ("CSV 가져오기"): for each account in the file, **deletes the existing holdings and replaces them with the file's contents** (overwrite). Importing the same file several times doesn't pile up duplicates.
- Main columns: `broker, accountId, symbol, quantity, averagePurchasePrice, lastPrice, purchaseAmount, marketValue, profitLossAmount, profitLossRate, commission, tax, currency, market` (+ optional `memo`)
  - Use `memo` when you split the same stock into "personal contributions/company contributions", as in an IRP.
  - You don't need to fill in stock names; they're looked up automatically from the stock code.
- Rows for accounts linked live through an API are skipped on import.
- In an exported CSV, **text** cells (memo, etc.) that start with `=`, `+`, `-` or `@` get a `'` in front. This keeps Excel and Google Sheets from
  running those cells as formulas (numbers such as negative values stay as they are). When you import it back into MyStock, the `'` is removed automatically.
  CSV exports of trade history and dividends work the same way.

---

## 5. Returns by Stock

![Returns by stock — investment, market value and dividends combined per stock](images/03-stock-returns.png)

In **Returns by Stock** ("종목별 수익") in the sidebar, **combining all brokerages and accounts per stock**, see on one line for each stock "how much I put in, what it's worth now, and how much in dividends I've received".

- Columns: quantity, purchase amount (investment), market value, unrealized P&L (return below), cumulative dividends (dividend yield below), **total return (unrealized P&L + dividends, total return rate below)** — the same column names as on the Holdings screen.
- Click a column header (stock, purchase amount, market value, unrealized P&L, cumulative dividends, total return) to sort by it; click the small **return, dividend yield or total return rate** under a header to sort by the percentage.
  Stocks with no available exchange rate ("Exchange rate not applied", "환율 미적용") and stocks with no investment (so no percentage) always go last, whichever direction you sort.
- **Include stocks I no longer hold but that have dividend records**: choose whether to include stocks you've sold completely but received dividends from in the totals. Those stocks are collapsed under the table; click **Expand** ("펼치기") to see them.
- The difference: "P&L including dividends" on the Holdings screen is per account, while this screen is per **stock across everything**.
- So **Total cumulative dividends** and **Total return** at the top of this screen can be larger than "Total P&L (including dividends)" on the Dashboard. This screen adds a stock's dividends from any account (and, by default, from stocks you've sold completely),
  while the Dashboard adds only dividends from accounts that hold the stock now. Both cards carry a **Cumulative** badge and a scope line ("per stock · all accounts, incl. sold stocks", "different basis from the Dashboard ⓘ").
- If holdings for some brokerages or accounts fail to load, the whole screen doesn't turn into an error; it shows the rest with a notice at the top saying "Couldn't load …, so it was left out of the totals".

---

## 6. Dividends

![Dividends — yearly summary, monthly chart, totals by brokerage](images/04-dividends.png)

In **Dividends** ("배당금") in the sidebar, dividends are recorded as the **after-tax amount actually received**, with the withheld **tax** recorded separately (pre-tax = dividend + tax). Dividend totals on every screen are after tax.

On the **Monthly dividends** chart, upcoming dividends not yet paid (from "Upcoming dividends" ("다가오는 배당") below; KIS API key required) appear as **faded bars** in the same color, stacked on top of
the dividends received. To match the after-tax basis of received dividends, these are **estimates**: confirmed items have their tax subtracted, and expected/estimated items assume 15.4% Korean and 15% US withholding
(domestic dividends in accounts set to **ISA, pension savings or IRP** in Settings have no withholding, so they stay pre-tax). Months with expected dividends show two numbers — **the one right above the dark bar is dividends received**, and **the one at the very top (faded text) is the total including expected**.
Hover over a bar to see received, expected, and the total including expected separately.

- **Toss Securities, KIS, NH, Kiwoom, LS and DB Securities (automatic API sync)**: once you register an API key, each time you open this screen that account's dividend records are
  **matched to what the API reports.** You can also re-sync right away with the **Sync dividends** ("배당 동기화") button above the list.
  - Since the brokerage API is the source, dividends from these brokerages **can't be added, edited or deleted by hand** (they're marked "API-linked" ("API 연동") in the list),
    and they're skipped by CSV and Google Sheets imports ([CSV import rules below](#adding-a-dividend-record)). Memos you add yourself disappear on sync.
    The exception is **dollar dividends (US stocks) at KIS and LS Securities**: the API doesn't provide them, so you record and edit them yourself (see below).
  - **Toss Securities**: regular dividends, **domestic ETF distributions**, and **foreign tax refunds** (tax withheld from US ETF dividends refunded the following year; memo "외화세금환급", foreign tax refund).
    The date is the deposit date shown in the Toss Securities app. US dividends are already net of local tax, so the tax column is 0.
  - **KIS**: domestic dividends and ETF distributions. The date is the cash payment date, and **scheduled dividends appear only after the payment date has passed.**
    There's no API to look up overseas (US stock) dividends by account, so they aren't imported — **record dollar dividends yourself** (in Add dividend record, choose
    the brokerage "한국투자증권 (달러 배당만)" (KIS, dollar dividends only) and the currency is fixed to dollars). Sync doesn't delete dollar dividends you entered yourself.
  - **NH**: imports both domestic dividends and ETF distributions (deposits in the consolidated transaction history) and **US stock dividends (dollars, deposits in the overseas transaction history)**.
    Only real accounts are synced; paper-trading accounts aren't included. ⚠ Not yet verified with real dividend data, so if amounts differ from the brokerage app, please let us know.
  - **Kiwoom Securities**: imports dividends and distributions (won) and US stock dividends (dollars) from the deposits in the transaction history. ⚠ Not yet confirmed with real Kiwoom data.
  - **LS Securities**: imports only dividends and distributions (won) from the deposits in the account transaction history. Record US stock dividends yourself (in Add dividend record, choosing
    "LS증권 (달러 배당만)" (LS Securities, dollar dividends only) fixes the currency to dollars, and sync doesn't delete dollar dividends you entered yourself). ⚠ Not yet confirmed with real data.
  - **DB Securities**: imports domestic dividends and distributions (won), and US stock dividends (dollars) taken from the dividend deposits in the overseas transaction history net of withholding tax. ⚠ Not yet confirmed with real data.
  - Brokerages report preferred-share dividends under the common share's code, but if you have buy/sell records for the preferred share, it's saved under the preferred share's code.
- **KB, Samsung, Mirae Asset**: there's no API for looking up dividends paid in, so you **record the dividends you received yourself** (tax is optional).

![Dividends — upcoming dividends](images/04-dividends-c.png)

- **Upcoming dividends** (KIS API key required): shows Korean and US dividends. Confirmed dividends are shown for the next 120 days; expected and estimated ones only **if they will be paid this month**.
  They **stay in the list through the payment date** (on that day, **Paid today** ("오늘 지급") appears next to the date) and **drop off the next day** (some days the deposit comes in late afternoon). Even before then, **if a dividend for the same stock arrives in the same account**
  (it's recorded in the received list, within 3 days either side of the payment date), it drops off the upcoming list and the chart's expected bar right away.
  Even if you split the same stock in one account by memo (personal/company contributions, etc.), as in an IRP, **dividends on the same day are combined into one line** with the quantities added. Dividends with different payment dates (weekly-distribution ETFs, etc.) are listed separately by date.
  The list is **ordered by payment date**, with same-day payments grouped by account (brokerage → account). A **bold blue line** is drawn above the row where the payment date changes, separating the date groups.
  Without a KIS key, you see "Register a KIS key in Settings → Register API key" instead of the table — even if you don't have a KIS account,
  the key alone shows holdings from other brokerages too.
  - **Confirmed** ("확정"): scheduled dividends allocated to your KIS account (tax included exactly). "Quantity × per share" is the per-share dividend derived from the quantity held on the record date and the allocated amount.
  - **Expected** ("예상"): the per-share dividend from the Korea Securities Depository (KSD) dividend schedule × the quantity you hold now — this **also includes domestic holdings at other brokerages** such as Toss and KB.
    Old holdings records of an API brokerage whose key you deleted (Toss, NH, etc.) are not counted. After you change a key to another account, the previous account's records aren't counted either
    (except for Korea Investment & Securities, once the account list has been fetched with the new key).
    You must hold the stock through the record date to receive it; if the payment date isn't set yet, it shows "TBD" ("미정").
  - **Estimated** ("추정"): for stocks that pay regularly (weekly, monthly, quarterly), the next dividend is estimated from the past year's schedule even before KSD posts the next one (monthly-distribution ETFs are posted only a few days before the record date).
    The per-share amount is the **median** of the last 3 payments (a one-off spike is filtered out, and if the distribution goes up or down, it follows the new amount from the second payment after the change).
    If the record date falls on a weekend or holiday, it moves to the previous business day; the payment date is calculated as some business days after the record date, as in past schedules (may differ from the actual announcement). Holidays up to several months ahead include Lunar New Year, Chuseok, substitute holidays, Workers' Day and the year-end market closure (based on government-announced holidays — election days and temporary holidays are reflected only once they're set). When KSD posts the schedule, it switches to that value (expected).
  - **US stocks**: **US holdings at every brokerage**, such as Toss and Kiwoom, are included. The announced dividend schedule (record date, payment date) is multiplied by the per-share dividend (in dollars) registered with KIS
    and shown as **expected**; dividends announced but whose amount isn't registered yet (usually until a few days before the record date) are **estimated** from the median per-share amount of the last 3 payments. Weekly-distribution ETFs are also estimated continuing at 7-day intervals.
    They're shown in dollars in a separate **Overseas (US)** ("해외 (미국)") table, with a separate total. Estimated dates account for regular US market holidays (Thanksgiving, Christmas, etc.), but not unscheduled closures such as national days of mourning, so they may be off by a day.
  - Amounts are pre-tax (US dividends are before the 15% local withholding).
  - **Updated once a day**: the dividend schedule is fetched and saved once a day, and when you open the screen, the saved schedule is multiplied by **the quantity you hold now** and shown right away
    (quantities bought or sold that day are reflected immediately). The first time you open it after the date changes, it shows yesterday's schedule first and replaces it with new data fetched in the background — meanwhile the card header
    shows when the data was fetched, such as "As of 11-16 09:12 · updating…" ("기준 11-16 09:12 · 갱신 중…"). Newly bought stocks are fetched and added on the spot. To fetch again now, click **Refresh**.
    Only the very first time (when no schedule is saved yet) does it take tens of seconds, depending on how many stocks you hold.
- **Expected dividends for the next 12 months** (KIS API key required): switch with the **Received / Next 12 months expected** ("받은 배당 / 앞으로 12개월 예상") buttons at the top of the **Monthly dividends** card. This extends upcoming dividends out to a year and shows monthly **after-tax estimates** as bars. For the current month, the remaining expected amount (faded bar)
  is stacked on top of the dividends received (dark bar). The 12-month total and monthly average are shown, and if you set a **monthly dividend goal** (after tax), it tells you what % of the goal the monthly average is and how much you're short.
  These are estimates from past schedules, so they change if dividend policies change, and they're based on the quantity you hold now. Domestic dividends in ISA and pension accounts stay pre-tax; others have 15.4% (Korea) or 15% (US) subtracted.
- **Dividend calendar**: draws a month as a calendar, showing on each date the dividends received (dark dots) and upcoming dividends (faded dots, for the next 12 months — dates several months out are estimates and may be off by a day or two because of holidays, etc.), with their count and amount. Click a date to see that day's details below.
- **Dividend yield by stock** (collapsed card): for each stock, the dividends received (pre-tax) in the last 12 months divided by the **purchase amount** — **YOC** (yield on your own cost) — and divided by **market value** — yield at market price —
  plus the **growth rate** compared with the 12 months before. Only stocks you currently hold, across all accounts, are listed; if you increased your quantity, the growth rate goes up with it.
- Choose a **year** to see that year's total dividends, total investment, dividend yield, monthly chart and totals by brokerage.
- Dollar dividends are converted to won at **the average exchange rate of the month they were received** (requires a [Korea Eximbank exchange rate API key](#korea-eximbank-exchange-rate-api-key); without one, today's rate is used and a notice appears at the top of the screen).

![Dividends — adding a dividend record and the list](images/04-dividends-b.png)

### Adding a dividend record
Click **+ Add dividend record manually** ("+ 배당 기록 직접 추가") above the list to open the form (collapsed normally; **Close** ("닫기") collapses it again).

1. Choose a brokerage and enter the **account (optional)**. You need to enter the account for the dividend to count toward that account's "P&L including dividends" on the Holdings screen.
   - If you leave the account empty, it's counted toward an account only when that brokerage has just one account.
2. Enter the **stock code** and the stock name fills in automatically (if it isn't found, type it yourself).
3. Enter the currency (KRW/USD), dividend amount, payment date and memo, then add it.

- List columns: payment date, account (brokerage in small text below), stock, **dividend (after tax, with the withheld tax in small text below)**, memo. Click the payment date, stock or dividend header to sort (default is most recent payment date first; dollar dividends are converted at the payment month's rate for comparison).
- Records you entered yourself can be edited in place with **Edit** ("수정") at the end of the row (records synced via API are marked "API-linked" and can't be edited).
- **Refresh all stock names** ("종목명 일괄 갱신"): refills the stock names of saved records with their latest names.
- **CSV export/import**: columns `broker, accountId, symbol, currency, amount, paidDate, memo` (+ optional `tax`). `amount` is after tax.
  Import skips the rows that sync fills in, **for brokerages whose API key you've registered** — Toss Securities, NH, Kiwoom and DB Securities: both won and dollar rows;
  KIS and LS Securities: only won rows, while dollar rows are imported (you record those two brokerages' dollar dividends yourself). Rows for brokerages without a registered key are all imported.

---

## 7. Trade History

![Trade history — summary cards and monthly buy/sell chart](images/05-trades.png)

See your buys and sells in **Trade History** ("매매내역") in the sidebar.

- At the top, choose a **brokerage** (or **All** ("전체")), account, view (yearly/monthly) and year.
- KIS imports domestic executions together with **US stock executions (in dollars, by local order date)**.
- NH also imports domestic (trades in the consolidated transaction history) and US stock (buys and sells in the overseas transaction history) together. If you choose a paper-trading account, its executions are shown,
  but they aren't included in the "All" view or in realized gains.
- Top cards: total buy amount, total sell amount, number of buys, number of sells
- The **Monthly buys/sells** chart doesn't mix won and dollars; it draws them separately, one above the other. When bars are thin, as in the monthly view (one bar per day), the amounts above the bars are omitted — hover over a bar to see the amount.

![Trade history — add trade form and trade list](images/05-trades-b.png)

- List columns: date, account (in the All view; brokerage in small text below), stock, type, **quantity × price** (price in small text below), **executed amount**.
  The executed amount is quantity × price **plus fees and taxes**, with the included fees and taxes in small text below. Click the date, stock or executed amount header to sort (default is most recent first).
- **Add trade** (CSV-only brokerages only): click **+ Add trade manually** ("+ 매매내역 직접 추가") to open the form. Enter the quantity and price and the executed amount is calculated automatically.
  The account field offers the accounts you already use at that brokerage, including ones that appear only in holdings, dividend records or account aliases. If you type a number without hyphens and exactly one existing account has the same digits, the trade goes into that account (different digits make a new account, and the message says it was saved as a new account).
  After adding, if you're viewing that brokerage, the list switches to the account you added to. A message below the form says where the trade went, and if the list doesn't show it because you're viewing another brokerage, year or month, it says what to choose.
  If two trades were executed on the same day with the same quantity and price, add it twice — they're saved as two trades.
- Rows of CSV-only brokerages can be **edited/deleted** (deleting asks once more in a confirmation dialog, and if it fails, the reason appears above the table — the same goes for dividend records); rows from API-linked brokerages (Toss, KIS, NH, Kiwoom, LS and DB Securities) and from **KB Securities API-linked accounts** are linked live (synced) and can't be edited (those rows have no edit/delete buttons).
- **Import CSV**: columns `broker, accountId, symbol, name, side, quantity, price, amount, currency, executedAt, commission, tax` (+ optional `id` — prevents duplicates when you import the same trades again)
- The "All" view is based on the trade history saved on this computer, so for API-linked brokerages (Toss, KIS, NH, Kiwoom, LS and DB Securities), only years you've looked up at least once appear.
- **If KIS domestic trades look like they're missing**, choose that brokerage and year once more. Up to v1.6.0, trades executed on different days under the same order number could overwrite each other
  (order numbers restart every day); from v1.6.1 they're also keyed by order date — looking them up again fills in the missing executions.

### Regular investment plans

In the **Regular investment plan** ("적립식 계획") card at the top of the Trade History screen, write down "buy this stock for this much every month" (stock code, monthly amount, start month), and it matches your actual buys across all accounts month by month and shows
**Met** ("달성") (95% or more of the plan), **Short** ("부족"), **Missed** ("누락") and **In progress** ("진행 중") (this month). It also shows the total and achievement rate through last month, the number of consecutive months met, and the amount left this month.
It's accurate only when your trade history is collected in the app (for brokerage API accounts, it builds up once you've looked up that period on the Trade History screen). Dollar buys are converted at that month's average exchange rate.

---

## 8. Realized Gains

![Realized gains — realized gains on overseas/domestic listed stocks and estimated tax](images/06-realized-gains.png)

In **Realized Gains** ("실현손익") in the sidebar, realized gains on sales are calculated using the **moving average method**. They are **estimates for reference only**; for actual tax filing, check the official documents issued by your brokerage.
At the top of the screen is the **Year-end tax helper** ("연말 절세 도우미"), and the shortcuts above it (year-end tax, overseas capital gains, domestic sales, dividend income, ISA, pension limits) jump straight down to the card you want.

- Shows **realized gains on overseas-listed stocks (regular accounts)** and **estimated tax** (22% after the ₩2.5 million basic deduction).
- The exchange rate used is **that month's average rate**, not the rate on the trade date (when you have a Korea Eximbank exchange rate API key).
- Sales of domestically listed stocks and sales in ISA, pension savings and IRP accounts are excluded from the 22% calculation and shown separately. An account's tax type is set in [Settings](#2-connecting-your-brokerages-settings).
- Dividend income is shown separately from capital gains, along with its ratio to the comprehensive financial income taxation threshold (₩20 million a year).
- Sales with no buy record have unknown cost, so they're left out of the calculation.
- Sales table: the small text under the sale amount is the acquisition cost, and under P&L is the return. Sort by date, stock, sale amount, P&L or return; there's a total row at the bottom.
- **Year-end tax helper** (for this year): shows this year's realized gains and estimated tax on overseas-listed stocks, **the gain you can still realize tax-free** (what's left of the ₩2.5 million deduction),
  **how much tax you'd save by selling all** stocks with unrealized losses, candidate stocks with losses and gains, and financial income (dividends) relative to ₩20 million. Only overseas-listed holdings in regular accounts are included, and
  unrealized P&L is an approximation converted at today's exchange rate. Tax is **based on the settlement date**, so you need to sell a few days before the last trading day of the year for it to count in that year — check your brokerage's notices.
- **ISA and pension limits**: accounts whose tax type is set to ISA, pension savings or IRP in Settings appear here.
  - **ISA**: shows how much of the **tax-free limit** (₩2 million for the general type, ₩4 million for the low-income type) is used by the net gain — trading P&L plus dividends (pre-tax) since the opening date — and, if it's exceeded, the estimated tax on the excess × 9.9%.
    "If you closed it now" also adds unrealized P&L you haven't sold yet. Choose the type (general/low-income) and **opening date** in the table, and if you enter this year's **contributions**, you also see them against the annual contribution limit.
  - **Pension savings and IRP**: enter this year's **contributions** for each account to see the amount eligible for the tax credit (up to ₩6 million for pension savings, ₩9 million combined with IRP), how much more you can contribute, and the expected tax credit
    (16.5% if total salary is ₩55 million or less, 13.2% above that). Contributions can't be known through brokerage APIs, so you enter them yourself.
  - **Changing the limits**: if the tax law changes, edit them yourself. The reform raising ISA limits (₩5 million/₩10 million tax-free, ₩40 million contributions) isn't used as the default because the app can't know whether it has taken effect.
![Realized gains — comparison with KIS's official realized gains](images/06-realized-gains-b.png)

- **Compare with KIS official realized gains** (KIS API key required): for that year's sales in your KIS accounts, shows the realized gains calculated by the brokerage
  (net of fees and taxes) side by side with the app's estimate, per stock. If the difference is large, your trade history is incomplete or
  the cost basis differs, so go by the brokerage's numbers.
  - The domestic sales card is always shown; the **overseas (US) sales card** appears when you have KIS dollar sales that year (the brokerage's figures are also converted to won).
- **Compare with NH official realized gains** (NH API key required): the same card compares domestic sales in your real NH accounts and, if you have NH dollar sales that year,
  **US sales (converted to won)** too. NH reports totals per stock over the period, calculated from assumed fee rates, so they can differ slightly from the actual figures.
- **Compare with Kiwoom official realized gains** (Kiwoom API key required): compares domestic sales (per sale) and, if you have Kiwoom dollar sales that year, US sales too (converted to won).

---

## 9. Analysis

![Analysis — performance against benchmarks and risk metrics](images/12-analysis.png)

Check your portfolio by the numbers in **Analysis** ("분석") in the sidebar. It uses the same data as the dashboard (all brokerages and accounts).
The shortcuts at the top of the screen (performance vs. benchmarks, risk metrics, diversification, cost analysis, retirement/goal simulation) jump straight down to the card you want.

- **Performance vs. benchmarks**: see your 1-, 3- and 6-month and year-to-date returns side by side with **KOSPI, KOSDAQ, S&P 500 (SPY) and Nasdaq-100 (QQQ)**.
  Your return is the same monthly approximation as the dashboard's "Monthly return — compared with indices" (new money excluded), recalculated for the last 12 months from the trade history of your current holdings, so stocks you've sold completely are left out.
  S&P 500 and Nasdaq-100 are dollar-based ETF returns (exchange rate not reflected).
- **Risk metrics**: annualized **volatility**, **maximum drawdown (MDD)**, **beta and correlation** against KOSPI, and the best/worst months. With only 12 months of monthly data, these are for reference.
  - **Volatility by stock**: compares your top 6 holdings by value over the same period (month-end closing prices for the last 12 months).
  - **Correlation between stocks**: the cell where a row stock and a column stock meet shows how much the two moved up and down together each month (−1 to 1). 1 means identically (the diagonal is each stock with itself),
    near 0 means unrelated, and negative means opposite. **0.7 or higher is bold "High"** ("높음") — they move almost together, so holding both doesn't spread your risk much.
    Hover over a truncated stock name to see its full name and code right away.
- **Diversification**: weights by currency (won/dollar), **asset class** (stocks, bonds, REITs, infrastructure, covered call, cash-like, commodities — guessed from the stock name), brokerage and account type (regular, ISA, pension),
  the weight of the largest holding and the top 5, and the **effective number of stocks** (how many stocks your money is spread across, as if the weights were equal).
- **Cost analysis**: trade amounts, **fees**, trading taxes, **dividend withholding** and cost ratio by year. Trades for which the brokerage doesn't report fees or taxes are counted as 0, and their number is shown separately.
- **Retirement/goal asset simulation**: enter starting assets (leave empty for your current market value), monthly contribution, annual total return, dividend yield, contribution growth rate, inflation and period, and it calculates your assets and monthly dividends (after tax)
  year by year. It shows **pessimistic, base and optimistic** cases (return ±2 percentage points), and if you enter a **target asset amount and target monthly dividend** (in today's money), it tells you how many years until you reach them. Click **Save inputs** ("입력 저장") to keep them for next time.
  It's a simple calculation that ignores trading taxes and fees, and it doesn't guarantee future returns.

---

## 10. Rebalancing

![Rebalancing — targets filled with current weights and the buys/sells needed to match them](images/13-rebalance.png)

In **Rebalancing** ("리밸런싱") in the sidebar, set a **target weight** for each stock and see, compared with your current holdings, how much to buy or sell to match it.
It's based on the market value of the same stock combined across all brokerages and accounts (dollar stocks converted to won).

- The first time, it's easiest to fill every stock's target with its current weight using **Fill with current weights** ("현재 비중으로 채우기") and then change only the stocks you want. **Clear targets** ("목표 지우기") empties all targets you've entered (takes effect when saved).
- Stocks with no target and a weight under 1% are collapsed under the table (**Expand**).
- Type a number in the table's **Target weight (%)** column and it recalculates immediately; click **Save targets** ("목표 저장") to keep them for next time. Add stocks you don't hold with **Add stock code** ("종목코드 추가").
- **Only stocks with targets are balanced against each other.** Stocks without a target are left as "Hold" ("유지") and untouched. If the targets don't add up to 100%, they're scaled proportionally to 100% for the calculation.
- **To match**: the difference from the target amount (buy or sell amount), with the approximate quantity at the current price in small text below. The total row at the bottom adds up the amount to buy and the amount to sell separately.
- If you enter **additional investment**, that money is added to the base amount, and it shows how much to put into each stock to match **by only buying the underweight stocks, without selling**.
- This is a calculation for reference. Fees, taxes and tick sizes aren't reflected, and the app doesn't place orders.

---

## 11. Reports

![Report — monthly report summary and dividends](images/14-report.png)

In **Reports** ("보고서") in the sidebar, view a **monthly** or **yearly** report and **save it as PDF**.

- What's included: dividends received in the period (after tax, monthly and top 10 by stock — the yearly report also has a monthly bar chart), buy and sell amounts, realized gains (regular accounts, overseas- and domestic-listed separately — the yearly report includes estimated capital gains tax on foreign stocks),
  change in net worth (based on the net worth the app records once a day), and the top 10 holdings at the time the report is made.
- Clicking **Save as PDF** ("PDF로 저장") asks where to save it. Only the report part is saved, without the sidebar or buttons, and in light colors even if the screen is in dark mode.
- Holdings are the values **at the time the report is made** (holdings at the end of last month aren't recalculated). Dollars are converted at that month's average exchange rate (or the rate on the report date if not available).
- The PDF contains your account amounts and stocks as they are. Be careful when sending it to others.

---

## 12. Watchlist

![Watchlist — list and stock detail summary](images/07-watchlist.png)

In **Watchlist** ("관심종목") in the sidebar, keep an eye on the current price of stocks you don't hold.

1. Enter a **stock code** and click **Add** ("추가") (the stock name fills in automatically).
2. The **change** column in the list is relative to the previous trading day's close (only with a Toss Securities key; otherwise "-"). For domestic stocks, with a KIS key it's calculated against the exchange's base price, matching the brokerage app; without one it's against the previous day's last price including after-hours trading (NXT), so it may differ slightly. For US stocks, even during day trading and pre-market hours the current price is compared with the last regular-session close.
3. Click a stock's row in the list to open its **detail** below (see "Stock detail" below).
4. Set a target price in the detail and it shows in the list's **Target price** column: if the current price has reached the target, it shows bold "Reached" ("도달"); otherwise the % left to the nearest target appears in small text below.
   Click the stock, change or target price header to sort (target price sorts from the closest; the default is the order you added them). The market is shown in small text under the current price. You can also move between rows with Tab and open one with Enter.
5. If you write a memo in the detail, its first line appears under the stock name in the list.
6. Remove a stock from the list with **Delete** ("삭제") on the right.

> The stock detail screenshots below were taken with **sample data** — the buy/sell markers (▲▼), your average buy price, your trade records, target prices and memos on screen
> are values from fake trades and accounts added for illustration, not real trades (only public information such as prices and dividends is real).

![Watchlist detail — candlestick chart (moving averages, Bollinger Bands, my average buy price, target price, my trades, volume) and indicators (drawdown from peak)](images/07-watchlist-c.png)

**Stock detail** — shown in this order from the top. Prices, charts and comparisons need a Toss Securities key; dividends and US stock info need a KIS key. Without them, a notice appears in that spot.
- **Summary**: current price (change from the previous day), **52-week range** (where the current price sits between the low and high), **return since added** (vs. the price when you added it to the watchlist — for stocks added before this feature,
  vs. the close on the day it was added), **dividend yield** (dividends per share in the last 12 months ÷ current price, pre-tax) and dividend frequency.
- **Period returns**: 1 week, 1 month, 3 months, 6 months, year to date, 1 year (excluding dividends).
- **Price chart**: **daily** prices (one point per trading day), drawn as a **line** by default. Choose the period (1, 3, 6 months, 1 year) and turn the **20-, 60- and 120-day moving averages** (average of closing prices over the last 20/60/120 trading days — lines that show the trend; hover over the name for an explanation) on or off. Target prices appear as dashed lines,
  days you bought or sold this stock are marked ▲ (buy) and ▼ (sell), and the bars below are volume. Hover to see that day's open, high, low, close and volume.
  If there is no daily data in the chosen period (trading halt, etc.), "No data in period" ("기간 내 데이터 없음") appears where the chart would be.
  - **Line / candles** ("선 / 봉"): switching to candles draws each day's open, high, low and close as a bar (green = closed above the open, red = closed below; the thin line is the high and low).
  - **Bollinger Bands**: draws a band above and below the 20-day average, 2 times the recent range of movement (standard deviation). Touching the edge of the band is seen as having risen or fallen more than usual.
  - **My average buy price**: if your trade history has buys of this stock, the average price is drawn as a pink horizontal line (a simple average that doesn't subtract sales).
  - **Indicators** (below the chart): **drawdown from peak** (how many % below the highest close so far, with the largest drawdown in the period), **RSI** (upward vs. downward strength over 14 days,
    on a 0–100 scale — above 70 overheated, below 30 oversold), **volatility** (how jumpy daily moves have been over the last 20 days, as an annualized %). Hover over **What's this?** ("이게 뭔가요?") next to each indicator name for an explanation.
  - Hovering over the names of the moving averages, Bollinger Bands and my average buy price also shows explanations.

  Switch to **Monthly close** ("월별 종가") to see the full period since listing, as before, for the last 12 months, all, or by year.
  Both daily prices and monthly closes are **actual traded prices**, not prices adjusted for distributions, so you can compare them directly with your own buy prices (the dashboard's monthly market values use the same basis).
- **Return comparison**: overlay the return over the same period with a benchmark index — KOSPI 200 (KODEX 200) for domestic stocks, S&P 500 (SPY) for US stocks. You can pick up to two more
  watchlist stocks in the same currency. These are price returns without dividends, so stocks with large distributions look lower.
- **Return including dividends**: if you had bought one share on the first day of the comparison period, overlay the price-only return (dashed line) with the return including dividends received during that time as cash (solid line).
  For stocks with large distributions, it's often a gain once you include dividends even if the price alone shows a loss. Calculated from actual traded prices plus dividend records, instead of adjusted prices.
- **Monthly change**: a year × month table of each month's change (%). Up months are green, down months red, and the bigger the move, the darker the color. Use it to spot patterns such as being weak in certain months (about the last 2 years).
![Watchlist detail — return including dividends, monthly change table, dividend per share bars](images/07-watchlist-e.png)

- **Dividends**: see whether the dividend is growing or shrinking from the dividend-per-share bars (dark bars = past dividends, faded bars = next dividend), and see past dividends (record date, amount per share, payment date) and next dividends (announced ones and ones estimated from past schedules) in the table below.
- **My trade records**: this stock's buys and sells collected on the Trade History screen, and how many % it has risen (or fallen) since you last sold.
- **If I buy now**: enter an amount (won) and click **Calculate** ("계산") to see how many shares you can buy at the current price and what this stock's weight in your total market value would be after buying.
  US stocks are converted at today's exchange rate (fees and currency exchange costs excluded).
- **Stock info**: for domestic stocks, "Domestic stock info" below; for US stocks, KIS's PER, PBR, EPS, BPS, market cap and 52-week high/low (for ETFs, PER etc. show "-").
  The 52-week high/low for US stocks are KIS's values, so they may differ from the summary above (actual traded prices).
- **Memo**: note why you're interested, or the price and conditions you'd buy at (saved only on this PC, included in backups).

![Watchlist detail (US stock) — dividend history and next dividend, my trade records, if I buy now, stock info, memo](images/07-watchlist-d.png)

![Watchlist — stock info for a domestic ETF (NAV, constituents)](images/07-watchlist-b.png)

**Domestic stock info (KIS API key required)** — a **Stock info** ("종목 정보") section is added below the detail of domestic stocks.
- **Stocks**: **valuation metrics** at the current price (PER, PBR, EPS, BPS, market cap, 52-week high/low, foreign ownership limit usage), annual financial ratios (revenue, operating profit and net income growth, ROE,
  EPS, BPS, debt ratio) and **brokerage ratings and target prices** from the last 6 months. If KIS's financial API doesn't respond, financial ratios show "Couldn't load" ("불러오지 못했습니다")
  (this is the case as of November 2026 — valuation metrics still show).
  The most recent row may be a cumulative value before the fiscal year closes. Ratings are taken from brokerage reports and are not investment advice.
- **ETFs**: **NAV**, premium/discount, tracking error, net assets, underlying index, asset manager, distribution frequency and **constituents** (top 30 by weight — that's all KIS provides).
- Both show recent **news and disclosure headlines** (read the full text in your brokerage app). Overseas stocks aren't covered.

The red badge next to a stock name is the same **purchase caution** as on the Holdings screen.

**Target price alerts**: enter **at or above** ("이상") and **at or below** ("이하") prices at the top of the stock detail and save, and you get a computer notification when the current price reaches them ([Notifications](#notifications)). Each condition alerts once a day and is checked every 5 minutes.
Clear both and save to delete them.

---

## 13. Stock Links

![Stock links — external links per stock](images/08-stock-links.png)

In **Stock Links** ("종목 링크") in the sidebar, set the web page that opens when you click a stock name on other screens. Stocks that appear in holdings, dividends, trade history and the watchlist are collected automatically.

- Stocks with a link show the address as short text; click **Edit** ("수정") to open the input field.
- Leave the field empty to use the **automatic link** (the Toss Securities web stock page). Domestic stocks get one automatically; for US stocks, only some confirmed ones are automatic.
- Paste the address you want and save, and it opens that address.
- Saving an empty value means "No link" ("링크 없음"); the **Automatic** ("자동으로") button clears the input and goes back to the automatic link.

---

## 14. Data Backup, Restore, and Google Sheets

### Backing up and restoring data (bottom of the Settings screen)

This is the **Data Backup/Restore** card at the very bottom of the Settings screen.

MyStock's data is stored only on this computer. Make a backup before you change PCs or reinstall, or before you make
big changes to your data with CSV or Google Sheets.

![Settings screen — Data Backup/Restore card](images/11-backup.png)

#### What's included in a backup and what isn't

| Item | Without a backup password | With a backup password |
|---|---|---|
| Holdings, trade history, dividend records, account nicknames and tax types, watchlist, stock links, asset snapshots, settings (manual exchange rate, etc.), stock name cache | ✅ Included | ✅ Included |
| Brokerage API keys, Korea Eximbank exchange rate API key, Google OAuth client and account connection | ❌ Not included | ✅ Included, encrypted with that password |
| Brokerage access tokens (KIS, KB Securities, NH, Kiwoom Securities, LS Securities, DB Securities) | ❌ Never included | ❌ Never included |

- API keys are normally locked with this PC's OS keychain and can't be opened on another PC. If you set a backup password, the keys are
  re-encrypted with that password (scrypt + AES-256-GCM) and included, so **you can restore them on another PC too, as long as you know the password**.
- Access tokens expire within about a day and the app fetches new ones when needed, so they aren't included.

#### Making a backup

1. Open **Settings** and go to the **Data Backup/Restore** card at the bottom.
2. To bring your API keys along too, enter a **backup password** ("백업 비밀번호") (8 characters or more), then enter it once more in the **Confirm password** ("비밀번호 확인") field that appears.
   To back up only your data, leave it empty.
3. Click **Download backup** ("백업 다운로드") and a file named `mystock-backup-YYYY-MM-DD.zip` is downloaded.

> ⚠ The backup password isn't stored anywhere. **If you forget it, the API keys in that backup can't be restored.** Your data (holdings, etc.)
> also needs the password to be restored, so if you've forgotten it, make a new backup without a password.
> Don't send a password-protected backup file to anyone either. Holdings, trade history and account information are in it unencrypted.

#### Restoring

1. Click **Select backup file to restore** ("복원할 백업 파일 선택") and choose your `mystock-backup-….zip` file. Just choosing the file doesn't restore anything.
2. A confirmation box appears saying "All currently saved data will be completely replaced with the contents of this backup file".
   If you set a password when backing up, enter the **backup password**; otherwise leave it empty.
3. Click **Restore now** ("정말 복원하기"). To stop, click **Cancel** ("취소").
4. Check the completion message.
   - The installed app **restarts automatically after a moment**. If you're running from source, restart the app yourself.

Things to know when restoring:

- Your current data is **overwritten** with the data from when the backup was made. If you back up your current state before restoring, you can go back.
- **Restoring a password-protected backup** also replaces your API keys, Korea Eximbank exchange rate API key, and Google OAuth client and connection with the backup's contents. Keys for brokerages not in the backup are deleted,
  and access tokens obtained with the previous keys are deleted too, so new ones are fetched with the new keys.
- **Restoring a backup made without a password** replaces only the data; the API keys, exchange rate API key, and Google client and connection registered on this PC stay as they are.
  On a new PC, re-enter the keys in **Settings → Register API key** after restoring.
- If the password is wrong, "The backup password is incorrect." ("백업 비밀번호가 올바르지 않습니다.") appears and **nothing is changed.** If the backup was made with a password and you leave the field empty,
  you're asked to enter the password.
- On Linux without a keyring, keys can't be stored safely, so only the data is restored, not the API keys, exchange rate API key, or Google client and connection.

#### Automatic backups (undoing a bad import)

The app automatically keeps a copy of your data on this PC **once a day** and **right before a restore** (only the 7 most recent are kept).

- In the **Automatic backups** ("자동 백업") list under the **Settings → Data Backup/Restore** card, choose a point in time and click **Roll back to this point → Roll back now** ("이 시점으로 되돌리기 → 정말 되돌리기").
  Your current state right before the rollback is also kept as an automatic backup, so you can undo the rollback.
- Automatic backups **don't include API keys, the exchange rate API key, the Google connection or access tokens.** Rolling back leaves your currently registered keys as they are.
  They're meant for undoing mistakes on this PC, not for moving to another PC (to move, make a password backup as described below).
- The day's first automatic backup is made about a minute after you start the app. To make one right now, click **Make an automatic backup now** ("지금 자동 백업 남기기").
- **When a data file is corrupted** (e.g. power lost while writing): that screen shows "The data file ○○.json is corrupted and can't be read".
  The corrupted file isn't deleted; it's moved to `○○.json.corrupt-<timestamp>` in the data folder, and **that data isn't read or overwritten until you restore**
  (so the contents from before the corruption aren't lost by being overwritten with empty data). Roll back to a point before the corruption in the automatic backup list above. Meanwhile, the once-a-day automatic backup pauses, so
  backups from before the corruption aren't pushed out by the 7-backup limit. To start fresh without a backup, move that `.corrupt-` file somewhere else.
  Caches that can just be fetched again (holidays, exchange rates, sectors, etc.) and access tokens are fetched anew on their own if corrupted.
- Location: the `backups` folder next to the user data folder (readable only by your account).

#### Moving to another PC

1. On your old PC, make a backup **with a backup password**.
2. Install MyStock on the new PC and run it once (see [Allowing the OS warning on first launch](#allowing-the-os-warning-on-first-launch)).
3. Restore in **Settings → Data Backup/Restore** with the backup file and password. When the app restarts, your API keys and data are there as before.
4. On macOS, it may ask for keychain access after restarting. Click **Always Allow**.

### Google Sheets integration

> 🧪 **This is an experimental feature.** To use it, you need to **create an OAuth client in your own Google Cloud project** and
> enter its Client ID/Secret in Settings (free, once). The steps are in ["Setting up a Google API key (OAuth client)" in the appendix](#setting-up-a-google-api-key-oauth-client).
> Without a client, you can move the same data with **CSV export/import**.

1. Paste the **Client ID** and **Client Secret** into **Google Sheets integration** ("Google Sheets 연동") in Settings and click **Save client**.
   - After saving, the Client ID is shown and the Secret isn't shown again. The values are encrypted with this PC's OS keychain.
   - If you **Change** ("바꾸기") to a different client, the existing Google connection is disconnected (you need to connect again with the new client).
2. Click **Connect Google account** and a sign-in window opens in your browser. Because it's a client you created yourself, a "Google hasn't verified this app" screen
   may appear — click **Advanced → Go to (app name)** to continue.
3. On the first export, a "MyStock" spreadsheet is created in Google Drive (or the existing one is used), and an **Open MyStock spreadsheet** ("MyStock 스프레드시트 열기") link appears.
4. Use the **Export to Google Sheets / Import from Google Sheets** ("Google Sheets로 내보내기 / Google Sheets에서 가져오기") buttons on the Holdings, Trade History and Dividends screens.

**Automatic export (turn it on on the PC to view data on your phone)** — it is **off** by default. Check **Automatic export** ("자동 내보내기")
in the Google Sheets card in Settings: it exports once shortly after, and from then on about 30 seconds after your holdings, trades, dividends,
account nicknames or net worth history change, it **overwrites the whole phone spreadsheet with this PC's data** (skipped when the content is the same
as last time). The setting is per PC; turn it on only on the one PC that has all your data.

- Automatic export writes only to a separate spreadsheet called **"MyStock (휴대폰용)"** ("MyStock (for phone)", created on the first export). It never
  reads or overwrites the existing **"MyStock"** sheet that you edit by hand and import on each screen — for example, editing the rows of a brokerage
  without an API in the "MyStock" sheet and bringing them in with **Import from Google Sheets** keeps working with automatic export on. The imported
  data is a change to the app's data, so it reaches the phone sheet 30 seconds later.
- The PC keeps overwriting the phone sheet, so **don't edit it by hand.**
- Old holdings records of a brokerage with no API key on this PC (including one whose key you deleted; CSV-managed brokerages and KB Securities excepted) are not written to the phone sheet (so totals match the PC's screens). The "MyStock" sheet you edit by hand and CSV exports still contain them.

- On a new PC, before turning it on, first enter the keys of all your brokerages in **Settings → Register API key**, then fill in the data (**Import from Google Sheets** or restore a backup) — holdings of a brokerage without a key are left out of the phone sheet.
- The card shows the last automatic export time, or the error if it failed. A failed run is retried once after 5 minutes. Automatic export never opens a sign-in window, so if your sign-in
  has expired, click **Disconnect** ("연결 해제") and connect again. A run is skipped if the Toss Securities account list can't be fetched.

**Pasting the sheet ID into the phone app** — after the first automatic export, the same card shows the **phone sheet** ("휴대폰용 시트") ID with **Copy** ("복사")
and **Open** ("열기"). Click **Copy** and paste it into the phone app's **Settings → Google Sheets** (steps in ["Viewing your PC data on the phone"](#viewing-your-pc-data-on-the-phone) under Mobile app). The
**Spreadsheet ID** ("스프레드시트 ID") further up belongs to the "MyStock" sheet you edit by hand — don't put it into the phone app.

> ⚠ **Importing from Google Sheets is different from importing CSV.** It **completely replaces** the data of accounts you manage yourself (CSV-only)
> with the sheet's contents, and if even one row is invalid, the whole import is canceled.

### Phone file (send to your phone without Google)

A way to see this PC's data in the phone app without a Google account or an OAuth client. It exports **the same content** as the phone sheet (holdings with stock names, trades,
dividends, account nicknames, monthly net-worth records, exchange rates — without old holdings of brokerages that have no API key on this PC; CSV-managed brokerages and KB Securities are included) as **one passphrase-encrypted file**, and the phone app opens that file. No Google connection is needed.

1. On the **Phone file** ("휴대폰용 파일") card in Settings, enter a **file passphrase** ("파일 암호", 8 characters or more) and **confirm** it. A passphrase is required — there is no unencrypted export.
2. Click **Export phone file** ("휴대폰용 파일로 내보내기") and choose where to save. The file name carries the date, like `mystock-phone-20261224.mystock`.
3. Move the file to your phone (USB, a cloud drive, a messenger's "send to myself", etc.).
4. In the phone app, open **Settings → Import from file** ("파일에서 가져오기"), pick the file and enter the same passphrase (["Importing from a file without Google"](#importing-from-a-file-without-google) under Mobile app).

- ⚠ **The file contains your holdings, amounts and account numbers.** It is encrypted (AES-256-GCM, with the key derived from the passphrase by PBKDF2-SHA256, 600,000 iterations), but a short or
  obvious passphrase can be guessed — use a long one that others can't guess. **Don't keep the file and the passphrase in the same place (the same chat or email).** Delete the file when you're done.
- **The passphrase is not stored** — not on this PC, not in the file, not on the phone. If you forget it the file can't be opened; just export again.
- **API keys are not in the file.** To query live on the phone, enter keys in the phone's Settings separately.
- **It doesn't update by itself.** The file holds the values at export time. For newer values, export again and import again on the phone (for automatic updates use Google Sheets automatic export above).
- Toss Securities accounts are written with their display account numbers (same as the sheet). If you export while the Toss account list can't be fetched, accounts may show a sequence number instead — export again once queries work.

---

## 15. Convenience Features and Troubleshooting

### Using the screens
- The gray description on a card shows **only one line** at first. Click **More** ("자세히") on the right to expand it fully (PDF reports always print the full text).
- Screens with many cards (Dashboard, Dividends, Realized Gains, Analysis, Settings) have **shortcut** buttons at the top that jump down to that card.
- When a table is wider than the window, a **shadow** appears on the overflowing edge — scroll the table sideways to see the remaining columns. In narrow cells such as Upcoming dividends, long stock names are shortened; hover to see the full name.
- On the Holdings and Returns by Stock tables, **click a column header to sort** — sortable columns show ↕; amounts start largest first (▼), stocks and accounts start in alphabetical (Korean ga-na-da) order (▲), and clicking again reverses it.
  For columns with both an amount and a percentage, click the small text under the header (e.g. return) to sort by the percentage. Your chosen sort stays when you switch menus.
- The **Stock** column of tables shows the stock code in regular text and the full stock name in small text below it (long names wrap instead of being cut). The dashboard detail popups are the same.
- The **Account** column of tables shows the account number in regular text and the nickname in small text below it ("Brokerage · Account" columns and dashboard detail popups show the brokerage and nickname on the lower line). Account pickers still show "nickname · account number" on one line, as before.
- P&L cells show the amount on top and the percentage below (e.g. "P&L" on Holdings, and "Unrealized P&L, Cumulative dividends, Total return" on Returns by Stock).
- Stock names in tables are normally plain text and get an underline when you hover — click to open the stock link.

### Screens stay as you left them when you switch menus
- Once you've opened a screen, if you go to another menu and come back, **what you were viewing, the brokerage/account/year you chose and your scroll position are still there**, shown immediately.
  Only the first visit takes time to load.
- When you come back, if more than 30 seconds have passed since the last fetch, the content you see stays while **new data is fetched in the background** and only changed values are updated
  (the brokerage dividend sync on the Dividends screen runs at 10-minute intervals). If you changed data through Settings, CSV import and the like, it's fetched again regardless of time.
- Screens you can't see pause periodic queries such as the 1-minute auto-refresh. They also pause **when the app window is minimized or completely hidden by other windows**,
  and fetch once when visible again if 30 seconds have passed.

### Quick stock search (⌘K)

From any screen, press **⌘K** (**Ctrl+K** on Windows and Linux) or click **Stock search** ("종목 검색") at the top of the sidebar to open the search box. Type part of a stock code or name to see stocks that appear in
your holdings, watchlist, dividends and trades (↑↓ to move, Enter to select, Esc to close); pick one to immediately see that stock's **holdings and P&L by account, dividends in the last 12 months, and recent trades** (and the current price for watchlist stocks). The buttons below take you to the Holdings, Returns by Stock,
Dividends, Trade History and Watchlist screens. Values for brokerage API accounts are as of the last lookup.

### Hide amounts (⌘⇧H)

Use this in a café, while sharing your screen, or when you want to show someone only weights and returns. Click **Hide amounts** ("금액 가리기", the eye icon) near the top of the sidebar or press
**⌘⇧H** (**Ctrl+Shift+H** on Windows and Linux) to turn it on; do it again to turn it off. The setting is kept when you quit and reopen the app (it starts hidden next time).

- **Hidden**: market value, purchase amount, P&L amounts, dividend amounts, totals, cash and invested principal, the amount axes and tooltips of charts, and **quantities held** — all shown as `•••••`.
  Quantities are hidden too because quantity × price gives the amount away. Your average purchase price and your trade prices in the watchlist detail are hidden as well, and the **My average buy price** line isn't drawn on the daily chart (the axis would give the price away). Buy/sell markers (▲▼) sit at that day's close instead of your trade price.
- **Still visible**: stock names, **ratios** such as return, weight and dividend yield, the sign (+/−) and color of P&L, chart shapes, counts and dates. **Public market data** anyone can look up — current prices, exchange rates, watchlist quotes — also stays visible.
- **Input fields**: fields for amounts and quantities show dots, and show the text when you click them to edit.
- Turning it on or off does not query your brokerages again — it only changes the text on screen, using the values already fetched.
- **Not hidden**: CSV exports, Google Sheets exports and data backup files contain the real values.
  **Save as PDF** on the [Report](#11-reports) screen captures the screen as it is, so saving while amounts are hidden produces a PDF with `•••••` — turn it off first if you need a report with amounts.
- **OS notifications**: while hiding is on, computer notifications (dividend deposit, target price, weekly summary) also leave out amounts, quantities and prices and show only the type and the stock — the last state still applies after you close the window and the app stays in the tray. To hide the stock as well, turn on **Hide stocks and amounts in notifications** ("알림에 종목·금액 숨기기") in Settings.
- It only hides text on screen. It does not encrypt stored data or lock the app.

### Notifications

Turn them on and off in the **Notifications** ("알림") card in Settings. They appear in your computer's notification center and work only while the app is running (they still work after closing the window, as long as the app stays in the tray or Dock — see [Keep running in the tray](#keep-running-in-the-tray-and-start-at-login) below). The first time, your OS may ask whether to allow notifications.

- **Dividend deposits**: when dividend sync creates new dividend records (paid in the last 7 days). While the app is running, dividends are synced in the background every 4 hours between 9:00 and 21:00 Korea time
  (NH fetches a new token when it has expired, which may trigger a security notification — the same as when you open the Dividends screen).
- **Watchlist target prices**: when a price set in the [Watchlist](#12-watchlist) detail is reached. Checked only at times when that market is likely to be open (domestic on weekday daytime, US on weekday night to early morning).
- **Weekly summary**: once on Friday evening (after 18:00), it tells you this week's change in assets (based on the net worth recorded once a day; left out if there is no record in the last 7 days or none from 1–2 weeks ago to compare with), dividends received, dividends scheduled next week, and plans with contributions still left this month.
- **Purchase cautions on holdings**: when a new caution such as an investment warning is attached to one of your holdings (Toss Securities key required, checked every 2 hours). Cautions already attached when you first turn it on aren't notified.
- Notifications show stocks and amounts, but they appear only on this computer and aren't sent anywhere. If you don't want them visible on the lock screen or during screen sharing, turn on **Hide stocks and amounts in notifications** ("알림에 종목·금액 숨기기") (only the type is shown). While **Hide amounts** is on, notifications leave out amounts, quantities and prices and show only the type and the stock even if this setting is off.
- **When Toss Securities gets disconnected**: if another device such as your phone connects with the same key and this PC is cut off (["In use on another device"](#when-in-use-on-another-device-appears-toss-securities)), you get one **Disconnected** ("연결 끊김") notification at the next check, even with the window closed.
  The app doesn't reconnect by itself (so the two sides don't keep cutting each other off): until you open the window and **Reconnect**, notifications for Toss Securities dividend deposits, purchase cautions and overseas target prices don't arrive. Target prices for domestic stocks (6-digit codes) keep being checked with Korea Investment & Securities quotes if you have that key.
- The same dividend is notified only once (no repeat notification if the brokerage corrects the tax or amount).


### Keep running in the tray and start at login

Set these in the **App behavior** ("앱 동작") card in Settings.

- **Keep running in the tray when the window is closed** ("창을 닫아도 트레이에서 계속 실행"; on by default on Windows, off by default on macOS and Linux): after you close the window the app stays in the tray (the menu bar on macOS) and keeps running the checks for [notifications](#notifications) (if another device cuts off Toss Securities, it tells you once, and notifications that need Toss Securities pause until you reconnect).
  From the tray icon's menu, **Open** ("열기") reopens the window (on Windows and Linux clicking the icon also opens it), **Refresh now** ("지금 새로 고침") reloads the screen, and **Quit** ("종료") exits the app. Clicking a notification opens the window too.
  - On Windows and Linux, the first time the app stays in the tray after you close the window, a one-time "still running" notification appears. With the setting off, closing the window quits the app.
  - On macOS the app already stays in the Dock after you close the window and quits with `⌘Q` — that stays the same whatever this setting is; the setting only decides whether a menu bar icon is shown (which is why it's off by default). Clicking the Dock icon reopens the window.
  - While the window is closed, the screen's auto-refresh (brokerage queries) doesn't run; only the checks notifications need run at their set intervals.
  - On Linux the tray may not be visible depending on the desktop environment (GNOME needs the AppIndicator extension). If the tray icon can't be created, closing the window quits the app even with the setting on.
    If you can't see the icon but the app is still running, launch MyStock again — the running app's window opens. To quit, turn this setting off in that window's Settings and then close the window.
  - The settings in this card belong to this computer: they aren't included in data backups and a restore doesn't change them.
- **Start at login** ("로그인할 때 자동 실행"; off by default, installed builds on macOS and Windows): opens MyStock when you log in to your computer. On Windows, if "keep running in the tray" is on, it starts in the tray without a window.
  On macOS you can also turn it off under **Login Items** in System Settings, and if the OS doesn't accept the registration the checkbox clears itself again. On Linux the app can't set this for you; add MyStock to your desktop environment's startup applications yourself.

### Zooming in and out
- Zoom the content area in and out with a trackpad pinch, **⌘ (Ctrl) + scroll wheel**, or **⌘ (Ctrl) + `+` / `-` / `0`** (`0` returns to 100%).
- The sidebar stays the same size; when you zoom in, the content overflows the screen and scrolls.
- The **〈** button at the top of the sidebar collapses it to icons only.

### How your data and API keys are protected

- **API keys, brokerage access tokens, the Korea Eximbank exchange rate API key, and the Google OAuth client and connection** are encrypted with the OS keychain (macOS Keychain, Windows Data Protection (DPAPI), Linux keyring).
  On Linux without a keyring, the app refuses to save keys rather than leave them in plain text, and doesn't write access tokens to disk (they're fetched again when you restart the app).
- If the saved API key file is damaged and can't be read, the app moves it aside in the data folder and keeps running with no keys.
  A red notice then appears in **Settings → Register API key** — enter your brokerage API keys again (the notice disappears once you save; if you don't use API keys, delete or move the file with `corrupt` in its name out of the data folder to clear it).
- The data folder holding **holdings, trades and dividend records** is set so that only your account on this PC can read and write it.
- The app's screens load nothing except the app's own files and the MyStock backend on this PC. External links open in your browser.
- In the installed app, developer tools don't open, and if it's started with remote debugging options (`--remote-debugging-port`, etc.) it quits immediately —
  this keeps other programs from controlling the app to extract your keys. The macOS installed app also can't have other programs' code injected into it.
- If environment variables that weaken connection security (`NODE_TLS_REJECT_UNAUTHORIZED=0`, `NODE_EXTRA_CA_CERTS`, `NODE_USE_ENV_PROXY`, `NODE_DEBUG`) are
  set, the app shows a "MyStock can't run" ("MyStock을 실행할 수 없습니다") window and quits. Remove those variables and run it again.
- Backup restore rejects files in the wrong format, files that would be excessively large when unpacked, and unencrypted API key files.
- Even with a password, holdings and the like in a backup file aren't encrypted. Don't send it to anyone ([Data backup/restore](#backing-up-and-restoring-data-bottom-of-the-settings-screen)).

### When a screen shows "An error occurred while displaying this screen"
The message is "이 화면을 표시하다 오류가 났습니다". Only that screen has a problem, so other menus keep working. Try **Reload** ("다시 불러오기"); if it stays the same, open
`main.log` via **About → Open log folder** ("정보 → 로그 폴더 열기") and attach it when you contact us (the error details are recorded in a masked form).

### When the app won't start (right after installing)

| Symptom | Fix |
|---|---|
| macOS 12 (Monterey) or earlier: the app doesn't open or quits immediately | MyStock requires **macOS 13 or later**. Update macOS via System Settings → General → Software Update. |
| macOS: "'MyStock' Not Opened" | Done → System Settings → Privacy & Security → **Open Anyway** ([details](#macos)) |
| macOS: "is damaged and can't be opened" | In a terminal: `xattr -dr com.apple.quarantine "/Applications/MyStock.app"` |
| Windows: "Windows protected your PC" | **More info → Run anyway**; if there's no button, **Unblock** in the file's properties ([details](#windows)) |
| Linux: the AppImage doesn't run | `chmod +x`; for FUSE errors install `libfuse2`/`libfuse2t64`; for sandbox errors on Ubuntu 23.10 and later, install the `.deb` ([details](#linux)) |
| An "environment variables that weaken connection security…" window appears and the app quits | Remove the environment variables named in the window and run it again. If you launched it from a terminal, check that shell's variables (`unset NAME`); on Windows, check the system environment variables. ([details](#how-your-data-and-api-keys-are-protected)) |
| Brokerage queries suddenly fail (after installing a new version) | You may have denied macOS keychain access. Save your keys again in **Settings → Register API key**. |
| The screen goes white briefly and comes back | The screen process crashed and the app reopened it automatically (up to 3 times a minute). If it keeps happening, a "MyStock screen error" ("MyStock 화면 오류") window appears; restart the app, and if it repeats, attach `main.log` from **About → Open log folder** and let us know. |
| A "MyStock failed to start" ("MyStock 시작 실패") window appears and the app quits | Check the reason in the window and run it again. If it repeats, attach `main.log` as above and let us know. |

### When brokerage queries don't work (IP registration, security notifications)

Some brokerages restrict API use to PCs registered by IP, or send a notification when you connect. The error message on screen includes the brokerage's error code. In error messages, runs of 6 or more digits such as account numbers, amounts and dates (counted as one run even with commas, decimal points or hyphens in between, including 6-digit stock codes) are masked with `#` (so they aren't exposed when you send a screenshot with a question). The same rule applies to the log file.
If a brokerage server **doesn't respond within 15 seconds**, you see "…the server didn't respond within 15 seconds, so the request was stopped" — refresh again in a moment.

| Brokerage | Symptom | Fix |
|---|---|---|
| Toss Securities | Holdings and account queries fail (IP not allowed) | Register this PC's public IP in **Settings > Open API > Allowed IP management** in the Toss Securities WTS. If your IP changes, as with home internet, register it again each time it changes. |
| Kiwoom Securities | Queries fail with error code **8010** (different from the IP the token was issued to) or a message about the IP | Add this PC's IP in **Account APP Key management** in the Kiwoom OpenAPI portal (you can register several). If your IP changes, the app fetches a new token automatically, but it keeps failing if the IP isn't in the portal. Error codes **8001 and 8002** mean the app key or secret key is wrong, so save them again in Settings. ⚠ The Kiwoom connection hasn't been confirmed with a real account yet, so if you get an error not listed here, please let us know. |
| KB Securities | Trade sync fails with an error saying there's more than one page | When the trades in the period span more than one page, the app automatically fetches them again month by month, and day by day for a month that still does. Only in the rare case where a single day's trades still span more than one page does it show this error instead of saving a truncated list — there's nothing more to do in the app, so please report it as a GitHub issue. |
| NH | You receive a **security notification** (access token issued) from NH | This is normal. NH sends a notification every time a new access token is issued. MyStock stores the token for 24 hours and reuses it, so you usually get about one a day. Changing the app key triggers one more as a new token is fetched. If you get a notification when you weren't using the app, reissue your app key in the NH portal. |

> You can find this PC's public IP by searching "what is my IP" in a browser.

### When the dashboard shows "Couldn't load …, so it was left out of the totals"
- Some holdings queries failed (expired key, unregistered IP, temporary outage, etc.), so that part is missing from the totals. The rest is shown as usual. The message tells you the scope:
  "Toss Securities" (the whole brokerage), "1 KIS account" (one account), "US balance of 1 KIS account" (only that account's US stocks — domestic is shown).
- In this case the total is smaller than it really is, so that day's **net worth trend** record isn't saved (the same goes for days when dollar holdings were left out because the exchange rate couldn't be fetched). **Refresh** again in a moment, or if it continues, see "When brokerage queries don't work" above.
- Even when only the US balance fails, the US holdings records saved on this PC aren't deleted — upcoming dividends and notifications keep working from the last records.

### When "Exchange rate not applied" appears
The live exchange rate couldn't be fetched, so dollar amounts couldn't be combined into won. Check that you've entered **Settings → Korea Eximbank exchange rate API key** (it's used when the Toss Securities rate isn't available), and if it still doesn't work, enter a rate yourself in **Settings → USD/KRW exchange rate**.

### When "Unclassified" is large in sector weights
This includes ETFs not in Toss Securities' sector classification, such as US index and covered-call ETFs, plus stocks outside the top 30 by weight in domestic ETFs, bonds and cash.
To split domestic ETFs into their constituents, you need a KIS API key. If it's the first time you've opened it that day, it may look larger for about 2 minutes while the ETF sector classification is being fetched.

### When dividends aren't included in P&L including dividends
If a dividend record's **account** is empty and that brokerage has several accounts, the app can't tell which account the dividend belongs to, so it doesn't add it. Fill in the account for that record on the Dividends screen. For Toss Securities, if you enter a **display account number** in the account nicknames in Settings, dividends recorded under that number are recognized too.

### About the app

![About screen — version and open-source packages](images/10-about.png)

In **About** at the very bottom of the sidebar, you can see the app version, Electron/Chromium/Node versions, and the open-source packages in use and their licenses.

**Updates and logs** card:
- **New version notice** ("새 버전 알림"): when on (the default), it checks GitHub Releases every 6 hours, and when a new version is out, a **⬆ Get new version vX.Y.Z** ("⬆ 새 버전 vX.Y.Z 받기")
  link appears under the sidebar menu (click it to open the release page in your browser). You install it yourself ([Updating to a new version](#updating-to-a-new-version)).
  When checking, only this PC's IP is passed to GitHub. If you don't want that, uncheck it. You can also check right away with **Check now** ("지금 확인").
- **Open log folder** ("로그 폴더 열기"): opens the folder with the app's log file (`main.log`). When you contact us about a problem, please attach this file.
  Long numbers such as account numbers, amounts and dates, email addresses, values that look like tokens, and your computer account name are masked in the log.
  Location: macOS `~/Library/Logs/@mystock/electron`, Windows `%APPDATA%\@mystock\electron\logs`, Linux `~/.config/@mystock/electron/logs`.

---

## 16. Mobile App (Android and iOS, Preview)

A **read-only** app for viewing MyStock on Android phones and iPhones. It is a **preview** for now: it has only some of the PC app's screens and has been checked on only a few phone models.
You download a file and install it yourself, without a store — for Android see [Install and first run](#install-and-first-run), for iPhone and iPad see [Installing on iPhone and iPad](#installing-on-iphone-and-ipad).
Screens and features are the same on both (differences are noted where they matter).

Like the PC app, the phone app works without a server. Your API keys and data are stored only on that phone, and they aren't copied elsewhere by
cloud backup or device transfer.

### Install and first run

The phone app is versioned separately from the PC app and, once released, appears on GitHub Releases as **releases whose tag starts with `mobile-v`** (e.g. `mobile-v0.1.0`, marked **Pre-release**).
The "Latest" release at the top of the list is the PC app — look for `mobile-v…` in the list.
Android 8.0 or later, or iOS 16 or later on iPhone and iPad, is required. A Google Play Store release is **in preparation**; the app is not on the App Store.
You can check the downloaded file the same way as the PC app ([Checking the downloaded file](#checking-the-downloaded-file-optional)).

**If there is no `mobile-v…` release yet** (before the first release), there is no installer. To try it early, install the **Mobile Android** Actions run artifact
`mystock-debug-apk` (needs a GitHub login, kept 7 days, debug build — unzip it to get `app-debug.apk`) as in step 2 below, or build from source
(`npm run build:mobile` → `cd mobile && npx cap sync android` → Android Studio). Connecting a Google sheet may not work in a debug build.
A debug build and a release APK are signed differently and can't be installed over each other (uninstall first — the keys you entered are deleted too).

Steps 1–3 below are for Android. On iPhone and iPad, install as described in [Installing on iPhone and iPad](#installing-on-iphone-and-ipad); from step 4 on it is the same.

1. **Get the APK** — open [GitHub Releases](https://github.com/ultracat/MyStockInfo/releases) in the phone's browser and download
   `mystock-<version>.apk` (e.g. `mystock-0.1.0.apk`) from a `mobile-v…` release. Don't confuse it with the `v…` releases that carry the PC installers (`.dmg`, `.exe`, `.deb`, `.AppImage`).
2. **Allow installing from unknown sources** — when you open the APK, Android blocks it ("For your security, your phone is not allowed to install unknown apps from this source").
   Tap **Settings** in that prompt, turn on **Allow from this source** for the app you opened the APK with (Chrome, My Files, …), go back and tap **Install**
   (you can turn it off again afterwards). If Play Protect warns about an unknown app, choose **Install anyway** (or **More details → Install anyway**).
3. **Updating** — download the new APK the same way and install it over the old one. Your keys and data stay.
   (The Play Store app and the GitHub APK are signed differently and can't be installed over each other — to switch, uninstall and reinstall, then enter your keys again.)
4. **First run** — with no keys and no data received from the Google sheet yet, a **first-run guide** comes up first (what the app is, that your data stays on the phone, how to connect). Tap **예시 데이터로 둘러보기** (look around with sample data) to see the screens with a made-up portfolio first (see [Looking around with sample data](#looking-around-with-sample-data) below), or **시작하기 (설정으로)** (start — go to Settings) to open the **Settings** ("설정") tab. The guide doesn't come back once you pass it; after that the **Settings** tab opens first (if you connected only the sheet, without keys, the **Dashboard** opens). For each brokerage you use, enter its API keys in **Settings** and save
   (getting keys: [Appendix. Getting API keys](#brokerage-api-keys); you can use the same keys as on the PC, but you have to enter them on the phone separately).
   Once saved, that brokerage shows up on the **Dashboard**, **Holdings** and **Dividends** tabs.
5. **Toss Securities** — it can be queried only on Wi-Fi whose IP you registered (blocked on mobile data — see "Toss Securities works only on Wi-Fi whose IP you registered" below).
6. **Seeing your PC data too (optional)** — to see CSV-managed accounts, dividends and account aliases, connect the PC's phone Google sheet — see
   [Viewing your PC data on the phone](#viewing-your-pc-data-on-the-phone) below.

### Installing on iPhone and iPad

Apple only opens apps from outside the App Store when they are **signed with the Apple ID of the person installing them**. The IPA in the release is therefore unsigned, and you sign and install it with a tool on your computer. You don't need to build anything.

1. **Get the IPA** — on your computer, open a `mobile-v…` release on [GitHub Releases](https://github.com/ultracat/MyStockInfo/releases) and download `mystock-<version>-ios-unsigned.ipa` (with AltStore, download it on the iPhone). Just tapping this file on the iPhone does not install it.
2. **Sign and install** — use one of these. Both need a computer (macOS or Windows) and ask for your Apple ID.
   - [Sideloadly](https://sideloadly.io): install it on the computer, connect the iPhone with a cable, give it the IPA and start.
   - [AltStore Classic](https://altstore.io): first use AltServer on the computer to install the AltStore app on the iPhone, and allow it as in step 3. Then pick the IPA in AltStore on the iPhone with **My Apps → +** (the computer running AltServer must be reachable).

    ⚠ These are third-party programs unrelated to MyStock — get them from their official sites, and if you are concerned, use a separate Apple ID for this.
3. **Allow it on the iPhone** — turn on **Settings → Privacy & Security → Developer Mode** and restart, then tap your Apple ID under **Settings → General → VPN & Device Management** and choose **Trust**. Then open the app. The Developer Mode menu may appear only after an app has been installed this way once.
4. **Renew every 7 days** — an app signed with a free Apple ID **stops opening after 7 days**. Your data is still there, so **don't delete the app**; install (refresh) it again with the same tool and the same Apple ID. A free Apple ID can have only 3 such apps at a time. With a paid Apple Developer account it lasts a year.
   Update to a new version the same way, over the old one. If you change the tool or the Apple ID, it may be installed as a different app without your keys and data.

If you have Xcode on a Mac, you can also install straight from the source without such a tool: `npm install` → `npm run build:mobile` → `cd mobile && npx cap sync ios` → open `ios/App/App.xcodeproj` in Xcode,
choose your team under **Signing & Capabilities**, **change the Bundle Identifier to one of your own**, and run it (the 7-day limit is the same).

⚠ Signing and installing this IPA with the tools above has not been tested by us yet (the same app installed on a real iPhone through Xcode has). If it doesn't work, please open an [issue](https://github.com/ultracat/MyStockInfo/issues).

### Looking around with sample data

You can see what the screens look like before you get any brokerage keys. Tap **예시 데이터로 둘러보기** (look around with sample data) in the first-run guide, or the same button under **Settings → 둘러보기** (look around).

- **Everything is made up** — a portfolio of well-known public stocks with fake quantities, prices and account numbers fills the **Dashboard**, **Holdings** and **Dividends** (received and upcoming).
- **A bar stays at the top** — "예시 데이터 — 실제 계좌가 아닙니다" (sample data — not a real account) with an **끝내기** (End) button, on every tab, so sample and real data can't be confused.
- **No network, nothing saved** — while the sample is on, the app doesn't connect to brokerages or Google and doesn't read or write the phone's storage. Keys and records you already have stay as they are
  (they are just not shown during the sample). The one exception is a display setting such as **Hide amounts**: if you change it during the sample, it stays that way afterwards.
- **Settings is locked** — during the sample, the **Settings** tab has only an **예시 끝내고 설정하기** (end the sample and set up) button instead of key entry, Google Sheets, file import and data reset. Reading (such as refresh) works; anything that changes data does not.
- **Ending it** — tap **끝내기** on the bar (or **예시 끝내고 설정하기** in Settings) and the sample disappears and the app returns to where it was. Fully closing and reopening the app also ends it.

### Hide amounts

Tap **Hide amounts** ("금액 가리기", the eye icon) at the top right of the screen to replace amounts and quantities held with `•••••`; tap again to show them. Stock names, returns and weights stay visible.
The setting is kept when you close and reopen the app. Turning it on or off does not query your brokerages again. What is hidden is the same as in the PC app —
[Hide amounts (⌘⇧H)](#hide-amounts-h).

### App lock and screen hiding

**설정 → 화면 보호** (Settings → Screen protection) has two options. Both are stored only on that phone.

- **앱 잠금** (app lock, off by default) — when on, the app asks for device authentication before showing anything when it starts, and when you return from another app after
  the chosen time (**즉시** immediately, **30초 뒤** after 30 seconds, **5분 뒤** after 5 minutes; 30 seconds by default). Device authentication is whatever unlocks your phone
  (fingerprint or face, or the PIN, pattern or password). No fingerprint or face data reaches the app — it only learns whether authentication succeeded. While locked you see
  only "잠겨 있습니다" (locked) and the **잠금 해제** (unlock) button, and no brokerage is queried.
  - Turning it on requires one successful authentication. It cannot be turned on if the phone has no screen lock (PIN, pattern or password) — set one in the phone's settings first.
  - If you closed the authentication prompt, tap **잠금 해제** to bring it back. If the app locked while you were using it (you left and came back), unlocking returns you to the screen you were on — a file you had picked or a key you were typing is still there.
  - If you remove the phone's screen lock after turning the app lock on, there is nothing left to check against, so the app simply opens.
  - Time spent behind another screen, such as the Google consent screen, also counts as time away (with **즉시**, you are asked once more when you come back from connecting a sheet).
- On iPhone the item below is named **앱 전환 화면에서 내용 가리기** and only covers the app switcher (iOS cannot block screenshots).
- **화면 캡처·최근 앱 미리보기 막기** (block screenshots and the recent-apps preview, on by default) — hides the preview in the recent-apps list and keeps the app's contents out of
  screenshots, screen recordings and screen sharing. Turn it off for a moment when you need a screenshot (it applies immediately).

### Removing (uninstalling and your data)

- **Delete just a brokerage's keys** — delete them in **Settings**. Revoking or reissuing the key on the brokerage's portal is a separate step.
- **Disconnect the Google sheet** — **Disconnect** under **Settings → Google Sheets**. Data already imported stays. You can remove the app's access to your Google account
  in your Google Account settings (Security → Third-party apps & services).
- **Delete just the records (keys stay)** — **Reset this device's data (keep keys)** under **Settings → This device's data**. It deletes the holdings, trades and dividends
  imported from the PC sheet or a file and the values fetched so far from the phone (it asks once more; this cannot be undone). Brokerage keys and the Google connection (including the sheet address)
  stay, so a connected sheet is imported again next time. Records imported from a file do not come back by themselves — import the file again. Use it too for data left behind after disconnecting the sheet.
- **Delete everything** — uninstalling the app (Android Settings → Apps → MyStock → Uninstall, or long-press the icon and uninstall) deletes every key, token and record stored on the phone.
  On iPhone, keys can remain in the device's keychain after the app is deleted (other apps can't read them, and MyStock erases them when it is reinstalled and opened). To remove them completely, delete the brokerage keys and disconnect Google in **Settings** before deleting the app.
  The phone app is excluded from device backup and device transfer, so no copy is left elsewhere. Google sheets the PC created live in your Google Drive — delete them there.
  See the [privacy policy](../PRIVACY.en.md) for details.

### When the app won't start or data looks wrong

- **"The app could not start"** (shown in Korean: "앱을 시작하지 못했습니다") — tap **다시 시도** (Retry). If it keeps failing, **기록만 초기화(키 유지)** (reset records only, keep keys)
  deletes only the records stored on the phone and starts the app (brokerage keys are not deleted; the connected sheet address is kept too, but if it could not be read you need to enter it again in Settings). You don't need to uninstall the app.
- **"Some saved data could not be read and was cleared"** — when a stored file is damaged (for example, power was lost while saving), only that file is cleared and the app keeps starting.
  With a connected sheet, **Settings → Google Sheets → Import now** fills it again; values that come from a brokerage return on the next query. Keys are untouched.
  If the sheet connection was cleared, connect the sheet again under **Settings → Google Sheets**; if data imported from a file was cleared, import the file again under **Settings → Import from file** ("파일에서 가져오기"). The notice says which one applies.
- **"The device's secure storage could not be read"** — your keys are not gone. Unlock the device and tap **다시 시도** (Retry). You don't need to enter the keys again.

**What works now**

- **Settings** ("설정") — add and remove brokerage API keys. The phone app doesn't share keys with the PC app, so you enter them on the phone separately.
- **Settings → Google Sheets** — paste the ID (or the full address) of the "phone sheet" ("휴대폰용 시트") from PC Settings > Google and tap **Connect** ("연결")
  (steps below in [Viewing your PC data on the phone](#viewing-your-pc-data-on-the-phone)).
  The phone then reads the sheet the PC exported and matches the PC for CSV accounts' holdings and trades, dividends, account aliases and the monthly trend.
  It reads automatically when the app opens or comes back (at most once every 5 minutes), or when you tap **Import now** ("지금 가져오기").
  The card shows the last import time, the PC export time and the PC exchange rate. The phone only **reads** the sheet. If the PC is still exporting or the sheet
  doesn't have the expected format, nothing changes; a missing or malformed tab is skipped and keeps its previous data. When Google access expires,
  **Reconnect Google** ("Google 다시 연결") appears. **Disconnect** ("연결 해제") only stops importing — data already imported stays.
- **Settings → Import from file** ("파일에서 가져오기") — see PC data without a Google account. Pick the passphrase-encrypted phone file (`.mystock`) exported on the PC and enter the passphrase;
  it is applied by the same rules as a sheet import and the card shows the PC's export time, like "File basis 2026-12-24 15:05" ("파일 기준 …"). It is a one-time snapshot and doesn't update by itself
  (steps in ["Importing from a file without Google"](#importing-from-a-file-without-google) below).
- **PC basis** ("PC 기준") — with Google Sheets connected, or after importing a file, a brokerage that has no key on the phone, or that can't be queried at all right now (outside the
  allowed IP, in use on another device, network error), is shown from the holdings the PC exported to the sheet (or file) and counted in the totals. That brokerage gets
  the time **the PC last got the values from that brokerage**, like "Toss Securities — PC basis · fetched Dec 22, 3:05 PM" ("토스증권 — PC 기준 · 12월 22일 오후 3:05 조회") — the oldest one if it has several accounts; exporting again later
  doesn't make it newer, and sheets or files from an older PC app without this time show the export time ("… 내보냄") instead — and the dashboard says
  "Totals include PC-basis values" ("합계에 PC 기준 값이 들어 있습니다"). After 7 days it adds "(stale)" ("(오래됨)"). If the live exchange rate is unavailable,
  the PC's exported rate is used and labelled "Rate: PC basis · …" ("환율: PC 기준 · …"), unless the rate the phone itself last got is more recent (see **Last fetched** below). A single failed account is not replaced (so no account is counted twice).
  After you disconnect the sheet, PC-basis values from the sheet are no longer used.
  If an import skipped the holdings tab ("this tab keeps its previous data" ("이 탭은 이전 데이터를 그대로 둡니다")), the PC-basis holdings imported earlier stay, with their own time.
  A brokerage shown on PC basis still has its accounts' dividends counted in P&L "including dividends", gets its account aliases, and its holdings count toward upcoming (expected) dividends.
- **Last fetched** ("마지막 조회") — every time the phone gets holdings from a brokerage it keeps them on the phone (no Google Sheets needed). Later, when that
  brokerage can't be queried at all (Toss Securities outside the allowed IP, no network, in use on another device — even after restarting the app), the kept values
  are shown instead and counted in the totals. They carry the fetch time and age, like "Toss Securities — last fetched 14:05 (3 hours ago)"
  ("토스증권 — 마지막 조회 14:05 (3시간 전)"; the date is added when it isn't today, and "stale" ("오래됨") after 7 days), and the dashboard says
  "Totals include last-fetched values" ("합계에 마지막 조회 값이 들어 있습니다"). The order is **live values → last fetched → PC basis**: when the query works, live
  values are always used; when it doesn't, only one of the phone's last-fetched values and the PC's exported values is used — whichever was **got from the brokerage more recently** (never mixed or counted twice). A brokerage
  with no key on the phone uses PC basis only. Kept values are used only when **every account** of that brokerage has been fetched (if any account was never fetched
  they aren't used, so totals are never built from some of the accounts). Changing or deleting that brokerage's key erases its kept values, and so does **Reset this device's data (keep keys)**
  ("이 기기 데이터 초기화(키 유지)"). Paper-trading accounts are not kept.
  The **dollar exchange rate** is kept too, every time it is received. If the live rate is unavailable, the more recent of the last rate received and the PC's exported rate is used, labelled like
  "Rate: last fetched 14:05 (3 hours ago)" ("환율: 마지막 조회 14:05 (3시간 전)"). It is separate from a manual rate and isn't account data, so deleting a key keeps it; **Reset this device's data (keep keys)** erases it.
- **Dashboard** ("대시보드") — the summary card at the top shows total assets in large type, then unrealized P&L and return (against cost), **today's P&L (vs. previous close)** ("오늘 손익 (전일 대비)"), P&L including dividends, and dividends this year
  (against invested amount). Today's P&L is the same calculation as the PC [Dashboard](#3-dashboard) — only holdings **queried live on the phone** from brokerages that provide a previous close
  (Toss Securities, Korea Investment & Securities domestic) are included; holdings shown as "PC 기준" (PC basis) or "마지막 조회" (last fetched) and other brokerages show "—" and are left out of the total
  ("일부 제외 — N종목은 전일 종가 없음", partly excluded). Each top-holding row also shows "오늘 +amount (%)" for that stock. Below it are the **top holdings by weight** (5, expand with "show top 10" ("상위 10개까지 보기") — tap a row to open Holdings), **weight by brokerage**
  (one stacked bar plus a list), **monthly dividends** (this year's after-tax KRW bars for January–December with the monthly average — tap a bar for that month; the total equals dividends this year),
  and **net worth over time** (1M, 3M, 1Y, All). Pull down from the top of the screen and release to reload, the same as the **Refresh** ("새로고침") button.
- **Holdings** ("보유") — pick a brokerage and account to see holdings and P&L (two lines per stock: name and value / code, quantity and P&L; USD stocks show the KRW estimate small underneath). If a **refresh** fails while you're looking at live values (for example, Toss Securities is blocked
  after the phone switches from Wi-Fi to mobile data), the last values you received stay on screen with a short notice, and the summary shows when they were fetched, like
  "Last live fetch · Dec 22, 3:05 PM" ("마지막 실시간 조회 · …"). The brokerage's original error is under **More** ("자세히").
- **Dividends** ("배당") — dividends received by year (monthly bars with the monthly average, and records grouped by month with that month's total in each group header), and upcoming dividends (with a Korea Investment & Securities key).
- If you have no keys and no data from a sheet or file, each screen shows "Enter a brokerage key in Settings" ("설정에서 증권사 키를 넣어 주세요") and a **Go to Settings** ("설정으로") button.

### Importing from a file without Google

A way to move PC data to the phone without using a Google account. Create the [phone file](#phone-file-send-to-your-phone-without-google) on the PC first.

1. **PC** — in **Settings → Phone file** ("휴대폰용 파일"), set a passphrase (8 characters or more) and click **Export phone file** ("휴대폰용 파일로 내보내기").
2. Move the file (`mystock-phone-<date>.mystock`) to your phone. Send the passphrase by **a different route** than the file, or memorize it.
3. **Phone** — tap **Settings → Import from file → Choose file** ("파일 고르기") and pick the file in the system file picker (no storage permission is requested).
4. **Phone** — enter the **file passphrase** ("파일 암호") and tap **Import** ("가져오기"). When the card shows the PC's export time, like "File basis 2026-12-24 15:05" ("파일 기준 …"), you're done.

- **What comes over** — the same as the phone sheet: holdings and trades of CSV accounts, dividend records, account nicknames, monthly net-worth records, and monthly-average rates for dollar dividends.
  Holdings of API brokerages are kept aside and used as **PC basis** when the phone has no key or can't query. The "PC basis · fetched …" ("PC 기준 · … 조회") time on screens is when the PC got the values from the brokerage, not when the file was exported.
- **With a wrong passphrase** you see "The passphrase is wrong or the file is damaged" ("암호가 맞지 않거나 파일이 손상되었습니다") and **nothing changes.** Just enter it again. The passphrase is not stored on the phone.
- **No automatic updates.** The file holds the values at export time. Export again on the PC and import again to replace everything with the new values.
- **If a Google sheet is also connected**, whichever was applied later is shown — after a file import, once the PC exports something **newer** to the sheet the phone switches to the sheet's values automatically, and the card says so.
  If the sheet's export time is older than the file's, automatic import does not overwrite the file's values (tapping **Import now** ("지금 가져오기") yourself does switch to the sheet).
- **Delete the file from the phone when you're done.** It contains your holdings and account numbers (encrypted, but it stays in the downloads folder).
  Data the app imported is removed with **Settings → Reset this device's data (keep keys)** ("이 기기 데이터 초기화(키 유지)").

### Viewing your PC data on the phone

The phone app reads the data the PC app exported to Google Sheets. [Google Sheets integration](#google-sheets-integration) must be set up on the PC first.

1. **PC** — in **Settings → Google Sheets integration**, check that your Google account is connected and tick **Automatic export** ("자동 내보내기").
   It exports once shortly afterwards and creates the **"MyStock (휴대폰용)"** sheet in your Google Drive.
2. **PC** — click **Copy** ("복사") next to the **phone sheet** ("휴대폰용 시트") ID that appears on the same card (the **Spreadsheet ID** further up is the
   "MyStock" sheet you edit by hand — don't use it). Move the copied ID to your phone (a messenger, a note, etc. The ID isn't a password, and unless you
   shared the sheet it opens only with your Google account).
3. **Phone** — in **Settings → Google Sheets**, paste the ID (or the sheet's full address) into the box and tap **Connect** ("연결").
4. **Phone** — when the Google account picker and permission screen appear, pick **the same Google account you connected on the PC** and tap **Allow**
   (the app asks only to **read** your spreadsheets).
5. The phone reads the sheet right away and updates the dashboard, holdings and dividends screens. The card shows the last import time, the PC export time and the PC exchange rate.

**What comes over** — holdings and trades of the accounts you manage yourself (CSV), dividend records, account aliases and the monthly net worth records
(net worth over time) and the monthly average rates for dollar dividends become the same as on the PC. API brokerages' holdings are also kept and used as **PC basis** when the phone has no key for that
brokerage or can't query it right now ("PC basis" above). Brokerages that have a key and can be queried use the live values the phone fetched itself.

**How often** — the PC rewrites the phone sheet about **30 seconds** after its data changes. The phone reads it **when the app opens or comes back**
(**at most once every 5 minutes**); tap **Import now** ("지금 가져오기") to read it right away. So a change on the PC reaches the sheet about 30 seconds later
and shows on the phone at its next read. If the PC is off, the phone keeps showing what was last exported.

**What "PC basis" means** — the number isn't what the phone just got from the brokerage but **what the PC last exported to the sheet**. Holdings show
the time the PC got them from the brokerage ("… 조회"), the exchange rate shows the PC's export time ("… 내보냄"), and "(stale)" ("(오래됨)") is added after 7 days. **"Last fetched"** ("마지막 조회") is not from the PC: it is **what this phone itself
last got from that brokerage** (shown with the fetch time and age).

**Good to know**

- **Don't edit the phone sheet by hand.** The PC overwrites it whole every time its data changes. Make changes in the PC app (or edit the "MyStock" sheet and import it on the PC).
- **Exchange rate for dollar dividends** — the PC converts dollar dividends at **the average rate of the month they were paid**, using the Korea Eximbank key.
  The phone doesn't have that key, so it uses the monthly averages the PC exports to the sheet along with the data, and the amounts match the PC. If the PC has no
  Eximbank key or couldn't get a month's rate, that month alone is converted at the **current rate**, and dividends this year show "Some dollar dividends converted at
  the current rate" ("일부 달러 배당은 현재 환율로 환산") — then they can differ slightly from the PC.
- **Reconnect Google every 7 days** — the phone app's Google sign-in is still in **testing mode** (before Google's app verification), so only accounts registered
  as test users can connect and the permission **expires every 7 days**. When it expires, automatic reads stop and the card shows **Reconnect Google**
  ("Google 다시 연결") — tap it and allow again. Accounts that aren't registered can't connect; use [Importing from a file without Google](#importing-from-a-file-without-google) instead.
- The phone only **reads** the sheet. If the PC is in the middle of exporting or the format doesn't match, nothing changes. **Disconnect** keeps the data already imported.

**Using the same key as your PC** — Toss Securities connects in only one place per key. If you put the same Toss Securities key on both the phone and
the PC, **only the device that connected last** can query, and the other shows the "In use on another device" banner ([explained above](#when-in-use-on-another-device-appears-toss-securities)).
On the phone, tap **Reconnect** ("다시 연결") in the banner or open the app again (bring it to the front) to reconnect — this time the PC is cut off.

**Toss Securities works only on Wi-Fi whose IP you registered** — the Toss Securities Open API accepts queries only from IPs registered in the WTS under
**Settings > Open API > Allowed IP management** ("설정 > Open API > 허용 IP 관리"). Your phone's **mobile data (LTE/5G) keeps changing IP, so it can't be
registered**, and Toss Securities can't be queried while you're out (even if it was already connected). Connect to Wi-Fi whose IP you registered, such as
at home or work. When it's blocked, the dashboard and holdings screens show the reason. Other brokerages (KIS and so on) have no such limit and work on
mobile data; Kiwoom needs allowed addresses registered in its portal, so it can be blocked the same way. While you're out the phone shows the Toss Securities
holdings it last fetched on Wi-Fi, marked like **last fetched 14:05 (3 hours ago)** ("마지막 조회 14:05 (3시간 전)"); with Google Sheets connected, if the sheet has
values your PC got from Toss Securities later than that, it shows those marked **PC basis** instead ("Last fetched" and "PC basis" above).

**What doesn't work yet**

- **Automatic dividend sync** — the phone doesn't fetch dividend records from brokerages.
- **Editing** — entering dividends or trades, CSV import, account aliases and other edits are done in the PC app. The other screens (trade history, analysis, watchlist, etc.) aren't there yet either.

---

## Appendix. Getting API Keys

MyStock **ships with no keys built in.** You get the keys for the features you want to use yourself and enter them in Settings. Every key you enter is
encrypted with this PC's OS keychain, and secret values aren't shown on screen again after saving.

| Feature | Key needed | Where to enter it | Guide |
|---|---|---|---|
| Brokerage account queries and dividend sync | Brokerage Open API key | Settings → Register API key | [Brokerage API keys](#brokerage-api-keys) |
| Google Sheets export/import (experimental) | Google OAuth client (Client ID/Secret) | Settings → Google Sheets integration | [Setting up a Google API key](#setting-up-a-google-api-key-oauth-client) |
| Monthly average exchange rate for dollar dividends, fallback exchange rate | Korea Eximbank exchange rate API key | Settings → Korea Eximbank exchange rate API key | [Korea Eximbank exchange rate API key](#korea-eximbank-exchange-rate-api-key) |

### Brokerage API keys

Brokerages can change their API key application process at any time, so this manual only tells you **where to look**.
Enter the values you get in [Settings → Register API key](#2-connecting-your-brokerages-settings).
Brokerages without an API connection, such as Samsung Securities and Mirae Asset Securities, are used via CSV without a key.

| Brokerage | Where to apply | Values to enter in MyStock | Good to know |
|---|---|---|---|
| **Toss Securities** | Log in to Toss Securities WTS (web) → **Settings > Open API** | Client ID, Client Secret | You must register the public IP of the PC running MyStock in **Allowed IP management** further down the same screen. Queries from unregistered IPs are blocked. If your IP changes, as with home internet, register it again each time it changes. |
| **KIS** | **API application** ("API신청") at the top of [KIS Developers](https://apiportal.koreainvestment.com) (Open API service application on the KIS website or app) | App key, app secret, the first 8 digits of the account number, the last 2 digits (product code) | You need to open an account and link your ID first. MyStock supports only **real-trading** app keys (paper trading isn't supported). The product code is usually `01` for a general (comprehensive) account. |
| **NH (Namuh)** | On the API guide page of the [NHPLUG portal](https://www.nhplug.com) → **Apply for API use** (log in by QR code in the Namuh MTS app or with a joint certificate on the website); after applying, check the app key and secret under **View secret** | App key, app secret | You don't enter an account number (the account list is found through the API). Paper-trading accounts appear too. NH sends a security notification every time a new token is issued (the app reuses it for 24 hours). |
| **Kiwoom Securities** | Log in to the [Kiwoom OpenAPI portal](https://openapi.kiwoom.com) → **Apply for API use** → register an app and check the App Key and Secret Key; in the same portal's Account APP Key management, **register the IP of the PC you'll use** (up to 10) | App key, secret key | The key is tied to **one account**. Real-trading and paper-trading keys are issued separately; MyStock supports **real-trading keys only**. If your IP changes, add the new IP in the portal. ⚠ MyStock's Kiwoom connection hasn't been confirmed with a real account yet. |
| **LS Securities** | Log in to the LS Securities website with a certificate → under **Customer Center > Trading Systems > API > Register/Cancel**, **register for xingAPI first**, then choose OPEN API, enter your account and password, and agree to the terms → check the app key and secret key on the same screen | App key, secret key | The key is tied to **the one account you applied with**. Paper-trading keys are applied for separately (MyStock assumes real keys). ⚠ MyStock's LS Securities connection hasn't been confirmed with a real account yet. |
| **DB Securities** | Log in to the DB Securities website with a joint certificate → **Online Branch > OpenAPI application** → choose accounts (up to 3) → agree to the terms → app key and secret are issued | App key, secret key, that account number | You get **a separate key for each account** (MyStock uses one set of keys per brokerage, so only one account is connected). Keys must be reissued **every year**. The API doesn't return the account number, so you enter it for display. ⚠ MyStock's DB Securities connection hasn't been confirmed with a real account yet. |
| **KB Securities** | Apply after identity verification in the Open API menu of the [KB Securities website](https://www.kbsec.com) (open beta for individual customers in 2026) | appKey, appSecret, the account number linked to the API | The key is issued **tied to one account**. Only that account syncs automatically; other KB accounts are managed with CSV. IRP and pension savings accounts can't be linked via the API, and we've confirmed that only newly opened general accounts can be linked. |

Official guides:
- Toss Securities: [Toss Securities Open API guide](https://developers.tossinvest.com/docs) — "Getting started" covers registering a client and allowed IPs, in order.
- KIS: [KIS Developers service guide](https://apiportal.koreainvestment.com/about-howto), [official GitHub repository](https://github.com/koreainvestment/open-trading-api)
- NH: [NHPLUG portal](https://www.nhplug.com) (API guide, testbed error codes), [official GitHub (PLUG-OpenAPI)](https://github.com/PLUG-OpenAPI)
- Kiwoom Securities: [Kiwoom REST API guide](https://openapi.kiwoom.com/guide/apiguide), [official GitHub (Kiwoom-REST-API)](https://github.com/Kiwoom-Securities/Kiwoom-REST-API) — the README covers getting a key and setup, in order.
- LS Securities: [LS Securities OPEN API](https://openapi.ls-sec.co.kr) (user guide, API guide). The portal's "Getting started" examples differ from the per-TR API guides in places, so go by the API guide.
- DB Securities: [DB Securities Open API](https://openapi.dbsec.co.kr), [official GitHub (dbsec-open-api)](https://github.com/DBsecurities/dbsec-open-api)
- KB Securities: the Open API information and customer center on the [KB Securities website](https://www.kbsec.com). Menu names may change, so look for "Open API" on the website.

### Setting up a Google API key (OAuth client)

Needed for the [Google Sheets integration](#google-sheets-integration). With Google you don't create an "API key" but an **OAuth client** (a Client ID and Client Secret pair)
— because the app signs in with your Google account and creates a spreadsheet in your Drive. It's free and you only do it once.
Google Cloud Console screen names change often, so if you can't find the names below, look for a similar menu.

1. Sign in to [Google Cloud Console](https://console.cloud.google.com) and create a **New project** (name, e.g., MyStock).
2. In **APIs & Services → Library**, find **Google Sheets API** and **Google Drive API** and click **Enable** on each.
3. Set up the **OAuth consent screen** (or "Google Auth Platform").
   - Choose **External** as the user type and enter an app name and support email. You don't need to add scopes (MyStock requests them at sign-in).
   - Add **your own Google account** that you'll connect in MyStock as a **Test user** (audience).
4. In **Credentials → Create credentials → OAuth client ID**, choose **Desktop app** as the application type and create it.
5. Copy the **Client ID** and **Client secret** that appear and enter them in MyStock under **Settings → Google Sheets integration**.

Good to know:

- While the publishing status is **Testing**, Google **expires your sign-in every 7 days**. MyStock then opens the sign-in window again.
  If that's a hassle, switch to **Publish app (production)** on the OAuth consent screen — it works fine for your own use without verification; you just
  get an "unverified app" warning at sign-in.
- The permissions MyStock requests are reading and writing spreadsheets, Drive access to **only the files MyStock created**, and your email address. It doesn't see other files in your Drive.
- Don't share your client secret with anyone.

### Korea Eximbank exchange rate API key

Used to convert dollar dividends to won at **the average exchange rate of the month they were received**, and to get a fallback rate when the Toss Securities rate isn't available. Unlike brokerage keys,
it's **a key for public exchange rate lookups, unrelated to your accounts**, and it's free. The app works without it, but dollar dividends are then converted at today's rate (or the manual rate).

1. Open the [Open API current exchange rate page](https://www.koreaexim.go.kr/ir/HPHKIR020M01?apino=2&viewtype=C) on the Korea Eximbank website.
   (To find it from the homepage: **Open API → Open API list → Current exchange rate**. Menu names may change.)
2. On the page's **Open API key issuance** tab, follow the instructions to complete a **simple identity verification** and apply for a key.
3. You can view the issued key (about 32 letters and digits) again under **My key issuance history** in the same place. Copy it.
4. Paste it into MyStock under **Settings → Korea Eximbank exchange rate API key** and click **Verify and save**. The app makes one query to Korea Eximbank to check that the key
   works, saves it, and the label next to the title changes to **Saved**.

Good to know:

- **Exchange rates are published around 11 a.m. on business days.** Before that, today's rate isn't available, so the previous day's rate is used. There's no data for weekends and public holidays.
- Each key has a daily call limit (the known value is 1,000 calls a day). Once MyStock fetches the rate for a past date, it saves it and doesn't
  ask again, so you usually won't reach the limit. With a very long dividend history, the very first run may make many calls — if a notice says "today's call limit
  has been reached", the key was saved and lookups start working the next day.
- **Issued keys may be destroyed once the personal data retention period (2 years) has passed**, and a destroyed key can't be used again (per Korea Eximbank). If one day
  you see "This API key was rejected" or dollar dividends are only converted at today's rate, **get a new key** and replace it in Settings.
- A key may not work right after it's issued. If it's rejected, try saving it again a little later.
- Don't share a key with others. You'd share the limit, and the key is in the name of the person it was issued to.

> ⚠ API keys (Client Secret, app secret, appSecret) are like passwords. Don't send them to anyone or show them while screen sharing.
> MyStock stores keys only with this PC's OS-keychain-based encryption and never sends them anywhere.

---

## Appendix. Running an Unsigned App for the First Time

Distributed apps are usually signed with an Apple Developer ID certificate and notarized by Apple, or signed with a Windows code-signing
certificate. MyStock is a personal project and doesn't have these certificates. The macOS build has only a local signature without a certificate (ad-hoc), so
it isn't blocked as a "damaged app", but it is blocked once at first as an app from an "unidentified developer".
These instructions are as of November 2026. Button names and locations may change with OS updates; if they differ, check the official guides in each section.

### macOS

1. Open the `.dmg` and drag **MyStock** into the **Applications** folder.
2. Open MyStock from the Applications folder. If a "'MyStock' Not Opened" window appears, click **Done**.
   Don't click **Move to Trash**.
3. Go to **System Settings → Privacy & Security** and look at the **Security** section further down.
   Click **Open Anyway** next to the message "'MyStock' was blocked to protect your Mac.".
   - This button is shown **only for about an hour** after you try to open the app. If you don't see it, start again from step 2.
4. Click **Open** in the window that appears again, and confirm with your Mac password or Touch ID. After that it opens normally.

- **macOS 15 (Sequoia) and later**: the old way — Control-click (right-click) in Finder → **Open** — no longer works. Follow the steps above.
  On macOS 14 and earlier, Control-click → Open also works.
- If you see **"'MyStock' is damaged and can't be opened"**, remove the quarantine flag added during download.
  Run the following in a terminal and open it again.

  ```bash
  xattr -dr com.apple.quarantine "/Applications/MyStock.app"
  ```
- **Keychain access prompt**: when you save an API key or when the app first reads a saved key, macOS asks whether to allow keychain access.
  Click **Always Allow**. This prompt may appear again when you update the app to a new version, because the signature changes with each version.
  If you click **Deny** here, the app can't read your saved keys and brokerage queries fail. In that case, save your keys again in **Settings → Register API key**.
- Official guides: [Open a Mac app from an unknown developer](https://support.apple.com/guide/mac-help/mh40616/mac),
  [Safely open apps on your Mac](https://support.apple.com/102445)

### Windows

1. Run `MyStock.Setup.<version>.exe`. If a **"Windows protected your PC"** (Microsoft Defender SmartScreen) window appears,
   click **More info**, check that the file name is `MyStock.Setup.<version>.exe`, and then click **Run anyway**.
2. Installation proceeds right away without a confirmation screen and installs only for the user account you're logged in with (no administrator rights needed). When it finishes, MyStock starts.

- If there's no **More info** button or it keeps getting blocked, right-click the downloaded file → **Properties** → check **Unblock** at the bottom,
  click **OK**, and run it again. In PowerShell, it's:

  ```powershell
  Unblock-File -Path "$env:USERPROFILE\Downloads\MyStock.Setup.<version>.exe"
  ```
- When it's blocked by **Smart App Control, company security policies (AppLocker, Microsoft Defender for Endpoint), or antivirus software**,
  there's no allow button. On a work PC, ask your IT department for an exception. We recommend not turning off Smart App Control yourself.
  Recent Windows versions let you turn it back on, but on older versions, once it's off you have to reset the PC to turn it on again.
- Official guides: [Microsoft Defender SmartScreen overview](https://learn.microsoft.com/windows/security/operating-system-security/virus-and-threat-protection/microsoft-defender-smartscreen/),
  [Smart App Control FAQ](https://support.microsoft.com/topic/285ea03d-fa88-4d56-882e-6698afdb7003)

### Linux

**On Ubuntu/Debian-based systems, the `.deb` is recommended.** Installing it also sets up the sandbox configuration below automatically, and MyStock appears in your app menu.

```bash
sudo apt install ./MyStock-<version>.deb
```

To remove it, run `sudo apt remove mystock` (the data folder `~/.config/@mystock/electron/` remains).

**AppImage** (other distributions, runs without installing):

1. Make it executable and run it.

   ```bash
   chmod +x MyStock-<version>.AppImage
   ./MyStock-<version>.AppImage
   ```

- If you get a **FUSE-related error** ("dlopen(): error loading libfuse.so.2", etc.), install the FUSE 2 library.
  On Ubuntu 22.04 it's `sudo apt install libfuse2`; on Ubuntu 24.04 and later, `sudo apt install libfuse2t64`.
  If you can't install it, run it with `./MyStock-<version>.AppImage --appimage-extract-and-run`.
- **Sandbox errors on Ubuntu 23.10 and later** ("The SUID sandbox helper binary was found, but is not configured correctly", etc.) are
  caused by the distribution's AppArmor policy (blocking user namespaces for programs without a profile). An AppImage unpacks to a different path every time it runs, so
  it can't be allowed in advance — **install the `.deb` instead**; the AppArmor profile for MyStock is installed automatically during installation.
  The `--no-sandbox` option also lets it run, but it turns off security isolation, so use it only for a quick test.
- In **environments without a keyring** (GNOME Keyring or KWallet not installed), API keys can't be encrypted safely,
  so MyStock **refuses to save them** rather than storing them in plain text. A red notice then appears above **Settings → Register API key**.
  Install and run `gnome-keyring` or KWallet, restart the app, and save your keys. Brokerages managed only with CSV don't need keys, so you can keep using them as they are.
- Official guide: [AppImage — FUSE-related errors](https://docs.appimage.org/user-guide/troubleshooting/fuse.html)

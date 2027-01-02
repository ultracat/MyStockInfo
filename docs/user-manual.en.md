# MyStock User Manual

[한국어](user-manual.md) | English

MyStock is a desktop app that brings together the holdings, profit and loss, dividends and trade history of accounts at several brokerages on one screen.

> The screenshots in this manual are of the real app, but **all amounts, stock names, stock codes, account numbers and email addresses
> were replaced with fake characters and then blurred**. The watchlist detail screenshots use public stocks the author doesn't hold, with fake trades and accounts.
> The first Dashboard screenshot and the Rebalancing screenshot show made-up holdings and amounts. The mobile app screenshots use the **sample data** built into the app (all made up).
> Use them only to see the layout and where the buttons are.
> The app's interface is in Korean, so the screenshots are in Korean; this manual gives the English meaning of each label and the Korean
> label in quotes the first time it appears.
>
> This manual covers **v1.11.2**. For changes by version, see the [changelog (CHANGELOG.en.md)](../CHANGELOG.en.md).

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
  - [OpenDART API key](#opendart-api-key) — for disclosure notifications
- [Appendix. Running an Unsigned App for the First Time](#appendix-running-an-unsigned-app-for-the-first-time) — when macOS, Windows or Linux blocks the app

---

## 1. Getting Started

### Running the installer
Download the file for your OS from [GitHub Releases](https://github.com/ultracat/MyStockInfo/releases) and install it. `<version>` in file names means the version number.

| OS | File | Supported systems |
|---|---|---|
| macOS | `MyStock-<version>-arm64.dmg` | Macs with Apple silicon (M1 or later), **macOS 13 (Ventura) or later**. There is no installer for Intel Macs. |
| Windows | `MyStock.Setup.<version>.exe` | 64-bit Windows. Installs for the current user account only. |
| Linux | `MyStock-<version>.deb` | 64-bit (x86_64) Ubuntu/Debian-based. **Use this on Ubuntu 23.10 and later.** |
| Linux | `MyStock-<version>.AppImage` | 64-bit (x86_64) other distributions. Runs without installing. |

> ⚠ **The MyStock installers are not signed with OS code-signing certificates.** It is normal for macOS and Windows to block the app on first launch.
> [Allow it](#allowing-the-os-warning-on-first-launch) **only for files you downloaded directly from this repository's GitHub Releases**. Don't run a file with the same name from anywhere else.

### Checking the downloaded file (optional)

The app isn't signed yet, so use the SHA-256 value to check that the file is genuine.

1. Download `SHA256SUMS.txt` from the same release.
2. Run this command in a terminal.

   | OS | Command |
   |---|---|
   | macOS | `shasum -a 256 ~/Downloads/MyStock-<version>-arm64.dmg` |
   | Windows (PowerShell) | `Get-FileHash $HOME\Downloads\MyStock.Setup.<version>.exe -Algorithm SHA256` |
   | Linux | `sha256sum MyStock-<version>.deb` (or `.AppImage`) |

3. Compare the result with the line for the same file in `SHA256SUMS.txt`. Upper/lower case doesn't matter.
4. If they differ, don't install the file. Download it again.

On Linux, if both files are in the same folder, `sha256sum -c --ignore-missing SHA256SUMS.txt` compares them directly.

**Checking build provenance (optional)**: since v1.6.2 you can also confirm that this repository's GitHub Actions built the file.
With the [GitHub CLI](https://cli.github.com/), run `gh attestation verify <downloaded file> --repo ultracat/MyStockInfo`.

### Allowing the OS warning on first launch

You only need to allow it once. Detailed steps are in the [appendix](#appendix-running-an-unsigned-app-for-the-first-time).

| OS | How to allow it |
|---|---|
| macOS | Move it to the Applications folder and open it → click **Done** in the "Not Opened" window → **System Settings → Privacy & Security → Open Anyway**. In the keychain access prompt, click **Always Allow** |
| Windows | In the "Windows protected your PC" window, click **More info → Run anyway** |
| Linux | For `.deb`, `sudo apt install ./MyStock-<version>.deb`; for AppImage, `chmod +x MyStock-<version>.AppImage` and then run it |

### Updating to a new version

Updates are not installed automatically. When a new version is out, a **new version notice** appears at the bottom of the sidebar (you can turn it off in [About the app](#about-the-app)).
Check your current version under **About** ("정보") in the sidebar, and what changed in the [changelog](../CHANGELOG.en.md).

1. Download the new installer from [GitHub Releases](https://github.com/ultracat/MyStockInfo/releases).
2. Quit MyStock completely.
   - **macOS** — Press `⌘Q`.
   - **Windows and Linux** — Choose **Quit** ("종료") from the MyStock tray icon's menu. If you turned off [keep running in the tray](#keep-running-in-the-tray-and-start-at-login), just close the window.
3. Install the new file.
   - **macOS** — Open the `.dmg`, drag `MyStock` into the Applications folder, and choose **Replace** for the existing app.
   - **Windows** — Run the new `MyStock.Setup.<version>.exe`. It installs over the existing installation.
   - **Linux `.deb`** — Run `sudo apt install ./MyStock-<version>.deb`. It goes on top of the existing installation.
   - **Linux AppImage** — Make the new file executable (`chmod +x`) and run it. You can delete the old file.
4. If the OS warning or keychain prompt appears again, allow it [as you did the first time](#allowing-the-os-warning-on-first-launch).

Holdings, trade history, dividend records, API keys and settings live in a user data folder outside the app. **They stay as they are when you update.**
To be safe, back up first in **Settings → Data Backup/Restore** ("데이터 백업/복원").

**When updating from v1.2.2 or earlier**
- **macOS 13 (Ventura) or later** is required. On an older version, first update macOS via System Settings → General → Software Update.
- The monthly average exchange rate for dollar dividends and the Google Sheets integration work only **after you enter [keys you obtained yourself](#appendix-getting-api-keys) in Settings**. These features were turned off in older installers.
- You don't need to re-enter your brokerage API keys.

### Running from source
Use the launcher files in the repository root. On first run they also install what's needed automatically.

| OS | How |
|---|---|
| macOS | Double-click `start-mac.command` in Finder, or run `./start.sh` in a terminal |
| Linux | Run `./start.sh` in a terminal |
| Windows | Double-click `start-windows.bat` |

- **One copy at a time** — If the app is already running, the existing window comes to the front.
- **Ports** — If another program is using the default ports (4317, 5173), the app moves to a free port automatically.

**Sandbox setup on Ubuntu 23.10 and later (including 24.04)**
- Without setup, the AppArmor policy makes the app quit immediately with a "SUID sandbox helper ..." error.
- Accept when `./start.sh` asks whether to run `scripts/setup-linux-sandbox.sh`. You do this once, and it needs your administrator password.
- It installs an AppArmor profile that applies only to this repository's Electron. The security sandbox stays on.
- To remove it: `./scripts/setup-linux-sandbox.sh --remove`

**Linux dock / Alt+Tab icon**
- `./start.sh` installs the app icon into your user folder (`~/.local/share`). No administrator rights are needed.
- If it shows as a gear, log out and back in.
- To remove it: `./scripts/setup-linux-desktop.sh --remove`

### Supported brokerages

| Brokerage | Connection | Holdings and trade history | Dividends |
|---|---|---|---|
| Toss Securities | Open API | Live view | Automatic sync, including domestic ETF distributions and foreign tax refunds |
| Korea Investment & Securities (KIS) | Open API | Live view of Korean and US stocks | Automatic sync, domestic only |
| Kiwoom Securities ⚠ | REST API | Live view of Korean and US stocks (the one account tied to the app key) | Automatic sync, Korean and US |
| LS Securities ⚠ | REST API | Live view of Korean and US stocks (the one account tied to the app key) | Automatic sync, domestic only |
| DB Securities ⚠ | REST API | Live view of Korean and US stocks (the one account tied to the app key) | Automatic sync, Korean and US |
| NH Investment & Securities (Namuh) ⚠ | Open API | Live view of Korean and US stocks (every account linked to the app key, including paper trading) | Automatic sync, Korean and US |
| KB Securities | Open API (one account) + CSV | The one account registered for the API syncs when you open the screen; other accounts use CSV | Entered by hand |
| Samsung Securities · Mirae Asset Securities | CSV only | Imported and managed via CSV | Entered by hand |

> ⚠ **The Kiwoom, LS and DB Securities connections haven't been confirmed with real accounts yet.** If the numbers differ from the brokerage's app, please let us know.
> **NH has not yet been verified with real trading data.**

See [6. Dividends](#6-dividends) for how to record dividends.

---

## 2. Connecting Your Brokerages (Settings)

![Settings screen — brokerage connection status and API key registration](images/09-settings.png)

1. Open **Settings** ("설정") in the sidebar. The shortcut buttons at the top jump straight to each card.
2. Check each brokerage's state in the **Brokerage connection status** ("증권사 연동 상태") table.
   - **Connection verified · N accounts** ("연결 확인됨 · 계좌 N개") — a query with this key worked.
   - **Key saved** ("키 저장됨") — there is a key, but it hasn't been checked this time or the check failed. If it failed, the reason is shown below. KIS, DB and KB are only checked when you save the key, so seeing this after restarting the app is normal.
   - **CSV only** ("CSV 전용") — a brokerage without an API key.
3. Pick a brokerage in **Register API key** ("API 키 등록"). Brokerages that already have a key show "(Key saved)" ("(키 저장됨)") next to their name.
4. Fill in the fields that appear.

   | Brokerage | What to enter | Account number |
   |---|---|---|
   | Toss Securities | Client ID, Client Secret | — |
   | KIS | App key, app secret | Enter the account number (8 digits) and product code (2 digits) |
   | NH | App key, app secret | Found automatically through the account list API |
   | Kiwoom Securities | App key, secret key | Provided by the API. One account per key |
   | LS Securities | App key, secret key | Provided by the API. One account per key |
   | DB Securities | App key, secret key | Enter the account the key was issued for, for display. One account per key |
   | KB Securities | appKey, appSecret | Enter the account number linked to the API |

5. Click **Save** ("저장"). Keys are stored only on this computer with OS-keychain-based encryption, and are used only to connect to that brokerage.
   - After saving, the app makes one query to the brokerage to check the connection and shows the result below the button.
   - If the check fails, the key isn't deleted. Check the key, the allowed IP registered with the brokerage, and your internet connection.
6. To remove a key, click **Disconnect** ("연결 해제") in the **Brokerage connection status** table. Trades and dividend records already received stay.

**Notes by brokerage**
- **Kiwoom Securities** — You must **register the IP of the PC running MyStock** in the Kiwoom portal before queries work. If your internet IP changes, register it again.
- **DB Securities** — Each account needs its own key, and you reissue it every year.
- **NH** — The accounts it found appear in the **Brokerage connection status** table with their type (regular, trading agent, paper trading). NH sends a **security notification** whenever a new access token is issued. The app reuses each token for 24 hours, so it arrives about once a day.

### Exchange rate, Google Sheets and phone file settings

![Settings screen — Korea Eximbank exchange rate API key, USD/KRW exchange rate, Google Sheets integration](images/09-settings-b.png)

**Korea Eximbank exchange rate API key** ("한국수출입은행 환율 인증키") (required if you have dollar dividends)

It converts dollar dividends at **the average exchange rate of the month they were received**. It also provides a fallback rate when the Toss Securities rate isn't available.
**Everyone gets their own key.** It is free and for exchange rate lookups only, with no account access.

1. Get a key by following the [appendix](#korea-eximbank-exchange-rate-api-key).
2. Paste the key and click **Verify and save** ("확인 후 저장"). The app makes one query to check that the key works, then saves it.
3. When the label next to the title changes to **Saved** ("저장됨"), you're done. The key is encrypted with this PC's OS keychain and isn't shown again.

- **Without a key** — **Input needed** ("입력 필요") shows next to the title, and a notice appears at the top of the Dividends screen. Dollar dividends are converted at today's rate or the manual rate below.
- **"Today's call limit has been reached"** — The key was saved. Lookups start working the next day.

**Other settings**
- **USD/KRW exchange rate** — A rate you set yourself. Once entered, it always takes priority over the live rate, so enter one only when the live rate can't be fetched.
- **Google Sheets integration** (experimental) — Enter your own Google OAuth client (Client ID/Secret), then click **Save client** ("클라이언트 저장") → **Connect Google account** ("Google 계정 연결") ([chapter 14](#google-sheets-integration), [appendix](#setting-up-a-google-api-key-oauth-client)).
- **Phone file** ("휴대폰용 파일") — Moves data to the phone app without a Google account. Set a passphrase and click **Export phone file** ("휴대폰용 파일로 내보내기") ([chapter 14](#phone-file-send-to-your-phone-without-google)).
- **AI connection** ("AI 연결") — Lets AI apps such as Claude read your saved portfolio. It is off at first ([chapter 15](#ai-connection-ask-claude-about-your-portfolio)).

### Setting account nicknames and tax types

In **Account nicknames · tax type** ("계좌 별칭 · 세금 유형"), set each account's nickname, display account number and tax type (regular/ISA/pension savings/IRP).

- **Nickname** — Shown in the account picker on every screen and in the account column of tables.
- **Display account number** — Toss Securities accounts show a number like "1", so it helps to enter the real account number.
- **Tax type and realized gains** — ISA and pension accounts are excluded from the foreign stock capital gains tax calculation in [realized gains](#8-realized-gains).
- **Tax type and dividends** — API dividends for ISA, pension savings and IRP accounts are recorded with **zero tax, as the amount received**. Even if the brokerage API reports a calculated tax, it isn't actually withheld right away.
- **After changing the type** — Open the Dividends screen and the records are matched to the new type.
- **NH paper-trading accounts** — Labeled "(Paper trading)" ("(모의투자)") with the tax type "Not applicable" ("해당 없음"). They aren't included in realized gains. You can give them a nickname.

### When "In use on another device" appears (Toss Securities)

Toss Securities allows only one access token per key. **If another PC or device gets a new token with the same key,** this app is disconnected.
That includes MyStock running elsewhere or your own program. MyStock doesn't reconnect right away, so the two sides don't keep cutting each other off.

**Reconnecting**
- Click **Reconnect** ("다시 연결") in the banner. **Clicking the MyStock window (giving it focus) after using another window** also reconnects automatically.
- Reconnecting gives this PC a new token, so this time the other device is cut off.
- Saving the Toss Securities key again in Settings (even unchanged) or deleting it also clears the disconnected state.

**What you see while disconnected**
- **Banner** — **"Disconnected from Toss Securities because it is in use on another device."** ("다른 기기에서 사용 중이라 토스증권 연결이 끊어졌습니다.") appears at the top of the screen.
- **Notification** — Your computer shows one **Disconnected** ("연결 끊김") notification. It contains no stocks or amounts, so it looks the same even with **Hide stocks and amounts in notifications** ("알림에 종목·금액 숨기기") on.
- **Queries** — Toss Securities holdings and account queries show as failed. The 1-minute auto refresh doesn't send requests to Toss Securities either.

---

## 3. Dashboard

![Dashboard — summary cards and holdings weights (made-up data)](images/01-dashboard.png)

**Dashboard** ("대시보드") is the first screen you see when you open the app. It summarizes **all brokerages and all accounts combined**.

- **Shortcuts** — The buttons at the top jump straight to the card you want.
- **Refresh** — The screen doesn't refresh automatically while it's open. Click **Refresh** ("새로고침") at the top right.
- **Coming back from another menu** — After more than 30 seconds away, new data is fetched in the background while [the screen stays as it was](#screens-stay-as-you-left-them-when-you-switch-menus).

> **On first run**: with no brokerage connected and no records, a **Getting started** guide ("MyStock 시작하기") appears.
>
> 1. Add a brokerage API key in Settings
> 2. For brokerages without an API (Samsung, Mirae Asset, KB, etc.), import a CSV on the Holdings screen
> 3. (Optional) Connect Google Sheets and your phone
>
> It goes away for good when you press **Close the guide and show the dashboard** ("안내 닫고 대시보드 보기") or once a key or record exists.

### When you first open it

When the app starts, you see your **saved holdings** first. New values load meanwhile and replace them on their own.

- **"저장된 보유입니다 — 마지막 조회 …"** (saved holdings — last fetched …) — the values this PC last received from your brokerages. If the times differ by brokerage, the oldest is shown.
- **Today's P&L** — calculated once the new values arrive.
- **If no API-connected brokerage can be loaded** — the saved holdings stay on screen with their time. Holdings of CSV-managed brokerages still update when you import. They aren't recorded as net worth.
- **If only some brokerages can't be loaded** — the total covers the newly loaded brokerages and CSV-managed ones only. The missing brokerages are left out of the total and named at the top.
- **When they don't appear right away** — after you add or change a key, and the first time you start a version with this feature, you see "불러오는 중" (loading). Once the accounts have been checked, saved holdings appear first from the next start.

### Top cards

The % under each amount is **relative to the total purchase amount (the money invested in your current holdings)**. Only **Today's P&L** is relative to the previous day's market value.
The badge on dividend cards is the period. **Cumulative** ("누적") means everything so far, and **year N** ("N년") means that year only.

| Card | Meaning |
|---|---|
| **Total purchase amount / total market value** | Money invested and current value. Below the market value: % change versus cost |
| **Total P&L (excluding dividends)** | Market value − purchase amount. The return is shown below |
| **Today's P&L (vs. previous close)** ("오늘 손익 (전일 대비)") | (Current price − previous close) × the quantity you hold now, added up in KRW |
| **Total P&L (including dividends)** | P&L excluding dividends + dividends your current holdings received **in that account**. Dividends from stocks you've sold completely aren't included. |
| **Total assets** ("총자산") | Stock market value + broker cash + manual assets − loans. See [Total assets](#total-assets-and-manual-assets). |
| **Dividends received this year (year N)** ("올해 받은 배당금") | Dividend total for the year selected in the **Monthly dividends** card (this year by default). Includes every account and stocks you've sold completely |

The "% of investment" under **Dividends received this year** is based on your **current** investment. For a past year, it may differ from the return on what you had invested that year.

#### Total assets and manual assets

The **Total assets** ("총자산") card at the bottom of the screen splits the sum into stocks, broker cash, manual assets and loans. It starts collapsed; click **Expand** ("펼치기") to open it. Market value, returns and weights still use stocks only.

To add an asset, enter its name, type and amount at the bottom of the card and click **Add asset** ("자산 추가"). Use **Edit** ("수정") or **Delete** ("삭제") on its row to change it.

- **Types** — deposits, cash, real estate, other assets and loans. Enter a loan without a minus sign; the app subtracts it.
- **As-of date** ("기준일") — the day you last changed the amount. Amounts don't update by themselves, so revise them now and then.
- **Don't count twice** — cash at brokerages connected by API is already included. Don't enter it again.
- **Dollar cash** — converted at the current exchange rate.
- **Before settlement** — cash is shown exactly as the brokerage reports it. Right after a trade it may be higher or lower than it really is. For Toss Securities it is the "buyable amount".
- **Paper-trading accounts** — not included.

Unknown cash is never counted as ₩0. It is left out of the total and the card names the brokerage.

| Message | Meaning |
|---|---|
| "예수금을 받지 못해 일부 또는 전부 빠졌습니다" (some or all cash is missing) | The query failed and there is no usable earlier value. |
| "마지막 조회 …" (last fetched …) | The query failed, so the last known value is used. Values older than 30 days (1 day for Kiwoom dollars) aren't used. |
| "예수금을 알 수 없어 뺐습니다" (cash unknown, left out) | CSV-managed brokerages and KB Securities. Enter that cash as a manual asset to add it. |
| "달러 예수금을 알 수 없어 뺐습니다" (dollar cash unknown, left out) | The dollar query failed at Toss Securities or Kiwoom. A Kiwoom account without dollars may also show this. |

#### How today's P&L is calculated

The **Today's P&L — by stock** ("오늘 손익 — 종목별") card at the bottom of the screen lists the amount and % per stock, largest moves first. It starts collapsed; click **Expand** ("펼치기") to open it. With more than 10, click "Show all" ("전체 보기").

- **Values from the brokerage** — Always used first when available. For Toss Securities, Toss's own "daily P&L" is used as is. For KIS domestic stocks, it is calculated from the previous close in the holdings response.
- **Holdings filled from quotes** — CSV-managed brokerages (Samsung, Mirae Asset, etc.), KIS overseas, NH, Kiwoom, LS, DB and KB Securities don't provide a previous close. If you have a Toss Securities or KIS key, the current price and previous close from that quote are used. The screen appears first and these are filled in shortly after.
- **Quote source** — Korean stocks use KIS first and US stocks use Toss first; if one fails, the other is used. "N종목은 토스증권 시세로 계산" (N stocks calculated from Toss quotes) and small text under each stock show the source. KIS quotes for US stocks can be about 10 minutes old.
- **CSV-managed holdings** — The quantity is **what you last entered** (for KB Securities, the last import or sync). If you have traded since, import again.
- **"일부 제외 — N종목은 전일 종가 없음"** (partly excluded — N stocks have no previous close) — You have no key, or no quote was received. They show "—" and are left out of the total. The amount is the sum of the calculated stocks only, not of everything. If nothing can be calculated, "—" is shown instead of an amount.
- **"N종목은 시세가 보유 가격과 크게 다름"** (the quote is far from the holding's price) — Left out because of a possible stock split or a different stock. This happens when the quote differs from the holding's current price by more than 15%. Stored prices of CSV and KB Securities holdings may be old, so they are left out only at 0.6 times or less, or 1.6 times or more.
- **"N종목은 하루 등락이 30%를 넘어 확인 필요"** (day's move over 30%, needs checking) — Left out because it may be the day of a split, reverse split or bonus issue. Leveraged ETFs and US stocks are left out even if the move is real.
- **"N종목은 최근 거래일에 거래 없음"** (no trades on the latest trading day) — The last trade is older than the latest trading day, for example because trading is halted. A move from days ago isn't counted as today's.
- **What can't be detected** — For CSV and KB Securities holdings, a 3:2 split, or a 2:1 split after the price rose a lot since you entered it, can be missed. Enter the quantity again after a split.
- **Ex-date of a bonus issue or stock dividend** — A stock filled from Toss quotes may show a larger loss than the real one (for issues of up to about 40% new shares). It disappears on the next trading day.
- **When Toss Securities is in use on another device** — The app doesn't reconnect by itself. It uses KIS quotes or leaves "—".
- **Stocks traded today** — Shares bought today are counted from the previous close, not your purchase price (for Toss, as Toss calculates it). Stocks sold completely today aren't included.
- **Dollar stocks** — The change is converted at the current exchange rate. The part caused by the rate moving during the day isn't included.
- **Prices** — Actual traded prices, not adjusted prices.
- **Before the market opens** — You may see the previous trading day's change.

### Disclosures on my stocks

Shows recent disclosures for your Korean holdings and watchlist stocks ("내 종목 공시"). It appears on the Dashboard once you enter an [OpenDART API key](#opendart-api-key) and turn on the **Disclosures on my stocks** notification.

- **Open the original** — click a title to open the DART filing in your browser.
- **Important only** ("중요한 공시만") — clear the checkbox to also see the rest, such as annual reports and ownership filings.
- **Range** — builds up from the day you first turn it on. After days when the app was off, it catches up from as far back as 4 days.
- **ETFs** — ETF disclosures may not appear. Preferred shares show the common-stock company's disclosures.

### Weight donuts

- **Holdings weights, all accounts** — Shows the top holdings by market value and the rest ("Other"). Click the **number in the middle** (total market value) for a breakdown by stock/account.
- **Dividend weights and monthly dividends** — Click the donut or bars the same way.

![Dashboard — sector weights (including ETFs)](images/01-dashboard-c.png)

**Sector weights** is a donut grouping your holdings by Toss Securities' top-level sectors (semiconductors, automobiles, financials, etc.). A Toss API key is required.

| Holding | How it is split |
|---|---|
| Stock in several sectors | Market value split evenly among them |
| Preferred shares | Follow **the sector of the common share** |
| Domestic ETFs | Split by constituent weights (KIS API key required). E.g. a KOSPI 200 ETF → some % semiconductors, some % financials |
| ETFs that can't be split by constituents (US ETFs, domestic ETFs holding US assets, etc.) | **The sector Toss Securities assigned**. E.g. a semiconductor ETF → semiconductors |
| ETFs not classified anywhere (US index and covered-call ETFs, etc.), bond/cash weights | The gray **"Unclassified"** ("분류 안 됨") slice |

- **Remaining weight of domestic ETFs** — KIS only reports the top 30 constituents by weight. The rest is "Unclassified".
- **How long it takes** — The classification tables are refreshed once a day. On the first open each day, stock sectors take tens of seconds and **ETF sector classification takes about 2 minutes**. The donut then redraws on its own.

### Charts and collapsed cards

![Dashboard — dividend weights and monthly return charts](images/01-dashboard-b.png)

- **Monthly dividends · Dividend weights** — Shown by year. Dollar dividends are converted at **the average exchange rate of the month** they were received. Without a [Korea Eximbank exchange rate API key](#korea-eximbank-exchange-rate-api-key), today's rate is used.
- **Cumulative return (month-end, relative to investment) · Monthly total investment and total value (market value)** — The investment is **each stock's average cost × the quantity held that month**. The average cost is purchase amount ÷ quantity across all accounts.
- **Monthly return — compared with indices** — The table under the "Cumulative return" card shows your return each month next to the **KOSPI and KOSDAQ**. A Toss API key is required. Your return is an approximation that excludes new money invested that month. US indices aren't compared.
- **Net worth trend** — Scaled to the recorded range, lowest to highest. It doesn't start at 0, so read the amount ticks on the left to judge the size.
  - **Stocks / Total assets** ("주식 / 총자산") — switch with the buttons. The total-assets line starts on its first recorded day. Earlier days aren't filled in.
  - **When it is recorded** — each time you open the Dashboard, that day's record is rewritten. On weekdays when you don't open it, the app records once after 3:40 PM Korea time if it is running, even with the window closed to the tray.
  - **Days not recorded automatically** — skipped if any brokerage can't be queried. The app tries again an hour later.
  - **If you use Toss Securities** — the automatic record never opens a new Toss connection, so it doesn't disconnect your phone. It records only while this PC is connected to Toss. Opening the Dashboard once after starting the app connects it.
  - **Days total assets are recorded** — only days when stocks and the won and dollar cash of every API brokerage were all freshly received. If the "missing", "last fetched" or "dollar cash unknown" message from the table above is shown, total assets aren't recorded.
  - **Right after a trade** — until settlement (usually 2 business days), cash doesn't reflect the trade. Total assets may be recorded too high or too low by the traded amount meanwhile.
  - **When you change manual assets** — the line moves by that amount from that day.
- **Dollar asset P&L: price effect · currency effect** — Splits the won P&L of US stocks in two. Expand the collapsed card to calculate it.
  - **Price effect** = (market value − cost), at today's exchange rate
  - **Currency effect** = dollar principal × (today's rate − purchase rate). The purchase rate is the average rate of the month of each buy. Stocks without a complete trade history are left out.
- **Effective holdings weights including ETFs** — A collapsed card. Expands domestic ETFs into their constituents (top 30 by weight) and combines them with the same stocks you hold directly. A KIS API key is required.
  - Example: Samsung Electronics held 5% directly and 7% through ETFs shows as 12%.
  - US ETFs have no constituent data, so they're treated as a single stock.

---

## 4. Holdings

![Holdings — brokerage/account picker, summary cards, holdings table](images/02-holdings.png)

In **Holdings** ("보유 종목"), pick a brokerage and account to see that account's holdings in detail.

1. Choose a **brokerage**.
2. Choose an **account**. **All accounts** ("전체 계좌") at the bottom of the list combines all of that brokerage's accounts and adds an "Account" column to the table.

- **Top cards** — Cash balance, total purchase amount/total market value, **total P&L (excluding/including dividends)** and return. If you hold dollar assets, these are split into won, dollars and the combined (converted) total.
- **US stocks** — KIS, NH, Kiwoom, LS and DB Securities show **Korean and US stocks** together. US stocks are in dollars, and the dollar cash balance is included. Overseas markets other than the US aren't supported.
- **NH paper-trading accounts** — Listed as "(Paper trading)". Choosing one shows a notice that these are virtual assets.
  - They appear only on this screen and in trade history.
  - They aren't included in the dashboard, returns by stock, dividends, realized gain totals or the net worth record. **All accounts** also leaves them out and is renamed "All accounts (excluding paper trading)".

### Reading the holdings table

| Column | Meaning |
|---|---|
| Stock | Stock code, market and full stock name |
| Quantity ("수량") | Number of shares held |
| Average price / current price | Average purchase price and current price, in the stock's currency (won or USD) |
| Purchase amount / market value / unrealized P&L (return below) | Values reported by the brokerage |
| **P&L including dividends** | Unrealized P&L + dividends received **from this stock in this account**. Dividends from the same stock in other accounts aren't mixed in. |
| Weight | Share of market value within this account (or all accounts) |

- **Stock links** — Click a stock code or name to open the web page set in [Stock Links](#13-stock-links) in your browser. The default is the Toss Securities stock page.
- **Sorting** — Click the stock, purchase amount, market value, unrealized P&L or P&L including dividends header. With all accounts, you can also sort by account. Click the small **return** under "Unrealized P&L" to sort by percentage.
- **Sort order** — The default is **largest market value first**. Dollar stocks are compared in won, and go last if no exchange rate is available. Your sort stays when you change brokerage or account.
- **Red badge** — A **purchase caution**: liquidation trading, short-term overheating, investment warning, investment risk, VI triggered or stock warrants, with its period. A Toss API key is required.

### Refresh and market status

- **Automatic** — API-linked accounts (Toss, KIS, NH, Kiwoom, LS and DB Securities) refresh **every minute**. **This pauses when both the Korean and US markets are closed.**
- **Manual** — Click **Refresh**. It works even when markets are closed, once every 10 seconds.
- **Market status** — Shown at the top of the screen, e.g. "Korea regular session · US day market" or "Korea closed".
- **KB Securities** — API-linked accounts are updated in the background when you open the screen.
- **"Couldn't load the US balance, so US stocks were left out of this query"** — Refresh again in a moment. Past records saved on this PC aren't deleted. In the meantime, the dashboard doesn't record that day's net worth.

### Deposit-based invested principal and return

![Holdings — deposit-based invested principal and return (Toss Securities)](images/02-holdings-b.png)

The **Deposit-based invested principal and return** card is above the table. It appears only for **Toss Securities, NH and Kiwoom Securities** accounts.
It compares the money you moved in from and out to your bank (net deposits) with your current account assets (market value + cash). This gives your **actual return and return rate**.
It includes gains locked in by selling, dividends and interest, and taxes and fees. Expand it to see deposits and withdrawals by year.

- **Annualized return (XIRR)** — An annual return that also accounts for **when** you moved money in and out. The card's basic return ignores timing, so it looks low if you recently added a lot.
- **Not counted as principal** — Currency exchange, and deposits tied to a stock such as ETF distributions and foreign tax refunds.
- **Shares transferred in from another brokerage** — **They have no amount, so they aren't counted as principal.** Your return may look larger by that much. The card tells you how many transfers there are.
- **NH** — Deposits and withdrawals in the deposit/withdrawal history count as principal. Only won is counted, and dividend, interest and tax movements are excluded.
- **Accounts without this card** — NH paper trading, KIS, LS Securities, DB Securities and the CSV-managed brokerages (KB, Samsung, Mirae Asset).

### Managing holdings with CSV (Samsung, Mirae Asset, KB, etc.)

The CSV and Google Sheets buttons are in the **Import/Export ▾** ("가져오기·내보내기 ▾") menu at the top right. The Trade History and Dividends screens work the same way.

- **Export CSV (all)** ("CSV 내보내기 (전체)") — Downloads the holdings of every saved brokerage and account in one file. You can edit it and import it again as is.
- **Import CSV** ("CSV 가져오기") — ⚠ For each account in the file, **deletes the existing holdings and replaces them with the file's contents**. Importing the same file several times doesn't create duplicates.
- **Skipped rows** — Rows for accounts linked live through an API aren't imported.
- **Main columns** — `broker, accountId, symbol, quantity, averagePurchasePrice, lastPrice, purchaseAmount, marketValue, profitLossAmount, profitLossRate, commission, tax, currency, market` (+ optional `memo`)
  - Use `memo` to split the same stock into "personal contributions/company contributions", as in an IRP.
  - You can leave out stock names; they're looked up from the stock code.
- **The `'` before text** — In an exported CSV, **text** cells (memo, etc.) starting with `=`, `+`, `-` or `@` get a `'` in front. This keeps Excel and Google Sheets from running them as formulas.
  - Numbers such as negative values stay as they are. The `'` is removed when you import the file back into MyStock.
  - CSV exports of trade history and dividends work the same way.

---

## 5. Returns by Stock

![Returns by stock — investment, market value and dividends combined per stock](images/03-stock-returns.png)

**Returns by Stock** ("종목별 수익") **combines all brokerages and accounts per stock**. One line per stock shows your investment, its market value and the dividends received.

- **Columns** — Quantity, purchase amount (investment), market value, unrealized P&L (return below), cumulative dividends (dividend yield below) and **total return** (total return rate below). Total return is unrealized P&L + dividends.
- **Sorting** — Click the stock, purchase amount, market value, unrealized P&L, cumulative dividends or total return header. Click the small **return, dividend yield or total return rate** under a header to sort by percentage.
- **Always last** — Stocks with no available exchange rate ("Exchange rate not applied", "환율 미적용") and stocks with no investment, so no percentage.
- **Include stocks I no longer hold but that have dividend records** — Choose whether the totals include dividends from stocks you've sold completely. They are included by default. Those stocks are collapsed under the table; click **Expand** ("펼치기") to see them.
- **When some holdings fail to load** — The rest is shown, with a notice at the top saying "Couldn't load …, so it was left out of the totals".

**Why the numbers differ from other screens**

| Screen | Dividends added |
|---|---|
| **Total cumulative dividends** and **Total return** in Returns by Stock | All dividends from the same stock, whichever account received them. Includes stocks you've sold completely by default |
| "Total P&L (including dividends)" on the Dashboard | Only dividends from accounts that hold the stock now |
| "P&L including dividends" in Holdings | Only dividends received in that account |

So the totals here can be larger than on the Dashboard. This is what "different basis from the Dashboard ⓘ" on the card means.

---

## 6. Dividends

![Dividends — yearly summary, monthly chart, totals by brokerage](images/04-dividends.png)

**Dividends** ("배당금") in the sidebar records the **after-tax amount actually received**. The withheld **tax** is recorded separately (pre-tax = dividend + tax). Dividend totals on every screen are after tax.

- **Year** — shows the chosen year's total dividends, total investment, dividend yield, monthly chart and totals by brokerage.
- **Some lookups failed** ("일부 조회 실패") — if a brokerage's Korean or US balance couldn't be fetched, total invested and dividend yield aren't calculated. The brokerages that failed, and why, are listed below the totals.
- **Dollar dividends** — converted to won at **the average exchange rate of the month they were received**. Without a [Korea Eximbank exchange rate API key](#korea-eximbank-exchange-rate-api-key), today's rate is used and a notice appears at the top of the screen.

### Dividend charts and calendar

- **Monthly dividends** — [upcoming dividends](#upcoming-dividends) not yet paid are stacked as **faded bars** on the dividends received (dark bars). The number right above the dark bar is **dividends received**. The faded number at the very top is the **total including expected**. Hover over a bar to see them separately.
- **Expected dividends for the next 12 months** — switch with the **Received / Next 12 months expected** ("받은 배당 / 앞으로 12개월 예상") buttons at the top of the card. It shows monthly estimates up to a year out, with the total and monthly average. Set a **monthly dividend goal** (after tax) to see what % of it the monthly average reaches and how much you're short.
- **Dividend calendar** — shows dividends received (dark dots) and upcoming dividends for the next 12 months (faded dots) on each date, with count and amount. Click a date to see its details. Dates several months out may be off by a day or two. To see them in your phone's calendar, [save them as a file](#adding-dividends-to-your-calendar).
- **Dividend yield by stock** (collapsed card) — dividends received in the last 12 months (pre-tax) divided by **purchase amount** is **YOC** (yield on your own cost). Divided by **market value**, it is the yield at market price. Only stocks you currently hold, across all accounts, are listed. The **growth rate** against the 12 months before also rises if you increased your quantity.
- **Dividend growth** ("배당 성장", collapsed card) — how the **dividend per share** of your holdings changed from year to year. See [below](#dividend-growth).

Expected amounts in the charts are **after-tax estimates** and need a KIS API key.

- **Tax** — confirmed items have their actual tax subtracted. Expected and estimated items assume 15.4% for Korea and 15% for the US. Domestic dividends in accounts set to **ISA, pension savings or IRP** in Settings have no withholding, so they stay pre-tax.
- **Next 12 months** — estimated from past schedules and the quantity you hold now. The figures change if dividend policies change.

### Dividend growth

Click **Expand** ("펼치기") on the **Dividend growth** ("배당 성장") card to compare the dividend per share of your holdings year by year. It needs a KIS API key. The first time takes up to tens of seconds, depending on how many stocks you hold.

| Column | Meaning |
|---|---|
| **Dividend per share** ("주당 배당") | Total per share for last year and the year before (pre-tax, in the stock's own currency) |
| **Year on year** ("전년 대비") | Change between those two years. **Lower than the year before** ("앞 해보다 적음") is added if last year was lower |
| **Years without a cut** ("줄지 않은 해") | Years in a row the dividend per share didn't fall. **Or more** ("이상") means earlier years can't be compared, so it may be longer |
| **Annual average** ("연평균") | Compound annual change over the last 5 and 3 years. With less than 5 years, the period that can be compared |
| **This year** | Total and number of payments so far. The year isn't over, so it isn't compared |

- **By year** ("연도별") — click it next to a stock to see each year's amount, number of payments and change.
- **A year** — dividends with a record date from January to December. A dividend paid the following year still counts in the year of its record date.
- **All holdings** ("보유 종목 전체") — last year's year-on-year change, with each stock counted by its expected dividends for the next 12 months (pre-tax). It is roughly how much your total dividends would have changed if you had held today's quantities in both years. Exchange-rate changes aren't included.
  - It shows how many stocks were included and why others were left out.
  - ⚠ Stocks that couldn't be compared, such as those with a **sharp change per payment**, aren't in this figure. Large cuts or raises are left out, so the real change may differ.
- **Weekly payers** — they pay 52 or 53 times a year depending on the calendar, so years are compared by **average payment × 52**. When the counts differ, the change is slightly different from what the totals in the table give.
- **History** — up to six completed years are fetched. Years KIS has no data for aren't shown. Each stock is fetched again every 7 days, or daily while a dividend amount is undecided or its history is empty. If past dividends are missing from newly fetched data, the earlier history stays.
- **Hide amounts** — dividends per share are public, so they stay visible.

In these cases the years aren't compared and the reason is shown.

| Label | Meaning |
|---|---|
| **Different number of payments** ("지급 횟수 다름") | The payment schedule changed, a payment moved across the year end, or only part of the data is available |
| **Split or bonus issue** ("분할·무상증자") | The number of shares changed, so per-share amounts can't be compared as they are |
| **Record date moved** ("기준일 이동") | The number of payments is the same, but a record date moved by more than 45 days, such as when the final dividend moved into the next year and an interim dividend was added |
| **Sharp change per payment** ("회당 금액 급변") | The amount per payment rose or fell by 1.5 times or more and stayed there, which can't be told apart from a split |
| **Possible special dividend** ("특별배당 가능성") | There was a special dividend, or one unusually large payment in only one of the years |
| **Amount undecided** ("금액 미정") | The amount isn't set yet. If that is last year, the year before is used as the base |
| **Amount not confirmed** ("금액 확인 안 됨") | There is still no amount more than 200 days after the record date. No dividend may have been paid |
| **Year without records** ("배당 기록 없는 해") | It isn't known whether no dividend was paid or the data is missing |
| **More than one amount** ("금액이 둘 이상") | Different amounts are listed for the same record date |
| **Not enough years** ("비교할 해 부족") | Only one completed year, or none (such as a newly listed stock) |

⚠ Per-share amounts aren't adjusted for splits. Small bonus issues and stock dividends can't be detected and may look like a decrease. Special dividends that are less than about 1.7 times the usual payment can't be detected either, and may look like a raise that year and a decrease the next.

### Importing dividends by brokerage

For Toss, KIS, NH, Kiwoom, LS and DB Securities, once an API key is registered, dividend records are **matched to what the API reports** each time you open this screen. To match them right away, click **Sync dividends** ("배당 동기화") above the list.

| Brokerage | Imported automatically | Notes |
|---|---|---|
| **Toss Securities** | Regular dividends, domestic ETF distributions, foreign tax refunds | The date is the deposit date in the Toss Securities app. US dividends are already net of local tax, so the tax column is 0 |
| **KIS** | Domestic dividends, ETF distributions | **Record dollar dividends yourself.** The date is the cash payment date, and dividends appear only after it has passed |
| **NH** | Domestic dividends, ETF distributions, US stock dividends (dollars) | Real accounts only (no paper trading). ⚠ Not yet verified with real dividend data; if amounts differ from the brokerage app, please let us know |
| **Kiwoom Securities** | Dividends and distributions (won), US stock dividends (dollars) | ⚠ Not yet confirmed with real data |
| **LS Securities** | Dividends and distributions (won) | **Record dollar dividends yourself.** ⚠ Not yet confirmed with real data |
| **DB Securities** | Domestic dividends and distributions (won), US stock dividends net of withholding tax (dollars) | ⚠ Not yet confirmed with real data |
| **KB, Samsung, Mirae Asset** | None (no lookup API) | **Record all dividends yourself.** Tax is optional |

- **API-linked records** — marked "API-linked" ("API 연동") in the list. You can't add, edit or delete them by hand, and CSV and Google Sheets imports [skip them](#adding-a-dividend-record). ⚠ Memos you add yourself disappear on sync.
- **Recording dollar dividends** — in Add dividend record, choose "한국투자증권 (달러 배당만)" (KIS, dollar dividends only) or "LS증권 (달러 배당만)" (LS Securities, dollar dividends only). The currency is then fixed to dollars. You can edit these records, and sync doesn't delete them.
- **Foreign tax refunds** — tax withheld from US ETF dividends and refunded the following year. The memo reads "외화세금환급" (foreign tax refund).
- **Preferred shares** — brokerages report these dividends under the common share's code. If you have buy/sell records for the preferred share, they're saved under its own code.

### Upcoming dividends

![Dividends — upcoming dividends](images/04-dividends-c.png)

Shows scheduled Korean and US dividends in **pre-tax** amounts (US dividends are before the 15% local withholding).

**A KIS API key is required.** Even without a KIS account, the key alone shows holdings from other brokerages too. Without a key, you see "Register a KIS key in Settings → Register API key".

| Type | Meaning | Shown |
|---|---|---|
| **Confirmed** ("확정") | Scheduled dividends allocated to your KIS account (tax included exactly). The per-share amount is derived from the allocated amount and the quantity held on the record date | Next 120 days |
| **Expected** ("예상") | Announced per-share dividend × the quantity you hold now | Payable this month |
| **Estimated** ("추정") | The next dividend of a regular payer, estimated from past schedules | Payable this month |

- **To receive it** — you must hold the stock through the record date. If the payment date isn't set yet, it shows "TBD" ("미정").
- **Last day to buy** — buy by this day to receive the dividend. It appears in the date column as **매수 …까지** ("buy by …").
  - Dividends paid next month or later, or with no payment date yet, are listed separately under **매수 기한이 남은 배당** ("Still time to buy"), below the main list. An example is a dividend with a late-December record date that's paid the following April.
  - That table is in order of the last day to buy and covers holdings only. It adds nothing to the totals, the 12-month forecast or the dividend calendar.
  - For Korea it's 2 trading days before the record date. For the US it's the trading day before the ex-dividend date (US date).
  - It appears only when the record date has been announced. **무렵** ("around") is added when market holidays or the ex-dividend date can't be confirmed.
- **Order** — by payment date, then brokerage → account within the same day. A **bold blue line** marks each change of payment date.
- **Combined lines** — same-day dividends are combined even if you split a stock in one account by memo (personal/company contributions in an IRP, etc.). Different payment dates, as with weekly-distribution ETFs, are listed separately.
- **When items drop off** — they stay through the payment date, marked **Paid today** ("오늘 지급"), and drop off the next day. If a dividend for the same account and stock is recorded within 3 days either side of the payment date, the item leaves the list and chart right away.
- **Holdings not counted** — records of brokerages whose API key you deleted, and of the previous account after you change a key. Except for KIS, the latter applies once the account list has been fetched with the new key.

#### How expected and estimated amounts are calculated

| Item | Korea | US |
|---|---|---|
| **Covers** | Domestic holdings at every brokerage, such as Toss and KB | US holdings at every brokerage, such as Toss and Kiwoom. Shown in dollars in a separate **Overseas (US)** ("해외 (미국)") table with its own total |
| **Expected** | Per-share dividend from the Korea Securities Depository (KSD) schedule | Announced schedule (record date, payment date) with the per-share dividend (dollars) registered with KIS |
| **Estimated when** | A weekly, monthly or quarterly payer has no next schedule yet. Monthly-distribution ETFs are posted only a few days before the record date | Announced but the amount isn't registered yet (usually until a few days before the record date). Weekly-distribution ETFs are also estimated continuing at 7-day intervals |
| **Holidays reflected** | Lunar New Year, Chuseok, substitute holidays, Workers' Day, year-end closure. Election days and temporary holidays only once they're set | Regular market holidays (Thanksgiving, Christmas, etc.). Unscheduled closures such as national days of mourning aren't known, so dates may be off by a day |

- **Estimated amount** — the **median** per-share amount of the last 3 payments. A one-off spike is filtered out. If the distribution changes, the estimate follows from the second payment after the change.
- **Estimated dates in Korea** — based on the past year's schedule. A record date on a weekend or holiday moves to the previous business day, and the payment date is some business days after it. They may differ from the actual announcement. When KSD posts the schedule, the item becomes expected.

#### Schedule updates

- **Once a day** — the dividend schedule is fetched and saved. The first time you open the screen after the date changes, yesterday's schedule shows first and is then replaced. Meanwhile the card header shows when the data was fetched, such as "As of 11-16 09:12 · updating…" ("기준 11-16 09:12 · 갱신 중…").
- **If part of it fails** — Opening this screen 10–30 minutes later fetches only what failed. The "기준" (as of) time stays as it was until everything has arrived. A stock that fails three times in a row (for example a fund code with no schedule) is named on the card and tried again once a day.
- **Reflected immediately** — quantities bought or sold that day and newly bought stocks.
- **Refresh** — click to fetch again now. The very first time, with no saved schedule, it takes tens of seconds depending on how many stocks you hold.

### Adding dividends to your calendar

Save upcoming dividends as a calendar file (`.ics`) to see them in the calendar on your phone or computer. Like [upcoming dividends](#upcoming-dividends), this needs a KIS API key.

1. On the **Dividend calendar** ("배당 달력") card, click **Save as calendar file** ("캘린더 파일로 저장").
2. Choose what to include and click **Save .ics file** (".ics 파일 저장").
3. Import the saved file in your calendar app.

| Option | Events included |
|---|---|
| **Payment date** ("지급일") | Dividend payment dates for the next 12 months. Unless the dividend is **confirmed**, the title ends with **(예상)** (expected) |
| **Last day to buy** ("마지막 매수일") | Only dividends whose record date has been announced. If the date couldn't be confirmed, the title says **무렵 (예상)** (around, expected). US stocks are marked **(미국 날짜)** (US date) |
| **Include amounts and quantities** ("금액·수량도 넣기") | Pre-tax amount, quantity and per-share dividend in the event description. Off at first, and off again the next time you open the app |

- **Privacy** — calendars usually sync to a cloud. Stock names and codes are always included. Account numbers and brokerage names never are. While [Hide amounts](#hide-amounts-h) is on, amounts and quantities can't be included.
- **Several accounts** — the same dividend becomes one event. Amounts and quantities are totals.
- **What's left out** — dividends you already received. An announced dividend with no payment date yet gets no payment event, and you're told how many there are after saving. Korean dividends are counted for up to 130 days after the record date.
- **If a ⚠ notice appears** — the file was made before the whole dividend schedule had arrived. Save it again later.

#### Importing into a calendar app

It's best to create a new calendar just for dividends and import into it. That makes it easy to remove everything later.

- **Google Calendar** — use a web browser on a computer. In **Settings → Import & export**, choose the file and a calendar, then click **Import** ([Google Help](https://support.google.com/calendar/answer/37118?hl=en)).
- **Calendar on Mac** — choose **File → Import**, select the file, then the calendar to add it to ([Apple guide](https://support.apple.com/guide/calendar/import-or-export-calendars-icl1023/mac)).
- **iPhone** — email the file to yourself and import it from the **Mail** app on the iPhone ([Apple guide](https://support.apple.com/guide/iphone/set-up-mail-contacts-and-calendar-accounts-ipha0d932e96/ios)).

#### When the schedule changes

The file holds the schedule as of when you saved it and doesn't update itself. To see a new schedule, save and import again.

- **The same dividend** — keeps the same identifier each time you save, usually even when an estimate becomes an announcement or a weekend or holiday moves the record date by a few days. Whether that updates the existing event or adds another one is up to the calendar app.
- **When the identifier changes** — in these cases the same dividend may come in as a new event.
  - The record date moves across the line between the 24th and the 25th. One period runs from the 25th to the 24th of the next month.
  - A weekly payer's record date moves four or more days from its usual weekday, or its weekday or frequency changes.
  - A period has two dividends (regular and special) and one of them passes or is newly added.
- **Events that disappeared** — cancelled dividends and stocks you sold may stay in your calendar even after you import a new file.
- **The sure way** — delete the dividend calendar, create a new one and import the new file.

### Adding a dividend record

![Dividends — adding a dividend record and the list](images/04-dividends-b.png)

1. Click **+ Add dividend record manually** ("+ 배당 기록 직접 추가") above the list. **Close** ("닫기") collapses the form again.
2. Choose a brokerage and enter the **account (optional)**.
3. Enter the **stock code** and the stock name fills in automatically. If it isn't found, type it yourself.
4. Enter the currency (KRW/USD), dividend amount, payment date and memo, then add it.

Enter the account so the dividend counts toward that account's "P&L including dividends" on the Holdings screen. If left empty, it counts only when that brokerage has just one account.

#### Dividend list and CSV

- **List columns** — payment date, account (brokerage below), stock, dividend (after tax, withheld tax below) and memo.
- **Sorting** — click the payment date, stock or dividend header. The default is most recent payment date first. Dollar dividends are compared at the payment month's exchange rate.
- **Editing** — only records you entered yourself can be changed, with **Edit** ("수정") at the end of the row.
- **Refresh all stock names** ("종목명 일괄 갱신") — refills the stock names of saved records with their latest names.
- **CSV export/import** — columns are `broker, accountId, symbol, currency, amount, paidDate, memo` (+ optional `tax`). `amount` is after tax.

CSV import **adds to** your existing records.

- **Records you already have** — rows with the same account, stock, payment date, amount and tax are skipped, and you're told how many. Importing the same file again doesn't create duplicates.
- **Rows you changed** — a row with a changed amount or date is added as a new record. Delete the old record from the list.
- **Rows where only the memo changed** — nothing changes. Edit the memo with **Edit** ("수정") in the list.

Rows that sync fills in are also skipped.

| Brokerage | Won rows | Dollar rows |
|---|---|---|
| Toss, NH, Kiwoom, DB Securities with a registered API key | Skipped | Skipped |
| KIS, LS Securities with a registered API key | Skipped | Imported |
| KB, Samsung, Mirae Asset, and brokerages without a registered key | Imported | Imported |

---

## 7. Trade History

![Trade history — summary cards and monthly buy/sell chart](images/05-trades.png)

In **Trade History** ("매매내역") in the sidebar, choose a **brokerage** (or **All** ("전체")), account, view (yearly/monthly) and year. The top cards show total buy and sell amounts and the number of buys and sells.

- **Monthly buys/sells** — won and dollars are drawn separately, one above the other. When bars are thin (as in the monthly view), amounts are omitted, so hover over a bar to see them.
- **US stocks** — KIS (by local order date, in dollars) and NH import domestic and US executions together.
- **NH paper-trading accounts** — shown only when you choose that account. They aren't included in the "All" view or in realized gains.
- **"All" view** — based on the trade history saved on this computer. For API-linked brokerages (Toss, KIS, NH, Kiwoom, LS and DB Securities), only years you've looked up, plus the previous year (filled in automatically), appear.
- **Last trades of the previous year** — when you open this screen, the previous year's trades are fetched in the background: once a day through January 7, then only once more. For KB Securities' API-linked account, this happens once per app start, when you choose that account or "All". If they can't be fetched, a notice appears at the top.
- **When US trades can't be fetched** — only domestic trades are listed and a notice appears at the top. Saved records are not deleted.

![Trade history — add trade form and trade list](images/05-trades-b.png)

- **List columns** — date, account (All view only, brokerage below), stock, type, quantity × price (price below) and executed amount.
- **Executed amount** — quantity × price **plus fees and taxes**. The included fees and taxes are in small text below.
- **Sorting** — click the date, stock or executed amount header. The default is most recent first.
- **Edit/delete** — only for rows of CSV-managed accounts (KB, Samsung, Mirae Asset). Rows from API-linked brokerages and **KB Securities API-linked accounts** are synced, so they have no buttons. Deleting asks once more, and if it fails, the reason appears above the table (the same goes for dividend records).
- **Import CSV** — columns are `broker, accountId, symbol, name, side, quantity, price, amount, currency, executedAt, commission, tax` (+ optional `id`). `id` prevents duplicates when you import the same trades again. If you copy a row together with its `id` and edit it, the copy is saved with a new `id`. Export again before editing the file further.

**To add a trade for a CSV-managed account (KB, Samsung, Mirae Asset)**, click **+ Add trade manually** ("+ 매매내역 직접 추가").

- **Executed amount** — calculated automatically from the quantity and price.
- **Account** — choose an account you already use at that brokerage. Accounts that appear only in holdings, dividend records or account nicknames are offered too.
- **Typing an account number** — even without hyphens, if exactly one existing account has the same digits, the trade goes into it. Different digits are saved as a new account, and a message says so.
- **After adding** — if you're viewing that brokerage, the list switches to the account you added to. A message below the form says where the trade went and, if the list doesn't show it, what to choose.
- **Two identical executions** — if two trades had the same day, quantity and price, add it twice. They're saved as two trades.

**If KIS domestic trades look like they're missing**, choose that brokerage and year again. The missing executions are filled in. Up to v1.6.0, trades executed on different days under the same order number could overwrite each other. From v1.6.1 they're also told apart by order date.

### Regular investment plans

In the **Regular investment plan** ("적립식 계획") card at the top of the Trade History screen, enter a stock code, monthly amount and start month. The plan is compared with your actual buys across all accounts, month by month.

- **Status** — **Met** ("달성", 95% or more of the plan), **Short** ("부족"), **Missed** ("누락") and **In progress** ("진행 중", this month). A month that can't be judged because a dollar buy has no exchange rate shows **No exchange rate** ("환율 미적용") and is left out of the totals.
- **Also shown** — the amount bought each month, total and achievement rate through last month, consecutive months met, and the amount left this month.
- **For accurate results** — your trade history must be collected in the app. Brokerage API accounts build it up once you've looked up that period on the Trade History screen.
- **Dollar buys** — converted at that month's average exchange rate.

---

## 8. Realized Gains

![Realized gains — realized gains on overseas/domestic listed stocks and estimated tax](images/06-realized-gains.png)

**Realized Gains** ("실현손익") in the sidebar calculates realized gains on sales using the **moving average method**. ⚠ These are **estimates for reference only**. For actual tax filing, check the official documents issued by your brokerage. The shortcuts at the top of the screen jump to the card you want.

- **Realized gains on overseas-listed stocks (regular accounts)** — shown with **estimated tax** (22% after the ₩2.5 million basic deduction). ⚠ Years are split by **trade date**. Tax follows the settlement date, so a year-end sale may belong to the next year.
- **Sales excluded from the 22% calculation** — domestically listed stocks and sales in ISA, pension savings and IRP accounts are shown separately. Set an account's tax type in [Settings](#2-connecting-your-brokerages-settings).
- **Exchange rate** — with a Korea Eximbank exchange rate API key, **that month's average rate** is used, not the rate on the trade date.
- **Dividend income** — shown separately from capital gains, with its ratio to the comprehensive financial income taxation threshold (₩20 million a year). The total is after tax; the ratio and the amount left are pre-tax, adding the tax you recorded.
- **Sales with no buy record** — left out of the calculation because their cost is unknown.
- **Sales table** — acquisition cost is under the sale amount, and return is under P&L. Sort by date, stock, sale amount, P&L or return. The total is at the bottom.

### Overseas stock tax filing data

Lists your sales of foreign-listed stocks line by line and exports them to CSV, so you can copy them into the capital gains tax return in May. ⚠ This is **reference material**, not tax advice. Always check it against the official capital gains statement from your brokerage.

1. Add your Korea Eximbank exchange rate key in [Settings](#2-connecting-your-brokerages-settings). Without a key, nothing is calculated.
2. In Trade History, open every year from the first year you bought through **this year**. If you stop at the year you sold, later trades are missing, the quantity no longer matches your holdings, and correct sales drop out of the totals.
3. Refresh the Holdings screen. The app compares the quantity counted from trades with your current holdings.
4. In the **해외주식 양도세 신고 자료** (tax filing data) card on the Realized Gains screen, pick a year and click **신고 자료 만들기** (create filing data).
5. For each brokerage, pick the cost method: **선입선출** (first-in, first-out) or **이동평균** (moving average). It must match the method in the brokerage's statement. The initial value is first-in, first-out, the default rule.
6. Read the notices above the totals and the remarks on each line, then click **CSV 내보내기** (export CSV).

- **What's included** — foreign-listed stocks in general accounts. All brokerages are combined, and cost is tracked separately for each brokerage account.
- **Year** — by **settlement date**, not trade date. That's why the numbers differ from the estimate card above.
- **Settlement date** — if the brokerage reported one, it is used as is and marked **증권사 결제일** (from the brokerage). Otherwise it is estimated and marked **추정** (estimate): the Korean business day after US settlement (the business day after the trade, two business days after for trades before May 28, 2024, three for trades before September 5, 2017). For Toss Securities, the US trade date comes from the fill time.
- **Filling in Toss fill times** — trades fetched earlier have no fill time. When the card names some years, open those years again in Trade History for each Toss account. Once is enough.
- **결제일·환율이 하루 다를 수 있음** (settlement date and rate may be a day off) — a trade with no fill time whose date is a Korean date, or whose date basis isn't known. Korea Investment & Securities uses US dates, so it doesn't get this remark.
- **Exchange rate** — the base rate on the settlement date of each buy and each sale. Monthly averages and today's rate are never used instead. If no rate was published on an estimated date, the next day with a rate becomes the settlement date. If none was published on a date the brokerage gave, the last rate before it is used. Both are noted in the remarks.
- **Necessary expenses** — fees and taxes for buying and selling. When no fee is recorded, as with US trades from Korea Investment & Securities and NH, the remarks say so and a notice above the totals counts them. The gain is then larger than it really is.
- **귀속 연도 확인 필요** (check the tax year) — sales around year-end whose year depends on the settlement date. Check that date in your brokerage's transaction history. Sales counted in the next year are listed separately and left out of the totals.
- **같은 날 매매 순서 확인 필요** (check the same-day order) — trades with a Toss fill time are counted in that order. For trades without a time, this marks sales whose cost depends on the order of several trades on one day. They are in the totals.
- **보유 수량과 맞는지 확인하지 못함** (not checked against holdings) — holdings couldn't be loaded, that account shows no holdings at all, or later trades of the same stock don't match your holdings. These sales are in the totals.
- **Sales that can't be calculated** — listed separately with the reason and left out of the totals.
  - Not enough buy records, or a quantity that doesn't match your current holdings — first check that you collected trades from the first buy through this year and refreshed Holdings. It can also be a stock split, a reverse split or a transfer in.
  - Shares received at zero cost, no exchange rate, or not settled yet.
  - Foreign stocks recorded in won or in a currency other than US dollars.
- **Before you pick moving average** — pick it only if that brokerage calculates with it. A 2010 National Tax Service reply also required that you bought for trading or short-term investment and that the brokerage uses the method every year. Whether those conditions still apply is not confirmed.
- **Shares moved from another brokerage** — the original purchase price must be used, but the app doesn't know it. Follow the brokerage's statement.
- **Different from the tax form** — the form asks for the ISIN instead of the ticker. The app doesn't know the ISIN, so look it up in your brokerage's statement.

### Year-end tax helper

This card ("연말 절세 도우미") is at the top of the screen. It covers only overseas-listed holdings in regular accounts, and shows this year's realized gains and estimated tax.

- **Gain you can still realize tax-free** — what's left of the ₩2.5 million deduction.
- **Tax saved by selling all** — if you sold every stock with an unrealized loss. Unrealized P&L is an approximation at today's exchange rate. Without an exchange rate, it shows "환율 미적용" (no rate applied).
- **Also shown** — candidate stocks with losses and gains, and financial income (dividends) relative to ₩20 million.
- ⚠ **When to sell** — tax is **based on the settlement date**. Sell a few days before the last trading day of the year for it to count in that year. Check your brokerage's notices.

### Separate taxation of high-dividend companies

This card ("고배당기업 배당 분리과세") compares the tax on dividends from high-dividend companies when taxed separately and when combined with other income. It covers only dividends received in 2026–2029. ⚠ It is an estimate for reference.

1. Check on the Korea Exchange disclosure site (KIND) that the company disclosed it is a high-dividend company. The app can't know this.
2. Mark the stock in the table. Mark it again for each year.
3. If dividends exceed ₩20 million, enter your **other comprehensive income tax base** ("다른 종합소득 과세표준", excluding interest and dividends). Without it, nothing is compared.

- **You must apply** — submit the separate-taxation form with your comprehensive income tax return in May of the next year.
- **Rates** — 14% up to ₩20 million, 20% up to ₩300 million, 25% up to ₩5 billion, 30% above, plus 10% local income tax.
- **Dividends of ₩20 million or less** — applying makes practically no difference.
- **Can't be marked** — foreign stocks, ETFs and REITs. They still count toward total dividends. ETFs and REITs are guessed from their names.
- **Left out entirely** — dividends in ISA and pension accounts.
- **Dollar dividends with no exchange rate** — if there are any, total dividends are unknown, so nothing is compared.
- **Not in the calculation** — interest income, unused income deductions, other credits such as the foreign tax credit, and health insurance premiums. Dividends paid out of capital reserves are counted as taxable.
- **Storage** — marks and the tax base are included in data backups, not in the phone sheet or phone file.

### ISA and pension limits

Accounts whose tax type is set to ISA, pension savings or IRP in Settings appear here. Brokerage APIs don't provide this year's **contributions**, so you enter them yourself.

- **ISA** — shows how much of the **tax-free limit** (₩2 million general type, ₩4 million low-income type) your net gain uses. If exceeded, the estimated tax is the excess × 9.9%. Choose the type and **opening date** in the table.
- **ISA net gain** — taxable trading P&L plus dividends (pre-tax) since the opening date. "If you closed it now" also adds unrealized P&L you haven't sold yet.
  - **Domestically listed stocks** — gains aren't taxable, so they are left out; losses are included. The table shows the amount left out.
  - ⚠ **Domestic equity ETFs** — most of their trading P&L isn't taxable, but the app can't tell them from other ETFs and includes all of it. Net gain and tax may be higher than they really are after gains, and lower after losses. ETFs and REITs are guessed from their names.
- **Pension savings and IRP** — enter contributions for each account to see the amount eligible for the tax credit, how much more you can contribute, and the expected credit. The eligible amount is up to ₩6 million for pension savings and ₩9 million combined with IRP. The rate is 16.5% if total salary is ₩55 million or less, 13.2% above that. From 2027, IRP contributions by young people get 16.5% regardless of income; the expected credit doesn't reflect this separately.
- **ISA contribution limit** — enter the opening date and each year's contributions to see the carried-over part, how much more you can contribute this year, and what's left of the total cap. Without an opening date, only the annual limit is shown.
  - The limit is ₩20 million × (1 + years since opening, up to 4) − contributions so far, up to ₩100 million in total.
  - ⚠ Years without an entry count as **₩0**, and contributions entered for years before the opening year are ignored. Years since opening are counted by calendar year, as brokerages describe it. Check the limit in your brokerage's app before contributing.
- **Productive-finance ISA** ("생산적금융 ISA") — a new ISA that the law allows from January 1, 2027. The actual sales start date is not confirmed. Set the tax type to ISA in Settings, then choose **생산적금융** as the type in the table.
  - Interest and dividends are fully tax-exempt, so there is no tax-free limit and no tax on an excess. The contract runs 3 years or more.
  - The contribution limit is ₩20 million × (1 + years, up to 9) − contributions, ₩200 million in total. It is per person, so the app adds up all productive-finance ISAs it knows.
  - It can hold only domestic assets such as domestically listed stocks and domestic equity funds. The youth income deduction (10% of contributions, up to ₩2 million a year, with income conditions) is not calculated.
- **Changing the limits** — if the tax law changes, edit them yourself. The defaults are checked against the law effective January 1, 2027.

### Price after selling

Compares the price you sold at with the current price for each stock sold that year. It needs a Toss Securities or KIS API key.

1. Pick the year and brokerage in the overseas capital gains card.
2. Click **펼치기** (expand) on the **판 뒤 주가** (price after selling) card. Quotes are fetched only when you open it.
3. Read the summary line for how many stocks were compared and why others were left out.
4. Click stock, sale date, change since the sale or difference to sort.

- **판 평균가** (average sale price) — weighted by quantity if you sold in several trades that year. All accounts are combined.
- **금액 차이** (difference) — (current price − average sale price) × quantity sold. It isn't a real gain or loss, so gain/loss colors aren't used.
- **Difference in won** — the dollar difference times the **applied exchange rate** (적용 환율): your manual rate in Settings, or the live rate if there is none. Currency moves since the sale aren't included.
- **Not included** — dividends missed since the sale, fees and taxes, and what you did with the money.
- **판 뒤 다시 샀음** (bought again) — there is a buy of the same stock from the day after the first sale. The difference still uses the quantity sold.
- **액면분할이 있었는지 확인** (check for a stock split) — the price doesn't run continuously from the sale to now. No difference is shown and the stock is left out of the total. Check your brokerage's app or company filings.
  - With a Toss Securities key, daily prices are checked. A stock is marked if it moved more than about 30% in a day (Korea), or fell more than 40% or rose more than 70% in a day (US). A real large move can be marked too.
  - ⚠ Splits with a small ratio and bonus issues can be missed. For example, a 3-for-2 split of a US stock isn't caught.
- **분할 확인 못 함** (split not checked) — there were no daily prices to check. This happens with only a KIS key, or about two and a half years after the sale. The stock isn't compared if the current price is below 0.55 times or above 1.8 times the sale price.
- **현재가를 받지 못함** (no current price) — the stock may have been delisted or its ticker changed.
- **이번에 조회하지 못함** (not looked up this time) — the brokerage lookup stopped partway, so it isn't known whether there is a price. Click **시세 다시 받기** (fetch quotes again).
- **최근 2주 동안 거래 없음** (no trades in the last two weeks) — trading may be halted. KIS quotes have no trade time, so halted stocks can't be detected there.
- **When quotes were fetched** — shown under the table. If the card is open when you come back to this screen, quotes older than 5 minutes are fetched again.
- **Paper-trading accounts** — not included.

### Comparing with official brokerage figures

![Realized gains — comparison with KIS's official realized gains](images/06-realized-gains-b.png)

For that year's sales, the brokerage's own realized gains are shown side by side with the app's estimate. If the difference is large, your trade history is incomplete or the cost basis differs, so go by the brokerage's numbers.

| Card (each needs that brokerage's API key) | Domestic sales | Notes |
|---|---|---|
| **Compare with KIS official realized gains** | Per stock. Always shown | Net of fees and taxes |
| **Compare with NH official realized gains** | Total per stock over the period | Real accounts only. Uses assumed fee rates, so it can differ slightly from the actual figures |
| **Compare with Kiwoom official realized gains** | Per sale | |

US sales are compared only if you have dollar sales at that brokerage that year. The brokerage's figures are also converted to won.

---

## 9. Analysis

![Analysis — performance against benchmarks and risk metrics](images/12-analysis.png)

Check your portfolio by the numbers in **Analysis** ("분석") in the sidebar. It uses the same data as the dashboard (all brokerages and accounts). The shortcuts at the top of the screen jump to the card you want.

### Performance vs. benchmarks

Compares your 1-, 3- and 6-month and year-to-date returns with **KOSPI, KOSDAQ, S&P 500 (SPY) and Nasdaq-100 (QQQ)**.

- **Your return** — the same monthly approximation as the dashboard's "Monthly return — compared with indices", excluding new money. The last 12 months are recalculated from the trade history of your current holdings, so stocks you've sold completely are left out (the time-weighted return below includes them).
- **S&P 500 and Nasdaq-100** — dollar-based ETF returns. The exchange rate isn't reflected.

### Time-weighted return (including stocks you've sold)

Shows **how much the stocks you picked rose**, without the effect of adding or taking out money ("시간가중 수익률"). Stocks you've sold completely count too. The [deposit-based annualized return (XIRR)](#deposit-based-invested-principal-and-return) is the return on your own money, including when and how much you moved, so the two differ.

1. Choose a period: **12 months, this year, 3 years or all** ("12개월·올해·3년·전체"). A period you open for the first time takes a while, because month-end closes and exchange rates are downloaded.
2. Turn off **Include dividends** ("배당 포함") to see the price-only return. Dividends are after tax.
3. Expand **Stocks left out** ("계산에서 뺀 종목") and **Monthly table** ("달별 표") to check the basis.

- **An estimate** — uses the actual month-end close (not adjusted prices) and your trade prices. Prices on the days in between are assumed to change at a steady rate, and daily returns are multiplied together. A month can be less accurate when a large amount moved on a day when other stocks' prices were estimated; the card names those months.
- **Dividends** — counted on the day they were paid. A dividend above 10% of what you held that day may belong to shares you had already sold. It then goes on the nearest earlier day, within 180 days, when it was 10% or less. If there is no such day, it stays on the payment day for a stock you still hold, or goes on the day you held the most for a stock you've sold completely. If the day is before the chosen period, the dividend is left out and the count is shown.
- **Buys at a price of 0** — treated as a stock split or bonus issue if the price fell in line with the added shares. Otherwise they count as money coming in at that day's market price, and the card names the stocks. A bonus issue with a very small ratio may not be recognized.
- **Annualized** ("연환산") — shown only for periods of a year (365 days) or longer. Months with no holdings count toward the period, which lowers it. "12 months" runs through the current month, so it is usually slightly under a year.
- **What's included** — stocks and ETFs only, not the cash in your accounts. Recorded fees and taxes are deducted.
- **Dollar stocks** — converted at the month-end and trade-date rates, so currency moves are part of the return. Without a [Korea Eximbank exchange rate API key](#korea-eximbank-exchange-rate-api-key), dollar stocks are left out.
- **Indices** — KOSPI is compared for up to the last 5 years. The S&P 500 is SPY converted to won; without exchange rates it is labeled as dollar-based. Indices don't include dividends. If you first bought mid-month, only your return starts on that day; the index covers the whole month.
- **Months that couldn't be calculated** — if only some exchange rates arrived, that month is left blank and no cumulative return is shown. Click **Download missing data again** ("못 받은 자료 다시 받기"). With many dollar trades, the "전체" (all) period can use up the Korea Eximbank daily request limit. Rates already received are saved, so click again the next day to continue.

| Why it was left out | What to do |
|---|---|
| Quantity differs from holdings, or more sold than bought | Look up earlier years on the Trades screen. Stocks transferred in or split can't be calculated. |
| No saved trade history | For CSV brokerages, import the trade history. |
| No month-end close | A Toss Securities key is needed. Delisted stocks may have no close. |
| Trade prices and closes differ by a split ratio | Treated as a split after you sold. Large moves that don't look like a split stay in, and the card names the stocks. |
| No dollar exchange rate | Enter a Korea Eximbank exchange rate API key. |

### Profit contribution

Shows **which stocks made or lost money, and how much**, in won over the chosen period ("수익 기여도"). Stocks you've sold completely count too.

1. Choose a period: **12 months, this year, 3 years or all** ("12개월·올해·3년·전체"). The [time-weighted return](#time-weighted-return-including-stocks-youve-sold) card just above switches with it.
2. Read each stock's profit and contribution in the table. The 10 largest amounts come first, and the rest are grouped in one row. Click **Show all N stocks** ("전체 N종목 보기") to expand them.
3. Expand **Stocks left out** ("계산에서 뺀 종목") to see what is missing and why. Their profit isn't in the total.

- **Profit** ("수익") — end value − start value − purchases + sales + dividends. The rows add up exactly to the total.
- **Start value** ("처음 평가") — market value on the day before the period begins. For this year, that is the last day of last year.
- **Fees and taxes** — added to purchases and taken off sales. Dividends are after tax.
- **Contribution (%p)** ("기여도") — profit divided by the average amount invested per day. Only days when you held stocks count. It includes the effect of adding or taking out money, so the total differs from the time-weighted return.
- **Price and currency** ("가격·환율") — your dollar profit converted at the period-end rate is the price part, and the rest is the currency part. For a stock you've sold completely, the rate on the last sale date is used. Won stocks have a currency part of ₩0.
- **Same stock** — combined into one row across accounts. If only some accounts could be calculated, the row says "일부 계좌 빠짐" (some accounts left out).
- **Stocks left out** — the same rules as the time-weighted return. A stock is also left out here if any dollar rate it needs is missing. Click **Download missing data again** ("못 받은 자료 다시 받기").

### Risk metrics

Shows annualized **volatility**, **maximum drawdown (MDD)**, **beta and correlation** against KOSPI, and the best/worst months. With only 12 months of monthly data, these are for reference.

- **Volatility by stock** — compares your top 6 holdings by value, using month-end closing prices for the last 12 months.
- **Correlation between stocks** — how much two stocks moved together each month (−1 to 1). 1 means identically, near 0 unrelated, and negative opposite. The diagonal is each stock with itself.
- **"High"** ("높음", 0.7 or higher, in bold) — the two move almost together, so holding both doesn't spread your risk much.
- **Truncated stock names** — hover to see the full name and code.

### Portfolio check

Compares your current weights with **limits you set yourself** ("포트폴리오 점검"). The limits are your own reference. The starting values aren't recommended weights either.

1. For each item, read the current weight ("지금"), the limit ("기준") and the result ("결과").
2. Click **Change limits** ("기준 바꾸기"), edit the numbers and click **Save limits** ("기준 저장"). Leave a box empty to see the value without a limit.
3. Click **Reset to defaults** ("기본값으로") to go back to the starting limits.

| Result | Meaning |
|---|---|
| Pass ("통과") | Within the limit. |
| **Check** ("확인") | Outside the limit. It doesn't mean you should buy or sell. |
| Can't be checked ("확인할 수 없음") | Data is missing, so there is no verdict. It isn't counted as a pass. The reason is shown under the item. |
| No limit ("기준 없음") | You left the limit empty. |

| Item | Starting limit | How it's calculated |
|---|---|---|
| Largest stock | 20% or less | The same stock is combined across accounts. An ETF counts as one stock. |
| Top 3 · top 5 stocks | 50% · 70% or less | Added from the largest down. |
| Largest sector | 40% or less | Needs a Toss Securities key. A stock in several sectors is split evenly between them. If the split or the holdings with no known sector could change the result, it can't be checked. |
| Largest currency · largest brokerage | 80% or less | Added up by won and dollar, and by brokerage. |
| Cash | 5% or more | Divided by stocks plus cash. If any brokerage's cash is unknown, it can't be checked. |
| Largest stock looking through ETFs | 25% or less | A Toss Securities key tells ETFs and stocks apart. A KIS key fetches what Korean ETFs hold. If adding the part with unknown contents could push it over the limit, it can't be checked. |
| Stocks with buy warnings | 0% or less | Stocks under liquidation trading, investment warnings and so on. Needs a Toss Securities key. |
| Holdings with no known sector | 20% or less | Parts with no sector data, such as US index ETFs and bonds. |

- **If you hold Korean ETFs** — expand the dashboard's **real weights including ETFs** card ("ETF 포함 실질 보유 비중"). That fetches what they hold. Expand it again after restarting the app or when the date changes.
- **Part with unknown contents** — US ETFs, Korean ETFs whose contents couldn't be fetched, and anything outside an ETF's top 30. It also includes contents not confirmed as stocks, such as an ETF inside an ETF or a foreign stock listed under another code.
- **Fetching again** — buy warnings and sectors are fetched again every 30 minutes while the screen is visible. After a failure, the app retries in 1 minute, then at growing intervals.
- **If every item can't be checked** — a brokerage or account couldn't be fetched, or a stock has no exchange rate or current price. Weights need the full total.
- **Paper-trading accounts** — not included.
- **See diversification** ("분산 현황 보기") — jumps down to the full weights by currency, asset class and brokerage.
- Limits are saved on this PC and included in [backups](#14-data-backup-restore-and-google-sheets).

### Diversification and cost analysis

- **Diversification** — weights by currency (won/dollar), **asset class**, brokerage and account type (regular, ISA, pension), plus the weight of the largest holding and the top 5.
- **Asset class** — stocks, bonds, REITs, infrastructure, covered call, cash-like and commodities. It's guessed from the stock name.
- **Effective number of stocks** — how many stocks your money is spread across, as if the weights were equal.
- **Cost analysis** — trade amounts, **fees**, trading taxes, **dividend withholding** and cost ratio by year. Trades with no fees or taxes reported by the brokerage count as 0, and their number is shown separately. Dollar trades and dividends without an exchange rate are left out of the amounts, and their number is shown.

### Retirement/goal asset simulation

1. Enter starting assets (empty means your current market value), monthly contribution, annual total return, dividend yield, contribution growth rate, inflation and period.
2. See your assets and monthly dividends (after tax) year by year, in **pessimistic, base and optimistic** cases (return ±2 percentage points).
3. Enter a **target asset amount and target monthly dividend** (in today's money) to see how many years until you reach them.
4. Click **Save inputs** ("입력 저장") to keep them for next time.

It's a simple calculation that ignores trading taxes and fees, and it doesn't guarantee future returns.

---

## 10. Rebalancing

![Rebalancing — targets filled with current weights and the buys/sells needed to match them (made-up data)](images/13-rebalance.png)

In **Rebalancing** ("리밸런싱") in the sidebar, set a **target weight** for each stock to see how much to buy or sell to match it. It's based on the market value of the same stock combined across all brokerages and accounts (dollar stocks converted to won).

1. The first time, click **Fill with current weights** ("현재 비중으로 채우기"). Every stock's target is set to its current weight.
2. Change only the stocks you want in the **Target weight (%)** column. It recalculates immediately.
3. Add stocks you don't hold with **Add stock code** ("종목코드 추가").
4. Click **Save targets** ("목표 저장") to keep them for next time.

- **Clear targets** ("목표 지우기") — empties all targets you've entered. It takes effect when saved.
- **Stocks without a target** — left as "Hold" ("유지") and untouched. **Only stocks with targets are balanced against each other.** Those with a weight under 1% are collapsed under the table (**Expand**).
- **Current weight** ("현재 비중") — stocks with a target are measured **against each other**; stocks without one, against the **total market value**. When both exist, the table shows them in two groups.
- **Without an exchange rate** — dollar stocks are left out together with their targets, and the screen names them. Your saved targets aren't deleted. **Fill with current weights** can't be used meanwhile.
- **If targets don't add up to 100%** — they're scaled proportionally to 100% for the calculation.
- **To match** — the difference from the target amount (buy or sell), with the approximate quantity at the current price. The bottom row adds up buys and sells separately.
- **Cash target (%)** ("현금 목표(%)") — if you set it, the **won cash** of all accounts is balanced like one more stock. Dollar cash and manual assets aren't used. Leave it empty to keep cash out of the calculation. If the cash is unknown, the cash target is left out and the screen says so. Money already deposited is part of the cash, so enter only money you haven't deposited yet as the **additional investment**.
- **Additional investment** — the money you enter is added to the base amount. It also shows how much to put into each stock to match **by only buying the underweight stocks, without selling**.
- **For reference only** — fees, taxes and tick sizes aren't reflected. The app doesn't place orders.

---

## 11. Reports

![Report — monthly report summary and dividends](images/14-report.png)

View a **monthly** or **yearly** report in **Reports** ("보고서") in the sidebar. **Save as PDF** ("PDF로 저장") asks where to save it.

- **Dividends** — dividends received in the period (after tax), by month and top 10 by stock. The yearly report also has a monthly bar chart.
- **Trades and realized gains** — buy and sell amounts, and realized gains in regular accounts (overseas- and domestic-listed separately). The yearly report includes estimated capital gains tax on foreign stocks. Stocks and dollar amounts that couldn't be calculated without an exchange rate are listed instead of being shown as ₩0.
- **Change in stock market value** ("주식 평가금액 변화") — based on the stock market value the app records once a day. Cash and loans aren't included.
- **Top 10 holdings** — values **at the time the report is made**. Holdings at the end of last month aren't recalculated.
- **Exchange rate** — dollars are converted at that month's average rate, or the rate on the report date if not available. You can't save the PDF while rates are loading, and if the monthly averages can't be downloaded, the report and PDF say so.
- **When some brokerages fail** — the missing ones are named in the top 10 holdings, in the PDF too. Click **Try again** ("다시 시도") to fetch them again.
- **PDF appearance** — only the report is saved, without the sidebar or buttons. It uses light colors even in dark mode.
- ⚠ **Privacy** — the PDF contains your account amounts and stocks as they are. Be careful when sending it to others.

---

## 12. Watchlist

![Watchlist — list and stock detail summary](images/07-watchlist.png)

Use **Watchlist** ("관심종목") in the sidebar to follow the price of stocks you don't hold.

1. Enter a **stock code** and click **Add** ("추가").
2. Click a stock's row to open its [detail](#stock-detail) below. Tab and Enter also work.
3. To remove a stock, click **Delete** ("삭제") on the right. Its memo is deleted and its target price alerts stop.

Reading the list:

- **Change** — relative to the previous trading day's close. Without a Toss Securities key it shows "-".
  - Domestic stocks: with a KIS key it uses the exchange's base price, matching the brokerage app. Without one it uses the previous day's last price including after-hours trading (NXT), so it may differ slightly.
  - US stocks: the current price is compared with the last regular-session close, even during day trading and pre-market hours.
- **Target price** — shows "Reached" ("도달") once the target is hit. Otherwise it shows the % left to the nearest target.
- **Sorting** — click the stock, change or target price header. The default is the order you added them. Target price sorts from the closest.
- **Small text** — the market is under the current price. The first line of your memo is under the stock name.
- **Red badge** — the same **purchase caution** as on the Holdings screen.

### Target price alerts

1. At the top of the stock detail, enter **at or above** ("이상") and **at or below** ("이하") prices and save.
2. You get a computer [notification](#notifications) when the current price reaches them. Prices are checked every 5 minutes, and each condition alerts once a day (for US stocks, once per session even when it crosses midnight Korean time).
3. To delete them, clear both and save.

### Stock detail

> In the screenshots below, your trades, average buy price, target prices and memos are **fake examples**. Only public information such as prices and dividends is real.

Prices, charts and comparisons need a Toss Securities key. Dividends and US stock info need a KIS key. Without them, a notice appears in that spot.

#### Summary and price chart

![Watchlist detail — candlestick chart (moving averages, Bollinger Bands, my average buy price, target price, my trades, volume) and indicators (drawdown from peak)](images/07-watchlist-c.png)

- **Summary** — shows the current price (change from the previous day) and these values.
  - **52-week range**: where the current price sits between the low and high, with the dates of each.
  - **Return since added**: vs. the price when you added the stock. For stocks added before this feature, vs. the close on that day.
  - **Dividend yield**: dividends per share in the last 12 months ÷ current price (pre-tax). The dividend frequency is shown too.
- **Period returns** — 1 week, 1 month, 3 months, 6 months, year to date and 1 year, excluding dividends.
- **Price chart** — draws **daily** prices as a **line** by default. Choose 1, 3 or 6 months, or 1 year.
  - Target prices are dashed lines. Days you bought are ▲, days you sold are ▼, and the bars below are volume.
  - Hover to see that day's open, high, low, close and volume.
  - If the period has no daily data (trading halt, etc.), "No data in period" ("기간 내 데이터 없음") appears.
- **Monthly close** ("월별 종가") — switch to it for the full period since listing: last 12 months, all, or by year.

Daily prices and monthly closes are **actual traded prices**, not adjusted for distributions. You can compare them directly with your buy prices. The dashboard's monthly market values use the same basis.

You can choose these chart displays. Hover over the name or **What's this?** ("이게 뭔가요?") for an explanation in the app too.

| Display | Meaning |
|---|---|
| **Line / candles** ("선 / 봉") | A candle is one day's open, high, low and close. Green closed above the open, red closed below, and the thin line is the high and low. |
| **20-, 60-, 120-day moving averages** | Average close over the last 20, 60 or 120 trading days. |
| **Bollinger Bands** | A band 2 standard deviations above and below the 20-day average. Touching the edge is seen as an unusually large rise or fall. |
| **My average buy price** | Average price of the buys in your trade history (pink horizontal line). A simple average that doesn't subtract sales. |
| Indicator: **drawdown from peak** | % below the highest close so far, with the largest drawdown in the period. |
| Indicator: **RSI** | Upward vs. downward strength over 14 days (0–100). Above 70 is overheated, below 30 is oversold. |
| Indicator: **volatility** | How jumpy daily moves were over the last 20 days (annualized %). |

#### Returns and dividends

![Watchlist detail — return including dividends, monthly change table, dividend per share bars](images/07-watchlist-e.png)

- **Return comparison** — overlays a benchmark index: KOSPI 200 (KODEX 200) for domestic stocks, S&P 500 (SPY) for US stocks.
  - You can add up to two more watchlist stocks in the same currency.
  - These are price returns without dividends, so stocks with large distributions look lower.
- **Return including dividends** — the return if you had bought one share on the first day of the comparison period. The dashed line is price only; the solid line adds dividends received as cash. It uses actual traded prices, not adjusted prices.
- **Monthly change** — a table of each month's change (%) for about the last 2 years. Up months are green, down months red, and bigger moves are darker.
- **Dividends** — the bars are dividends per share: dark for past, faded for next. The table below lists past dividends (record date, amount per share, payment date) and next dividends (announced or estimated).

#### Your trades and stock info

![Watchlist detail (US stock) — dividend history and next dividend, my trade records, if I buy now, stock info, memo](images/07-watchlist-d.png)

- **My trade records** — this stock's buys and sells from the Trade History screen, and the % change since you last sold.
- **If I buy now** — enter an amount (won) and click **Calculate** ("계산"). You see how many shares you can buy at the current price, and the stock's weight in your total market value afterwards. US stocks use today's exchange rate; fees and currency exchange costs are excluded.
- **Stock info** — for domestic stocks, see [Domestic stock info](#domestic-stock-info) below. For US stocks, it shows KIS's PER, PBR, EPS, BPS, market cap and 52-week high/low.
  - For ETFs, PER etc. show "-".
  - The 52-week high/low for US stocks may differ from the summary above (actual traded prices).
- **Memo** — note why you're interested, or the price and conditions you'd buy at. It's saved only on this PC and included in backups.

#### Domestic stock info

![Watchlist — stock info for a domestic ETF (NAV, constituents)](images/07-watchlist-b.png)

This needs a KIS API key. Overseas stocks aren't covered.

| Type | What you see |
|---|---|
| Stocks | **Valuation metrics** at the current price: PER, PBR, EPS, BPS, market cap, 52-week high/low, foreign ownership limit usage |
| Stocks | Annual financial ratios: revenue, operating profit and net income growth, ROE, EPS, BPS, debt ratio |
| Stocks | **Brokerage ratings and target prices** from the last 6 months |
| ETFs | **NAV**, premium/discount, tracking error, net assets, underlying index, asset manager, distribution frequency |
| ETFs | **Constituents**: top 30 by weight. That's all KIS provides. |
| Both | Recent **news and disclosure headlines**. Read the full text in your brokerage app. |

- If KIS's financial API doesn't respond, financial ratios show "Couldn't load" ("불러오지 못했습니다"). This is the case as of November 2026.
- The most recent row of financial ratios may be a cumulative value before the fiscal year closes.
- Ratings are taken from brokerage reports and are not investment advice.

---

## 13. Stock Links

![Stock links — external links per stock](images/08-stock-links.png)

In **Stock Links** ("종목 링크") in the sidebar, set the web page that opens when you click a stock name. Stocks in your holdings, dividends, trade history and watchlist are collected automatically.

- **Change an address** — for a stock that has a link, click **Edit** ("수정") to open the input field. Paste the address you want and save.
- **Automatic link** — if you don't enter one, the Toss Securities web stock page is used. For US stocks, only some confirmed ones are automatic.
- **Remove a link** — save an empty value and it becomes "No link" ("링크 없음").
- **Undo** — **Automatic** ("자동으로") clears your input and goes back to the automatic link.

---

## 14. Data Backup, Restore, and Google Sheets

### Backing up and restoring data (bottom of the Settings screen)

MyStock's data is stored only on this computer. Make a backup before you change PCs or reinstall, or before you make big changes with CSV or Google Sheets. Use the **Data Backup/Restore** card at the very bottom of Settings.

![Settings screen — Data Backup/Restore card](images/11-backup.png)

#### What's included in a backup and what isn't

| Item | Without a backup password | With a backup password |
|---|---|---|
| Holdings, trade history, dividend records, account nicknames and tax types, watchlist, stock links, asset snapshots, manual assets, last known broker cash, settings (manual exchange rate, etc.), stock name cache | ✅ Included | ✅ Included (not encrypted) |
| Brokerage API keys, Korea Eximbank exchange rate API key, OpenDART API key, Google OAuth client and account connection | ❌ Not included | ✅ Included, encrypted with that password |
| Brokerage access tokens (KIS, KB Securities, NH, Kiwoom Securities, LS Securities, DB Securities) | ❌ Never included | ❌ Never included |
| AI connection setting and token | ❌ Never included | ❌ Never included |

- **API keys** — normally locked with this PC's OS keychain. With a backup password they are re-encrypted with that password (scrypt + AES-256-GCM), so **you can restore them on another PC too, as long as you know the password**.
- **Access tokens** — they expire within about a day, and the app fetches new ones when needed.

#### Making a backup

1. Go to the **Data Backup/Restore** card at the bottom of **Settings**.
2. To include your API keys, enter a **backup password** ("백업 비밀번호", 8 characters or more) and enter it again in **Confirm password** ("비밀번호 확인"). To back up only your data, leave it empty.
3. Click **Download backup** ("백업 다운로드"). A file named `mystock-backup-YYYY-MM-DD.zip` is downloaded.

> ⚠ **If you forget the backup password, the API keys in that backup can't be restored.** The password isn't stored anywhere.
> Data such as holdings also needs the password to be restored. If you've forgotten it, make a new backup without a password.
>
> ⚠ **Don't send a password-protected backup file to anyone either.** Holdings, trade history and account information are in it unencrypted.

#### Restoring

Your current data is **overwritten** with the data from when the backup was made. If you back up your current state first, you can go back.

1. Click **Select backup file to restore** ("복원할 백업 파일 선택") and choose your `mystock-backup-….zip` file. Choosing the file doesn't restore anything yet.
2. A confirmation box says "All currently saved data will be completely replaced with the contents of this backup file". Enter the **backup password**. If you didn't set one, leave it empty.
3. Click **Restore now** ("정말 복원하기"). To stop, click **Cancel** ("취소").
4. Check the completion message. The installed app **restarts automatically after a moment**. If you're running from source, restart it yourself.

| Backup you restore | Data | API keys, exchange rate API key, Google client and connection |
|---|---|---|
| Made with a password | Replaced with the backup | Replaced with the backup. **Keys for brokerages not in the backup are deleted.** |
| Made without a password | Replaced with the backup | What's registered on this PC stays |

- **Access tokens** — restoring a password-protected backup also deletes tokens obtained with the previous keys. New ones are fetched with the new keys.
- **Passwordless backup on a new PC** — re-enter your keys in **Settings → Register API key**.
- **Wrong password** — "The backup password is incorrect." ("백업 비밀번호가 올바르지 않습니다.") appears and **nothing is changed.** If a password is needed and you leave it empty, you're asked to enter it.
- **Linux without a keyring** — keys can't be stored safely, so only the data is restored. API keys, the exchange rate API key, and the Google client and connection are not.

#### Automatic backups (undoing a bad import)

The app keeps a copy of your data on this PC **once a day** and **right before a restore**. It keeps the 7 most recent daily copies and the 3 most recent pre-restore copies.

1. Choose a point in time in the **Automatic backups** ("자동 백업") list under the **Settings → Data Backup/Restore** card.
2. Click **Roll back to this point → Roll back now** ("이 시점으로 되돌리기 → 정말 되돌리기").

- **Undoing a rollback** — the state right before the rollback is also kept as an automatic backup, so you can undo it.
- **Not included** — **API keys, the exchange rate API key, the Google connection and access tokens.** Rolling back leaves your registered keys as they are.
- **Purpose** — don't use these to move to another PC. Make a [password backup](#moving-to-another-pc) instead.
- **Timing** — the day's first one is made about a minute after you start the app. To make one right away, click **Make an automatic backup now** ("지금 자동 백업 남기기").
- **Location** — the `backups` folder next to the user data folder. Only your account can read it.

#### When a data file is corrupted

If a file is corrupted, for example by power loss while saving, "The data file ○○.json is corrupted and can't be read" appears. Roll back to a point before the corruption in the automatic backup list above.

- **Corrupted file** — it isn't deleted but moved to `○○.json.corrupt-<timestamp>` in the data folder. **That data isn't read or overwritten until you restore.**
- **Automatic backups** — the once-a-day backup pauses meanwhile, so the 7-backup limit doesn't push out backups from before the corruption.
- **Starting fresh without a backup** — move that `.corrupt-` file somewhere else.
- **Caches (holidays, exchange rates, sectors, etc.) and access tokens** — fetched again on their own if corrupted.

#### Moving to another PC

1. On your old PC, make a backup **with a backup password**.
2. Install MyStock on the new PC and run it once (see [Allowing the OS warning on first launch](#allowing-the-os-warning-on-first-launch)).
3. Restore in **Settings → Data Backup/Restore** with the backup file and password. When the app restarts, your API keys and data are there as before.
4. If macOS asks for keychain access, click **Always Allow**.

### Google Sheets integration

> 🧪 **This is an experimental feature.** First you need to **create an OAuth client in your own Google Cloud project**. It's free and done once (["Setting up a Google API key (OAuth client)" in the appendix](#setting-up-a-google-api-key-oauth-client)).
> Without a client, you can move the same data with **CSV export/import**.

#### Connecting, exporting and importing

1. In **Google Sheets integration** ("Google Sheets 연동") in Settings, paste the **Client ID** and **Client Secret** and click **Save client**.
2. Click **Connect Google account** and sign in in your browser. If a "Google hasn't verified this app" screen appears, click **Advanced → Go to (app name)**. It appears because you created the client yourself.
3. Use the **Export to Google Sheets / Import from Google Sheets** ("Google Sheets로 내보내기 / Google Sheets에서 가져오기") buttons on the Holdings, Trade History and Dividends screens.

- **Spreadsheet** — the first export creates "MyStock" in Google Drive, or uses the existing one. Open it with **Open MyStock spreadsheet** ("MyStock 스프레드시트 열기").
- **Saved values** — encrypted with this PC's OS keychain. The Secret isn't shown again.
- **Change** ("바꾸기") — switching to a different client disconnects the existing Google connection. Connect again with the new client.

> ⚠ **Importing from Google Sheets is different from importing CSV.** It **completely replaces** the data of accounts you manage yourself (CSV-only) with the sheet's contents.
> If even one row is invalid, the whole import is canceled.

#### Automatic export (viewing on your phone)

This puts your PC data in a sheet for your phone. It is **off** by default.

1. On a new PC, first enter the keys of all your brokerages in **Settings → Register API key**. Then fill in the data with **Import from Google Sheets** or by restoring a backup.
2. Check **Automatic export** ("자동 내보내기") in the Google Sheets card in Settings. It exports once shortly after.
3. When the **phone sheet** ("휴대폰용 시트") ID appears in the same card, click **Copy** ("복사"). **Open** ("열기") shows the sheet.
4. Paste it into the phone app's **Settings → Google Sheets**. The steps are in ["Viewing your PC data on the phone"](#viewing-your-pc-data-on-the-phone) under Mobile app.

> ⚠ This setting is per PC. **Turn it on only on the one PC that has all your data.** Each export **overwrites the whole phone sheet with this PC's data.**

| | "MyStock" | "MyStock (휴대폰용)" ("for phone") |
|---|---|---|
| Purpose | Edit by hand and import on each screen | View in the phone app |
| Automatic export | Never reads or overwrites it | Keeps overwriting it. **Don't edit it by hand.** |
| ID for the phone app | ❌ Don't use the **Spreadsheet ID** ("스프레드시트 ID") further up the card | ✅ The **phone sheet** ID |
| Old holdings of brokerages without a key | Included (in CSV exports too) | Left out, including brokerages whose key you deleted |

- **When it exports** — about 30 seconds after your holdings, trades, dividends, account nicknames, net worth history, watchlist or target prices change. It's skipped if the content is the same as last time.
- **Holdings left out** — old holdings of brokerages without a key are left out so totals match the PC's screens. CSV-managed brokerages and KB Securities stay in.
- **Total assets** — only the daily recorded **sum** is included. The manual asset list and broker cash aren't.
- **Importing from the "MyStock" sheet** — this keeps working with automatic export on. The imported data reaches the phone sheet 30 seconds later.
- **If it fails** — the card shows the last automatic export time or the error. A failed run is retried once after 5 minutes.
- **If your sign-in expired** — automatic export never opens a sign-in window. Click **Disconnect** ("연결 해제") and connect again.
- **If the Toss Securities account list can't be fetched** — that run is skipped.

### Phone file (send to your phone without Google)

Without a Google account or an OAuth client, export your data as **one passphrase-encrypted file** and open it in the phone app.

1. On the **Phone file** ("휴대폰용 파일") card in Settings, enter a **file passphrase** ("파일 암호", 8 characters or more) and **confirm** it. You can't export without a passphrase.
2. Click **Export phone file** ("휴대폰용 파일로 내보내기") and choose where to save. The file name carries the date, like `mystock-phone-20261224.mystock`.
3. Move the file to your phone by USB, a cloud drive, a messenger's "send to myself", etc.
4. In the phone app, open **Settings → Import from file** ("파일에서 가져오기"), pick the file and enter the same passphrase (["Importing from a file without Google"](#importing-from-a-file-without-google) under Mobile app).

> ⚠ **The file contains your holdings, amounts and account numbers.**
> - A short or obvious passphrase can be guessed. Use a long one that others can't guess.
> - **Don't keep the file and the passphrase in the same place (the same chat or email).** Delete the file when you're done.

- **Contents** — **the same** as the phone sheet: holdings with stock names, trades, dividends, account nicknames, net worth records (total assets as a sum only), exchange rates, and the watchlist with target prices. The holdings left out are also the same as for the [phone sheet](#automatic-export-viewing-on-your-phone).
- **API keys** — **not in the file.** To query live on the phone, enter keys in the phone's Settings separately.
- **Passphrase** — **not stored anywhere**: not on the PC, in the file or on the phone. If you forget it the file can't be opened, so export again.
- **Encryption** — AES-256-GCM. The key is derived from the passphrase by PBKDF2-SHA256 with 600,000 iterations.
- **Updates** — **it doesn't update by itself.** For newer values, export and import again. For automatic updates, use Google Sheets automatic export.
- **Toss Securities accounts** — written with their display account numbers, as in the sheet. If the account list couldn't be fetched at export, they may show a sequence number. Export again once queries work.

---

## 15. Convenience Features and Troubleshooting

### Using the screens

- **Card descriptions** — the gray text shows **only one line** at first. Click **More** ("자세히") to expand it. PDF reports always print the full text.
- **Shortcuts** — on Dashboard, Dividends, Realized Gains, Analysis and Settings, buttons at the top jump down to a card.
- **Wide tables** — a **shadow** appears on the overflowing edge. Scroll the table sideways to see the remaining columns.
- **Shortened stock names** — hover over a long name in a narrow cell to see it in full.
- **Sorting** — on the Holdings and Returns by Stock tables, **click a column header** marked ↕. Your sort stays when you switch menus.
  - Amounts start largest first (▼); stocks and accounts start in alphabetical (Korean ga-na-da) order (▲). Click again to reverse.
  - For columns with an amount and a percentage, click the small text under the header (e.g. return) to sort by percentage.
- **Stock links** — click a stock name in a table to open its [stock link](#13-stock-links).
- **Two-line cells** — the lower line is the stock name in stock cells, the nickname in account cells, and the percentage in P&L cells.

### Screens stay as you left them when you switch menus

When you go to another menu and come back, **what you were viewing, your brokerage/account/year choice and the scroll position are still there**.

- **When you come back** — if 30 seconds have passed since the last fetch, **new data is fetched in the background** and only changed values are updated. The brokerage dividend sync on the Dividends screen runs at 10-minute intervals.
- **When you've changed data** — after changes through Settings, CSV import and the like, it's fetched again regardless of time.
- **When a screen isn't visible** — periodic queries such as the 1-minute auto-refresh pause. They also pause **when the app window is minimized or completely hidden by other windows**. When it's visible again, it fetches once if 30 seconds have passed.

### Quick stock search (⌘K)

1. From any screen, press **⌘K** (**Ctrl+K** on Windows and Linux) or click **Stock search** ("종목 검색") at the top of the sidebar.
2. Type part of a stock code or name. Stocks in your holdings, watchlist, dividends and trades appear.
3. Move with ↑↓ and select with Enter. Esc closes the box.

You see the stock's **holdings and P&L by account, dividends in the last 12 months, and recent trades**. Watchlist stocks also show the current price. Values for brokerage API accounts are as of the last lookup.
The buttons below take you to the Holdings, Returns by Stock, Dividends, Trade History and Watchlist screens.

### Hide amounts (⌘⇧H)

Use this while sharing your screen, or to show someone only weights and returns. Toggle it with **Hide amounts** ("금액 가리기", the eye icon) near the top of the sidebar or **⌘⇧H** (**Ctrl+Shift+H** on Windows and Linux). It stays on when you quit and reopen the app.

> ⚠ It only hides text on screen. It does not encrypt stored data or lock the app.
> **CSV exports, Google Sheets exports and data backup files contain the real values.** [Dividend calendar files](#adding-dividends-to-your-calendar) leave amounts out.

| | Items |
|---|---|
| Hidden as `•••••` | Market value, purchase amount, P&L amounts, dividend amounts, totals, cash, invested principal, chart amount axes and tooltips, **quantities held**, your average purchase price, your trade prices in the watchlist detail |
| Still visible | Stock names, **ratios** such as return, weight and dividend yield, the sign (+/−) and color of P&L, chart shapes, counts and dates, **public market data** such as current prices, exchange rates and watchlist quotes |

- **Daily chart** — the **My average buy price** line isn't drawn, because the axis would give the price away. Buy/sell markers (▲▼) sit at that day's close instead of your trade price.
- **Input fields** — amounts and quantities show as dots. Click a field to edit and see the text.
- **Save as PDF** — the [Report](#11-reports) screen is captured as it is, so the PDF also shows `•••••`. Turn hiding off first if you need amounts.
- **OS notifications** — dividend deposit, target price and weekly summary notifications also leave out amounts, quantities and prices, showing only the type and the stock. The last state still applies when the window is closed and the app is in the tray. To hide the stock as well, turn on **Hide stocks and amounts in notifications** ("알림에 종목·금액 숨기기") in Settings.

### Notifications

Turn them on and off in the **Notifications** ("알림") card in Settings. They appear in your computer's notification center. The first time, your OS may ask for permission.

They work only while the app is running. After you close the window they still arrive as long as the app stays in the tray or Dock ([Keep running in the tray](#keep-running-in-the-tray-and-start-at-login)).

| Notification | When | How often it's checked |
|---|---|---|
| **Dividend deposits** | Dividend sync creates a new dividend record (paid in the last 7 days) | Synced every 4 hours between 9:00 and 21:00 Korea time |
| **Watchlist target prices** | A price set in the [Watchlist](#12-watchlist) detail is reached | Every 5 minutes, only when that market is likely open: domestic on weekday daytime, US on weekday night to early morning |
| **Weekly summary** | Friday after 18:00 | Once a week |
| **Last day to buy for a dividend** ("배당 마지막 매수일") | An announced dividend on a holding or watchlist stock, from 2 trading days before the last day to buy through that day. Needs a KIS key. | Every 2 hours between 8:00 and 22:00 Korea time |
| **Dividend changes** ("배당 변화") | A newly received dividend's per-share amount differs by 20% or more from before. Needs a KIS key. | When a new dividend record is created |
| **Disclosures on my stocks** ("내 종목 공시") | An important disclosure is filed for a Korean holding or watchlist stock. Needs an [OpenDART API key](#opendart-api-key). | Every 10 minutes, weekdays 7:00–20:00 Korea time |
| **Purchase cautions on holdings** | A new caution such as an investment warning is attached to a holding. Needs a Toss Securities key. | Every 2 hours |

- **Dividend deposits** — the same dividend is notified only once, even if the brokerage corrects the tax or amount.
  - NH fetches a new token when it has expired, which may trigger a security notification.
- **Weekly summary** — covers this week's change in assets, dividends received, dividends scheduled next week, and plans with contributions left this month.
  - The change in assets uses the net worth recorded once a day. It's left out if there's no record in the last 7 days, or none from 1–2 weeks ago to compare with.
- **Purchase cautions** — cautions already attached when you first turn it on aren't notified.
- **Last day to buy** — notified once per dividend. Dividends estimated from past schedules aren't notified.
  - Up to 40 watchlist stocks are checked. For Korean stocks, nothing is sent after the regular session closes (15:30) on the last day to buy.
  - Dividends announced only just before the record date, as with monthly-distribution ETFs, may be notified late or not at all.
- **Dividend changes** — compared with the dividend from the same time last year, or the previous one if there is none. Based on the pre-tax per-share amount.
  - Weekly and monthly distributions are notified only when they fall outside the range of the last 6.
  - A stock split or a special dividend can also look like a change.
  - You aren't notified when the per-payment amount changed only because the number of payments did, such as a yearly dividend being split into interim dividends.
  - While this is on, dividends are synced every 4 hours even if dividend deposit notifications are off. If you had turned those off before this feature existed, this one starts off too.
  - Dividends that arrive all at once when you first connect a brokerage aren't notified.
- **Disclosures** — covers rights and bonus issues, dividend decisions, capital reductions, mergers and splits, trading halts, delisting and administrative issues, treasury shares, changes of the largest shareholder, embezzlement, supply contracts and similar.
  - They're picked by title, so some may be missed. Disclosures already filed on the day you first turn it on aren't notified.
  - See past ones in the [Disclosures on my stocks](#disclosures-on-my-stocks) card on the Dashboard.
- **Privacy** — notifications appear only on this computer and aren't sent anywhere. To keep stocks and amounts off the lock screen or a shared screen, turn on **Hide stocks and amounts in notifications**. Only the type is shown.
  - While [Hide amounts](#hide-amounts-h) is on, amounts, quantities and prices are left out even if this setting is off.

**When Toss Securities gets disconnected** — if another device such as your phone connects with the same key, this PC is cut off (["In use on another device"](#when-in-use-on-another-device-appears-toss-securities)). You get one **Disconnected** ("연결 끊김") notification at the next check, even with the window closed.

- The app doesn't reconnect by itself, so the two devices don't keep cutting each other off. Open the window and click **Reconnect**.
- Until then, Toss Securities dividend deposit, purchase caution and overseas target price notifications don't arrive.
- Target prices for domestic stocks (6-digit codes) keep being checked with KIS quotes if you have that key.

### Keep running in the tray and start at login

Set these in the **App behavior** ("앱 동작") card in Settings. This card's settings aren't included in data backups, and a restore doesn't change them.

#### Keep running in the tray when the window is closed

With **Keep running in the tray when the window is closed** ("창을 닫아도 트레이에서 계속 실행"), the app stays in the tray (the menu bar on macOS). It keeps running the checks for [notifications](#notifications) and the once-a-day net worth record. The screen's auto-refresh (brokerage queries) doesn't run.

| | Default | When you close the window |
|---|---|---|
| Windows | On | Stays in the tray when on; the app quits when off. |
| Linux | Off | Same as Windows. |
| macOS | Off | Stays in the Dock whatever the setting, and quits with `⌘Q`. The setting only decides whether a menu bar icon is shown. |

- **Tray menu** — **Open** ("열기") reopens the window, **Refresh now** ("지금 새로 고침") reloads the screen, and **Quit** ("종료") exits the app.
- **Reopening the window** — clicking a notification also works. So does the tray icon on Windows and Linux, or the Dock icon on macOS.
- **First notice** — on Windows and Linux, a one-time "still running" notification appears the first time the app stays in the tray.
- **No icon on Linux** — the tray may not be visible in some desktop environments. GNOME needs the AppIndicator extension.
  - If the tray icon can't be created, closing the window quits the app even with the setting on.
  - If the app is still running without an icon, launch MyStock again and its window opens. To quit, turn this setting off there and close the window.

#### Start at login

**Start at login** ("로그인할 때 자동 실행") opens MyStock when you log in to your computer. It's off by default and available in installed builds on macOS and Windows.

- **Windows** — if "keep running in the tray" is on, it starts in the tray without a window.
- **macOS** — you can also turn it off under **Login Items** in System Settings. If the OS doesn't accept the registration, the checkbox clears itself.
- **Linux** — the app can't set this for you. Add MyStock to your desktop environment's startup applications yourself.

### AI connection (ask Claude about your portfolio)

Lets AI apps such as Claude Desktop and Claude Code read the portfolio saved in MyStock and answer questions about it. It is off at first.
It is read-only. The AI cannot trade or change your records.

> ⚠ **Whatever the AI reads is sent to the servers of the company that makes it.** MyStock cannot delete it after that. Check that company's privacy policy first.

**Turning it on**

1. In **Settings → AI connection** ("AI 연결"), select **Turn on AI connection** ("AI 연결 켜기").
2. Read the notice and confirm.
3. Connect the AI app you use, as described below.

**Connecting Claude Desktop** (macOS and Windows)

1. Click **Download extension file** ("확장 파일 내려받기") and save `mystock.mcpb`.
2. Double-click the file, or drag it onto the Claude Desktop window, and install it.
3. In MyStock, click **Copy token** ("토큰 복사").
4. Paste it into **연결 토큰** (connection token) on Claude Desktop's install screen.

**Connecting Claude Code**

1. Click **Copy command** ("명령 복사").
2. Paste it into a terminal and run it.

> ⚠ This command contains the token. It stays as is in the clipboard, your terminal history and Claude Code's settings file. While the command runs, other programs on this PC may briefly see it too.

**What is sent to the AI**

| What you can ask about | Weights only (default) | With amounts |
|---|---|---|
| Portfolio summary | Number of stocks, range of the overall return, ranges for the share of stocks, cash, other assets and loans | Market value and cost, profit, broker cash, total assets, exchange rate used |
| Holdings | Stock name, code and currency, weight range, return, accounts holding it | Quantity, price, average cost, cost and market value, profit |
| Dividends | Range for each month's and stock's share of the year's dividends, schedule for the next 3 months | Amounts by month and stock, per-share amount, quantity and pre-tax amount of upcoming dividends |
| Realized gains | Return by year (general accounts overseas and domestic, tax-advantaged accounts) | Proceeds, cost, gain and number of sales by year |
| Allocation | Weight ranges by currency, brokerage, account and tax type | Market value of each |

The right column is sent in addition to the middle one. With amounts, weights are sent to one decimal place instead of as ranges. The time of the values is always sent.

- **Send weights only, no amounts** ("금액 빼고 비중만 보내기") — on from the start. Turn it off to send amounts too.
- **Weight ranges** — weights are sent in 5%-wide ranges such as "10~15%" or "5% 미만" (under 5%). Weights and the overall return are deliberately blurred by up to about 10%, to make amounts harder to guess. They are usually at most one range off the value on screen. The loan ratio can be further off. Returns of single stocks are not blurred and are sent as whole percents.
- **What remains possible** — amounts and quantities are not sent, but a rough estimate of your total from the ranges and public share prices can't be fully ruled out. This matters more if your portfolio is small, if you hold only a few shares of expensive stocks, or if the AI reads often over a long time while you keep buying the same number of shares. If that is a problem, don't turn the AI connection on.
- **Hide amounts (⌘⇧H)** — while it is on, only weights are sent, whatever the setting above.
- **Never sent** — account numbers, API keys, tokens, email addresses, memos, names of manual assets, file locations.
- **Account names** — the alias is sent. If there is no alias, or it contains digits that look like an account number, a name like "토스증권 계좌 1" (Toss Securities account 1) is sent instead. A person's name in an alias can't be detected, so leave it out.
- **If you mention an amount yourself** — once the AI knows one amount, it can roughly work out the others from the weights.
- **How recent the values are** — they are the last values saved in the app. The AI's questions never query a brokerage. Open the dashboard first if you need the latest values. For brokerages managed by CSV, the oldest date is given separately.

**Checking and disconnecting**

- **See whether it is used** — the card shows the time of the last connection and how many times data was read.
- **Disconnect** — clear **Turn on AI connection** and it stops at once. Quitting MyStock also stops it.
- **If the token leaks** — click **Regenerate token** ("토큰 다시 만들기"). The old token stops working at once. Connect the AI app again with the new one.
- **If it says another program is using the port** — quit that program and click **Try again** ("다시 시도"). If that doesn't work, pick another number with **Change port** ("포트 바꾸기") and connect the AI app again. If you don't know which program it is, click **Regenerate token** too. That program may have received the token from your AI app.
- **If the AI app can't connect to MyStock** — check that MyStock is running and the AI connection is on.
- **Backups** — this setting and the token are not included in backups. On a new PC, turn it on and connect again.

### Zooming in and out

- **Zoom** — use a trackpad pinch, **⌘ (Ctrl) + scroll wheel**, or **⌘ (Ctrl) + `+` / `-` / `0`**. `0` returns to 100%.
- **Area** — the sidebar stays the same size. Scroll to see content that overflows.
- **Collapse the sidebar** — the **〈** button at its top leaves only the icons.

### How your data and API keys are protected

- **Keys and connections** — **API keys, brokerage access tokens, the Korea Eximbank exchange rate API key, the OpenDART API key, and the Google OAuth client and connection** are encrypted with the OS keychain. That is macOS Keychain, Windows Data Protection (DPAPI) or the Linux keyring.
- **Linux without a keyring** — the app refuses to save keys rather than leave them in plain text. Access tokens aren't written to disk either, and are fetched again when you restart the app.
- **Data folder** — only your account on this PC can read and write your **holdings, trades and dividend records**.
- **Backup files** — ⚠ even with a password, holdings and the like aren't encrypted. Don't send them to anyone ([Data backup/restore](#backing-up-and-restoring-data-bottom-of-the-settings-screen)).
- **Backup restore** — rejects files in the wrong format, files that would be excessively large when unpacked, and unencrypted API key files.
- **External access** — the app's screens load only the app's own files and the MyStock backend on this PC. External links open in your browser.
- **AI connection** — it opens only on this PC and only while you have it on. It uses a token separate from the app's, encrypted with the OS keychain ([AI connection](#ai-connection-ask-claude-about-your-portfolio)).
- **Installed app** — other programs are kept from controlling the app to extract your keys.
  - Developer tools don't open. If started with remote debugging options (`--remote-debugging-port`, etc.), it quits immediately.
  - On macOS, other programs' code can't be injected into it.

**If the API key file is damaged** — the app moves it aside in the data folder and keeps running with no keys. A red notice appears in **Settings → Register API key**.

- Enter and save your brokerage API keys again, and the notice disappears.
- If you don't use API keys, delete the file with `corrupt` in its name from the data folder, or move it elsewhere.

**If a "MyStock can't run" ("MyStock을 실행할 수 없습니다") window appears** — an environment variable that weakens connection security is set, so the app quits. Remove these variables and run it again.

`NODE_TLS_REJECT_UNAUTHORIZED=0`, `NODE_EXTRA_CA_CERTS`, `NODE_USE_ENV_PROXY`, `NODE_DEBUG`

### When a screen shows "An error occurred while displaying this screen"

The message is "이 화면을 표시하다 오류가 났습니다". Other menus keep working.

1. Click **Reload** ("다시 불러오기").
2. If it stays the same, find `main.log` via **About → Open log folder** ("정보 → 로그 폴더 열기") and attach it when you contact us.

### When the app won't start (right after installing)

| Symptom | Fix |
|---|---|
| macOS 12 (Monterey) or earlier: the app doesn't open or quits immediately | **macOS 13 or later** is required. Update via System Settings → General → Software Update. |
| macOS: "'MyStock' Not Opened" | Done → System Settings → Privacy & Security → **Open Anyway** ([details](#macos)) |
| macOS: "is damaged and can't be opened" | In a terminal: `xattr -dr com.apple.quarantine "/Applications/MyStock.app"` |
| Windows: "Windows protected your PC" | **More info → Run anyway**. If there's no button, **Unblock** in the file's properties ([details](#windows)) |
| Linux: the AppImage doesn't run | Run `chmod +x`. For FUSE errors, install `libfuse2`/`libfuse2t64`. For sandbox errors on Ubuntu 23.10 and later, install the `.deb`. ([details](#linux)) |
| An "environment variables that weaken connection security…" window appears and the app quits | Remove the variables named in the window and run it again. If you launched it from a terminal, use `unset NAME`; on Windows, check the system environment variables. ([details](#how-your-data-and-api-keys-are-protected)) |
| Brokerage queries suddenly fail (after installing a new version) | You may have denied macOS keychain access. Save your keys again in **Settings → Register API key**. |
| The screen goes white briefly and comes back | The screen crashed and the app reopened it automatically (up to 3 times a minute). If it keeps happening, a "MyStock screen error" ("MyStock 화면 오류") window appears. Restart the app, and if it repeats, send us `main.log` from **About → Open log folder**. |
| A "MyStock failed to start" ("MyStock 시작 실패") window appears and the app quits | Check the reason in the window and run it again. If it repeats, send us `main.log`. |

### When brokerage queries don't work (IP registration, security notifications)

Some brokerages restrict API use to PCs registered by IP, or send a notification when you connect. To find this PC's public IP, search "what is my IP" in a browser.

| Brokerage | Symptom | Fix |
|---|---|---|
| Toss Securities | Holdings and account queries fail (IP not allowed) | Register this PC's public IP in **Settings > Open API > Allowed IP management** in the Toss Securities WTS. If your IP changes, as with home internet, register it again each time. |
| Kiwoom Securities | Error code **8010** (different from the IP the token was issued to) or a message about the IP | Add this PC's IP in **Account APP Key management** in the Kiwoom OpenAPI portal. You can register several. If your IP changes, the app fetches a new token automatically, but it keeps failing if the IP isn't in the portal. |
| Kiwoom Securities | Error code **8001 or 8002** | The app key or secret key is wrong. Save them again in Settings. |
| KB Securities | Trade sync fails with an error saying there's more than one page | This is the rare case where a single day's trades span more than one page. The truncated list isn't saved. There's nothing more to do in the app, so please report it as a GitHub issue. |
| NH | You receive a **security notification** (access token issued) from NH | This is normal. NH sends one every time a new access token is issued. The token is reused for 24 hours, so you usually get about one a day, plus one when you change the app key. **If you get one when you weren't using the app, reissue your app key in the NH portal.** |

- ⚠ **Kiwoom Securities** — not yet confirmed with a real account. If you get an error not listed here, please let us know.
- **KB Securities** — when trades in the period span more than one page, the app automatically fetches them month by month. For a month that still does, it goes day by day.
- **No response** — if a server **doesn't respond within 15 seconds**, you see "…the server didn't respond within 15 seconds, so the request was stopped". Refresh again in a moment.
- **Error messages** — they include the brokerage's error code. Runs of 6 or more digits, such as account numbers, amounts and dates, are masked with `#`. Commas, decimal points and hyphens don't break a run, and 6-digit stock codes are masked too. The log file follows the same rule.

### When the dashboard shows "Couldn't load …, so it was left out of the totals"

Some queries failed (expired key, unregistered IP, temporary outage, etc.), so that part is missing from the totals.
**Refresh** again in a moment. If it continues, see [When brokerage queries don't work](#when-brokerage-queries-dont-work-ip-registration-security-notifications) above.

| Message | What's missing |
|---|---|
| "Toss Securities" | The whole brokerage |
| "1 KIS account" | One account |
| "US balance of 1 KIS account" | Only that account's US stocks. Domestic is shown. |

- **Net worth trend** — that day's record isn't saved, because the total is smaller than it really is. The same goes for days when dollar holdings were left out for lack of an exchange rate. If only cash is missing, stocks are recorded and just the total assets are skipped.
- **Holdings screen** — if the selected brokerage fails, the error appears at the top. Holdings received earlier stay with their time. Choose another brokerage or click **Refresh** ("새로고침").
- **When every brokerage fails** — holdings received earlier, or saved on this PC, stay on the Dashboard with their time. The Analysis screen doesn't calculate from saved holdings. If there are none, you see the error and a **Refresh** ("새로고침") button instead of ₩0. Rebalancing doesn't calculate and shows only the notice. Reports can't be saved as PDF until the holdings are received.
- **When only the US balance fails** — the US holdings records saved on this PC aren't deleted. Upcoming dividends and notifications keep working from the last records.

### When "Exchange rate not applied" appears

The live exchange rate couldn't be fetched, so dollar amounts couldn't be combined into won.

1. Check that you've entered **Settings → Korea Eximbank exchange rate API key**. It's used when the Toss Securities rate isn't available.
2. If it still doesn't work, enter a rate yourself in **Settings → USD/KRW exchange rate**.

### When "Unclassified" is large in sector weights

It includes:

- ETFs not in Toss Securities' sector classification, such as US index and covered-call ETFs
- Stocks outside the top 30 by weight in domestic ETFs, bonds and cash

Splitting domestic ETFs into their constituents needs a KIS API key. The first time you open it that day, it may look larger for about 2 minutes while the ETF sector classification is fetched.

### When dividends aren't included in P&L including dividends

If a dividend record's **account** is empty and that brokerage has several accounts, the dividend isn't added. Fill in the account for that record on the Dividends screen.

For Toss Securities, enter a **display account number** in the account nicknames in Settings. Dividends recorded under that number are then recognized too.

### About the app

![About screen — version and open-source packages](images/10-about.png)

**About** at the very bottom of the sidebar shows the app version, Electron/Chromium/Node versions, and the open-source packages and their licenses.

**Updates and logs** card:

- **New version notice** ("새 버전 알림") — on by default, and checks GitHub Releases every 6 hours. **Check now** ("지금 확인") checks right away.
  - When a new version is out, a **⬆ Get new version vX.Y.Z** ("⬆ 새 버전 vX.Y.Z 받기") link appears under the sidebar menu. It opens the release page in your browser, and you install it yourself ([Updating to a new version](#updating-to-a-new-version)).
  - Only this PC's IP is passed to GitHub. If you don't want that, uncheck it.
- **Open log folder** ("로그 폴더 열기") — opens the folder with the log file (`main.log`). Please attach this file when you contact us.
  - Long numbers such as account numbers, amounts and dates, email addresses, values that look like tokens, and your computer account name are masked.
  - Location: macOS `~/Library/Logs/@mystock/electron`, Windows `%APPDATA%\@mystock\electron\logs`, Linux `~/.config/@mystock/electron/logs`

---

## 16. Mobile App (Android and iOS, Preview)

A **read-only** app for viewing MyStock on Android phones and iPhones. It is still a **preview**: it has only some of the PC app's screens and has been checked on only a few phone models.
Screens and features are the same on Android and iPhone; differences are noted where they matter.

Like the PC app, it works without a server. Your API keys and data are stored only on that phone. Cloud backup and device transfer don't copy them.

### A look at the screens

- **Dashboard** ("대시보드") — total market value and P&L, holding weights, monthly dividends and net worth over time.
- **Holdings** ("보유") — holdings and P&L by brokerage and account. The switch at the top opens [Trade History and Watchlist](#trade-history-and-watchlist).
- **Dividends** ("배당") — dividends received by year, and expected dividends for the next 12 months.
- **Settings** ("설정") — connect brokerage keys and PC data, and turn on screen protection.

Taken on an Android emulator with sample data. You can see the same screens in the app by [looking around with sample data](#looking-around-with-sample-data).

| Dashboard | Dashboard (scrolled) | Dashboard (bottom) | Holdings |
|---|---|---|---|
| <img src="images/16-mobile-dashboard.png" width="200" alt="Mobile Dashboard — stock market value, P&amp;L, top holdings"> | <img src="images/16-mobile-dashboard-b.png" width="200" alt="Mobile Dashboard — weight by brokerage"> | <img src="images/16-mobile-dashboard-c.png" width="200" alt="Mobile Dashboard — monthly dividends and net worth"> | <img src="images/16-mobile-holdings.png" width="200" alt="Mobile Holdings — stocks and P&amp;L by brokerage"> |

| Dividends | Upcoming dividends | Settings | Amounts hidden |
|---|---|---|---|
| <img src="images/16-mobile-dividends.png" width="200" alt="Mobile Dividends — yearly total and monthly chart"> | <img src="images/16-mobile-dividends-b.png" width="200" alt="Mobile Dividends — upcoming dividends"> | <img src="images/16-mobile-settings.png" width="200" alt="Mobile Settings — brokerages and Google Sheets"> | <img src="images/16-mobile-hide-amounts.png" width="200" alt="Mobile with amounts hidden — amounts shown as dots"> |

### Trade History and Watchlist

Switch between **보유종목 · 매매내역 · 관심종목** (Holdings · Trade History · Watchlist) at the top of the **Holdings** ("보유") tab. Both new screens are view-only. Add, edit and delete in the PC app, then [import to the phone again](#viewing-your-pc-data-on-the-phone).

**Trade History** ("매매내역")

- **How current it is** — the phone doesn't ask brokerages for trades. The PC's export time is shown above the list.
- **Period covered** — for API brokerages, only the years you opened on the PC's Trade History screen. If recent trades are missing, open Trade History on the PC to fetch them, then export again.
- **Finding trades** — filter by brokerage, account and buy/sell, and search by stock name or code.
- **Monthly totals** — executed amounts of the filtered trades, split into buys and sells. Won and dollars are shown separately. Fees and taxes aren't included.
- **Realized gains** — not on the phone. If buys from a year you never opened are missing, the cost would be wrong. See them in the PC app.

**Watchlist** ("관심종목")

- **List and target prices** — the same order and targets as in the PC app. Memos aren't imported.
- **Current price and change** — fetched with the keys on this phone. Toss Securities covers Korean and overseas stocks. With only Korea Investment & Securities, you get Korean stocks only.
- **When Toss Securities doesn't work** — if you also entered a Korea Investment & Securities key, Korean stocks use its prices. Toss Securities works [only on Wi-Fi with a registered IP](#toss-securities-works-only-on-wi-fi-whose-ip-you-registered).
- **Values that couldn't be fetched** — the last price you received stays, with its time. If there is none, you see "-".
- **Refreshing** — prices load when you open the screen or come back to it. Tap **Refresh** ("새로고침") or pull down to load them right away.
- **If you see "Update the PC app and export again"** ("PC 앱을 업데이트하고 다시 내보내 주세요") — the PC app is an older version that can't export the watchlist. A list you received earlier stays.

### Install and first run

You download a file and install it yourself, without a store. A Google Play Store release is **in preparation**; the app is not on the App Store.

- **Required version** — Android 8.0 or later; iOS 16 or later on iPhone and iPad.
- **Where to get it** — on GitHub Releases, look for **releases whose tag starts with `mobile-v`**. Example: `mobile-v0.5.1`, marked **Pre-release**.
- **Not the PC app** — the two are versioned separately. The "Latest" release at the top of the list is the PC app.
- **Checking the file** — works the same way as for the PC app. See [Checking the downloaded file](#checking-the-downloaded-file-optional).

Steps 1–3 below are for Android. On iPhone and iPad, finish [Installing on iPhone and iPad](#installing-on-iphone-and-ipad) first, then continue from step 4.

1. **Get the APK** — open [GitHub Releases](https://github.com/ultracat/MyStockInfo/releases) in the phone's browser. Download `mystock-<version>.apk` (e.g. `mystock-0.5.1.apk`) from a `mobile-v…` release.
   The `v…` releases with `.dmg`, `.exe`, `.deb` and `.AppImage` files are for the PC.
2. **Allow installing from unknown sources** — when you open the APK, Android blocks it ("For your security, your phone is not allowed to install unknown apps from this source").
   - Tap **Settings** in that prompt and turn on **Allow from this source** for the app you opened the APK with (Chrome, My Files, …). Go back and tap **Install**. You can turn it off again afterwards.
   - If Play Protect warns about an unknown app, choose **Install anyway** (or **More details → Install anyway**).
3. **Updating** — download the new APK and install it over the old one. Your keys and data stay.
4. **First run** — with no keys and no data imported from the PC, a **first-run guide** appears once.
   - **예시 데이터로 둘러보기** (look around with sample data) — see the screens with a made-up portfolio first. See [Looking around with sample data](#looking-around-with-sample-data).
   - **시작하기 (설정으로)** (start — go to Settings) — opens the **Settings** tab. Enter and save the API keys for each brokerage you use. The app checks the connection once and shows the result. The brokerage then shows up on the **Dashboard**, **Holdings** and **Dividends** tabs.
   - To get keys, see [Appendix. Getting API keys](#brokerage-api-keys). You can use the same keys as on the PC.
   - After that, the app opens on the **Dashboard** if you entered a brokerage key or there are holdings to show. With only dividend records it opens on **Dividends**, and with nothing yet on **Settings**.
5. **Toss Securities** — can be queried only on Wi-Fi whose IP you registered. See [the details](#toss-securities-works-only-on-wi-fi-whose-ip-you-registered).
6. **Seeing your PC data too (optional)** — to see CSV-managed accounts, dividends and account nicknames, connect the PC's phone Google sheet. See [Viewing your PC data on the phone](#viewing-your-pc-data-on-the-phone).

⚠ Apps with different signatures can't be installed over each other. To switch between the Play Store app, the GitHub release APK and a debug build, uninstall and reinstall. This also deletes the keys you entered, so enter them again.

#### Trying a development build before a release (Android)

To try changes before they reach the next release, choose one of these.

- **Download and install** — get `mystock-debug-apk` from a **Mobile Android** run in the repository's Actions. It needs a GitHub login and is kept for 7 days. Unzip it and install `app-debug.apk` as in step 2 above.
- **Build from source** — `npm run build:mobile` → `cd mobile && npx cap sync android` → Android Studio.

Connecting a Google sheet may not work in a debug build.

### Installing on iPhone and iPad

Apple only opens apps from outside the App Store when they are **signed with the Apple ID of the person installing them**. The IPA in the release is unsigned, so you sign and install it with a tool on your computer. You don't need to build anything.

⚠ We have not yet tested signing and installing this IPA with the tools below. The same app installed on a real iPhone through Xcode has been tested. If it doesn't work, please open an [issue](https://github.com/ultracat/MyStockInfo/issues).

1. **Get the IPA** — on your computer, open a `mobile-v…` release on [GitHub Releases](https://github.com/ultracat/MyStockInfo/releases) and download `mystock-<version>-ios-unsigned.ipa`. With AltStore, download it on the iPhone. Just tapping this file on the iPhone does not install it.
2. **Sign and install** — use one of these. Both need a computer (macOS or Windows) and ask for your Apple ID.
   - [Sideloadly](https://sideloadly.io): install it on the computer and connect the iPhone with a cable. Give it the IPA and start.
   - [AltStore Classic](https://altstore.io): first use AltServer on the computer to install the AltStore app on the iPhone, and allow it as in step 3. Then pick the IPA in AltStore on the iPhone with **My Apps → +**. The iPhone must be connected to the computer running AltServer.
   - ⚠ Both are third-party programs unrelated to MyStock. Get them from their official sites, and if you are concerned, use a separate Apple ID for this.
3. **Allow it on the iPhone** — do both of these, then open the app.
   - Turn on **Settings → Privacy & Security → Developer Mode** and restart. This menu may appear only after an app has been installed this way once.
   - Tap your Apple ID under **Settings → General → VPN & Device Management** and choose **Trust**.
4. **Renew every 7 days** — an app signed with a free Apple ID **stops opening after 7 days**. Your data is still there, so **don't delete the app**. Install (refresh) it again with the same tool and the same Apple ID.
   - A free Apple ID can have only 3 such apps at a time. With a paid Apple Developer account, the app opens for a year.
   - Update to a new version the same way, over the old one. If you change the tool or the Apple ID, it may be installed as a different app without your keys and data.

#### Installing directly with Xcode

If you have Xcode on a Mac, you can install straight from the source without the tools above. The 7-day limit is the same.

1. Run `npm install` → `npm run build:mobile` → `cd mobile && npx cap sync ios` in order.
2. Open `ios/App/App.xcodeproj` in Xcode.
3. Choose your team under **Signing & Capabilities**, **change the Bundle Identifier to one of your own**, and run it.

### Looking around with sample data

You can see the screens before you get any brokerage keys. Tap **예시 데이터로 둘러보기** (look around with sample data) in the first-run guide or under **Settings → 둘러보기** (look around).

- **Everything is made up** — well-known public stocks with fake quantities, prices and account numbers. They fill the **Dashboard**, **Holdings** (with Trade History and Watchlist) and **Dividends** (received and upcoming).
- **A bar is always shown** — at the top of every tab: "예시 데이터 — 실제 계좌가 아닙니다" (sample data — not a real account) with an **끝내기** (End) button.
- **Nothing is connected or saved** — the app doesn't connect to brokerages or Google, and doesn't read or write the phone's storage. Keys and records you already have are only hidden, not changed.
- **Display settings are the exception** — if you change one such as **Hide amounts** during the sample, it stays that way afterwards.
- **Settings is locked** — it has only an **예시 끝내고 설정하기** (end the sample and set up) button instead of key entry, Google Sheets, file import and data reset. Reading (such as refresh) works; changing anything does not.
- **Ending it** — tap **끝내기** on the bar or **예시 끝내고 설정하기** in Settings to return to where you were. Fully closing and reopening the app also ends it.

### Hide amounts

Tap **Hide amounts** ("금액 가리기", the eye icon) at the top right of the screen to replace amounts and quantities held with `•••••`. Tap again to show them.

- Stock names, returns and weights stay visible. What is hidden is the same as in the PC app's [Hide amounts (⌘⇧H)](#hide-amounts-h).
- The setting is kept when you close and reopen the app. Turning it on or off does not query your brokerages again.

### App lock and screen hiding

**설정 → 화면 보호** (Settings → Screen protection) has two options. Both are stored only on that phone.

#### App lock (off by default)

With **앱 잠금** (app lock) on, you must pass device authentication before anything is shown. It uses whatever unlocks your phone: fingerprint or face, or the PIN, pattern or password. No fingerprint or face data reaches the app; it only learns whether authentication succeeded.

- **When it asks** — when the app starts, and when you return from another app after the chosen time. Choose **즉시** (immediately), **30초 뒤** (after 30 seconds) or **5분 뒤** (after 5 minutes). The default is 30 seconds.
- **Turning it on** — requires one successful authentication. If the phone has no screen lock (PIN, pattern or password), it can't be turned on; set one in the phone's settings first.
- **While locked** — you see only "잠겨 있습니다" (locked) and the **잠금 해제** (unlock) button, and no brokerage is queried. If you closed the authentication prompt, tap **잠금 해제** to bring it back.
- **After unlocking** — if the app locked while you were using it, you return to the same screen. A file you had picked or a key you were typing is still there.
- **Time behind other screens counts** — the Google consent screen also counts as time away. With **즉시**, you are asked once more when you come back from connecting a sheet.
- ⚠ If you remove the phone's screen lock after turning the app lock on, there is nothing to check against, so the app simply opens.

#### Screen hiding (on by default)

| | Setting name | What it hides |
|---|---|---|
| Android | **화면 캡처·최근 앱 미리보기 막기** (block screenshots and the recent-apps preview) | The preview in the recent-apps list, screenshots, screen recordings and screen sharing |
| iPhone | **앱 전환 화면에서 내용 가리기** (hide contents in the app switcher) | The app switcher only. iOS cannot block screenshots |

Turn it off for a moment when you need a screenshot. It applies immediately.

### Removing (uninstalling and your data)

- **Just a brokerage's keys** — delete them in **Settings**. Revoking or reissuing the key on the brokerage's portal is a separate step.
- **The Google sheet connection** — tap **Disconnect** under **Settings → Google Sheets**. Data already imported stays. Remove the app's access to your Google account in your Google Account settings (Security → Third-party apps & services).
- **Just the records (keys stay)** — tap **Reset this device's data (keep keys)** ("이 기기 데이터 초기화(키 유지)") under **Settings → This device's data**. It deletes imported holdings, trades, dividends and watchlist, and the values fetched so far. It asks once more; ⚠ this cannot be undone.
  - Brokerage keys and the Google connection (including the sheet address) stay. A connected sheet is imported again next time.
  - Records imported from a file come back only if you import the file again.
  - Use it too for data left behind after disconnecting the sheet.
- **Everything (Android)** — uninstall the app: Android Settings → Apps → MyStock → Uninstall, or long-press the icon and uninstall. Every stored key, token and record is deleted.
- **Everything (iPhone)** — keys can remain in the device's keychain after the app is deleted. Other apps can't read them, and MyStock erases them when it is reinstalled and opened. To remove them completely, delete the brokerage keys and disconnect Google in **Settings** before deleting the app.
- **Google sheets the PC created** — delete them in your Google Drive.

See the [privacy policy](../PRIVACY.en.md) for details.

### When the app won't start or data looks wrong

- **"The app could not start"** ("앱을 시작하지 못했습니다") — tap **다시 시도** (Retry). If it keeps failing, tap **기록만 초기화(키 유지)** (reset records only, keep keys). You don't need to uninstall the app.
  - This deletes only the records stored on the phone, then starts the app. Brokerage keys are not deleted.
  - The connected sheet address is kept too. If it could not be read, enter it again in Settings.
- **"Some saved data could not be read and was cleared"** ("저장해 둔 데이터 일부를 읽지 못해 비웠습니다") — a stored file was damaged, for example by a power loss while saving. Only that file is cleared, the app keeps starting, and your keys are untouched. Restore whatever was cleared. The notice says whether it was the sheet connection or the file data.
  - Data from the sheet: **Settings → Google Sheets → Import now**
  - The sheet connection: connect the sheet again under **Settings → Google Sheets**
  - Data imported from a file: import it again under **Settings → Import from file** ("파일에서 가져오기")
  - Values from a brokerage: query again
- **"The device's secure storage could not be read"** ("기기 보안 저장소를 읽지 못했습니다") — your keys are not gone, so you don't need to enter them again. Unlock the device and tap **다시 시도** (Retry).

### What works now

If you have no keys and no data from a sheet or file, each screen shows "Enter a brokerage key in Settings" ("설정에서 증권사 키를 넣어 주세요") and a **Go to Settings** ("설정으로") button.

#### Dashboard tab

Pull down from the top of the screen and release to reload, the same as the **Refresh** ("새로고침") button. From top to bottom:

- **Summary card** — total market value ("총 평가금액"; total assets including cash are shown below under Net worth over time, as recorded by the PC), unrealized P&L and return (against cost), **today's P&L (vs. previous close)** ("오늘 손익 (전일 대비)"), P&L including dividends, and dividends this year (against invested amount).
- **Top holdings by weight** — shows 5; expand with **show top 10** ("상위 10개까지 보기"). Each row shows "오늘 +amount (%)" (today). Tap a row to open Holdings.
- **Weight by brokerage** — one stacked bar and a list.
- **Monthly dividends** — pick a **year** or **Next 12 months** ("앞으로 12개월") with the buttons at the top. Dark bars are dividends received, faded bars are expected (all after tax, in KRW). Tap a bar for that month's amount. This year's "받음" (received) amount equals dividends this year above.
- **Net worth over time** — 1M, 3M, 1Y, All. If the PC app has recorded total assets, switch with the **Stocks / Total assets** ("주식 / 총자산") buttons. The date the PC app recorded the value is shown below it.

**Today's P&L** uses the same formula as the PC [Dashboard](#how-todays-pl-is-calculated). The phone doesn't fill in missing holdings from quotes, so the amount can differ from the PC.

- It includes only holdings **queried live on the phone** from brokerages that provide a previous close (Toss Securities, Korea Investment & Securities domestic).
- Holdings shown as PC basis or last fetched, and other brokerages, show "—" and are left out of the total. You then see "일부 제외 — N종목은 전일 종가 없음" (partly excluded — N stocks have no previous close).

#### Holdings tab

Pick a brokerage and account to see holdings and P&L. Each stock has two lines: name and value, then code, quantity and P&L. USD stocks show the KRW estimate small underneath.

If a **refresh** fails while you're looking (for example, you moved to mobile data and Toss Securities is blocked), the last values received stay on screen. You see a short notice, and the summary shows when they were fetched, like "Last live fetch · Dec 22, 3:05 PM" ("마지막 실시간 조회 · …"). The brokerage's original error is under **More** ("자세히").

#### Dividends tab

- **Monthly dividends** ("월별 배당") — same as on the Dashboard. This year includes what is expected through December; past years show only dividends received.
- **Expected by month** ("달마다 예상 배당") — expected amounts (after tax) from this month on. Tap a month to see it by stock.
- **Records** ("배당 기록") — dividends received in the selected year, grouped by month. Each group header shows that month's total.
- **Upcoming** ("다가오는 배당") — dividends confirmed for payment and this month's expected ones (before tax).

Expected and upcoming dividends appear when the phone has a Korea Investment & Securities key. Expected amounts are estimated from your current quantities and past dividends, so actual amounts can differ. Received dividends go up to the PC app's last export, so later payments appear after the next one.

#### Settings tab

- **Brokerage API keys** — add and remove them. The phone doesn't share keys with the PC app, so enter them on the phone separately.
- **PC data** — bring it in through [Google Sheets](#viewing-your-pc-data-on-the-phone) or [Import from file](#importing-from-a-file-without-google).

### PC basis and last fetched

When a brokerage can't be queried right now, the app shows another value instead and counts it in the totals.

| Name | What it is | What it needs |
|---|---|---|
| **Last fetched** ("마지막 조회") | What **this phone** itself last got from that brokerage | Nothing. It is kept every time values arrive |
| **PC basis** ("PC 기준") | What **the PC** got from the brokerage and exported to the sheet or file | A Google Sheets connection or an imported file |

This is how the value is chosen. Only one is used per brokerage, so values are never mixed or counted twice.

| Situation | Value used |
|---|---|
| The query works | Always the live value |
| There is a key, but that brokerage can't be queried at all (outside the allowed IP, network error, in use on another device) | Last fetched or PC basis, whichever was **got from the brokerage more recently** |
| The brokerage has no key on the phone | PC basis |
| Only a single account failed | Not replaced |
| The live dollar exchange rate is unavailable | The last rate received or the PC's exported rate, whichever is more recent |

#### Labels on the screens

| | Last fetched | PC basis |
|---|---|---|
| Brokerage | "Toss Securities — last fetched 14:05 (3 hours ago)" ("토스증권 — 마지막 조회 14:05 (3시간 전)") | "Toss Securities — PC basis · fetched Dec 22, 3:05 PM" ("토스증권 — PC 기준 · 12월 22일 오후 3:05 조회") |
| Exchange rate | "Rate: last fetched 14:05 (3 hours ago)" ("환율: 마지막 조회 14:05 (3시간 전)") | "Rate: PC basis · … exported" ("환율: PC 기준 · … 내보냄") |
| Dashboard | "Totals include last-fetched values" ("합계에 마지막 조회 값이 들어 있습니다") | "Totals include PC-basis values" ("합계에 PC 기준 값이 들어 있습니다") |

- **Old values** — "stale" ("오래됨") is added after 7 days. Last fetched also shows the date when it isn't today.
- **The "fetched" ("… 조회") time on PC basis** — when **the PC last got the values from that brokerage**. With several accounts, it is the oldest one. Exporting again later doesn't make it newer.
- **When it says "exported" ("… 내보냄")** — sheets and files from an older PC app have no fetch time, so the export time is shown. Exchange rates always show the PC's export time.

#### When last-fetched values are kept and erased

- They remain after you restart the app.
- They are used only when **every account** of that brokerage has been fetched. If any account was never fetched, they aren't used.
- Paper-trading accounts are not kept.
- Changing or deleting that brokerage's key erases them. The last exchange rate received stays even then. It is separate from a manual rate.
- **Reset this device's data (keep keys)** erases both the holdings and the rate.

#### Good to know about PC-basis values

- Those accounts' dividends count in P&L including dividends, and their nicknames are shown. The holdings also count toward upcoming (expected) dividends.
- After you disconnect the sheet, PC-basis values from the sheet are no longer used.
- If an import skipped the holdings tab ("this tab keeps its previous data", "이 탭은 이전 데이터를 그대로 둡니다"), the holdings imported earlier stay, with their own time.

### Importing from a file without Google

A way to move PC data to the phone without a Google account. The file you create on the PC is described in [Phone file](#phone-file-send-to-your-phone-without-google).

1. **PC** — in **Settings → Phone file** ("휴대폰용 파일"), set a passphrase (8 characters or more) and click **Export phone file** ("휴대폰용 파일로 내보내기").
2. Move the file (`mystock-phone-<date>.mystock`) to your phone. Send the passphrase by **a different route** than the file, or memorize it.
3. **Phone** — tap **Settings → Import from file → Choose file** ("파일 고르기") and pick the file. No storage permission is requested.
4. **Phone** — enter the **file passphrase** ("파일 암호") and tap **Import** ("가져오기"). When the card shows the PC's export time, like "File basis 2026-12-24 15:05" ("파일 기준 …"), you're done.

- **What is imported** — the same as the phone sheet. See [What comes from the sheet](#what-comes-from-the-sheet).
- **With a wrong passphrase** — you see "The passphrase is wrong or the file is damaged" ("암호가 맞지 않거나 파일이 손상되었습니다") and **nothing changes.** Just enter it again. The passphrase is not stored on the phone.
- **No automatic updates** — the file holds the values at export time. Export and import again to replace everything with the new values.
- **If a Google sheet is also connected** — whichever was applied later is shown.
  - Once the PC exports something **newer** to the sheet after a file import, the phone switches to the sheet's values automatically, and the card says so.
  - If the sheet's export time is older than the file's, automatic import does not overwrite the file's values. Tapping **Import now** ("지금 가져오기") yourself does switch to the sheet.
- ⚠ **Delete the file from the phone when you're done** — it contains your holdings and account numbers. It is encrypted, but it stays in the downloads folder. Remove the data the app imported with **Settings → Reset this device's data (keep keys)**.

### Viewing your PC data on the phone

The phone app reads the data the PC app exported to Google Sheets. Set up [Google Sheets integration](#google-sheets-integration) on the PC first.

1. **PC** — in **Settings → Google Sheets integration**, check that your Google account is connected and tick **Automatic export** ("자동 내보내기"). The **"MyStock (휴대폰용)"** sheet is created in your Google Drive shortly afterwards.
2. **PC** — click **Copy** ("복사") next to the **phone sheet** ("휴대폰용 시트") ID that appears on the same card. Move the ID to your phone with a messenger, a note, etc.
   - Don't use the **Spreadsheet ID** further up. That is the "MyStock" sheet you edit by hand.
   - The ID isn't a password. Unless you shared the sheet, it opens only with your Google account.
3. **Phone** — in **Settings → Google Sheets**, paste the ID (or the sheet's full address) into the box and tap **Connect** ("연결").
4. **Phone** — pick **the same Google account you connected on the PC** and tap **Allow**. The app asks only to **read** your spreadsheets.
5. The phone reads the sheet right away and updates the dashboard, holdings and dividends screens. The card shows the last import time, the PC export time and the PC exchange rate.

#### What comes from the sheet

- **Made the same as on the PC** — holdings and trades of accounts you manage yourself (CSV), dividend records, account nicknames, monthly net worth records (net worth over time), and monthly average rates for dollar dividends.
- **Watchlist** — the list and target prices. Current prices are fetched on the phone.
- **API brokerages' trades** — shown only on the [Trade History](#trade-history-and-watchlist) screen.
- **API brokerages' holdings** — kept aside and used only when the phone has no key or can't query. See [PC basis and last fetched](#pc-basis-and-last-fetched).

#### How often it updates

- **PC** — rewrites the phone sheet about **30 seconds** after its data changes. If the PC is off, the phone keeps showing what was last exported.
- **Phone** — reads the sheet **when the app opens or comes back** (**at most once every 5 minutes**). Tap **Import now** ("지금 가져오기") to read it right away.

#### Good to know about the phone sheet

- ⚠ **Don't edit the phone sheet by hand** — the PC overwrites it whole every time its data changes. Make changes in the PC app, or edit the "MyStock" sheet and import it on the PC.
- **The phone only reads** — if the PC is still exporting or the sheet's format doesn't match, nothing changes. A missing or malformed tab is skipped and keeps its previous data.
  - If every API-brokerage row in the trades tab is malformed, only those trades keep their previous data. The other trades are imported.
  - In the holdings tab, rows with quantity 0 and malformed rows of API brokerages are left out one by one, and the app tells you how many.
- **After changing the sheet** — the times and exchange rate on the card are marked "이전 시트" (previous sheet) until the new sheet is imported.
- **Disconnect** ("연결 해제") — only stops importing. Data already imported stays.
- **Exchange rate for dollar dividends** — the PC converts dollar dividends at **the average rate of the month they were paid**, using the Korea Eximbank key. The phone uses the monthly averages the PC exports to the sheet, so the amounts match.
  - If the PC has no key or couldn't get a month's rate, that month alone is converted at the **current rate**. Dividends this year then show "Some dollar dividends converted at the current rate" ("일부 달러 배당은 현재 환율로 환산") and can differ slightly from the PC.
- **Reconnect Google every 7 days** — the phone app's Google sign-in is still in **testing mode** (before Google's app verification), so the permission **expires every 7 days**. Automatic reads then stop. Tap **Reconnect Google** ("Google 다시 연결") on the card and allow again.
  - Only accounts registered as test users can connect. With other accounts, use [Importing from a file without Google](#importing-from-a-file-without-google).

### Using Toss Securities on the phone

#### Using the same key as your PC

Toss Securities connects in only one place per key. If you put the same key on both the phone and the PC, **only the device that connected last** can query. The other shows the ["In use on another device" banner](#when-in-use-on-another-device-appears-toss-securities).

To reconnect on the phone, tap **Reconnect** ("다시 연결") in the banner or open the app again (bring it to the front). This time the PC is cut off.

#### Toss Securities works only on Wi-Fi whose IP you registered

The Toss Securities Open API accepts queries only from IPs registered in the WTS under **Settings > Open API > Allowed IP management** ("설정 > Open API > 허용 IP 관리").

- **Mobile data doesn't work** — LTE/5G keeps changing IP, so it can't be registered. It is blocked even if you were already connected.
- **Where it works** — connect to Wi-Fi whose IP you registered, such as at home or work.
- **When it's blocked** — the dashboard, holdings and watchlist screens show the reason. Holdings are shown from [last fetched or PC basis](#pc-basis-and-last-fetched) values instead.
- **Other brokerages** — Korea Investment & Securities and others have no such limit and work on mobile data. Kiwoom needs allowed addresses registered in its portal, so it can be blocked the same way.

### What doesn't work yet

- **Automatic dividend sync** — the phone doesn't fetch dividend records from brokerages.
- **Editing** — entering dividends or trades, CSV import, account nicknames and other edits are done in the PC app.
- **Other screens** — analysis, returns by stock and others aren't there yet.

---

## Appendix. Getting API Keys

MyStock **ships with no keys built in.** Get the keys for the features you want and enter them in Settings.

| Feature | Key needed | Where to enter it | Guide |
|---|---|---|---|
| Brokerage account queries and dividend sync | Brokerage Open API key | Settings → Register API key | [Brokerage API keys](#brokerage-api-keys) |
| Google Sheets export/import (experimental) | Google OAuth client (Client ID/Secret) | Settings → Google Sheets integration | [Setting up a Google API key](#setting-up-a-google-api-key-oauth-client) |
| Monthly average exchange rate for dollar dividends, fallback exchange rate | Korea Eximbank exchange rate API key | Settings → Korea Eximbank exchange rate API key | [Korea Eximbank exchange rate API key](#korea-eximbank-exchange-rate-api-key) |
| Disclosure notifications for Korean stocks | OpenDART API key | Settings → OpenDART API key | [OpenDART API key](#opendart-api-key) |

> ⚠ API keys (Client Secret, app secret, appSecret) are like passwords. Don't send them to anyone or show them while screen sharing.
> MyStock stores keys only with this PC's OS-keychain-based encryption, and uses each key only to connect to the service that issued it. Secret values aren't shown again after saving.

### Brokerage API keys

Enter the values you get in [Settings → Register API key](#2-connecting-your-brokerages-settings).
Application steps can change at any time, so this manual only tells you **where to look**.
Brokerages without an API connection, such as Samsung Securities and Mirae Asset Securities, are used via CSV without a key.

| Brokerage | Values to enter in MyStock | Official guides |
|---|---|---|
| **Toss Securities** | Client ID, Client Secret | [Open API guide](https://developers.tossinvest.com/docs) |
| **KIS** | App key, app secret, first 8 digits of the account number, last 2 digits (product code) | [Service guide](https://apiportal.koreainvestment.com/about-howto), [GitHub](https://github.com/koreainvestment/open-trading-api) |
| **NH (Namuh)** | App key, app secret | [NHPLUG portal](https://www.nhplug.com), [GitHub](https://github.com/PLUG-OpenAPI) |
| **Kiwoom Securities** | App key, secret key | [REST API guide](https://openapi.kiwoom.com/guide/apiguide), [GitHub](https://github.com/Kiwoom-Securities/Kiwoom-REST-API) |
| **LS Securities** | App key, secret key | [LS Securities OPEN API](https://openapi.ls-sec.co.kr) |
| **DB Securities** | App key, secret key, that account number | [DB Securities Open API](https://openapi.dbsec.co.kr), [GitHub](https://github.com/DBsecurities/dbsec-open-api) |
| **KB Securities** | appKey, appSecret, the account number linked to the API | [KB Securities website](https://www.kbsec.com), customer center |

- With Kiwoom, LS, DB and KB Securities, each key is tied to **one account**.
- ⚠ **The Kiwoom, LS and DB Securities connections haven't been confirmed with a real account yet.**

#### Getting a Toss Securities key

1. Log in to Toss Securities WTS (web) and get the key under **Settings > Open API**.
2. Further down the same screen, register the public IP of the PC running MyStock in **Allowed IP management**.

- Queries from unregistered IPs are blocked. If your IP changes, as with home internet, register it again each time.
- "Getting started" in the official guide covers registering a client and allowed IPs, in order.

#### Getting a KIS key

1. Open an account and link your ID first.
2. Apply under **API application** ("API신청") at the top of [KIS Developers](https://apiportal.koreainvestment.com). On the KIS website or app, it's the Open API service application.

- Only **real-trading** app keys are supported. Paper trading isn't.
- The product code is usually `01` for a general (comprehensive) account.

#### Getting an NH key

1. On the API guide page of the [NHPLUG portal](https://www.nhplug.com), click **Apply for API use**. Log in by QR code in the Namuh MTS app or with a joint certificate on the website.
2. After applying, check the app key and secret under **View secret**.

- You don't enter an account number. The account list is found through the API. Paper-trading accounts appear too.
- NH sends a security notification every time a new token is issued. The app reuses each token for 24 hours.
- The NHPLUG portal also lists testbed error codes.

#### Getting a Kiwoom Securities key

1. Log in to the [Kiwoom OpenAPI portal](https://openapi.kiwoom.com) and choose **Apply for API use**.
2. Register an app and check the App Key and Secret Key.
3. In the same portal's Account APP Key management, **register the IP of the PC you'll use** (up to 10).

- If your IP changes, add the new IP in the portal.
- Real-trading and paper-trading keys are issued separately. MyStock supports **real-trading keys only**.
- The README on the official GitHub also covers getting a key and setup, in order.

#### Getting an LS Securities key

1. Log in to the LS Securities website with a certificate and go to **Customer Center > Trading Systems > API > Register/Cancel**.
2. **Register for xingAPI first.**
3. Choose OPEN API, enter your account and password, and agree to the terms.
4. Check the app key and secret key on the same screen.

- The key is tied to the account you applied with.
- MyStock assumes real keys. Paper-trading keys are applied for separately.
- The portal's "Getting started" examples differ from the per-TR API guides in places. Go by the API guide.

#### Getting a DB Securities key

1. Log in to the DB Securities website with a joint certificate and go to **Online Branch > OpenAPI application**.
2. Choose accounts (up to 3) and agree to the terms. The app key and secret are then issued.

- You get **a separate key for each account**. MyStock stores one set of keys per brokerage, so only one account is connected.
- Keys must be reissued **every year**.
- The API doesn't return the account number, so you enter it for display.

#### Getting a KB Securities key

Apply in the Open API menu of the [KB Securities website](https://www.kbsec.com) after identity verification. It's an open beta for individual customers in 2026.
Menu names may change, so look for "Open API" on the website.

- Only the account tied to the key syncs automatically. Manage other KB accounts with CSV.
- IRP and pension savings accounts can't be linked via the API. We've confirmed that only newly opened general accounts can be linked.

### Setting up a Google API key (OAuth client)

Needed for the [Google Sheets integration](#google-sheets-integration). It's free and you only do it once.
The app signs in with your Google account, so you create an **OAuth client** (a Client ID and Client Secret pair), not an "API key".
Google Cloud Console screen names change often. If you can't find a name below, look for a similar menu.

1. Sign in to [Google Cloud Console](https://console.cloud.google.com) and create a **New project** (name, e.g., MyStock).
2. In **APIs & Services → Library**, find **Google Sheets API** and **Google Drive API** and click **Enable** on each.
3. Set up the **OAuth consent screen** (or "Google Auth Platform").
   - Choose **External** as the user type and enter an app name and support email. You don't need to add scopes. MyStock requests them at sign-in.
   - Add **your own Google account** that you'll connect in MyStock as a **Test user** (audience).
4. In **Credentials → Create credentials → OAuth client ID**, choose **Desktop app** as the application type and create it.
5. Copy the **Client ID** and **Client secret** into MyStock under **Settings → Google Sheets integration**.

Good to know:

- **Sign-in expires every 7 days** — This happens while the publishing status is **Testing**. MyStock then opens the sign-in window again.
- **To stop the expiry** — Switch to **Publish app (production)** on the OAuth consent screen. It works for your own use without verification. You just get an "unverified app" warning at sign-in.
- **Permissions requested** — Reading and writing spreadsheets, Drive access to **only the files MyStock created**, and your email address. It doesn't see other files in your Drive.
- **Security** — Don't share your client secret with anyone.

### Korea Eximbank exchange rate API key

This free key is **for public exchange rate lookups and is unrelated to your accounts**. It has two uses:

- Converting dollar dividends to won at **the average exchange rate of the month they were received**
- Getting a fallback rate when the Toss Securities rate isn't available

The app works without it, but dollar dividends are then converted at today's rate (or the manual rate).

1. Open the [Open API current exchange rate page](https://www.koreaexim.go.kr/ir/HPHKIR020M01?apino=2&viewtype=C) on the Korea Eximbank website.
   - From the homepage, it's **Open API → Open API list → Current exchange rate**. Menu names may change.
2. On the **Open API key issuance** tab, complete a **simple identity verification** and apply for a key.
3. Copy the issued key (about 32 letters and digits). You can view it again under **My key issuance history** in the same place.
4. Paste it into MyStock under **Settings → Korea Eximbank exchange rate API key** and click **Verify and save**. The app checks the key with one query and saves it. The label next to the title changes to **Saved**.

Good to know:

- **Publication time** — Rates are published **around 11 a.m. on business days**. Before that, the previous day's rate is used. There's no data for weekends and public holidays.
- **Daily call limit** — Each key has a limit (the known value is 1,000 calls a day). MyStock saves past rates once fetched, so you usually won't reach it.
- **"Today's call limit has been reached" notice** — A very long dividend history can cause this on the first run. The key was saved, and lookups start working the next day.
- **Rejected right after issue** — A new key may not work immediately. Try saving it again a little later.
- **May be destroyed after 2 years** — **Keys may be destroyed** once the personal data retention period (2 years) has passed. A destroyed key can't be used again (per Korea Eximbank).
- **When to get a new key** — If one day you see "This API key was rejected" or dollar dividends are only converted at today's rate, **get a new key** and replace it in Settings.
- **Don't share it** — You'd share the limit, and the key is in the name of the person it was issued to.

### OpenDART API key

This free key fetches the disclosure list from DART, the Financial Supervisory Service's electronic disclosure system. It's used only for the [Disclosures on my stocks](#disclosures-on-my-stocks) card and notifications.

1. On [OpenDART](https://opendart.fss.or.kr/), open **인증키 신청/관리 → 인증키 신청** (API key application). Menu names may change.
2. Apply with your email and get the 40-character key. You can view it again under **인증키 관리** (key management).
3. Paste it into MyStock under **Settings → OpenDART API key** ("OpenDART 인증키") and click **Verify and save**. When the label next to the title changes to **Saved**, you're done.

Good to know:

- **What is sent** — only the key and a date. The app fetches that day's list and picks out your stocks on this PC, so your holdings aren't sent.
- **Daily limit** — usually 20,000 requests. The app never makes more than 3,000 a day. If OpenDART says the limit is reached, the app pauses until the next day.
- **Don't share it** — the OpenDART terms of use forbid letting anyone else use your key.

---

## Appendix. Running an Unsigned App for the First Time

MyStock is a personal project. It has no Apple Developer ID certificate, Apple notarization or Windows code-signing certificate.
So macOS or Windows may block it the first time you run it. The macOS build has only a local signature without a certificate (ad-hoc).
It usually isn't blocked as a "damaged app", but it is blocked once at first as an app from an "unidentified developer".

These instructions are as of November 2026. If button names or locations differ after an OS update, check the official guides in each section.

### macOS

1. Open the `.dmg` and drag **MyStock** into the **Applications** folder.
2. Open MyStock from the Applications folder. If a "'MyStock' Not Opened" window appears, click **Done**. Don't click **Move to Trash**.
3. Go to **System Settings → Privacy & Security** and find the **Security** section further down. Click **Open Anyway** next to "'MyStock' was blocked to protect your Mac.".
   - This button is shown **only for about an hour** after you try to open the app. If you don't see it, start again from step 2.
4. Click **Open** in the window that appears again, and confirm with your Mac password or Touch ID. After that it opens normally.

On macOS 14 and earlier, Control-click (right-click) in Finder → **Open** also works. It no longer works on **macOS 15 (Sequoia) and later**, so follow the steps above.

#### If you see "damaged and can't be opened"

If "'MyStock' is damaged and can't be opened" appears, remove the quarantine flag added during download. Run the following in a terminal and open the app again.

```bash
xattr -dr com.apple.quarantine "/Applications/MyStock.app"
```

#### If a keychain access prompt appears

It appears when you save an API key or when the app first reads a saved key. Click **Always Allow**.

- It may appear again when you update the app, because the signature changes with each version.
- If you click **Deny**, the app can't read your saved keys and brokerage queries fail. In that case, save your keys again in **Settings → Register API key**.

Official guides: [Open a Mac app from an unknown developer](https://support.apple.com/guide/mac-help/mh40616/mac), [Safely open apps on your Mac](https://support.apple.com/102445)

### Windows

1. Run `MyStock.Setup.<version>.exe`.
2. If a **"Windows protected your PC"** (Microsoft Defender SmartScreen) window appears, click **More info**. Check that the file name is `MyStock.Setup.<version>.exe`, then click **Run anyway**.
3. It installs right away without a confirmation screen, and MyStock starts when it finishes. It installs only for the user account you're logged in with and needs no administrator rights.

#### If there's no More info button or it keeps getting blocked

Right-click the downloaded file → **Properties** → check **Unblock** at the bottom → click **OK**, and run it again. In PowerShell, it's:

```powershell
Unblock-File -Path "$env:USERPROFILE\Downloads\MyStock.Setup.<version>.exe"
```

#### If there's no allow button at all

**Smart App Control, company security policies (AppLocker, Microsoft Defender for Endpoint), or antivirus software** is blocking it.

- On a work PC, ask your IT department for an exception.
- We recommend not turning off Smart App Control yourself. Recent Windows versions let you turn it back on, but older versions require resetting the PC.

Official guides: [Microsoft Defender SmartScreen overview](https://learn.microsoft.com/windows/security/operating-system-security/virus-and-threat-protection/microsoft-defender-smartscreen/), [Smart App Control FAQ](https://support.microsoft.com/topic/285ea03d-fa88-4d56-882e-6698afdb7003)

### Linux

#### Ubuntu/Debian-based systems: `.deb` (recommended)

```bash
sudo apt install ./MyStock-<version>.deb
```

- It also sets up the sandbox configuration automatically, and MyStock appears in your app menu.
- To remove it, run `sudo apt remove mystock`. The data folder `~/.config/@mystock/electron/` remains.

#### Other distributions: AppImage

It runs without installing. Make it executable first.

```bash
chmod +x MyStock-<version>.AppImage
./MyStock-<version>.AppImage
```

#### Troubleshooting on Linux

**FUSE-related error** ("dlopen(): error loading libfuse.so.2", etc.) — Install the FUSE 2 library.

- Ubuntu 22.04: `sudo apt install libfuse2`
- Ubuntu 24.04 and later: `sudo apt install libfuse2t64`
- If you can't install it: run `./MyStock-<version>.AppImage --appimage-extract-and-run`

**Sandbox error on Ubuntu 23.10 and later** ("The SUID sandbox helper binary was found, but is not configured correctly", etc.) — **Install the `.deb` instead.**

- The distribution's AppArmor policy causes this. The `.deb` installs an AppArmor profile for MyStock automatically. An AppImage runs from a different path each time, so it can't be allowed in advance.
- The `--no-sandbox` option also lets it run, but it turns off security isolation. Use it only for a quick test.

**API keys aren't saved** — Without GNOME Keyring or KWallet, keys can't be encrypted safely. MyStock **refuses to save them** rather than storing them in plain text.

- A red notice then appears above **Settings → Register API key**.
- Install and run `gnome-keyring` or KWallet, restart the app, and save your keys.
- Brokerages managed only with CSV don't need keys, so you can keep using them as they are.

Official guide: [AppImage — FUSE-related errors](https://docs.appimage.org/user-guide/troubleshooting/fuse.html)

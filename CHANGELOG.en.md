# Changelog

[한국어](CHANGELOG.md) | English

Changes in each MyStock version. Download installers from [GitHub Releases](https://github.com/ultracat/MyStockInfo/releases).
For how to use each feature, see the [user manual](docs/user-manual.en.md).

## v1.11.2 — 2027-01-02

- Fixed a security issue when restoring a backup: a file whose name differed only in upper and lower case could overwrite your Google connection or API keys.
- Holdings — refreshing didn't fetch deposits and withdrawals again for **principal based on deposits** ("입금 기준 투자원금"), so money you had just deposited looked like profit. Fixed.
- Rebalancing — saving a target weight typed as `62,5` or `60%` deleted that stock's target. The app now tells you instead of saving.
- Fixed dividends from two accounts being mixed when you changed a brokerage key to another login while dividends were being fetched.
- Fixed the annualized return showing thousands of percent for an account whose first deposit counts as today.
- Trades in currencies other than KRW and USD were counted as if they were won. They are now left out of realized gains and cost analysis, and the app says so.
- Dollar dividends and buys without an exchange rate are no longer dropped silently. The year-end tax helper shows how many were left out, and the regular investment plan shows "환율 미적용" (no exchange rate) instead of "누락" (missed).
- Fixed Korean and US stocks that pay once or twice a year missing from the dividend forecast.
- Fixed stocks losing their sector on days when part of the Toss Securities sector data couldn't be fetched.
- Fixed the "올해" (this year) return missing from the Analysis screen in December.
- Connecting a Google account or changing an account's tax type in Settings now shows up on other screens right away. Before, you had to restart the app.
- Adding a trade while a watchlist detail is open now shows when you come back to it.
- Editing a trade no longer accepts a negative fee or tax, and the app shows why when alert settings can't be saved.
- The phone spreadsheet and file now include each account's tax type (ISA, pension savings, IRP).

## v1.11.1 — 2027-01-01

- Fixed the "please reconnect" error staying on screen after you reconnected your Google account, when automatic export had failed because the sign-in expired. Reconnecting now clears the error right away and exports automatically 30 seconds later.

## v1.11.0 — 2027-01-01

- On the Dashboard, the **Today's P&L — by stock** ("오늘 손익 — 종목별") and **Total assets** ("총자산") cards can now be expanded and collapsed. They start collapsed and have moved to the bottom of the screen. The totals still appear in the summary cards at the top.
- Added **AI connection** ("AI 연결") to Settings. You can ask Claude Desktop or Claude Code about your portfolio. It is read-only and off at first. Whatever the AI reads is sent to the company that makes it, so by default only weights are sent, in 5% ranges and without amounts. A rough estimate of the total still can't be fully ruled out. Account numbers, API keys and memos are never sent.
- Added **profit contribution** ("수익 기여도") to the Analysis screen. It shows how much each stock made or lost over the chosen period, split into price, currency and dividends. Stocks you've sold completely are included, and the rows add up to the total. The period switches together with the time-weighted return card. Stocks that can't be calculated are left out with a reason.
- Added a **portfolio check** ("포트폴리오 점검") to the Analysis screen. It compares the weight of your largest stock, sector, currency and brokerage, your cash, stocks with buy warnings and more with limits you set yourself. You can change or clear the limits. Items that can't be judged because data is missing are shown as "확인할 수 없음" (can't be checked), not as a pass.
- Buy-warning badges and sector weights are fetched again every 30 minutes while the screen is visible. If a fetch fails, the app tries again by itself shortly after.
- Added **price after selling** ("판 뒤 주가") to the Realized Gains screen. For each stock sold that year it shows the average sale price, the current price, the change since the sale and the difference in money. Quotes come from Toss Securities or KIS, only when you open the card. Missed dividends and fees aren't included.
  A stock that may have split since the sale is marked "액면분할이 있었는지 확인" (check for a stock split) instead of showing a wrong difference, and the card says why any stock was left out.
- Added **overseas stock tax filing data** ("해외주식 양도세 신고 자료") to the Realized Gains screen. It lists foreign stock sales in general accounts by settlement year with settlement-date exchange rates and exports them to CSV. You can pick first-in, first-out or moving average for each brokerage. Sales that can't be calculated, and sales whose tax year needs checking, are shown separately. For Toss Securities, the fill time gives the US trade date and the order of same-day trades (for trades fetched earlier, open those years again in Trade History). Lines whose settlement date may be a day off, or whose cost depends on the order of same-day trades, are marked. Requires a Korea Eximbank exchange rate key.
- Dividends — save the payment dates and last days to buy of upcoming dividends as a calendar file (.ics) and see them in your phone's or computer's calendar ("캘린더 파일로 저장" on the dividend calendar card). Account numbers are never included, and amounts and quantities only if you choose to.
- Dividends — added a **Dividend growth** ("배당 성장") card. It compares the dividend per share of your holdings year by year and shows the year-on-year change, 3- and 5-year annual averages and years in a row without a cut. It also shows the overall change across your holdings. Years with a different number of payments, moved record dates, a split or a special dividend aren't compared, and the reason is shown. Requires a KIS API key.
- Fixed a dividend being counted twice in upcoming dividends and the 12-month forecast when a stock with record dates around the 1st had one announced at the end of the previous month because of a holiday.
- **Today's P&L**: holdings without a previous close from the brokerage (NH, Kiwoom, LS, DB and KB Securities, KIS overseas, CSV-managed brokerages) are now calculated from Toss Securities or KIS quotes if you have either key. The card shows which quotes were used and why any stock was left out.
  A stock is left out instead of showing a wrong amount if its quote is far from the holding's price, its day's move is over 30%, or it had no trades on the latest trading day. If Toss Securities is in use on another device, the app doesn't reconnect.

## v1.10.0 — 2026-12-31

### Numbers
- Fixed Toss dividends already received still being listed as upcoming and counted twice.
- The Analysis total and weights, ETF look-through weights and dollar asset P&L now use the same market value as the dashboard. CSV holdings without a current price are no longer left out of Analysis.
- The year-end tax helper and ISA figures no longer include holdings from brokerages whose key was removed or from old accounts.
- Dollar shares with zero cost (free or event shares) are now included in the Holdings totals even when they are the only dollar holdings.
- Dividends — when a market's balance can't be fetched, total invested shows "일부 조회 실패" (some lookups failed), and the brokerages that failed are listed with the reason.
- Without an exchange rate, cost analysis and the year-end tax helper show "환율 미적용" (no rate applied) instead of ₩0.
- Renamed the report's "Change in net worth" to "Change in stock market value" to match what it shows.

### Data
- Fixed trades made after your last visit in December going missing in the new year. Opening Trades now fetches the previous year once more in the background (including KB Securities' API-linked account).
- When only US trades can't be fetched from KIS, NH or DB Securities, a notice now appears at the top instead of the list looking complete.
- Changing, deleting, swapping or correcting Toss display account numbers no longer duplicates dividend records. Switching to another Toss login's key keeps the earlier login's dividend records.
- Toss dividends already duplicated by an earlier number change are cleaned up at the next sync when one Toss account is connected.
- Importing a Dividends sheet that has only API-synced rows no longer deletes dividends you entered yourself.
- Re-importing a dividend CSV skips records you already have and tells you how many.
- Copying a trade row together with its `id` and editing it no longer loses trades or deletes two at once. Copied rows are saved with a new `id`, and you're told how many. Export again before editing the file further.
- If a trade CSV contains the same row twice with the same `id`, it is imported once and you're told how many were skipped.
- When importing holdings without a live price or market value, the value is calculated as quantity × last price instead of 0.
- Won-denominated stock codes get their leading zeros back whatever the market column says (코스피, 국내, NXT and so on), except rows marked with a foreign market.
- Quick successive edits to ISA/pension limits, alerts, high-dividend marks, target prices and savings plans no longer overwrite each other.
- If every brokerage fails during background dividend sync, it retries after 30 minutes instead of 4 hours.

### Screens
- When you first open the Dashboard, your saved holdings appear right away with the time they were last fetched. New values replace them automatically; if no API-connected brokerage can be loaded, the saved holdings stay. After this update or a key change, they appear once your accounts have been checked.
- On weekdays when you don't open the Dashboard, the app now records net worth once after 3:40 PM Korea time if it is running. If any brokerage can't be queried, nothing is recorded and the app tries again an hour later. With Toss Securities, it records only while this PC is already connected, so your phone isn't disconnected.
- Saving an API key now makes one query to the brokerage and shows "연결 확인됨 · 계좌 N개" (connection verified, N accounts) or the reason it failed. The key is kept either way. Until it is verified, the status reads "키 저장됨" (key saved) instead of "연결됨" (connected).
- Success and error messages in Settings now appear inside the card you used, not at the top of the screen.
- Muted text and blue buttons are easier to read in light mode.
- Input labels, Esc and Tab in dialogs, and the current menu item now work properly with keyboards and screen readers.
- Purchase caution periods, monthly amounts in installment plans, 52-week low/high dates, why Google buttons are unavailable, collapsed menu names, and the warning that a holdings CSV overwrites existing holdings are now visible on screen.
- In stock search, Esc still works after you click a result, and Esc or Enter no longer closes the window or picks a stock while you are composing Korean text.

### Security
- Fixed the Windows user folder name possibly remaining in the log file, or hiding it removing the text after it.
- Restoring a small crafted backup file can no longer use excessive memory.
- Restoring a backup no longer turns on automatic export to the phone sheet.
- Disconnecting Google while a login is finishing no longer brings the connection back.
- Updated to Electron 45.8.3 (includes Chromium security fixes).

## v1.9.0 — 2026-12-30

- **ISA contribution carryover**: the **ISA and pension limits** ("ISA·연금 한도") card in Realized P&L shows the unused limit carried over, how much more you can contribute this year, and what's left of the total cap. Enter the opening date and each year's contributions; years without an entry count as ₩0.
- **Productive-finance ISA** ("생산적금융 ISA"): you can choose the new ISA type that the law allows from January 1, 2027 (interest and dividends fully tax-exempt, ₩200 million total contribution cap). The actual sales start date is not confirmed.
- **Separate taxation of high-dividend companies** ("고배당기업 배당 분리과세"): mark high-dividend companies on a new Realized P&L card to compare the estimated tax under separate and comprehensive taxation (dividends received in 2026–2029).
- **ISA limit text**: removed the note about a reform that did not take effect (higher tax-free limits). The tax-free limits stay at ₩2 million and ₩4 million under the law effective in 2027.
- **Last day to buy for a dividend** ("배당 마지막 매수일"): when a record date is announced for a holding or watchlist stock, you're notified once, between 2 trading days before the last day to buy and that day. The upcoming dividends card shows the date too (Korea: 2 trading days before the record date; US: the trading day before the ex-dividend date). For holdings, dividends paid next month or later are listed in a separate table, **매수 기한이 남은 배당** ("Still time to buy").
  Estimated dividends don't show it, and "무렵" ("around") is added when market holidays or the ex-dividend date can't be confirmed.
- **Dividend change notifications** ("배당 변화"): you're notified when a new dividend's per-share amount differs by 20% or more from the same time last year (or the previous one if there is none). Weekly and monthly distributions are notified only when they fall outside the range of the last 6.
- **Disclosures on my stocks** ("내 종목 공시"): you're notified of important disclosures (rights issues, dividend decisions, mergers, trading halts and so on) for Korean holdings and watchlist stocks, and the Dashboard lists recent ones. You need **your own OpenDART API key** (free), entered in Settings.
  The app fetches the disclosure list and picks out your stocks on this PC, so your holdings aren't sent anywhere.
- All three can be turned off in the **Notifications** card in Settings. The first two need a KIS key.
- **Total assets**: the Dashboard gains a card showing stock market value + broker cash + manual assets − loans. Unknown cash is never counted as ₩0; the card names the brokerages left out.
  If a query fails, the last known cash is used with its time (up to 30 days). The existing market value, returns and weights are unchanged.
- **Manual assets**: enter deposits, cash, real estate, other assets and loans on the total assets card.
- **Total assets in the net worth trend**: switch with **Stocks / Total assets** ("주식 / 총자산"). Total assets are recorded only on days when stocks and all broker cash were freshly received, and earlier days aren't filled in. Before a trade settles (usually 2 business days) they can be off by the traded amount. They are also in the phone sheet and file.
- **Cash target in Rebalancing**: you can set a target weight for won cash too. Leave it empty and nothing changes.
- **Fixed**: when a single brokerage failed, the whole Dashboard was replaced by the error message. What was received now stays visible, with a notice above it. If every brokerage fails, holdings received earlier stay on screen with their time.
- **Fixed — failed brokerage queries shown as ₩0**: Reports, Analysis, Per-stock returns, the dividend yield card and the watchlist's "If I buy now" say so instead of calculating with ₩0 when holdings are unknown. Reports name the missing brokerages in the PDF too, and can't be saved as PDF while holdings are unknown.
- **Fixed — Rebalancing**: **Fill with current weights** could add up to 99.9%, or to more than 100% when only some stocks had targets. Stocks with and without targets measure their current weight differently, so the table now shows them in two groups. The calculation is unchanged.
- **Layout**: dashboard summary cards line up evenly at any window width, and large amounts no longer overflow their card in a narrow window. With two target prices, the watchlist says which one the remaining percentage refers to. Analysis, the dividend yield card and Reports also say so when dollar stocks are left out for lack of an exchange rate.
- **Watchlist in the phone sheet and phone file**: the phone Google sheet and the phone file now include your watchlist (order, stock name, market) and target prices. Automatic export also runs when the watchlist or a target price changes.
  Memos and current prices aren't included. The new phone app shows them under **Holdings → Watchlist**; older phone apps ignore them and work as before.
- **Stock codes with letters**: with only a Korea Investment & Securities key (no Toss Securities key), names and prices are now looked up for Korean stocks whose codes contain letters, such as `0005A0`.
- **Time-weighted return (including stocks you've sold)**: a new card on the Analysis screen. It rebuilds quantities from your trade history, so stocks you've sold completely count too, and shows the return for 12 months, this year, 3 years or the whole history next to KOSPI and the S&P 500.
  It links daily returns using actual month-end closes and trade prices, that day's exchange rate, dividends (can be turned off) and recorded fees and taxes; prices on the days in between are estimated. Periods of a year or longer also show an annualized return.
  Stocks whose quantity doesn't match your current holdings (transfers in, stock splits, missing trades) or that have no close or exchange rate are left out rather than guessed; the card lists them with the reason and shows how much is covered.
- **Fixed — missing month-end closes**: about nine months after a stock's month-end closes were first downloaded, the months in between went missing. Newly finalized months are now saved, and gaps that already exist are filled on the next lookup.
- **Fixed — stocks fully sold that day (quantity 0)**: with Korea Investment & Securities (domestic) and KB Securities, a stock fully sold that day stayed in Holdings with quantity 0. It is also no longer written to the phone sheet, the phone file or the "MyStock" sheet. A single such row kept the phone from updating the holdings of every brokerage.
- **Fixed — importing holdings from Google Sheets**: a malformed row in an API-connected account no longer cancels the whole import. Those rows are never imported anyway.
- **Long Google Sheets exports**: when there are more rows to export than the sheet tab has (usually 1,000), rows are added first.
- **Fixed — Upcoming dividends**: a failed query was recorded as that day's update, so nothing was fetched again until the next day. Stocks that failed are now fetched again after 10–30 minutes, and the "기준" (as of) time doesn't change until everything has arrived.
  A stock that fails three times in a row is named on the card and tried again once a day. If nothing at all could be loaded the first time, the card says so instead of "예정된 배당이 없습니다" (no upcoming dividends).
  For weekly-distribution ETFs in a KIS account, other dividends in the same month no longer drop out of the list.
- **Fixed — importing trades and dividends**: leading zeros that Excel strips from stock codes are restored, as they already were for holdings (5930 → 005930). KRW records already saved without the zeros are corrected once, so one stock is no longer calculated as two. When two trades had the same content, the one with a blank `id` could disappear or get a duplicate `id`; that is fixed too.
- **Fixed — damaged key files**: if the exchange-rate key, OpenDART key or Google connection file was damaged, you could neither enter it again nor restore a password backup. Now you can, and the damaged file is kept separately in the data folder.
- **Fixed — notifications**: target-price alerts for US stocks no longer arrive twice when the session crosses midnight Korean time. Old holdings of a brokerage whose key you removed no longer trigger disclosure or purchase-caution notifications.
- **Fixed — buying and selling on the same day**: with a brokerage that lists the newest trades first (Korea Investment & Securities), the realized gain of a stock bought and sold on the same day disappeared, and later gains and quantities were wrong too. The fix applies to Realized Gains, Reports, the Dashboard and Dividends.
- **Fixed — ISA tax-free limit**: gains on domestically listed stocks aren't taxable, but they were counted in the net gain and made the estimated tax too high. Losses are still deducted. The app can't tell domestic equity ETFs apart, so it includes gains on all ETFs, ETNs and funds as before; the card now says so.
- **Fixed — no exchange rate**: Rebalancing treated dollar stocks you hold as ₩0 and told you to buy them, and **Fill with current weights** erased their targets. Reports no longer show realized gains and tax as ₩0; they list the stocks and dollar amounts left out, in the PDF too.
- **Fixed — report PDF**: it could be saved before the monthly average rates arrived. If the rates can't be downloaded, the report now says so.
- **Year of overseas gains**: the card and the yearly report now say that years are split by trade date, while tax follows the settlement date, so a year-end sale may belong to the next year.
- **Fixed — Holdings error screen**: when a query fails, the brokerage picker and **Refresh** stay visible, and the error goes away once data arrives again. Trade History also recovers by itself when you return to it.
- **Fixed — after changing or deleting an API key**: Holdings and Trade History no longer keep the old account's data. The new key's accounts load right away; if the key was deleted, the screen moves to another brokerage. Dividends also syncs with a new key right away.
- **Fixed — screens that were slow to reflect imports and rate changes**: Rebalancing, Reports and the dividend yield card use imported holdings right away. A changed manual exchange rate applies right away to Dividends, Holdings, Trade History and Realized P&L that were already open.
- **Fixed — lost input**: saving another setting no longer clears unsaved target weights, simulation inputs or tax limits. Saving one account nickname keeps what you typed for the others, and a savings plan keeps your input if saving fails.
- **Fixed — adding a dividend record**: a double click saves only one record. Saving right after changing the stock code no longer stores the previous stock's name (also when editing a record).
- **Fixed — target total in Rebalancing**: targets that add up to 100% no longer show the "not 100%" mark when some were left out for lack of an exchange rate or cash balance.
- **Fixed — alerts for stocks removed from the watchlist**: target price alerts stop once you remove the stock.
- **Fixed — dividend income card**: the amount left until the comprehensive taxation threshold is now calculated pre-tax, like the ratio. The wrong hint to enter pre-tax amounts is gone (records take the after-tax amount and the tax separately).
- **Confirmation before removing**: **Disconnect** for brokerages and Google, deleting the OAuth client, and deleting a watchlist stock now ask once.

## v1.8.0 — 2026-12-28

- **Today's P&L (vs. previous close)**: the Dashboard gains a today's P&L card at the top and a **Today's P&L — by stock** card. For each stock it adds up (current price − previous close) × quantity held in KRW and shows the % against the previous day's market value.
  The previous close comes only from values the brokerage provides — Toss Securities (Toss's own daily P&L as is), and Korea Investment & Securities domestic. Other holdings (CSV brokerages, Korea Investment & Securities overseas,
  NH, Kiwoom, LS, DB and KB Securities) show "—" and are left out of the total, and the card shows "일부 제외 — N종목은 전일 종가 없음" (partly excluded). US-dollar stocks are converted at the current exchange rate (rate moves excluded).
- **Hide amounts**: the eye icon in the sidebar or **⌘⇧H** (Ctrl+Shift+H) hides amounts, P&L, dividends, totals and quantities held as `•••••`. Stock names, returns, weights and public market data (current prices, exchange rates) stay visible.
  In the watchlist detail your trade prices are hidden too, and the daily chart doesn't draw your average buy price line, whose value could be read off the axis (buy/sell markers sit at that day's close).
  The setting is kept for the next launch. CSV and Google Sheets exports and backups contain the real values; the report PDF captures the screen as it is, so saving while hidden produces a hidden PDF.
- **Export phone file (send to your phone without Google)**: on the new **Phone file** ("휴대폰용 파일") card in Settings, set a passphrase (8 characters or more) and export; the same content as the phone sheet (holdings with stock names, trades, dividends, account nicknames, monthly net worth, exchange rates)
  is saved as one passphrase-encrypted file (`mystock-phone-<date>.mystock`). Open it with **Import from file** ("파일에서 가져오기") in the phone app's Settings — no Google account or OAuth client needed.
  The file is always encrypted (AES-256-GCM, PBKDF2-SHA256 with 600,000 iterations). ⚠ The file contains your holdings and account numbers, so choose a good passphrase and don't keep the file and the passphrase in the same place. The passphrase is not stored, API keys are not in the file, and there are no automatic updates.
- **Keep running in the tray**: on Windows, after you close the window the app stays in the tray and keeps checking for dividend-deposit, target-price and weekly-summary notifications. The tray menu offers Open, Refresh now and Quit, and clicking a notification opens the window.
  Turn it on or off in the new **App behavior** ("앱 동작") card in Settings (on by default on Windows; off by default on Linux, where the tray may not be visible, and on macOS, where the app already stays in the Dock after you close the window — turning it on there adds a menu bar icon). ⚠ On Windows, closing the window no longer quits the app — choose **Quit** ("종료") from the tray menu.
  Closing the window, `⌘Q` and the Dock behave as before on macOS.
  If another device (such as your phone) cuts off Toss Securities, you get one **Disconnected** ("연결 끊김") notification even without a window. The app doesn't reconnect by itself, and notifications that need Toss Securities pause until you reconnect — domestic target prices keep being checked with Korea Investment & Securities quotes if you have that key.
  App behavior settings belong to this computer and are not included in data backups.
- **Start at login** (optional, off by default): on installed macOS and Windows builds, turn it on in the **App behavior** card in Settings. On Windows it starts in the tray without a window when tray residency is on.
- **First-run guide**: with no brokerage connected and no records, a "Getting started" guide (add an API key → import a CSV → optional: Google Sheets and phone) appears instead of an empty dashboard. It never comes back once you close it or a key or record exists.
- **OS notifications leave out amounts while Hide amounts is on**: with Hide amounts (`⌘⇧H` / `Ctrl+Shift+H`) on, dividend-deposit, target-price and weekly-summary notifications show only the type and the stock — no amounts, quantities or prices.
  The last state still applies after you close the window and the app stays in the tray. **Hide stocks and amounts in notifications** ("알림에 종목·금액 숨기기"), which hides the stock too, works as before.
- **Manually added trades that seemed not to be added**: when you added a trade to a KB Securities account other than the API-linked one (an IRP, for example), the list jumped back to the linked account and the new row wasn't shown — now the account you added to is shown.
  Adding another trade with the same day, quantity and price also overwrote the earlier one; now both are saved. Trades overwritten before can't be recovered, so add them again.
  After adding, a message says which account and date the trade went to and, if the current list doesn't show it, what to choose. The account field offers accounts you already use (a number that differs only in hyphens goes into the existing account, and you're told when a new account is created).
  Switching brokerage on the Trade History screen no longer clears the add form or its message, and you can still choose another brokerage after a lookup fails.
- **Trades and Holdings**: switching to another brokerage or account before an import, edit or delete finished could briefly mix the previous view's rows into the new one. Fixed.
- **Importing trades and holdings**: importing a CSV or Google Sheets while viewing a KB Securities linked account with no saved records yet switched to another account; now the account you were viewing stays.
- **Upcoming dividends**: old holdings records left by a brokerage whose API key you deleted no longer produce expected dividends (same as the Dashboard and Holdings).
  Neither do records of the previous account after you change a key to another account (except for Korea Investment & Securities, once the account list has been fetched with the new key).
- **Holdings in the phone sheet and phone file**: old holdings records left by a brokerage with no API key on this PC are no longer included — they made the phone's totals larger than the PC's. The main "MyStock" sheet and CSV exports are unchanged.
  They now also carry the time each brokerage's holdings were last fetched, so the phone doesn't take holdings fetched days ago for fresh ones when they are exported again (the phone app must be the new version too).
- **Weekly summary notification**: when there is no net-worth record in the last 7 days, or none from 1–2 weeks ago to compare with, the assets line is left out instead of showing "자산 +0원" (assets +₩0).

## v1.7.0 — 2026-12-09

- **Basis of dividend amounts shown**: cards that include dividends on the Dashboard, Returns by Stock and Holdings now carry a **Cumulative**/**year N** badge and a scope line ("based on accounts you hold now", "per stock · all accounts, incl. sold stocks"), so it's clear why the dividend amounts differ between screens.
  The Dashboard's "Total P&L (including dividends)" card now shows the dividend amount it adds (before, it was only in a mouse tooltip that didn't appear in the app). "Total dividends for year N" is renamed "Dividends received this year".
- **KB Securities trade sync**: when the trades in the period span more than one page, they're fetched again month by month (and day by day for a month that still does) — if a single day still spans more than one page, it shows an error instead of saving a truncated list. A response without a body is treated as an error instead of an empty list.
- **Korea Investment & Securities domestic balance**: when holdings don't all come back at once, the rest is fetched to the end via continuation queries (before, only the first batch could show up).
- **Kiwoom US balance**: if only the US balance lookup fails, that market's previous records are kept (same as other brokerages).
- **Toss trade history**: it no longer stops silently at 50 pages — it fetches up to 200 pages, and beyond that shows an error instead of saving part of it.
- **LS overseas balance**: fetched to the end even when split across pages (if the next-page info is broken, it shows an error instead of a partial list). LS token-expiry and rate-limit detection now matches DB Securities.
- **CSV holdings import**: rows that fail to import no longer delete that stock's existing holdings (if another row for the same stock was read, it replaces them).
- **Dividend sync**: dividend records older than the period the brokerage API covers are no longer deleted. When an NH account returns zero results, its saved dividend records are kept.
- **Backup restore**: the "before restore" automatic backup is created only after the backup file is validated, and it no longer pushes out the daily automatic backups.
  Backup files with abnormal encryption parameters are rejected. A damaged API key file no longer stops the app, automatic backups or restore — the damaged file is set aside and Settings shows a notice; re-enter your keys or restore a password-protected backup.
- **Token file save failures**: if an issued token can't be saved to a file, the session no longer breaks — the token keeps being used for the current run.
- **English docs**: the README, user manual and changelog now have English versions (`.en.md`; Korean is the original).
- **Brokerage integrations no longer show truncated lists**: for Kiwoom, LS and DB, when a response says "more pages" but the next-page key is empty, it shows an error instead of a partial list.
  Errors that a brokerage sends as a normal (HTTP 200) response are treated as errors. If a Toss market-info response (buy cautions, indices, sectors) has an unexpected shape, it shows an error instead of hiding it as an empty list.
- **KB Securities trades**: canceled/corrected rows and rows with zero quantity are no longer added to trade history.
- **Korea Investment & Securities overseas dividend rights**: a single empty result no longer erases the remembered product type.
- **Error messages**: values that look like keys or tokens are masked in dividend-sync, Google Sheets, backup and report error messages.
- Development: Electron 45.6.1.
- Development: the brokerage integration code (`backend/brokers/`) is now a separate public npm package, **`@ultracat/korea-broker-api`** (MIT, repo ultracat/korea-broker-api). The app builds the same source as a workspace, and the two repos sync both ways with `git subtree` (`npm run brokers:sync-status|push|pull`).
- Development: releases now pass a brokerage-package gate first (`npm run brokers:release-check`) — the source matches the library's main, that version is published on npm, and the source build matches the published package.
- Development: the live-server check logic moved into the package, so it can also run on its own from the package repo (`check:*` is unchanged).

## v1.6.3 — 2026-12-01

- **Linux `.deb` installer added**: on Ubuntu 23.10 and later (including 24.04) the AppImage quit right away with a sandbox error ("SUID sandbox helper ...") —
  the `.deb` sets up the required AppArmor configuration during install, so it just runs. The `.deb` is recommended on Ubuntu and Debian-based systems ([manual](docs/user-manual.en.md#linux)).
- **App logo in the Linux dock and Alt+Tab**: on GNOME (Wayland) the MyStock window showed the default gear icon — now the logo appears once you install the `.deb`,
  or, when running from source, once `./start.sh` installs the icon in your user folder (the first time you may need to log out and back in).
- **Running from source (`./start.sh`)**: on Linux systems that would hit the same error, it now warns you before launching and asks whether to run the one-time setup script `scripts/setup-linux-sandbox.sh`.
- **Upcoming dividends showed the same account and stock on two rows**: in accounts like an IRP where one stock is split by memo (personal vs. employer contributions), a same-day dividend appeared once per memo —
  it's now one row with the quantities combined (the dividend calendar counts and the weekly summary notification too). Dividends with different payment dates still show separately.
- **Upcoming dividends list**: within the same payment date, rows are grouped by account (brokerage → account), and a bold line above the row where the payment date changes separates the date groups.
- **Shortcuts on the Dashboard and Analysis screens**: like Realized P&L and Dividends, there are now buttons at the top that jump down to each card
  (Dashboard: holdings & sector weights, dividends, price & FX effects, ETF look-through weights, returns, net worth trend / Analysis: benchmarks, risk metrics, diversification, costs, simulation).
- **Account names on the Toss and NH invested-principal cards**: editing an account alias now shows up right away (it used to take up to an hour).
- Development: moved the brokerage integration code into `backend/brokers/` to separate it from app code (enforced by build and lint, in preparation for splitting it out as a standalone package — `backend/brokers/CLAUDE.md`).

## v1.6.2 — 2026-11-26

- **Security**: development source comments are now stripped from the installers (personal information left in a comment had been shipped inside the installers). Installers for v1.6.1 and earlier have been taken down, so please install this version instead — your data and API keys stay as they are.
- Added automatic checks so secrets (API keys, tokens) don't get pushed to the repository. App behavior is the same as v1.6.1.

## v1.6.1 — 2026-11-26

- **Trade history disappearing (Korea Investment & Securities, domestic)**: fixed trades filled on different days under the same order number overwriting each other so only one remained —
  they're now told apart by order date as well. Already-saved records are migrated automatically the first time you open them, and fills that were lost to overwriting come back when you query that year again.
- **US holdings briefly disappearing**: when only the overseas balance query failed for a KIS, NH, LS, or DB account, the saved US holdings were wiped and dropped out of
  upcoming dividends and notifications — fixed: a market that failed keeps its previous records.
- **Dashboard net worth history**: if even one account fails to load, it shows "○○ 계좌 N개 보유를 불러오지 못해 합계에서 빠졌습니다" (N holdings in the ○○ account couldn't be loaded and were left out of the total) and doesn't record that day's net worth.
  It also doesn't record days when USD holdings were left out for lack of an exchange rate (previously the reduced total was plotted on the trend).
- **Monthly invested amount**: when the same stock is held in several accounts, it used only the first account's average price — now it uses total cost across all accounts ÷ quantity (Dashboard monthly returns may change).
- **Manual entry of LS Securities USD dividends**: like KIS, add, edit, and delete them via "LS증권 (달러 배당만)" (LS Securities, USD dividends only) when adding a dividend record.
- **Delete confirmation**: deleting a trade or dividend record now asks for confirmation, and if it fails the reason appears above the table.
- **Dates**: fixed the add forms' default date, CSV/backup file names, and query periods being set a day early before 9 a.m. Korea time, and the year list staying on last year when the year changed while the app was open.
- **Screens showing another account's data**: fixed a late result for the previous account overwriting the new screen when you switched brokerage or account during a KB sync or refresh.
- **Auto-refresh pauses while the window is minimized** — when it's shown again, it refreshes once if 30 seconds have passed.
- **Notice when only the US balance couldn't be fetched**: the Holdings screen shows "미국 잔고를 불러오지 못해…" (couldn't load the US balance…), and the Dashboard doesn't record that day's net worth (saved US holdings stay as they are).
- **Lighter startup**: screens other than the Dashboard load the first time you open them (screen code read at startup: 622KB → 288KB). Changing an API key also immediately discards query results fetched with the old key.
- **Returns by stock**: if one brokerage fails, the whole screen no longer errors out — it shows the rest and tells you which one failed.
- **Watchlist details**: if there are no daily candles in the selected period (e.g., trading halt), it shows "기간 내 데이터 없음" (no data in this period) instead of the full history.
- **Brokerage connection stability**: unresponsive servers are cut off after 15 seconds (previously all queries to that brokerage could hang for minutes), and when several requests hit token expiry at once
  the token is fetched only once (with Toss, they invalidated each other's tokens and caused errors). Changing or deleting an API key immediately discards tokens obtained with the old key.
- **Protection against corrupted data files**: saves are flushed to disk before being swapped in, and if a file is still corrupted it's moved aside and not overwritten until you restore (automatic backup also pauses meanwhile) —
  see [Automatic backup in the manual](docs/user-manual.en.md#automatic-backups-undoing-a-bad-import). Caches and access tokens that can simply be fetched again are re-fetched automatically.
- **Exchange rates**: fixed a month whose rate lookups partly failed keeping its monthly average until the app restarted (now recalculated after 10 minutes). Dates are computed in Korea time rather than the PC's time zone.
- **CSV import hanging**: fixed it waiting forever with no response when the Toss stock-name lookup failed — it now falls back to KIS and KB lookups.
- **Masking personal information**: error messages and log files now mask digit runs of 6 or more (including 6-digit amounts, decimal amounts, and stock codes) (previously only 7 or more).
  Also fixed places that passed brokerage error bodies straight to the screen and that logged raw KIS balance responses.
- **App stability**: if the window crashes it's automatically relaunched (up to 3 times a minute), and if startup fails a dialog explains why before the app quits.
- **Security update**: Electron 45.5.0 (Chromium, V8, and Node 24 security patches). Release files now carry GitHub build provenance attestations.
- **Major updates to underlying libraries**: React 19 for the UI, Vite 8 for the UI build tool, Express 5 for the internal server, TypeScript 6.0 — visible behavior is the same.
  (TypeScript 7 is deferred because the linting tools don't support it yet.)

## v1.6.0 — 2026-11-20

- **Table sorting**: sort the Holdings table by clicking column headers (stock, cost, market value, unrealized P&L, P&L incl. dividends, and account when viewing all accounts) — default is largest market value first, and USD stocks are converted to KRW for comparison.
  The Returns by Stock screen can also sort by unrealized P&L. In both tables, small text under the headers sorts by **P&L %, dividend yield, total return**, and stocks sort by name in Korean alphabetical order (previously by stock code).
  Sortable headers show ↕, and your chosen sort persists when you switch brokerages on Holdings. On Returns by Stock, "환율 미적용" (no exchange rate applied) stocks go last.
- **Table cleanup**: polished tables across the app.
  - Trade history 11 → 7 columns (brokerage under account, quantity × price in one cell, fees/taxes in small text under the trade amount), dividend records 8 → 6 columns (tax under the dividend amount), Holdings shows the market next to the stock code.
  - New sorting: trade history (date, stock, trade amount), dividend records (payment date, stock, dividend), realized P&L (date, stock, sale amount, P&L, P&L %), watchlist (stock, change %, % left to target price).
  - Total rows: realized P&L sales list, rebalancing (amount to buy, amount to sell). The watchlist shows the % left to the target price and supports keyboard selection.
  - In 26 tables whose second column is numeric, numbers that were left-aligned are now right-aligned, and percentage formatting (two decimals, sign) is unified.
  - Column names with the same meaning are now consistently cost, market value, unrealized P&L, and P&L % (e.g., "투자금·현재평가금" on Returns by Stock).
  - Content that was only visible on hover (the dividend share of P&L incl. dividends, trade fees/taxes, stock link URLs, watchlist memos, etc.) is now shown on screen — in the app, those tooltips never appeared.
- **Next-12-months dividend forecast was too low**: ETFs that distribute weekly (US covered-call ETFs, etc.) were dropped entirely after the current month — they're now projected forward at 7-day intervals.
  The estimated per-share amount is the **median of the last 3 payments** instead of the last 12 — this fixes ETFs whose distributions rose (or fell) being estimated at old amounts for months, while a one-off spike is still filtered out.
  The upcoming dividends list and the next dividend in watchlist details follow the same rule.
- **% on the Dashboard's top cards**: total market value (vs. cost), total P&L (return excl./incl. dividends, dividend share), annual total dividends (vs. invested amount) — all relative to total cost.
- **Unified stock and account cells in tables**: stocks show the stock code in normal text with the full name in small text below (long overseas ETF names are no longer cut off); accounts show the alias in small text under the account number —
  making the account column narrower. Same everywhere: Holdings, Returns by Stock, Dividends (the record list merges stock code and name into one column), Trade History, Realized P&L, Watchlist, Stock Links, Rebalancing, Reports, Analysis, Dashboard (detail popup, FX effect, ETF overlap).
- **Performance**: the watchlist daily chart no longer redraws entirely as you move the mouse, so it's smoother. The stock search (⌘K) and Stock Links screens no longer fetch quotes every time they open.
- **Security polish**: long numbers such as account numbers in error messages are masked, and stock code input validation is aligned.

## v1.5.1 — 2026-11-19

- **Watchlist details**: clicking a stock now shows much more.
  - Summary: 52-week range (where the current price sits), return since adding to the watchlist, dividend yield and frequency, and below that, period returns from 1 week to 1 year.
  - Prices default to a **daily chart** — period (1 month to 1 year), 20/60/120-day moving averages, a dotted target-price line, markers on days you bought or sold (▲▼), and volume. The old monthly close chart remains as the "월별 종가" (monthly close) view.
  - Compare returns over the same period against the KOSPI 200, S&P 500, and other watchlist stocks (up to 2).
  - Past and next dividends (announced and estimated), your trade history and return since selling, "만약 지금 산다면" (if you bought now: shares and weight in your portfolio), and a memo.
  - US stocks also show PER, PBR, EPS, market cap, and 52-week high/low (KIS key required).
  - Switch the chart to candles (open, high, low, close), and turn on Bollinger Bands and your average purchase price line. Choose indicators below the chart (drawdown from peak, RSI, volatility).
  - Added **return incl. dividends** (price-only return vs. return with dividends received), a **monthly change table**, and **dividend-per-share bars**.
  - Hovering over the names of moving averages, Bollinger Bands, and indicators shows an explanation right away.
- **Actual trade prices throughout**: the Dashboard's monthly market value and cumulative return, and the watchlist's monthly close and change %, were using Toss Securities' distribution-adjusted prices, so high-distribution ETFs showed lower amounts for past months. Actual trade prices are now used (the first time after updating, monthly closes are re-fetched, so Dashboard charts take a few seconds longer to fill in).

## v1.5.0 — 2026-11-19

- **Watchlist change %**: the list has a new column showing change vs. the previous trading day's close (Toss Securities key required). For domestic stocks with a KIS key, it's vs. the exchange's base price, matching the brokerage app.
- **Dividends**: "월별 배당금" (monthly dividends) and "앞으로 12개월 예상" (next 12 months forecast) are merged into one card — switch with the **Received / Next 12 months forecast** buttons at the top of the card.
- **Upcoming dividend dates**: estimated domestic dates several months out now account for Seollal, Chuseok, substitute holidays, Labor Day, and the year-end market closure (previously anything after early next month only skipped weekends, so dates were off around holidays).
- **Trade history**: the monthly buy/sell chart now fits the card width, and when bars are thin (as in the monthly view with 31 days) hover to see amounts instead of labels above bars.
- **Dashboard**: if one brokerage's holdings fail to load, the rest still show and it tells you which brokerage is missing (that day's net worth record is skipped).
- Fixed a stray "·" at the start of notice lines on the Holdings screen, and also masked the ellipses (…) in manual screenshots.
- **Manual**: moved the detailed steps for opening an unsigned app the first time to an appendix at the end, leaving only a per-OS summary in Getting Started.

## v1.4.0 — 2026-11-18

A release that greatly expands planning and analysis. Three new screens (**Analysis**, **Rebalancing**, **Reports**), a **quick stock search (⌘K)** available everywhere, and desktop **notifications**,
plus cards that help with planning and tax savings on the Dividends, Realized P&L, and Trade History screens. Your data and API keys carry over.

### New screens
- **Analysis** — check your portfolio by the numbers.
  - Performance vs. KOSPI, KOSDAQ, S&P 500, Nasdaq 100 over 1, 3, 6 months and year to date
  - Volatility, max drawdown, beta vs. KOSPI, and correlation coefficients among top holdings by value
  - Diversification and concentration (effective number of holdings) by currency, asset class, brokerage, and account type
  - Fees, trading taxes, and dividend withholding by year
  - **Retirement / target-wealth simulation**: computes yearly assets and monthly dividends from monthly contributions, return, dividend reinvestment, and inflation (pessimistic, base, optimistic), and how many years until you reach your target assets and monthly dividends
- **Rebalancing** — set a target weight per stock, and it compares against your current holdings across all accounts to show how much to buy and sell to get there, and how to allocate extra cash without selling.
- **Reports** — monthly/annual dividends, trades, realized P&L, net worth change, and top holdings on one page, **saved as PDF** (light even in dark mode).

### New features by screen
- **Dashboard**: split USD asset P&L into **price effect and FX effect**, and **look-through holdings weights** that expand held ETFs into their constituents (to spot overlapping stocks).
- **Holdings**: deposit-based **annualized return (XIRR)** — accounts for when money went in and out (Toss, NH, Kiwoom).
- **Dividends**
  - **Next 12 months dividend forecast** and progress toward a **monthly dividend goal**
  - **Dividend calendar**: dividends received and upcoming (12 months) for each date
  - **Dividend yield by stock**: yield on cost (YOC), yield at market price, and year-over-year growth
- **Trade History**: **regular investment plans** — set "this much of this stock every month" and compare with actual buys each month (met, short, missed).
- **Realized P&L**
  - **Year-end tax helper**: remaining overseas-stock basic deduction (KRW 2.5 million), tax saved by selling losing stocks, and comparison against the KRW 20 million financial income threshold
  - **ISA and pension limits**: net profit vs. the ISA tax-free limit and estimated tax on the excess, and contributions vs. the pension savings / IRP tax credit limits (limit values are editable)
- **Watchlist**: per-stock **target price alerts** (at or above / at or below).

### Everywhere
- **Quick stock search (⌘K / Ctrl+K)**: find stocks that appear in holdings, watchlist, dividends, or trades, see per-account holdings and P&L plus recent dividends and trades at a glance, and jump to related screens.
- **Notifications** (turn on/off in Settings → Notifications, while the app is running): dividend deposits, watchlist target prices, new buy warnings on held stocks, and a Friday evening **weekly summary**.
  You can also choose to **hide stocks and amounts in notifications** (for the lock screen and screen sharing).

### Screen cleanup (easier to read)
- Long gray descriptions on cards are shortened to **one line + "자세히" (more)**, and **shortcut** buttons sit at the top of the Dividends, Realized P&L, and Settings screens.
- Fixed tables getting cut off on the right in a 1280px window (Holdings, Returns by Stock, Realized P&L, ISA tables): amounts and percentages are stacked in one cell, and long stock names are shortened.
  When a table overflows, a shadow at the edge shows you can scroll it horizontally.
- Holdings: USD formatted like `$58.00`, quantities with comma separators, and fewer 0 KRW/0 USD rows and two fewer notice boxes so numbers come first. Five tiles fit on one row.
- CSV and Google Sheets buttons are merged into one **Import/Export ▾** menu (Holdings, Trade History, Dividends), and the **manual add forms** for dividend records and trades are **collapsed by default**.
- Returns by Stock: stocks you no longer hold (dividend records only) are collapsed below the table (still included in totals).
- Charts now fit the card width. **Net worth trend** no longer has overlapping dates and has amount gridlines; when there are many months, like the "전체" (all) year on Dividends, view values in the detail cells below instead of labels above bars.
  The retirement simulation chart also gained amount and year gridlines, and KRW input fields get comma separators.
- Split the Dashboard return card titles into **cumulative return** and **monthly return — vs. index** to avoid confusion.
- Rebalancing: **fill with current weights** and **clear targets**, collapse stocks under 1% without targets, and a getting-started guide when no targets are set.
- Realized P&L: **year-end tax helper moved to the top**. Label added to the ISA opening date field.
- Watchlist: **target price** column in the list ("도달" (reached) when hit). Stock Links: stocks with links show short text + **Edit** to reduce clutter.
- Reports: **monthly dividend bar chart** in annual reports.
- Settings: API key registration preselects a **brokerage you haven't connected yet**.
- Stock name links in tables are plain text normally (underlined on hover), and select boxes and input fields look the same across the app.

### Improvements and fixes
- Lighter screens: opening Analysis after viewing the Dashboard shows immediately without re-fetching data, saving settings no longer reloads every other screen, and open screens no longer redraw unnecessarily.
- Separated the per-stock correlation table from the volatility table on Analysis, labeled rows and columns with stock names (full name on hover), and added a how-to-read note. Held stocks without trade history
  are now included, and all per-stock volatility uses the last 12 months.
- Corrected the comparison against the comprehensive financial income taxation threshold (KRW 20 million) to use pre-tax dividends.
- Existing dividend records are no longer deleted when a brokerage temporarily returns 0 dividends. The same dividend is notified only once.
- With more menu items, the sidebar scrolls when the window is short. Improved keyboard and screen reader accessibility for the ⌘K search and the dividend calendar.

### Things to know
- **Analysis performance and risk metrics** are approximations recomputed for the last 12 months from the trade history of current holdings (fully sold stocks excluded; small sample, for reference only).
- **Tax-related figures** (tax helper, ISA, pension limits) are reference estimates, not tax advice. Default limits are values confirmed through 2025, so edit them on screen if tax law changes.
- **Notifications** only arrive while the app is running. Your OS may ask for permission on the first notification.

## v1.3.3 — 2026-11-17

Polished upcoming dividends and dividend charts, and added price-based valuation metrics to watchlist details. Your data and API keys carry over.

### Improvements
- Fixed **forecast dividends for ISA, pension savings, and IRP accounts** being shown in the monthly dividend chart with 15.4% tax deducted (these accounts have no withholding, so it's the pre-tax amount).
- Items in upcoming dividends whose payment date is today get a **오늘 지급** (paid today) label (they drop off the list once the deposit is confirmed).
- Watchlist details (domestic stocks) show price-based **valuation metrics** (PER, PBR, EPS, BPS, market cap, 52-week high/low, foreign ownership ratio).
  This fills in for the financial ratios table being empty because the KIS financials API currently isn't responding (once it responds again, the financial ratios show as before).
- Fixed long stock or account names overflowing the upcoming dividends table and cutting off the **pre-tax amount** column on the right (long names are shortened; hover to see the full name).

## v1.3.2 — 2026-11-17

You can now **connect LS Securities and DB Securities**, and this fixes ISA/pension account dividends being recorded too low and when items show in the upcoming dividends list.
Official specs are checked weekly so brokerage API changes are noticed sooner. Your data and API keys carry over.

### New features
- **LS Securities and DB Securities integration**: register an app key to see that account's domestic and US stock holdings, cash balance, and trade history in real time, and to import dividends
  automatically (LS Securities: KRW dividends only). For both brokerages, a key is tied to a single account. ⚠ Not yet verified with a real account — if the numbers differ from the brokerage
  app, please let us know.

### Improvements
- **Upcoming dividends now stay on the list through the payment date, and drop off as soon as a dividend for the same stock arrives in the same account.** Fixed them disappearing in the morning
  on days when the deposit lands late in the afternoon.
- **Fixed ISA, pension savings, and IRP account dividends being recorded too low with tax deducted.** These accounts don't withhold tax from dividends, but the
  KIS API reports a computed tax, which was being subtracted. If you set the account's tax type to ISA/pension in Settings, the amount received is recorded as is.
- Queries no longer fail when Toss Securities responses omit values the spec allows to be omitted (USD amounts on holdings, order prices, etc.).
- NH Investment & Securities: no longer waits indefinitely on no response (15 seconds), and error messages include the description sent by the brokerage. When tokens expire concurrently,
  the token is fetched only once (each reissue sends a security alert to the account holder).
- Dividend records are no longer replaced with only partially fetched data when there's a very large transaction history (Toss, NH, Kiwoom, KIS).
- When a field in a brokerage response changes, a note is written to the log file (for every API-connected brokerage — to find causes quickly when something breaks; values are not logged).
- Fixed the market (domestic/US) always being blank for KB Securities synced holdings (now determined by currency).

### Under the hood
- The structure of the parts we use from the official brokerage specs (Toss, NH, and Kiwoom specs; official KIS examples) is stored and automatically checked for changes every week.
  Response-shape types are generated from those specs, so mismatched field names are caught at build time.
- KIS has no spec, so we validate by matching the full list of official examples against recorded real responses (field names only) and generate types from that (KIS API verification suite).
  When official brokerage specs (Toss, NH, Kiwoom, KB, LS, DB, KIS) change, an update request (PR) with the refreshed copies and check results is created automatically each week.
- KB Securities' account-feature specs were dropped from its official public spec (2026-09), so the last public version is used as the baseline and checked against real responses.

## v1.3.1 — 2026-11-17

A release focused on **knowing when something goes wrong and being able to undo mistakes**. Adds daily automatic backups and point-in-time restore, new version notifications,
log files, and per-screen error isolation. Your data and API keys carry over.

### Improvements
- **Automatic backup**: data is saved on this PC automatically once a day and right before a restore (last 7), and you can roll back to any of those points in Settings.
  API keys and tokens are not included. It's meant for going back when an import goes wrong.
- **New version notification**: when a new version is out, a download link appears at the bottom of the sidebar (can be turned off on the About screen).
- **Log files**: logs are kept to help track down problems (account numbers, emails, tokens, etc. are masked); open them with **Open log folder** ("로그 폴더 열기") on the About screen.
- **An error on one screen no longer freezes the whole app.** That screen shows a notice and a **Reload** button, and other menus keep working.
- The Dividends, Trade History, and Realized P&L screens fetch manual and live exchange rates in parallel, so they load a bit faster.

### Under the hood
- Every push automatically runs build, lint, and tests (GitHub Actions), with new lint rules that catch async mistakes and UI-side tests.
  Calculations like realized P&L (moving average method), yearly invested amount, and holdings aggregation were pulled out of the UI and verified with tests.
- Split large screen files (Dashboard, Holdings, Dividends, Trade History, Settings) and the Toss/KIS connection code into small per-feature files (screen behavior unchanged).
  Calculation parts were separated out and given tests.
- Fixed the Holdings screen's 1-minute auto-refresh possibly using a stale account list when computing the "전체 계좌" (all accounts) total.

## v1.3.0 — 2026-11-16

**Major security hardening**, and external service keys (Korea Eximbank exchange rates, Google Sheets) are now **obtained and entered by each user**.
Upgraded to Electron 45, which requires **macOS 13 (Ventura) or later**.

### Security
- **The app window can no longer run external code.** A Content Security Policy (CSP) on the window rejects all scripts, connections, and frames except the app's own files and the MyStock
  backend on your computer. Navigation away from the app is blocked too (external links still open in your browser),
  and all browser permission requests such as camera and notifications are denied.
- **The installed executable is locked against other uses** (Electron fuses). Blocks running the MyStock executable as Node.js, injecting
  code via launch options, attaching a debugger, or swapping the app file (app.asar) — on Mac and Windows the app won't run if its app file has been altered.
- **It won't run with remote debugging options.** Another program could launch MyStock with an option like `--remote-debugging-port` and control the window to
  extract API keys without a keychain prompt — the installed app now quits immediately when such an option is present, and developer tools don't open.
- **Brokerage access tokens are encrypted at rest too.** KIS, KB, NH, and Kiwoom access tokens were plaintext files; they're now encrypted with the OS keychain
  like API keys (existing files are converted on first read). Data folders and files are readable only by your own account.
- **Formulas don't run when a CSV is opened in Excel.** Text cells starting with `=`, `+`, `-`, or `@` are exported with a leading `'` (stripped automatically
  when re-imported into MyStock).
- **On Mac, other code can no longer be injected into the app** (hardened runtime signing). Previously, launching with `DYLD_INSERT_LIBRARIES` could run another program's
  code inside MyStock and decrypt API keys without a keychain prompt.
- If **environment variables that weaken connection security** (`NODE_TLS_REJECT_UNAUTHORIZED=0`, `NODE_EXTRA_CA_CERTS`, etc.) are set, the app shows a notice
  and doesn't run — they could be used to intercept brokerage API traffic. Normal use via Finder or the Start menu is unaffected.
- Backup restore filters out tampered files — it rejects files that would be excessively large when extracted, and skips malformed entries and unencrypted key files.
- Error logs no longer contain raw brokerage responses (account numbers, amounts) — only their shape.
- Added `state` verification to Google sign-in. Fixed known vulnerabilities in bundled libraries (the express family).
- Releases include SHA-256 checksums of the installers (`SHA256SUMS.txt`) — see "Verifying the downloaded file" in the manual for how to check.

### Changes
- **Enter your own Korea Eximbank exchange rate API key.** The key used for the payment-month average rate of USD dividends and the fallback rate is no longer bundled with the app;
  instead, enter a key you obtained yourself under **Settings → Korea Eximbank exchange rate API key** ("한국수출입은행 환율 인증키") (the key is checked before saving and stored encrypted with the keychain).
  Without a key, USD dividends are converted at today's rate and a notice appears at the top of the Dividends screen. How to get a key is in the manual's appendix.
- **Google Sheets integration uses your own Google OAuth client.** Enter a Client ID/Secret you created in the Google Sheets integration card in Settings,
  then connect your account (stored encrypted with the keychain; the Secret isn't shown again). Until now this integration couldn't be used
  with the installers; now anyone can use it once they create a client. The steps are in the manual appendix "Google API 키(OAuth 클라이언트) 설정하기" (setting up a Google API key / OAuth client).

### Under the hood
- **Upgraded to Electron 45** (including Chromium and Node security patches). As a result, **macOS 13 (Ventura) or later** is required.
- Switched keychain encryption to the new (async) API. Already-saved API keys and tokens still read fine, so there's no need to re-enter them.
- Updated the installer build tool (electron-builder 26) and the GitHub Actions used in release builds to the latest versions, removing known vulnerabilities.

### Fixes
- Fixed **NH Investment & Securities and Kiwoom Securities access tokens being stored in plaintext in backup files**. Access tokens for all brokerages are now excluded from backups.

## v1.2.2 — 2026-11-16

**Upcoming dividends show up instantly**, and switching menus keeps the screen you were looking at.

### Improvements
- **Upcoming dividends appear right away.** The dividend schedule is fetched and saved once a day, and entering the Dividends screen instantly shows saved schedule × current holdings
  (previously you had to wait about 20 seconds every time the app started). When the date changes it's refreshed in the background, and newly bought stocks are
  fetched on the spot and added. The card header shows when the schedule was fetched and a **Refresh** button ("새로고침").
- **Screens stay as they were when you switch menus.** Previously, every menu change reloaded the screen from scratch. Now a screen you've opened appears instantly
  with its content, selections, and scroll position intact, and is refreshed in the background if 30 seconds have passed (10 minutes for dividend sync).
  Changing settings or importing data makes other screens re-fetch the next time you view them. Hidden screens pause auto-refresh.

### Fixes
- Fixed "수량 × 주당" (quantity × per share) being blank for **confirmed** upcoming dividends (KIS accounts) — it now shows the record-date quantity and dividend per share.

## v1.2.1 — 2026-11-16

**US stocks in upcoming dividends**, and the monthly dividend chart now also shows forecast dividends not yet paid.

### New features
- Added **US stocks to upcoming dividends**. For US holdings at every brokerage, announced dividend schedules (record date, payment date) and dividends per share (USD) are
  fetched via the KIS API and shown. Dividends whose amount isn't registered yet are estimated from the median per-share amount of the last 12 payments. Domestic and **Overseas (US)** ("해외 (미국)") tables are shown separately, each with its own total.
- Estimated record and payment dates for US stocks account for US market holidays (Thanksgiving, Christmas, etc.) (unscheduled closures excluded).
- The **monthly dividend chart shows forecast dividends** as faded bars (upcoming dividends not yet paid, after-tax estimates).
- Without a KIS API key, the upcoming dividends card no longer disappears; instead it shows a notice asking you to register a key.

### Improvements
- Added **estimated** items to **upcoming dividends**. For stocks that pay regularly (monthly, quarterly), the next dividend is shown based on the past year's schedule even before
  the Korea Securities Depository posts the next schedule (per-share amount is the median of the last 12 payments). Record and payment dates account for weekends and market holidays. Previously, monthly-distribution ETFs were missing until a few days before payment.
- Forecast and estimated items in upcoming dividends show **only through payments this month** (confirmed items still cover 120 days), so the list doesn't get too long.
- The Korea Securities Depository schedule is queried per held stock, so stocks missing from the market-wide query now appear too. Dividends past the record date but not yet paid are shown as well.

### Fixes
- Fixed the payment date of **forecast** upcoming dividends always showing "미정" (TBD) (the payment date format wasn't being parsed).

## v1.2.0 — 2026-11-09

Added **Kiwoom Securities REST API integration**. API-connected brokerages are now four: Toss Securities, KIS, NH Investment & Securities, and Kiwoom Securities.
⚠ Because the developer has no Kiwoom account, the Kiwoom integration was **built only from the official spec and official sample responses and hasn't been verified with a real key yet** (see "Known limitations" below).

### New features

#### Kiwoom Securities integration
- **Settings**: just enter the app key and secret key from the Kiwoom OpenAPI portal. With Kiwoom, one key is tied to one account, so the app finds that account via the API and shows it (no account number needed).
  - You must **register the IP of the PC running MyStock** in the Kiwoom portal for queries to work. If your internet IP changes, add the new IP in the portal.
  - Access tokens are saved and reused until they expire. If you query from an IP different from the one the token was issued to, the token is fetched again automatically.
- **Holdings**: domestic stocks, US stocks (USD), and KRW/USD cash balances in real time. When the same stock comes back split into cash and margin balances, it's shown as one stock.
  Domestic holdings still show even if the US balance or cash balance query fails.
- **Trade history**: domestic and US buys and sells from the consolidated brokerage transaction history (keyed by transaction number, so re-querying doesn't create duplicates).
- **Automatic dividend sync**: imports domestic dividends, ETF distributions, and **USD dividends on US stocks**. Kiwoom dividends can't be edited manually or imported via CSV.
- **Realized P&L**: compares Kiwoom's official realized P&L with the app's estimate per stock — domestic sales, and also US sales (converted to KRW) if there were USD sales that year.
- **Deposit-based invested-principal card** (Holdings screen): computes principal from deposits and withdrawals in the transfer history and compares it with current assets (the same card as Toss Securities and NH Investment & Securities).

### Known limitations
- ⚠ **The Kiwoom integration has never been verified with a real key.** The following are assumptions based on the official spec and may differ from real data:
  the memo text that distinguishes dividends and deposits/withdrawals, dividend amounts (after-tax basis), stock code and price formats for US trades, transaction history query period limits, and rate limits.
  If you register a key and the numbers differ from the Kiwoom app or you get errors, please open an issue.
- You can't connect **multiple Kiwoom accounts at once** (one account per key). **Paper trading keys** aren't supported yet either.
- Overseas markets other than the US (Japan, Hong Kong, China, etc.) aren't supported.

### Development
- 15 automated tests for the Kiwoom client — using sample responses from the official spec, they check number formats (zero padding, signs, commas), merging stock rows, the realized P&L formula, token reissue (8005, 8010),
  rate-limit retries, and continuation queries (90 → 105 tests in total).
- Live-server check `npm run check:kiwoom` — run it first when you register a key, and it automatically judges the token, balance totals, trade parsing, the after-tax dividend assumption, and the realized P&L formula.

### Docs
- Added Kiwoom Securities integration, API key issuance and IP registration instructions, and how to verify with a real key to the README and user manual.
- Retook the About screen screenshot for v1.2.0.

## v1.1.0 — 2026-11-09

Added **NH Investment & Securities (Namuh) Open API integration**. Supported API-connected brokerages are now three: Toss Securities, KIS, and NH Investment & Securities.

### New features

#### NH Investment & Securities (Namuh) integration
- **Settings**: just enter the app key and app secret. The account list API finds every account linked to the app key, so you don't enter account numbers.
  - In the account info column of **Brokerage connection status** ("증권사 연동 상태"), the accounts found are listed with their type (regular, order agent, paper trading).
  - NH sends the account holder a **security alert** every time a new access token is issued. The app saves the token for 24 hours and reuses it.
- **Holdings**: domestic stocks, US stocks (USD), and KRW/USD cash balances in real time. Domestic still shows even if the US query fails.
- **Trade history**: domestic trades from the consolidated transaction history, and US buys/sells from the overseas transaction history.
- **Automatic dividend sync**: imports domestic dividends, ETF distributions, and **USD dividends on US stocks**, all on an account basis (unlike KIS, USD dividends are automatic too).
  NH dividends can't be edited manually or imported via CSV.
- **Realized P&L**: compares NH's official domestic realized P&L with the app's estimate per stock. For US stocks, the NH API doesn't provide per-stock values, so there's no comparison card.
- **Deposit-based invested-principal card** (Holdings screen): computes principal from bank deposits and withdrawals in the transfer history and compares it with current assets (the same card as Toss Securities).

#### Paper trading accounts (NH)
- NH paper trading accounts can also be selected on the **Holdings and Trade History screens**. They're marked "(모의투자)" (paper trading) in the account list, and a notice appears when selected.
- Because they're virtual assets, they're excluded from **Dashboard, Returns by Stock, Dividends, and Realized P&L totals, net worth records, and the Holdings "전체 계좌" (all accounts) total**
  ("전체 계좌 (모의투자 제외)" — all accounts, excluding paper trading). In the account alias table in Settings, their tax type shows as "해당 없음" (not applicable).

### Known limitations
- ⚠ Because the developer's account has no transactions, the NH integration **hasn't yet been verified with real trade, dividend, or deposit/withdrawal data.**
  Authentication, the account list, and normal responses from all query APIs (live and paper trading) have been confirmed with a real key.
  The parts that distinguish buys/sells, dividends, and deposits/withdrawals are assumptions based on the official spec, so if numbers differ from the NH app, please open an issue.
- Overseas markets other than the US (Japan, Hong Kong, China) aren't supported.

### Development
- Added **automated tests** for the Toss Securities, KIS, and NH Investment & Securities clients (`npm test`). Using fake servers, they check request shapes, token reuse, reissue on 401,
  rate-limit retries, continuation queries, and response parsing (46 → 90 tests).
- **Live-server check** commands `npm run check:toss` / `check:kis` / `check:nh`: call only query APIs with your saved keys and show PASS/WARN/FAIL/SKIP.
  Account numbers, amounts, and stocks are not printed. Toss Securities allows only one token, so close the app before running.
- The realized P&L comparison card and the invested-principal card are now shared components across brokerages (`OfficialRealizedCompare`, `PrincipalCard`).
- Split the release process: `npm run release:tag` (tag only — pushing a tag doesn't trigger a build) and `npm run release:build` (build for three OSes from that tag + draft release).
  Release notes are filled in automatically from that version's section in `CHANGELOG.md`.

### Docs
- Added NH Investment & Securities integration, paper trading accounts, API key issuance instructions (NHPLUG portal), and how to check the integration to the README and user manual.
- Retook the About screen screenshot for v1.1.0.

## v1.0.1 — 2026-11-09

### New features

#### Automatic dividend sync (Toss Securities, KIS)
- Opening the Dividends screen fetches dividend records for both brokerages from the API and fills them in automatically. You can also refresh manually with the **Dividend sync** button ("배당 동기화").
  - Toss Securities: dividends, domestic ETF distributions, foreign tax refunds
  - KIS: domestic dividends and ETF distributions
- Dividends fetched via the API can't be edited manually or overwritten by imports.
  - Exception: KIS US stock dividends (USD) have no API, so you enter them manually. Sync doesn't delete these records.
- Added a **tax** column to dividend records. The amount is after tax, and the pre-tax amount is amount + tax. It's an optional column in CSV and Google Sheets.

#### Upcoming dividends (Dividends screen)
- Shows domestic dividend schedules within the next 120 days.
- Dividends recorded as scheduled for payment in a KIS account are marked **confirmed**.
- Dividends computed by multiplying the Korea Securities Depository dividend schedule by your holding quantity are marked **forecast**. Forecasts apply to domestic holdings at every brokerage.

#### KIS official realized P&L comparison (Realized P&L screen)
- Shows the brokerage-calculated period P&L side by side with the app's moving-average estimate, per stock. Domestic and overseas are compared separately.

#### KIS US stocks
- Loads US holdings (USD), USD cash balance, and execution history.
- Domestic data still shows even if the overseas query fails.
- ⚠ Because the developer's account has no overseas trades, this hasn't been verified with real numbers yet.

#### Market info
Applies to holdings at every brokerage when a Toss Securities key is registered.
- Shows domestic and US market status. When both markets are closed, the 1-minute auto-refresh pauses.
- Shows buy warnings as badges (liquidation trading, short-term overheating, investment warning/risk, VI, etc.).
- Added a table to the Dashboard comparing KOSPI and KOSDAQ monthly returns with your holdings' returns.
- Added a **sector weights** donut to the Dashboard.
  - Domestic ETFs are split into sectors by constituent weights. When constituents are unknown, Toss's sector classification is used.
  - Preferred shares follow the sector of the common stock.
  - Any portion that can't be assigned to a sector is shown as "분류 안 됨" (unclassified).

#### Watchlist stock info (domestic, KIS key required)
- Regular stocks: financial ratios, brokerage investment opinions, and news/disclosure headlines.
- ETFs: current price, NAV, premium/discount, tracking error, net assets, and constituents (top 30).

#### Toss Securities deposit-based invested principal (Holdings screen)
- Counts only money moved in and out from a bank as principal. Based on that, it shows net deposits, current account assets, and deposit-based return, along with deposits and withdrawals by year.
- Stocks transferred in from another brokerage have no amount information, so only their count is noted. If you have such stocks, the return may appear higher than it really is.

### Fixes
- Fixed misaligned columns in the upcoming dividends and stock info tables.
- The Holdings screen now fetches exchange rates regardless of brokerage, so USD stocks in a KIS account can be converted to KRW.

### Docs
- Updated the user manual with the new features and retook screenshots (personal information masked).
- Added brokerage API key issuance instructions (Toss Securities, KIS, KB Securities) to the manual appendix.
- Added an "Updating to a new version" section to the manual.
- Reorganized the README into user and developer sections. Also created this changelog (`CHANGELOG.md`).

## v1.0.0 — 2026-11-09

First public release.
- Integration methods
  - API integration: Toss Securities, Korea Investment & Securities (domestic), KB Securities (auto-sync of one account)
  - CSV management: Samsung Securities, Mirae Asset Securities
- Screens: Dashboard, Holdings, Returns by Stock, Dividends, Trade History, Realized P&L, Watchlist, Stock Links
- Data: backup & restore, Google Sheets integration
- API key storage: encrypted with the OS keychain
- Installers: macOS `.dmg`, Windows `.exe`, Linux `.AppImage`

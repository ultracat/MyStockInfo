# MyStock Privacy Policy

[한국어](PRIVACY.md)

Effective date: 2027-01-02

MyStock (the desktop app and the Android and iOS apps) is an open-source app that gathers my holdings, trades and dividends from several
Korean brokerages' Open APIs onto one screen. This document explains what information the app handles, where it keeps it, and where it sends it.
The Korean version is the original; if the two differ, the Korean version applies.

## Summary

- **The developer receives no personal information.** MyStock has no server run by the developer.
- What the app handles (brokerage API keys and account, holdings, trade and dividend records) is stored **only on my device**.
- The app connects directly only to the places a feature I turned on needs (such as my brokerage's official API servers — table below).
- If I turn on the desktop app's **AI connection** (off at first), the AI app I connect reads my portfolio and sends what it reads to the AI's company ("AI connection" below).
- No analytics, advertising or crash-reporting tools are included. The developer never sells information or hands it to anyone.

## Information the app handles

| Information | Where it comes from | Where it is kept |
|---|---|---|
| Brokerage API keys (app key, secret etc.) and account numbers | Entered by me on the Settings screen | On the device. Desktop: encrypted with the OS keychain. Android: secure storage encrypted with the Android Keystore. iOS: a this-device-only keychain (not synced to iCloud) |
| Brokerage access tokens | Issued by the brokerage | On the device, encrypted the same way as the keys (the Toss Securities token is not stored at all — memory only while the app runs) |
| Export-Import Bank of Korea exchange-rate and OpenDART keys (desktop) | Entered by me on the Settings screen | On the device, encrypted with the OS keychain |
| Holdings, broker cash, trades, dividends, account aliases, watchlist, plans | Brokerage APIs, CSV files I import, my own entries | The app's data folder on the device |
| Manual assets (names and amounts of deposits, cash, real estate, loans etc., desktop) | My own entries | The app's data folder on the device. Google Sheets gets only the total-assets sum, never the list |
| Google account email (desktop, only when Google Sheets is connected) | Google sign-in | On the device, only to show the connected account on the Settings screen |
| AI connection token and setting, time of last connection and read count (desktop, only when turned on) | Created by the app | On the device. The token is encrypted with the OS keychain. Not included in backups |

The Android and iOS apps exclude their data from device backup, so keys and records are not uploaded to Google or iCloud backup.

## Where the app connects

The app connects to the servers below **directly**, never through a developer server. What each server receives is governed by that company's privacy policy.

| Destination | When | What is sent |
|---|---|---|
| The official Open API servers of the brokerages whose keys I entered (Toss Securities, Korea Investment & Securities, NH Investment & Securities, Kiwoom Securities, LS Securities, DB Securities, KB Securities) | When I view that brokerage's data. On desktop, also at regular intervals for the notifications I have on (target prices, purchase cautions, dividends and so on) and for dividend sync, and once each weekday after 3:40 p.m. Korea time to record net worth, including while the window is closed and the app is only in the tray | My API keys and tokens, the account numbers and stocks being looked up |
| Export-Import Bank of Korea exchange-rate API (desktop) | When I entered an exchange-rate key | My key and the dates being looked up |
| Financial Supervisory Service OpenDART (desktop) | Once when I save an OpenDART API key (to check it), then when disclosure notifications are on | My key and the dates being looked up (my holdings are not sent) |
| Google (sign-in, Sheets, Drive — desktop) | When I connect Google Sheets and export or import | The records I export. The app only touches spreadsheets it created. The permissions granted at sign-in are `drive.file` and read/write access to spreadsheets (`spreadsheets`) |
| Google (authorization, Sheets read — Android) | When I connect and read a Google sheet in the phone's Settings | The authorization request (Google Play services consent screen) and sheet read requests. The scope is **read-only** spreadsheets (`spreadsheets.readonly`), and the access token is kept only in memory while the app is running |
| Google (sign-in, Sheets read — iOS) | When I connect and read a Google sheet in the phone's Settings | Sign-in (system authentication window) and sheet read requests. The scope is **read-only** spreadsheets (`spreadsheets.readonly`). The access token is kept only in memory; the refresh token, which avoids signing in again, is kept in a this-device-only keychain |
| GitHub (desktop) | When checking for a new version | Only a request for public release information (none of my information) |

Any server the app connects to can see my IP address. This is why some brokerages ask me to register allowed IP addresses.

## AI connection (desktop, only when I turn it on)

MyStock itself sends nothing to an AI company. The AI app I connect reads MyStock inside this PC and sends what it reads to the servers of the company that makes the AI.
What is sent is governed by that company's privacy policy, and MyStock cannot delete it.

- **What it can read**
  - Summary: number of stocks, overall return, share of stocks, cash, other assets and loans.
  - Holdings: name, code and currency, weight, return, accounts holding it (brokerage name and alias).
  - Dividends: each month's and stock's share of the year's dividends, schedule for the next 3 months.
  - Realized gains: return by year (general accounts overseas and domestic, tax-advantaged accounts).
  - Allocation: weights by currency, brokerage, account and tax type (general, ISA, pension and so on).
  - The time of these values.
- **Amounts** — amounts, quantities, prices per share and the exchange rate can be read only if I turn off "금액 빼고 비중만 보내기" (send weights only, no amounts). It is on from the start.
- **Limits of leaving amounts out** — weights are given only as 5%-wide ranges. Even so, a rough estimate of the total from those ranges and public share prices can't be fully ruled out, especially for a small portfolio.
- **What it cannot read** — account numbers, API keys and tokens, email addresses, memos, names of manual assets.
- **Turning it off** — turning it off in Settings disconnects it at once. The Android and iOS apps don't have this feature.

## Deleting

- **Android**: uninstalling the app deletes every key and record stored on the device. The Settings screen can also delete just a brokerage's keys.
- **iOS**: uninstalling the app deletes the records. Because of how iOS works, keys and the Google refresh token can remain in the device's keychain (MyStock erases them once it is reinstalled and used); to remove them completely, delete the keys and disconnect Google on the Settings screen before uninstalling.
- **Desktop**: keys can be deleted on the Settings screen, and deleting the app's data folder deletes every record (location: see the [user manual](docs/user-manual.en.md)).
- Spreadsheets exported with Google Sheets are in my Google Drive; delete them there.
- API keys issued by a brokerage are revoked or reissued on that brokerage's portal.

## Other

- MyStock gives no investment advice and has no ordering or transfer features (it only reads).
- If this policy changes, this document is updated along with its effective date. The history is visible in the repository's commit log.
- Contact: [GitHub issues](https://github.com/ultracat/MyStockInfo/issues). Please report security problems through [private vulnerability reporting](https://github.com/ultracat/MyStockInfo/security/advisories/new).

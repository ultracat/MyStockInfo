# Google Play listing (MyStock Android)

[한국어](play-listing.md) | English

Text and form answers to enter in the Play Console, plus what the owner has to do before release. **Nothing has been uploaded to Play yet** — this document is preparation.
Sources for the app's behavior: [mobile notes](../../mobile/notes/모바일-골격.md) (Korean) · [privacy policy](../../PRIVACY.en.md) · [AGPL-3.0 additional permission](../../LICENSE-EXCEPTION.en.md).
Policies and form wording change, so re-check them against the Play Console help when submitting (not legal advice).

## App basics

| Item | Value |
|---|---|
| App name | MyStock |
| Package name | `io.github.ultracat.mystock` |
| Version | `mobile/package.json` `version` = `android/app/build.gradle` `versionName` (0.5.0), `versionCode` 5 — raise `versionCode` with every upload |
| App or game | App |
| Category | Finance |
| Free or paid | Free, no ads, no in-app purchases |
| Minimum Android | 8.0 (API 26), target API 37 |
| Privacy policy URL | `https://github.com/ultracat/MyStockInfo/blob/main/PRIVACY.en.md` (Korean: `PRIVACY.md`) |
| Contact | The developer email (owner's account details); website = the repository URL |

## Short description (80 characters max)

```
Holdings, P&L and dividends across brokerages in one view. Keys stay on-device.
```

## Full description (4,000 characters max)

```
MyStock is a read-only app that shows your accounts spread across several Korean brokerages on one screen.

■ What it does
• Dashboard — total market value, P&L, dividends received this year, brokerage weights and net-worth trend across all brokerages
• Holdings — stocks per brokerage and account, market value and P&L (KRW and USD)
• Dividends — dividends received by year and upcoming dividends
• Supported brokerages — Toss Securities, Korea Investment & Securities, NH Investment & Securities, Kiwoom, LS, DB and KB Securities (each brokerage's official Open API key is required)

■ Your keys and data stay on your phone
• There is no developer server. The app connects directly to your brokerages' official APIs.
• API keys are kept in storage encrypted with the Android Keystore and are excluded from device backup and transfer.
• No analytics, ads or crash reporting. No trading or transfers.

■ Using it with the PC app (optional)
Connect the sheet that the MyStock desktop app (macOS, Windows, Linux) exports to Google Sheets, and the phone only reads it to match the PC for
CSV-managed accounts, dividends and account aliases. Brokerages the phone can't query right now are shown with "PC basis" values.

■ Good to know
• The Toss Securities Open API answers only from registered IP addresses. It's blocked on mobile data, so use Wi-Fi you registered.
• No investment advice. Values come from the brokerages' responses and are for reference.
• MyStock is a personal open-source app (AGPL-3.0) and is not affiliated with any brokerage.

Source and user manual: https://github.com/ultracat/MyStockInfo
```

## Data safety form answers

Basis: the app has no developer server (`mobile/CLAUDE.md` "Keys and data never leave the device"), and network connections go **directly from the device** to services the user chose.
But account numbers and API keys do leave the device for brokerage servers, so to fit Play's definition of "collection" (the app transmitting data off the device) the **conservative answer is the default**.

| Destination | What is sent | When |
|---|---|---|
| Official Open API of each brokerage whose key the user entered | API keys and tokens, account numbers and stocks being looked up | When viewing that brokerage |
| Google (Play services consent screen, Sheets API) | Authorization request, sheet read requests (`spreadsheets.readonly`) | When connecting or reading a sheet in the phone's Settings |
| Korea Eximbank, GitHub | **Not contacted by the phone** (desktop only — exchange-rate key, new-version check) | — |

| Question | Answer (default — conservative) |
|---|---|
| Does the app collect or share any of the required user data types? | **Yes** — account identifiers (account numbers) and brokerage API keys are sent from the device to the brokerages |
| Data type | "Financial info > Other financial info" (account numbers, brokerage API keys) |
| Collected | Yes — but **not received by the developer** (sent directly from the device to the brokerage the user chose; there is no developer server) |
| Processed ephemerally | Yes — the app only shows the responses on screen and keeps nothing anywhere off the device |
| Required or optional | Optional — only when the user enters that brokerage's keys |
| Purpose | App functionality |
| Shared | No — nothing is passed to third parties (brokerage and Google connections are the user's own requests to those services) |
| Encrypted in transit | **Yes** — every connection is HTTPS (`usesCleartextTraffic="false"`) |
| How to request deletion | Uninstalling deletes every key and record on the device; Settings can delete just a brokerage's keys. There are no accounts, so no account-deletion URL applies |
| On-device storage | Keys: secure storage encrypted with the Android Keystore / records: the app's private folder / Google access token: memory only / excluded from backup and device transfer |
| Independent security review (MASA) | Not done |

**Alternative answer (note)** — when submitting, re-read the Data safety help's exceptions (user-initiated transfers, ephemeral processing, …); if transfers to brokerages turn out
not to count as "collection", you can answer "no collection, no sharing". If unsure, use the default above (better than under-declaring and breaking the policy). Not legal advice.

## Content rating (IARC questionnaire) notes

- Type: a **utility/other app** (finance viewer), not reference, news or education.
- Violence, sexual content, profanity, drugs, gambling (no real-money betting), horror: all **none**.
- Communication between users, sharing user-generated content, sharing location: **none**. Purchases of digital goods: **none**.
- Expected result: an all-ages level. Target age **18+** (needs brokerage accounts and API keys) — not directed at children, declare no ads.
- **Financial features declaration**: stock portfolio **viewing** only (no trading, transfers, loans or crypto). Check requirements for finance apps on personal developer accounts when submitting.
- **App access (for review)**: real data needs brokerage keys, but **every screen is reachable without keys or a login** — tapping **예시 데이터로 둘러보기** (look around with sample data)
  in the first-run guide (or Settings → 둘러보기) fills the Dashboard, Holdings and Dividends with a made-up portfolio (no network, nothing saved, a "sample data" bar at the top). Write these steps in the review notes.
  The owner decides whether to also give reviewers a key (never a real-account key — only consider a fake-asset key such as NH paper trading).

## Permissions

`mobile/android/app/src/main/AndroidManifest.xml` declares **two permissions, `android.permission.INTERNET` and `android.permission.USE_BIOMETRIC`** (checked 2026-12-24).
`USE_BIOMETRIC` is a normal permission used to show the device authentication prompt for the app lock (when turned on in Settings) — it is never asked at install, and no fingerprint or face data reaches the app (only success or failure).
To take store screenshots, turn off "화면 캡처·최근 앱 미리보기 막기" under Settings → 화면 보호 (on by default — screenshots come out black while it is on).
The Capacitor plugins' manifests (`@capacitor/app`, `@capacitor/filesystem`, `capacitor-secure-storage-plugin`) declare no permissions.
The merged manifest may show the app-internal `io.github.ultracat.mystock.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` that AndroidX adds (signature level, never asked of the user).
Check the final list once on the release APK with `aapt dump permissions mystock-<version>.apk` (or the Play Console "App bundle explorer").

## Owner checklist

- [ ] **Play developer account** (personal) — create it and verify identity. Follow the Console's pre-release closed-testing requirements for personal accounts (number of testers, duration).
- [ ] **Create the upload key** (locally; keep and back it up outside the repo):
      `npm run mobile:release-key` — asks for a password, creates `~/MyStock-release-key/mystock-release.p12`, registers the four secrets below and prints the SHA-1 (no Java needed).
      The GitHub APK is signed with this key too — if it is lost, people who already installed the app can't be updated, so back up the key file and the password.
- [ ] **Four GitHub secrets** (repo Settings → Secrets and variables → Actions) — names exactly as in `.github/workflows/mobile-release.yml` (the command above registers them — only needed by hand otherwise):
  - `MYSTOCK_RELEASE_KEYSTORE_BASE64` — the keystore file as base64 (`base64 -i mystock-release.p12 | pbcopy`)
  - `MYSTOCK_RELEASE_STORE_PASSWORD`
  - `MYSTOCK_RELEASE_KEY_ALIAS`
  - `MYSTOCK_RELEASE_KEY_PASSWORD`
- [ ] **Matching versions**: tag `mobile-v<version>` = `mobile/package.json` `version` = `build.gradle` `versionName` = Xcode `MARKETING_VERSION` (the workflow fails otherwise). From the second release on, raise `versionCode` too.
- [ ] **Push the tag** `git tag mobile-v0.5.0 && git push origin mobile-v0.5.0` → after the signed build, "Mobile Release" creates a **draft release** for `mobile-v0.5.0`
      (pre-release, not latest, `mystock-0.5.0.apk`, `.aab`, `mystock-0.5.0-ios-unsigned.ipa` and `SHA256SUMS.txt` attached, notes from the "## 모바일 0.5.0" section of `mobile/CHANGELOG.md` — it fails if that section is missing).
      The AAB and APK are also in the run artifacts (30 days).
- [ ] **Publish the draft after checking**: check the notes and files on the release page, then `gh release edit mobile-v0.5.0 --draft=false --latest=false`
      (or Publish on the web **with Pre-release still on** and "Set as the latest release" off). If a mobile release becomes latest, old desktop installs (1.7.0 and earlier)
      read `releases/latest` and their new-version notice stops — newer desktop versions pick only `vX.Y.Z` from the release list.
- [ ] **Upload the AAB in the Play Console** (internal testing track first, by hand). Keep the default Play App Signing (Google-managed app signing key).
- [ ] **Google Cloud OAuth — add Android clients** (for the sheet connection; no client secret, nothing goes into the build). Package `io.github.ultracat.mystock` +:
  - the **app signing key SHA-1** from Play Console → App integrity → App signing → client for the app installed from Play
  - the **upload key SHA-1** (printed when the key was created; to see it again: `openssl pkcs12 -in mystock-release.p12 -nokeys | openssl x509 -noout -fingerprint -sha1`) → client for the GitHub APK (it's signed with the upload key, so its SHA-1 differs)
  - keep the existing debug-key client for development.
- [ ] **OAuth consent screen** — `spreadsheets.readonly` is a **sensitive scope**:
  - Testing mode: only test users (up to 100), consent expires after 7 days (the manual's "reconnect Google every 7 days").
  - Production + verification: verified homepage domain, a privacy policy on the same domain, a demo video of the consent flow (unlisted YouTube), a justification per scope. Before verification, production shows an "unverified app" warning and has a lifetime cap of 100 users.
  - If verification takes long, releasing **without Sheets first** (API accounts only) is the design's fallback.
- [ ] **Store listing**: the short and full descriptions above, a 512×512 icon (from `build/icon.svg`), a 1024×500 feature graphic, at least 2 phone screenshots —
      **no real amounts, stocks or accounts visible** (replace with fake values and check with OCR, root CLAUDE.md screenshot rules). Shooting in the app's **예시 데이터로 둘러보기** (sample data) mode gives all-fake values
      (the "sample data" bar at the top is in the shot — for shots without it, use the dev demo `?demo=nokey`).
- [ ] Submit the data safety form, content rating, target age, no-ads, financial features declaration and app access with the answers above.
- [ ] The owner decides on release (internal → closed → production testing). Play uploads are not automated.

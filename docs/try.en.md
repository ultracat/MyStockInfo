# Try it with your own keys first

[한국어](try.md) | English

How to check that your brokerage API keys work with this library before wiring it into your app. There are two ways.
Both only query the account list and a balance summary — **they never place orders**.

| | Option A. `npm run try` from the repository | Option B. [Directly with the npm package](#option-b-try-it-directly-with-the-npm-package) |
|---|---|---|
| Setup | Clone the repository + `npm ci` | `npm i @ultracat/korea-broker-api` in an empty folder |
| Code under test | The repository source (`src`) | **The actual published package** (the same one you'd install in your app) |
| Convenience | Prompts for keys, masks account numbers and amounts automatically, built-in token management | Paste one script and run it — that code is the example you carry over to your app |

> The Option A trial tool is a development tool inside the repository. It is not included in the npm package.

## Option A. `npm run try` from the repository

### 1. Prerequisites

- Node.js 22 or later, git
- The app key and secret from the broker's Open API portal (the names differ per broker — see the table below). For most brokers you must also complete the **API usage application** in the portal before calls work.
- If possible, use **an app key that no other program is using** (see "Token caveats" below).
- It must be a **real (production) app key** — paper-trading app keys don't work (KIS and Kiwoom use separate paper-trading servers that this library doesn't call; LS and DB haven't been checked).
  NH paper-trading accounts are queried with a real app key (`listAccounts({ includePaper: true })`; the trial tool shows real accounts only).

| Broker | Official developer portal | Notes |
|---|---|---|
| Toss Securities | https://developers.tossinvest.com | Keys are issued in the Toss Securities web trading system (WTS) under settings > Open API; allowed IPs are registered on the same screen |
| KIS | https://apiportal.koreainvestment.com | |
| NH Investment & Securities | https://www.nhplug.com | |
| Kiwoom Securities | https://openapi.kiwoom.com | Register the IPs of the machines you'll call from |
| LS Securities | https://openapi.ls-sec.co.kr | |
| DB Securities | https://openapi.dbsec.co.kr | |
| KB Securities | https://openapi.kbsec.com | |

### 2. Get the code

```bash
git clone https://github.com/ultracat/korea-broker-api.git
cd korea-broker-api
npm ci
```

No build is needed — the trial tool runs the TypeScript in `src` directly.

### 3. Run

```bash
npm run try -- kis
```

It prompts for each missing key. Secrets are not echoed to the screen, and pasting is fine.
If you'd rather not type the keys every time, you can pass them as environment variables (named `KBA_<broker>_<field>`).

```bash
export KBA_KIS_APPKEY=...
export KBA_KIS_APPSECRET=...
export KBA_KIS_ACCOUNTNUMBER=12345678      # fake value — first 8 digits of the account number
export KBA_KIS_ACCOUNTPRODUCTCODE=01
npm run try -- kis
```

In Windows PowerShell, use `$env:KBA_KIS_APPKEY="..."` instead of `export` (if you let the tool prompt for keys, shell differences don't matter).

| Broker | Command | Required values (environment variables) |
|---|---|---|
| Toss Securities | `npm run try -- toss` | `KBA_TOSS_CLIENTID`, `KBA_TOSS_CLIENTSECRET` |
| Korea Investment & Securities (KIS) | `npm run try -- kis` | `KBA_KIS_APPKEY`, `KBA_KIS_APPSECRET`, `KBA_KIS_ACCOUNTNUMBER` (8 digits), `KBA_KIS_ACCOUNTPRODUCTCODE` (2 digits) |
| NH Investment & Securities (NH, Namuh) | `npm run try -- nh` | `KBA_NH_APPKEY`, `KBA_NH_APPSECRET` |
| Kiwoom Securities | `npm run try -- kiwoom` | `KBA_KIWOOM_APPKEY`, `KBA_KIWOOM_APPSECRET` |
| LS Securities | `npm run try -- ls` | `KBA_LS_APPKEY`, `KBA_LS_APPSECRET` |
| DB Securities | `npm run try -- db` | `KBA_DB_APPKEY`, `KBA_DB_APPSECRET`, `KBA_DB_ACCOUNTNUMBER` |
| KB Securities | `npm run try -- kb` | `KBA_KB_APPKEY`, `KBA_KB_APPSECRET`, `KBA_KB_ACCOUNTID` (account number for display) |

The source of truth for the field definitions is `src/credentialFields.ts` (`CREDENTIAL_FIELDS`) — use it when building input forms in your app, too.

#### Sample output

The tool's messages are in Korean. Roughly: a note that KIS limits token issuance to once per minute and reuses the stored token (valid ~24h); "KIS connected — 1 account"; the masked account with product code; holdings count, market value and cash (masked); a hint to use `--show`; the absolute path where the token is stored and how to delete it (`npm run try -- forget`); and a link to the usage guide (with the English version noted).

```
ℹ 한국투자증권은 접근 토큰 발급이 1분에 1회로 제한됩니다 — 받은 토큰(약 24시간 유효)은 저장해 두고 다시 씁니다.
✔ 한국투자증권 연결 성공 — 계좌 1개
  [1] ******78 (상품코드 01)
      보유 종목 3개 · 평가금액 ••• · 예수금 •••
  (계좌번호·금액·종목은 가렸습니다 — 보려면 --show)

토큰은 /Users/you/.korea-broker-api/tokens에 암호화해 두었습니다 — 다시 실행해도 새로 받지 않습니다. 지우려면: npm run try -- forget
앱에 붙이는 법: https://github.com/ultracat/korea-broker-api/blob/main/docs/usage.md (English: docs/usage.en.md)
```

"Connected" is printed only after the balance query for every account has succeeded (for KIS and DB Securities the account list just echoes the account from the credentials, so it alone doesn't prove the connection works).
The token folder is shown as an absolute path under your home folder (the one above is an example).
Account numbers, amounts, quantities and stocks are **masked by default** (for screen sharing, screenshots and issue attachments). Add `--show` only when checking them yourself.

#### Options

| Option | Meaning |
|---|---|
| `--show` | Show account numbers and amounts unmasked, and list the first 5 holdings with their stocks and quantities |
| `--yes` | Skip the Toss Securities confirmation prompt (needed when not running in a terminal) |
| `--dir <folder>` | Folder to store tokens in (default `~/.korea-broker-api`, environment variable `KBA_HOME`) |
| `forget` | `npm run try -- forget` — deletes the stored tokens, cache and encryption key (`tokens/`, `cache/`, `token.key`) |

### 4. Token caveats

Each broker has strict token issuance rules. So the trial tool **encrypts and stores the tokens it receives and reuses them** in `~/.korea-broker-api/tokens`
(the encryption key is `~/.korea-broker-api/token.key`, 0600 — you can also supply it yourself via the `KBA_TOKEN_KEY` environment variable).
Keeping the key next to the tokens is a convenience for trying things out — in your app, keep the key in the OS keychain or a secrets manager ([usage.en.md](usage.en.md)).

- **Toss Securities: one valid token per account.** Toss tokens are not stored, so a new one is fetched **on every run**, and each time other connections to the same account (other programs) are disconnected — which is why the tool asks for confirmation before starting.
- **Korea Investment & Securities: token issuance is limited to once per minute** (`EGW00133`). Tokens are valid for about 24 hours and KIS asks you not to reissue often, so don't delete the stored token — reuse it.
- **NH Investment & Securities: the account holder gets a security notification every time a new token is issued.**
- **Kiwoom Securities**: tokens are issued and requests accepted only from IPs registered in the portal. If the token-issuing IP differs from the request IP (error 8010), the token is reissued once automatically;
  if it keeps failing, check the IP registration in the portal.
- **DB Securities: token issuance is limited to once per minute** (per its official guide — not yet confirmed with real keys). Reissuing within the validity period returns the same token.

### 5. Troubleshooting

| Symptom | What to check |
|---|---|
| `HTTP 401` / `403` | Typos in the app key or secret, the API usage application/approval in the portal, real vs. paper-trading keys |
| `EGW00133` (KIS) | You requested a token again within one minute — run again after a minute (don't delete the stored token) |
| `8010` (Kiwoom) | The token-issuing IP differs from the request IP — it is reissued once automatically. If it persists, check the IP registration in the portal |
| 0 accounts | Accounts linked to this key, account number and product code |
| Timeout | Network/firewall, broker maintenance hours |

Long digit runs (account numbers, etc.) in error messages are masked. When attaching output to an issue, use output from a run without `--show`.

## Option B. Try it directly with the npm package

Without cloning the repository, test with **the same published package** you'd install in your app. The "Token caveats" above still apply.
Strings the library returns are in Korean — `adapter.displayName`, the `CREDENTIAL_FIELDS` labels and error messages — so the script below prints those parts in Korean
(for an English UI, build your own text from the broker ids and field keys — see [usage.en.md](usage.en.md#returned-text-is-in-korean)).

```bash
mkdir kba-try && cd kba-try
npm init -y
npm install @ultracat/korea-broker-api
```

Create `try.mjs` in the same folder and paste the following.

```js
// try.mjs — queries only the account list and holdings count with your keys (read-only; account numbers and amounts are not printed).
// Run: node try.mjs kis   (broker: toss | kis | nh | kiwoom | ls | db — for KB Securities use the kb functions in docs/usage.en.md)
import { configureBrokers, getAdapter, CREDENTIAL_FIELDS } from '@ultracat/korea-broker-api';
import { createEncryptedFileStore, createPlainFileStore } from '@ultracat/korea-broker-api/stores';

/** @type {import('@ultracat/korea-broker-api').ApiBrokerId} */
const broker = /** @type {any} */ (process.argv[2] ?? 'kis');
const envName = (/** @type {string} */ key) => `KBA_${broker.toUpperCase()}_${key.toUpperCase()}`;

// The required values are in CREDENTIAL_FIELDS — read them from environment variables KBA_<broker>_<field>.
// Note: f.label and adapter.displayName are Korean strings, so those parts print in Korean.
/** @type {Record<string, string>} */
const creds = {};
const missing = [];
for (const f of CREDENTIAL_FIELDS[broker] ?? []) {
  const value = process.env[envName(f.key)];
  if (value) creds[f.key] = value;
  else missing.push(`${envName(f.key)}  # ${f.label}`);
}
const tokenKey = process.env.KBA_TOKEN_KEY;
if (!tokenKey) missing.push('KBA_TOKEN_KEY  # token encryption key (32-byte base64) — create once and keep it');
if (missing.length || !tokenKey) {
  console.error(`Please set these environment variables:\n  ${missing.join('\n  ')}`);
  process.exit(1);
}

configureBrokers({
  credentials: { get: async (b) => (b === broker ? creds : null), has: (b) => b === broker },
  // Tokens are stored encrypted in ./tokens — re-running doesn't fetch new ones (changing the key does; Toss Securities tokens aren't stored, so a new one is fetched every run)
  secretStore: createEncryptedFileStore({ dir: './tokens', key: tokenKey }),
  cacheStore: createPlainFileStore({ dir: './cache' }).cacheStore,
});

const adapter = getAdapter(broker);
const accounts = await adapter.listAccounts();
// For KIS and DB, listAccounts doesn't call the broker (it echoes the account from the credentials) — print success only after the balance queries finish.
const lines = [];
for (const [i, account] of accounts.entries()) {
  const portfolio = await adapter.getPortfolio(account.id);
  lines.push(`  [${i + 1}] ${portfolio.positions.length} holding(s)${account.paper ? ' (paper trading)' : ''}`);
}
console.log(`✔ ${adapter.displayName} connected — ${accounts.length} account(s)`);
for (const line of lines) console.log(line);
```

Run:

```bash
export KBA_TOKEN_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")  # create once and keep using the same value
export KBA_KIS_APPKEY=... KBA_KIS_APPSECRET=... KBA_KIS_ACCOUNTNUMBER=12345678 KBA_KIS_ACCOUNTPRODUCTCODE=01  # fake example values
node try.mjs kis
```

- With Toss Securities, other connections to the same account are disconnected the moment you run it (one token per account) — unlike Option A, it does not ask for confirmation, so be careful.
- When you're done testing you can delete the `tokens/` folder (KIS asks you not to reissue tokens often, so keep it if you'll keep testing).
- Don't commit or share `KBA_TOKEN_KEY` or `tokens/`.
- When moving this code into your app: change it to read credentials from your app's own credential storage and the token encryption key from the OS keychain or a secrets manager — see [usage.en.md](usage.en.md).

## Next steps

- How to add it to your app: [usage.en.md](usage.en.md)
- Kiwoom, LS and DB Securities **have not yet been verified with real keys** — reporting your trial result (success or failure) as an [issue](https://github.com/ultracat/korea-broker-api/issues) would help a lot.
  For more detailed checks, use the repository's live-server checks `npm run check:<broker>` (README "Live-server checks" section).

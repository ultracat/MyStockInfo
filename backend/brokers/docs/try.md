# 내 키로 먼저 시험해 보기

한국어 | [English](try.en.md)

앱에 붙이기 전에 내 증권사 API 키가 이 라이브러리로 동작하는지 확인하는 방법입니다. 두 가지가 있습니다.
둘 다 계좌 목록과 잔고 요약만 조회합니다 — **주문은 하지 않습니다**.

| | 방법 A. 저장소에서 `npm run try` | 방법 B. [npm 패키지로 바로](#방법-b-npm-패키지로-바로-시험하기) |
|---|---|---|
| 준비 | 저장소 clone + `npm ci` | 빈 폴더에 `npm i @ultracat/korea-broker-api` |
| 시험하는 코드 | 저장소의 소스(`src`) | **실제 배포본**(앱에 설치할 것과 같음) |
| 편의 | 키를 물어봄, 계좌번호·금액 자동으로 가림, 토큰 관리 내장 | 스크립트 하나를 붙여 넣어 실행 — 그 코드가 그대로 앱에 옮길 예시 |

> 방법 A의 체험 도구는 저장소 안의 개발 도구입니다. npm 패키지에는 들어 있지 않습니다.

## 방법 A. 저장소에서 `npm run try`

### 1. 준비

- Node.js 22 이상, git
- 증권사 Open API 포털에서 받은 앱키·시크릿(증권사마다 이름이 다릅니다 — 아래 표). 대부분 포털에서 **API 사용 신청**까지 마쳐야 호출이 됩니다.
- 가능하면 **다른 프로그램에서 쓰지 않는 앱키**를 쓰세요(아래 "토큰 주의").
- **실전(운영) 앱키**여야 합니다 — 모의투자용 앱키는 동작하지 않습니다(한국투자·키움은 모의투자 서버가 따로라 안 되고, LS·DB는 확인하지 않았습니다).
  NH투자증권의 모의투자 계좌는 실전 앱키로 조회합니다(`listAccounts({ includePaper: true })`, 체험 도구는 실전 계좌만 보여 줍니다).

| 증권사 | 공식 개발자 포털 | 참고 |
|---|---|---|
| 토스증권 | https://developers.tossinvest.com | 키는 토스증권 웹(WTS) 설정 > Open API에서 발급하고, 허용 IP도 같은 화면에서 등록합니다 |
| 한국투자증권 | https://apiportal.koreainvestment.com | |
| NH투자증권 | https://www.nhplug.com | |
| 키움증권 | https://openapi.kiwoom.com | 쓸 PC의 IP를 포털에 등록 |
| LS증권 | https://openapi.ls-sec.co.kr | |
| DB증권 | https://openapi.dbsec.co.kr | |
| KB증권 | https://openapi.kbsec.com | |

### 2. 받기

```bash
git clone https://github.com/ultracat/korea-broker-api.git
cd korea-broker-api
npm ci
```

빌드는 필요 없습니다 — 체험 도구는 `src`의 TypeScript를 바로 실행합니다.

### 3. 실행

```bash
npm run try -- kis
```

빠진 키를 하나씩 물어봅니다. 시크릿은 화면에 찍히지 않고, 붙여 넣어도 됩니다.
키를 매번 입력하기 싫으면 환경변수로 줄 수 있습니다(이름은 `KBA_<증권사>_<필드>`).

```bash
export KBA_KIS_APPKEY=...
export KBA_KIS_APPSECRET=...
export KBA_KIS_ACCOUNTNUMBER=12345678      # 가짜 값 — 계좌번호 앞 8자리
export KBA_KIS_ACCOUNTPRODUCTCODE=01
npm run try -- kis
```

Windows PowerShell에서는 `export` 대신 `$env:KBA_KIS_APPKEY="..."`처럼 씁니다(키를 물어보게 두면 셸 차이가 없습니다).

| 증권사 | 명령 | 필요한 값(환경변수) |
|---|---|---|
| 토스증권 | `npm run try -- toss` | `KBA_TOSS_CLIENTID`, `KBA_TOSS_CLIENTSECRET` |
| 한국투자증권 | `npm run try -- kis` | `KBA_KIS_APPKEY`, `KBA_KIS_APPSECRET`, `KBA_KIS_ACCOUNTNUMBER`(8자리), `KBA_KIS_ACCOUNTPRODUCTCODE`(2자리) |
| NH투자증권(나무) | `npm run try -- nh` | `KBA_NH_APPKEY`, `KBA_NH_APPSECRET` |
| 키움증권 | `npm run try -- kiwoom` | `KBA_KIWOOM_APPKEY`, `KBA_KIWOOM_APPSECRET` |
| LS증권 | `npm run try -- ls` | `KBA_LS_APPKEY`, `KBA_LS_APPSECRET` |
| DB증권 | `npm run try -- db` | `KBA_DB_APPKEY`, `KBA_DB_APPSECRET`, `KBA_DB_ACCOUNTNUMBER` |
| KB증권 | `npm run try -- kb` | `KBA_KB_APPKEY`, `KBA_KB_APPSECRET`, `KBA_KB_ACCOUNTID`(표시용 계좌번호) |

필드 정의의 원천은 `src/credentialFields.ts`(`CREDENTIAL_FIELDS`)입니다 — 앱에서 입력 폼을 만들 때도 이것을 쓰면 됩니다.

#### 출력 예시

```
ℹ 한국투자증권은 접근 토큰 발급이 1분에 1회로 제한됩니다 — 받은 토큰(약 24시간 유효)은 저장해 두고 다시 씁니다.
✔ 한국투자증권 연결 성공 — 계좌 1개
  [1] ******78 (상품코드 01)
      보유 종목 3개 · 평가금액 ••• · 예수금 •••
  (계좌번호·금액·종목은 가렸습니다 — 보려면 --show)

토큰은 /Users/you/.korea-broker-api/tokens에 암호화해 두었습니다 — 다시 실행해도 새로 받지 않습니다. 지우려면: npm run try -- forget
앱에 붙이는 법: https://github.com/ultracat/korea-broker-api/blob/main/docs/usage.md (English: docs/usage.en.md)
```

`연결 성공`은 모든 계좌의 잔고 조회까지 성공한 뒤에 찍습니다(한국투자·DB증권의 계좌 목록은 자격증명의 계좌를 그대로 돌려줘 그것만으로는 연결을 확인할 수 없습니다).
토큰 폴더는 내 홈 폴더 기준 절대 경로로 보여 줍니다(위는 예시).
계좌번호·금액·수량·종목은 **기본으로 가립니다**(화면 공유·스크린샷·이슈 첨부 대비). 직접 확인할 때만 `--show`를 붙이세요.

#### 옵션

| 옵션 | 뜻 |
|---|---|
| `--show` | 계좌번호·금액을 가리지 않고, 보유 종목 앞 5개의 종목·수량도 보여 준다 |
| `--yes` | 토스증권 확인 질문을 건너뛴다(터미널이 아닌 곳에서 실행할 때 필요) |
| `--dir <폴더>` | 토큰을 저장할 폴더(기본 `~/.korea-broker-api`, 환경변수 `KBA_HOME`) |
| `forget` | `npm run try -- forget` — 저장한 토큰·캐시·암호화 키(`tokens/`·`cache/`·`token.key`)를 지운다 |

### 4. 토큰 주의

증권사마다 토큰 발급 규칙이 까다롭습니다. 그래서 체험 도구는 받은 토큰을 `~/.korea-broker-api/tokens`에 **암호화해 저장하고 다시 씁니다**
(암호화 키는 `~/.korea-broker-api/token.key`, 0600 — 환경변수 `KBA_TOKEN_KEY`로 직접 줄 수도 있습니다).
키를 토큰 옆에 두는 것은 체험용 편의입니다 — 앱에서는 키를 OS 키체인·비밀 관리 서비스에 두세요([usage.md](usage.md)).

- **토스증권: 계정당 유효 토큰이 하나**입니다. 토스 토큰은 저장하지 않아 **실행할 때마다** 새로 받고, 그때마다 같은 계정의 다른 연결(다른 프로그램)이 끊깁니다 — 그래서 시작 전에 확인을 받습니다.
- **한국투자증권: 토큰 발급은 1분에 1회**입니다(`EGW00133`). 토큰은 약 24시간 유효하고 자주 다시 받지 말라고 안내하니, 저장된 토큰을 지우지 말고 다시 쓰세요.
- **NH투자증권: 토큰을 새로 받을 때마다 계좌주에게 보안 알림**이 갑니다.
- **키움증권**: 포털에 등록한 IP에서만 토큰이 발급되고 요청이 받아들여집니다. 토큰을 받은 IP와 요청 IP가 다르면(오류 8010) 토큰을 한 번 자동으로 다시 받고,
  그래도 실패하면 포털의 IP 등록을 확인하세요.
- **DB증권: 토큰 발급은 1분에 1회**입니다(공식 안내 — 실키로는 아직 미확인). 유효기간 안에 다시 받으면 같은 토큰이 옵니다.

### 5. 잘 안 될 때

| 증상 | 확인할 것 |
|---|---|
| `HTTP 401`·`403` | 앱키·시크릿 오타, 포털의 API 사용 신청·승인, 실전/모의 키 구분 |
| `EGW00133`(한국투자증권) | 1분 안에 토큰을 다시 요청했습니다 — 1분 뒤 다시 실행하세요(저장된 토큰은 지우지 마세요) |
| `8010`(키움증권) | 토큰을 받은 IP와 요청 IP가 다릅니다 — 한 번은 자동으로 다시 받습니다. 계속되면 포털의 IP 등록 |
| 계좌가 0개 | 이 키에 연결된 계좌, 계좌번호·상품코드 |
| 시간 초과 | 네트워크·방화벽, 증권사 점검 시간 |

오류 메시지의 긴 숫자열(계좌번호 등)은 가려서 보여 줍니다. 이슈에 붙일 때도 `--show` 없이 실행한 출력을 붙여 주세요.

## 방법 B. npm 패키지로 바로 시험하기

저장소를 받지 않고, 내 앱에 설치할 것과 **같은 배포본**으로 시험합니다. 위 "토큰 주의"는 그대로 적용됩니다.

```bash
mkdir kba-try && cd kba-try
npm init -y
npm install @ultracat/korea-broker-api
```

같은 폴더에 `try.mjs`를 만들고 아래를 붙여 넣으세요.

```js
// try.mjs — 내 키로 계좌 목록·보유 종목 수만 조회한다(읽기 전용, 계좌번호·금액은 찍지 않음).
// 실행: node try.mjs kis   (증권사: toss | kis | nh | kiwoom | ls | db — KB증권은 docs/usage.md의 kb 함수로)
import { configureBrokers, getAdapter, CREDENTIAL_FIELDS } from '@ultracat/korea-broker-api';
import { createEncryptedFileStore, createPlainFileStore } from '@ultracat/korea-broker-api/stores';

/** @type {import('@ultracat/korea-broker-api').ApiBrokerId} */
const broker = /** @type {any} */ (process.argv[2] ?? 'kis');
const envName = (/** @type {string} */ key) => `KBA_${broker.toUpperCase()}_${key.toUpperCase()}`;

// 필요한 값은 CREDENTIAL_FIELDS에 있다 — 환경변수 KBA_<증권사>_<필드>로 받는다.
/** @type {Record<string, string>} */
const creds = {};
const missing = [];
for (const f of CREDENTIAL_FIELDS[broker] ?? []) {
  const value = process.env[envName(f.key)];
  if (value) creds[f.key] = value;
  else missing.push(`${envName(f.key)}  # ${f.label}`);
}
const tokenKey = process.env.KBA_TOKEN_KEY;
if (!tokenKey) missing.push('KBA_TOKEN_KEY  # 토큰 암호화 키(32바이트 base64) — 한 번 만들어 고정');
if (missing.length || !tokenKey) {
  console.error(`환경변수를 넣어 주세요:\n  ${missing.join('\n  ')}`);
  process.exit(1);
}

configureBrokers({
  credentials: { get: async (b) => (b === broker ? creds : null), has: (b) => b === broker },
  // 토큰은 ./tokens에 암호화해 둔다 — 다시 실행해도 새로 받지 않는다(키를 바꾸면 새로 받음, 토스증권은 저장하지 않아 매번 새로 받음)
  secretStore: createEncryptedFileStore({ dir: './tokens', key: tokenKey }),
  cacheStore: createPlainFileStore({ dir: './cache' }).cacheStore,
});

const adapter = getAdapter(broker);
const accounts = await adapter.listAccounts();
// 한국투자·DB증권의 listAccounts는 증권사를 부르지 않는다(자격증명의 계좌를 그대로 돌려줌) — 연결 성공은 잔고 조회까지 끝난 뒤에 찍는다.
const lines = [];
for (const [i, account] of accounts.entries()) {
  const portfolio = await adapter.getPortfolio(account.id);
  lines.push(`  [${i + 1}] 보유 종목 ${portfolio.positions.length}개${account.paper ? ' (모의투자)' : ''}`);
}
console.log(`✔ ${adapter.displayName} 연결 성공 — 계좌 ${accounts.length}개`);
for (const line of lines) console.log(line);
```

실행:

```bash
export KBA_TOKEN_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")  # 한 번 만들어 두고 계속 같은 값
export KBA_KIS_APPKEY=... KBA_KIS_APPSECRET=... KBA_KIS_ACCOUNTNUMBER=12345678 KBA_KIS_ACCOUNTPRODUCTCODE=01  # 가짜 값 예시
node try.mjs kis
```

- 토스증권은 실행하는 순간 같은 계정의 다른 연결이 끊깁니다(계정당 토큰 1개) — 방법 A와 달리 확인을 묻지 않으니 주의하세요.
- 시험이 끝나면 `tokens/` 폴더를 지워도 됩니다(한국투자증권은 자주 다시 받지 말라고 안내하니 이어서 시험할 거라면 두세요).
- `KBA_TOKEN_KEY`와 `tokens/`는 커밋하거나 공유하지 마세요.
- 이 코드를 앱으로 옮길 때: 자격증명은 앱의 설정 저장소에서, 토큰 암호화 키는 OS 키체인·비밀 관리 서비스에서 가져오게 바꾸면 됩니다 — [usage.md](usage.md).

## 다음 단계

- 앱에 붙이는 법: [usage.md](usage.md)
- 키움·LS·DB증권은 아직 **실제 키로 확인되지 않았습니다** — 체험 결과(성공이든 실패든)를 [이슈](https://github.com/ultracat/korea-broker-api/issues)로 알려 주시면 큰 도움이 됩니다.
  더 자세한 점검은 저장소의 실서버 점검 `npm run check:<증권사>`(README "실서버 점검")를 쓰세요.

# @ultracat/korea-broker-api

> **English:** An unofficial TypeScript client for Korean brokerage Open APIs — Toss Securities, Korea Investment & Securities (KIS),
> NH Investment & Securities, Kiwoom, LS, DB and KB Securities. Read-only access to accounts, holdings, trade history, quotes and
> dividend sources behind one `BrokerAdapter` interface. Zero runtime dependencies, Node.js 22+, CommonJS with type definitions, MIT.
> Not affiliated with any brokerage; not investment advice. **[English documentation → README.en.md](README.en.md)**

한국어 | [English](README.en.md)

한국 증권사 Open API를 쓰는 **비공식** TypeScript 라이브러리입니다. 계좌·보유종목·매매내역·시세·배당 원천 자료를 **조회**합니다(주문 API는 없습니다).

- 런타임 의존성 0개(Node 내장 `fetch`·`node:crypto`), **Node.js 22 이상**, CommonJS + 타입 정의(`.d.ts`)
- 증권사마다 다른 인증·토큰 발급 제한·속도 제한·연속조회·숫자 형식을 안에서 처리하고, 공통 `BrokerAdapter`로 같은 모양을 돌려줍니다
- 공식 명세를 매주 대조해 바뀌면 알립니다(저장소의 `spec/`, [notes/명세감시.md](notes/명세감시.md))

## 지원 증권사와 검증 상태

| 증권사 | id | 계좌·보유·매매내역 | 검증 상태 |
|---|---|---|---|
| 토스증권 | `toss` | ✅ | 실서버 확인 |
| 한국투자증권 국내 | `kis` | ✅ | 실서버 확인 |
| 한국투자증권 미국 | `kis` | ✅ | 요청 형식만 확인 — **실데이터 미검증** |
| NH투자증권(나무) | `nh` | ✅(모의투자 포함) | 요청 형식만 확인 — **실데이터 미검증** |
| 키움증권 | `kiwoom` | ✅ | **실키 미확인**(공식 명세 예시로만 테스트) |
| LS증권 | `ls` | ✅ | **실키 미확인** |
| DB증권 | `db` | ✅ | **실키 미확인** |
| KB증권 | `kb` | 보유·매매내역(계좌 하나) | 실서버 확인(보유·거래 있는 계좌로는 미검증) — `BrokerAdapter`가 아니라 `kb` 함수로 |

실키로 확인해 주시면 큰 도움이 됩니다 — [CONTRIBUTING.md](CONTRIBUTING.md).

**실전(운영) 앱키만 지원합니다** — 모의투자용 앱키는 동작하지 않습니다(한국투자·키움은 모의투자 서버가 따로라 안 되고, LS·DB는 확인하지 않았습니다).
NH투자증권의 모의투자 계좌는 실전 앱키로 `listAccounts({ includePaper: true })`를 부르면 함께 옵니다(`paper: true`).

### 키 발급처(공식 개발자 포털)

| 증권사 | 포털 | 참고 |
|---|---|---|
| 토스증권 | https://developers.tossinvest.com | 키는 토스증권 웹(WTS) 설정 > Open API에서 발급하고, 허용 IP도 같은 화면에서 등록합니다 |
| 한국투자증권 | https://apiportal.koreainvestment.com | |
| NH투자증권 | https://www.nhplug.com | |
| 키움증권 | https://openapi.kiwoom.com | 쓸 PC의 IP를 포털에 등록 |
| LS증권 | https://openapi.ls-sec.co.kr | |
| DB증권 | https://openapi.dbsec.co.kr | |
| KB증권 | https://openapi.kbsec.com | |

## 문서

- **[내 키로 먼저 시험해 보기](docs/try.md)** — 앱에 붙이기 전에 내 키가 동작하는지 확인: 저장소에서 `npm run try -- <증권사>` 한 줄, 또는 npm 패키지를 설치하고 스크립트 하나로
- **[개발자 사용법](docs/usage.md)** — `configureBrokers`·`BrokerAdapter`·증권사별 함수·오류 처리·제약·테스트 방법

## 설치

```bash
npm install @ultracat/korea-broker-api
```

## 사용법

증권사 함수를 부르기 전에 **한 번** `configureBrokers`로 자격증명과 토큰 저장소를 넣어 줍니다.
예제는 ESM(`.mjs`·`.mts` 또는 `"type": "module"`)의 최상위 `await` 기준입니다 — CommonJS로 컴파일한다면 `async function main() { … }`으로 감싸세요.

```ts
import { configureBrokers, getAdapter } from '@ultracat/korea-broker-api';
import { createEncryptedFileStore, createPlainFileStore } from '@ultracat/korea-broker-api/stores';

const creds: Record<string, Record<string, string>> = {
  kis: {
    appKey: process.env.KIS_APP_KEY!,
    appSecret: process.env.KIS_APP_SECRET!,
    accountNumber: '12345678', // 가짜 값 — 계좌번호 앞 8자리(CANO)
    accountProductCode: '01',
  },
};

configureBrokers({
  credentials: {
    get: async (broker) => creds[broker] ?? null,
    has: (broker) => broker in creds,
  },
  // 토큰은 암호화해 파일로 — 키는 32바이트(Buffer 또는 base64 문자열)
  secretStore: createEncryptedFileStore({ dir: './tokens', key: process.env.TOKEN_KEY! }),
  // 다시 받으면 되는 캐시(휴장일 등) — 비밀이 아니라 평문
  cacheStore: createPlainFileStore({ dir: './cache' }).cacheStore,
});

const kis = getAdapter('kis');
const [account] = await kis.listAccounts();
if (!account) throw new Error('kis 자격증명이 없습니다');
const portfolio = await kis.getPortfolio(account.id); // 키가 맞는지는 여기서 드러난다(아래 listAccounts 참고)
console.log(portfolio.positions.length);
```

- 필요한 자격증명 필드는 `CREDENTIAL_FIELDS[broker]`에 있습니다(입력 폼을 이걸로 만들 수 있습니다).
- 한국투자·DB증권의 `listAccounts`는 **증권사를 부르지 않고** 자격증명의 계좌를 그대로 돌려줍니다(한국투자는 자격증명이 없으면 `[]`, DB는 자격증명이 없어도 계좌 하나).
  연결이 되는지는 `getPortfolio`로 확인하세요.
- 증권사별 함수는 두 방식으로 쓸 수 있습니다: 네임스페이스(`import { toss } from …` → `toss.fetchTossPrices`)와 이름 그대로(`fetchTossPrices`).
- 두 번째 입구 `@ultracat/korea-broker-api/util` — 한국 날짜(`kstToday`·`kstMonthsAgo` 등), 로그 가림(`redactText`·`shapeForLog`), `fetchWithTimeout`.
- 그 밖의 깊은 경로(`…/dist/…`)는 `exports`가 막습니다.
- 편집기가 보여 주는 타입 선언(`.d.ts`)의 JSDoc은 영어 문단이 먼저 오고 그 아래에 한국어 원문이 있습니다.

### 토큰 저장소

- `createEncryptedFileStore({ dir, key })` — AES-256-GCM(파일마다 무작위 IV, 인증 태그 검증), 파일 0600, 원자적 쓰기. 폴더는 없을 때만 0700으로 만듭니다(이미 있는 폴더의 권한은 바꾸지 않음).
  키는 32바이트의 Buffer 또는 **표준 base64** 문자열입니다 — 파일에서 읽는다면 끝 줄바꿈을 지우세요(`.trim()`). 키가 없거나 32바이트가 아니면 오류입니다(평문으로 조용히 떨어지지 않습니다). 키가 바뀌었거나 파일이 손상되면 "토큰 없음"으로 보고 새로 발급받습니다(경고 로그, 값은 찍지 않음).
  - 키 만들기: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
  - **키는 환경변수나 비밀 관리 서비스에 두고, 토큰 파일 옆에 두지 마세요.**
- `createPlainFileStore({ dir })` — **평문**입니다. 테스트·개발용 `secretStore`와 캐시용 `cacheStore`를 줍니다.
- 직접 만들어도 됩니다: `secretStore(fileName)`은 `{ read(): Promise<T|null>, write(v): Promise<void>, remove(): void | Promise<void> }`, `cacheStore(fileName, initial)`은 `{ read(): T, write(v): void }`.

## ⚠ 알아 둘 것

- **`configureBrokers`는 프로세스 전역**입니다 — 다시 부르면 마지막 값이 쓰이고, 한 프로세스에서 같은 증권사의 계정 둘을 동시에 쓸 수 없습니다.
  한 프로세스에 이 패키지 사본이 둘 생기면(의존성 중복) 설정이 갈립니다.
- **토큰 제약**(증권사 규칙):
  - 토스증권은 **계정당 유효 토큰이 하나**입니다 — 같은 계정을 다른 프로그램(예: 다른 앱)과 동시에 쓰면 서로의 토큰을 끊습니다.
    이 라이브러리는 토스 토큰을 저장하지 않아 **프로세스를 시작할 때마다 새로 받습니다**.
  - 한국투자증권은 **토큰 발급이 1분에 1회**로 제한되고(`EGW00133`), 토큰(약 24시간 유효)을 자주 다시 받지 말라고 안내합니다 — 토큰 저장소를 꼭 영속으로 두세요.
  - NH투자증권은 **토큰을 새로 받을 때마다 계좌주에게 보안 알림**이 갑니다.
  - 키움은 포털에 등록한 IP에서만 받아들입니다. 토큰을 받은 IP와 요청 IP가 다르면(오류 8010) 토큰을 한 번 자동으로 다시 받고, 그래도 실패하면 포털의 IP 등록을 확인하세요.
  - DB증권은 **토큰 발급이 1분에 1회**입니다(공식 안내 — 실키로는 아직 확인하지 못했습니다). 유효기간 안에 다시 받으면 같은 토큰이 옵니다.
- **속도 제한**은 증권사·API마다 다르며(초당 1~20건) 안에서 줄 세우고, 제한 응답이면 물러났다 다시 시도합니다. 응답 헤더로 한도를 알려 주는 증권사(토스)는 그 값을 따릅니다.
- 조회 결과는 짧게 캐시됩니다 — 기본 5초, 보유·예수금·환율과 대부분의 매매내역 30초(토스·한국투자 국내 매매내역은 5초), 입출금 요약(토스·NH) 1시간,
  계좌 목록은 증권사에 따라 30초~1시간(NH 10분, 키움 1시간). 일부 시세·부가 조회는 따로 정한 시간을 씁니다.
  새로 받으려면 `{ forceRefresh: true }`. KB증권 함수는 캐시하지 않고 `forceRefresh`도 받지 않습니다.
- 연속조회가 페이지 상한(200)에 닿으면 **오류를 던집니다**(토스·한국투자·NH·키움·LS·DB증권, 한국투자 국내 잔고 포함) — 잘린 목록을 정상 결과처럼 돌려주지 않습니다.
  같은 커서가 되돌아오면 토스·한국투자증권은 오류를 던지고, NH·키움·LS·DB증권은 거기서 멈춥니다(NH 공식 SDK와 같은 처리 — 정상적인 끝 신호일 수 있어서. 실키로는 아직 확인하지 못함).
  한국투자 배당일정(`fetchKisDividendSchedule`)은 응답에 연속조회 키가 없어 10페이지에서 던집니다 — 기간을 줄이거나 종목을 지정하세요.
  **KB증권 매매내역은 한 페이지만 받고, 다음 페이지가 있으면 `KbHasMorePagesError`(`from`·`to`)를 던집니다**(연속조회 미구현 — 기간을 나눠 다시 조회,
  [사용법](docs/usage.md#kb증권)). 입출금 같은 매매 아닌 원장 줄은 뺍니다. KB 응답에 결과(`dataBody`)가 없으면 빈 목록 대신 오류를 던집니다.
- 해외 조회만 실패하면 `getPortfolio`는 국내만 담고 `failedMarkets: ['US']`를 붙입니다(한국투자·NH·키움·LS·DB). 한국투자·NH·DB증권의 `getTradeHistory`는
  해외 매매내역이 실패하면 국내만 돌려줍니다 — 옵션 `onFailedMarkets`를 주면 그때 `['US']`로 불러 알려 줍니다(경고 로그도 남깁니다).
- **로그**: 라이브러리가 직접 `console.warn`·`console.error`·`console.debug`를 씁니다(앞에 `[kis]`·`[toss]` 같은 표시, 응답은 값 없이 모양만, 오류 문구의 긴 숫자열은 가림).
  로거를 넣는 기능은 아직 없습니다.
- 토스 금액 필드는 원래 문자열이지만 이 라이브러리는 숫자로 바꿔 돌려줍니다. 배당 금액은 **세후**, `tax`는 원천징수액입니다.
- **테스트 전용 export**: `resetBrokersConfigForTest`, `setNhMaxPagesForTest`, `setDefaultFetchTimeoutForTest`(`/util`) — 테스트에서 쓰라고 둔 것으로 **semver 보장 밖**입니다.
- 0.x 동안은 minor 버전이 호환 깨짐을 뜻할 수 있습니다 — [CHANGELOG.md](CHANGELOG.md).
- `package.json`의 export 조건 **`@ultracat/source`**는 이 저장소를 소스째 workspace로 쓰는 개발 환경용입니다(npm 패키지엔 소스가 없어 쓰이지 않습니다).
  일반 사용자는 신경 쓸 필요가 없습니다.

## 실서버 점검 (저장소에서)

npm 패키지에는 없고 이 저장소에서 돌리는 개발 도구입니다. **조회 API만** 부르고, 계좌번호·금액·종목은 출력하지 않습니다(필드 이름·건수·적요·비율만).

```bash
npm ci && npm run build
export KBA_TOKEN_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")  # 매번 바꾸면 토큰을 다시 받습니다 — 고정해 두세요
export KBA_KIS_APPKEY=... KBA_KIS_APPSECRET=... KBA_KIS_ACCOUNTNUMBER=12345678 KBA_KIS_ACCOUNTPRODUCTCODE=01
npm run check:kis            # -- --record 를 붙이면 응답 모양(값 없음)을 spec/snapshots/kis-live.json에
```

- 자격증명은 환경변수 `KBA_<증권사>_<필드>`(필드는 `CREDENTIAL_FIELDS`의 key를 대문자로) 또는 저장소 루트의 `live-check.credentials.json`
  (예: `{ "kis": { "appKey": "...", "appSecret": "...", "accountNumber": "12345678", "accountProductCode": "01" } }` — gitignore돼 있습니다).
- 토큰은 `.live-check/tokens/`에 암호화해 둡니다. 위 토큰 제약 때문에 **다른 프로그램과 다른 앱키**를 쓰기를 권합니다. 토스 점검은 시작 전에 확인을 받습니다.
- NH·키움·LS·DB 점검은 **적요(거래 설명 문구)별 건수**도 찍습니다(매수·매도·배당 판별 가정 확인용). 적요는 증권사 문구 그대로이니 이슈에 붙이기 전에 한 번 읽어 보세요.

## 개발

```bash
npm ci
npm run verify       # PR 전에 — CI와 같은 검사(build·lint·typecheck:test·test·생성 타입 최신 여부·kis:verify --offline·배포본 확인, npm audit 제외) + 공개 전 자동 검사
npm run smoke:pack   # 배포본만: npm pack 결과를 빈 프로젝트에 설치해 require·import·타입 검사
npm run try -- kis   # 내 키로 체험(docs/try.md)
npm run spec:check   # 최신 공식 명세와 비교
```

테스트는 가짜 서버로 돌아 실키가 필요 없습니다. 구조·함정은 [CLAUDE.md](CLAUDE.md)와 `notes/`.

## 보안

취약점은 공개 이슈 대신 GitHub 비공개 신고로 알려 주세요 — [SECURITY.md](SECURITY.md)(영어). 토큰 파일에 무엇이 들어가는지, 자격증명이 어디로 가는지도 거기 있습니다.

## 라이선스

코드는 [MIT](LICENSE)입니다. 단 저장소의 `spec/snapshots/`·`spec/kis-catalog.json`·`test/fixtures/*-spec-examples.json`은 각 증권사 공식 문서·명세에서 발췌한 자료로
**MIT 대상이 아니며** 권리는 각 증권사에 있습니다([NOTICE](NOTICE)). 이 자료들은 npm 패키지에 들어가지 않습니다.

## 면책

- 각 증권사의 공식 제품이 아니며 증권사와 제휴 관계가 없습니다. 증권사 API를 쓰려면 각 증권사의 이용약관을 따르세요.
- 조회 결과의 정확성을 보장하지 않습니다. **투자 조언이 아니며**, 이 라이브러리로 내린 판단의 책임은 사용자에게 있습니다.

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
import { configureBrokers, createEncryptedFileStore, createPlainFileStore, getAdapter } from '@ultracat/korea-broker-api';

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
const portfolio = await kis.getPortfolio(account.id);
console.log(portfolio.positions.length);
```

- 필요한 자격증명 필드는 `CREDENTIAL_FIELDS[broker]`에 있습니다(입력 폼을 이걸로 만들 수 있습니다).
- 증권사별 함수는 두 방식으로 쓸 수 있습니다: 네임스페이스(`import { toss } from …` → `toss.fetchTossPrices`)와 이름 그대로(`fetchTossPrices`).
- 두 번째 입구 `@ultracat/korea-broker-api/util` — 한국 날짜(`kstToday`·`kstMonthsAgo` 등), 로그 가림(`redactText`·`shapeForLog`), `fetchWithTimeout`.
- 그 밖의 깊은 경로(`…/dist/…`)는 `exports`가 막습니다.

### 토큰 저장소

- `createEncryptedFileStore({ dir, key })` — AES-256-GCM(파일마다 무작위 IV, 인증 태그 검증), 파일 0600·폴더 0700, 원자적 쓰기.
  키가 없거나 32바이트가 아니면 오류입니다(평문으로 조용히 떨어지지 않습니다). 키가 바뀌었거나 파일이 손상되면 "토큰 없음"으로 보고 새로 발급받습니다(경고 로그, 값은 찍지 않음).
  - 키 만들기: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
  - **키는 환경변수나 비밀 관리 서비스에 두고, 토큰 파일 옆에 두지 마세요.**
- `createPlainFileStore({ dir })` — **평문**입니다. 테스트·개발용 `secretStore`와 캐시용 `cacheStore`를 줍니다.
- 직접 만들어도 됩니다: `secretStore(fileName)`은 `{ read(): Promise<T|null>, write(v): Promise<void>, remove(): void }`, `cacheStore(fileName, initial)`은 `{ read(): T, write(v): void }`.

## ⚠ 알아 둘 것

- **`configureBrokers`는 프로세스 전역**입니다 — 다시 부르면 마지막 값이 쓰이고, 한 프로세스에서 같은 증권사의 계정 둘을 동시에 쓸 수 없습니다.
  한 프로세스에 이 패키지 사본이 둘 생기면(의존성 중복) 설정이 갈립니다.
- **토큰 제약**(증권사 규칙):
  - 토스증권은 **계정당 유효 토큰이 하나**입니다 — 같은 계정을 다른 프로그램(예: 다른 앱)과 동시에 쓰면 서로의 토큰을 끊습니다.
    이 라이브러리는 토스 토큰을 저장하지 않아 **프로세스를 시작할 때마다 새로 받습니다**.
  - 한국투자증권은 **토큰 발급이 1분에 1회**로 제한되고(`EGW00133`), 토큰(약 24시간 유효)을 자주 다시 받지 말라고 안내합니다 — 토큰 저장소를 꼭 영속으로 두세요.
  - NH투자증권은 **토큰을 새로 받을 때마다 계좌주에게 보안 알림**이 갑니다.
  - 키움은 토큰을 받은 IP와 요청 IP가 다르면 거부합니다(포털에 IP 등록).
  - DB증권은 **토큰 발급이 1분에 1회**입니다(공식 안내 — 실키로는 아직 확인하지 못했습니다). 유효기간 안에 다시 받으면 같은 토큰이 옵니다.
- **속도 제한**은 증권사·API마다 다르며(초당 1~20건) 안에서 줄 세우고, 제한 응답이면 물러났다 다시 시도합니다. 응답 헤더로 한도를 알려 주는 증권사(토스)는 그 값을 따릅니다.
- 조회 결과는 짧게 캐시됩니다 — 기본 5초, 보유·예수금·환율 30초, 계좌 목록은 증권사에 따라 30초~1시간(NH 10분, 키움 1시간). 일부 시세·부가 조회는 따로 정한 시간을 씁니다.
  새로 받으려면 `{ forceRefresh: true }`.
- 연속조회가 페이지 상한(200)에 닿으면 **오류를 던집니다**(토스·한국투자·NH·키움·LS·DB증권) — 잘린 목록을 정상 결과처럼 돌려주지 않습니다.
  같은 커서가 되돌아오면 토스·한국투자증권은 오류를 던지고, NH·키움·LS·DB증권은 거기서 멈춥니다.
  **KB증권 매매내역은 한 페이지만 받고, 다음 페이지가 있으면 오류를 던집니다**(연속조회 미구현 — 기간을 줄여 다시 조회). 입출금 같은 매매 아닌 원장 줄은 뺍니다.
- 토스 금액 필드는 원래 문자열이지만 이 라이브러리는 숫자로 바꿔 돌려줍니다. 배당 금액은 **세후**, `tax`는 원천징수액입니다.
- **테스트 전용 export**: `resetBrokersConfigForTest`, `setNhMaxPagesForTest`, `setDefaultFetchTimeoutForTest`(`/util`) — 테스트에서 쓰라고 둔 것으로 **semver 보장 밖**입니다.
- 0.x 동안은 minor 버전이 호환 깨짐을 뜻할 수 있습니다 — [CHANGELOG.md](CHANGELOG.md).
- `package.json`의 export 조건 **`@ultracat/source`**는 이 저장소를 소스째 workspace로 쓰는 개발 환경용입니다(npm 패키지엔 소스가 없어 쓰이지 않습니다).
  일반 사용자는 신경 쓸 필요가 없습니다.

## 실서버 점검 (저장소에서)

npm 패키지에는 없고 이 저장소에서 돌리는 개발 도구입니다. **조회 API만** 부르고, 계좌번호·금액·종목은 출력하지 않습니다(필드 이름·건수·비율만).

```bash
npm ci && npm run build
export KBA_TOKEN_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")  # 매번 바꾸면 토큰을 다시 받습니다 — 고정해 두세요
export KBA_KIS_APPKEY=... KBA_KIS_APPSECRET=... KBA_KIS_ACCOUNTNUMBER=12345678 KBA_KIS_ACCOUNTPRODUCTCODE=01
npm run check:kis            # -- --record 를 붙이면 응답 모양(값 없음)을 spec/snapshots/kis-live.json에
```

- 자격증명은 환경변수 `KBA_<증권사>_<필드>`(필드는 `CREDENTIAL_FIELDS`의 key를 대문자로) 또는 저장소 루트의 `live-check.credentials.json`
  (예: `{ "kis": { "appKey": "...", "appSecret": "...", "accountNumber": "12345678", "accountProductCode": "01" } }` — gitignore돼 있습니다).
- 토큰은 `.live-check/tokens/`에 암호화해 둡니다. 위 토큰 제약 때문에 **다른 프로그램과 다른 앱키**를 쓰기를 권합니다. 토스 점검은 시작 전에 확인을 받습니다.

## 개발

```bash
npm ci
npm run verify       # PR 전에 — CI와 같은 검사(build·lint·typecheck:test·test) + 공개 전 자동 검사 + 배포본 확인
npm run smoke:pack   # 배포본만: npm pack 결과를 빈 프로젝트에 설치해 require·import·타입 검사
npm run try -- kis   # 내 키로 체험(docs/try.md)
npm run spec:check   # 최신 공식 명세와 비교
```

테스트는 가짜 서버로 돌아 실키가 필요 없습니다. 구조·함정은 [CLAUDE.md](CLAUDE.md)와 `notes/`.

## 라이선스

코드는 [MIT](LICENSE)입니다. 단 저장소의 `spec/snapshots/`·`spec/kis-catalog.json`·`test/fixtures/*-spec-examples.json`은 각 증권사 공식 문서·명세에서 발췌한 자료로
**MIT 대상이 아니며** 권리는 각 증권사에 있습니다([NOTICE](NOTICE)). 이 자료들은 npm 패키지에 들어가지 않습니다.

## 면책

- 각 증권사의 공식 제품이 아니며 증권사와 제휴 관계가 없습니다. 증권사 API를 쓰려면 각 증권사의 이용약관을 따르세요.
- 조회 결과의 정확성을 보장하지 않습니다. **투자 조언이 아니며**, 이 라이브러리로 내린 판단의 책임은 사용자에게 있습니다.

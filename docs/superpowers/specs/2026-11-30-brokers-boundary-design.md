# 증권사 연동 코드 경계 정리 — 설계 (2026-11-30)

## 의도와 이유

증권사 Open API에 접속해 계좌·보유종목·매매내역·시세·배당 원천 자료를 가져오는 코드(지금 `backend/src/brokers/`)를
**언젠가 다른 앱·CLI·스크립트에서도 쓸 수 있는 독립 라이브러리**로 만들 계획이다. 이번 작업은 그 **준비 단계**다:

- 지금은 별도 패키지(`package.json`·npm 워크스페이스·배포)를 만들지 **않는다**.
- 대신 코드의 **위치와 의존 방향을 나중 모양 그대로** 맞춰 둔다. 나중에 패키지로 만들 때는
  폴더에 `package.json`을 붙이고 import 경로를 패키지 이름으로 바꾸는 정도로 끝나야 한다.
- 앱 사용자에게 보이는 동작은 **하나도 바뀌지 않는다**.

## 목표

1. 증권사 연동 코드를 `backend/brokers/`(소스 `backend/brokers/src/`)로 옮긴다.
2. 그 코드가 **앱 코드를 전혀 import하지 않게** 한다 — 자격증명·저장소(파일 경로)는 앱이 밖에서 넣어 준다.
3. 앱은 **공개 입구(`backend/brokers/src/index.ts`)로만** 증권사 코드를 쓴다.
4. 1·3을 **빌드와 린트가 강제**해서 경계가 다시 무너지지 않게 한다(CI에서 실패).
5. 증권사 연동 전용 테스트·명세 스냅샷·생성 타입도 같이 옮긴다.

## 비목표

- 별도 `package.json`, npm 워크스페이스 등록, npm 배포, 라이선스 변경.
- 인스턴스 기반 API(`new TossClient(creds)` 식)로 다시 짜기 — 지금의 모듈 단위 함수 구조를 유지한다(아래 "주입 방식").
- 기능 추가·버그 수정·리팩터(경계를 위해 꼭 필요한 이동·분리 외).
- 실서버 점검 스크립트(`scripts/*-live-check.cjs`)를 라이브러리로 옮기기 — Electron safeStorage 자격증명이 필요해 앱 쪽에 남는다.

## 안티 목표 (이렇게 되면 기술적으로 동작해도 실패)

- **사용자가 업데이트 후 다시 로그인·토큰 재발급을 겪는다** — 특히 토스는 계정당 토큰 1개라 재발급이 다른 기기를 끊는다.
  토큰·캐시 파일의 **이름·위치·암호화 형식이 지금과 바이트 단위로 같아야** 한다.
- **설치 파일(패키징본)에서만 깨진다** — dev에선 되는데 `app.asar`에 새 경로가 빠지는 경우.
- **설치 파일에 주석이 다시 실린다** — `removeComments`(2026-11-26 계좌번호 유출 대응)가 새 폴더에 적용 안 되는 경우.
- 경계 규칙이 경고만 내고 CI를 통과시킨다.

## 제약

- 백엔드는 Electron 메인 프로세스 안에서 `require('@mystock/backend')`로 돈다(`package.json`의 `main`).
  패키징은 `electron-builder`가 `backend/`의 `package.json`·`dist/**`만 `node_modules/@mystock/backend`로 복사한다(루트 `package.json` `build.files`).
- 빌드는 `tsc`(Node16 모듈) 하나, 번들러 없음 — import 경로 별칭(`paths`)은 출력 JS에서 안 바뀌므로 쓰지 않는다.
- 커밋에 실데이터 금지, 생성 파일(`*.gen.ts`) 손으로 고치지 않음, 커밋 작성자는 소유자만(루트 CLAUDE.md).
- `npm run dev`의 자동 재빌드(`scripts/dev-electron.cjs` — backend `tsc -w`)가 계속 동작해야 한다.

## 접근 (고려한 것과 선택)

| 안 | 내용 | 득실 |
|---|---|---|
| A. 위치는 그대로, 경계만 | `backend/src/brokers/`에 두고 주입·입구·린트 규칙만 | 변경 최소. 하지만 나중에 폴더 이동·경로 수정을 그때 한꺼번에 해야 함 |
| **B. 폴더까지 나중 모양으로 (선택)** | `backend/brokers/`로 옮기고 자체 tsconfig, 스크립트·테스트·명세 경로도 지금 정리 | 지금 고칠 곳이 많다. 대신 나중 패키지화가 거의 기계적 |
| C. 워크스페이스 패키지로 바로 | `packages/brokers` + `package.json` | 사용자가 "지금은 패키지를 만들지 않는다"고 해서 제외 |

사용자가 **B**를 골랐다(2026-11-30).

## 결정된 내용

### 1. 폴더 구조

```
backend/
  brokers/                     ← 나중에 패키지 루트가 될 곳
    CLAUDE.md, AGENTS.md(→ CLAUDE.md 심링크)
    tsconfig.json              ← 경계 검사 전용(rootDir = src, noEmit)
    src/
      index.ts                 ← 공개 입구(유일)
      config.ts                ← configureBrokers / 주입 인터페이스
      types.ts errors.ts rateLimiter.ts responseCache.ts responseShape.ts tokenManager.ts xingFamily.ts
      credentialFields.ts liveFields.gen.ts
      util/  (kstDate, logRedact, fetchWithTimeout — 아래 4)
      toss/ kis/ nh/ kiwoom/ ls/ db/ kb/
    test/                      ← 증권사 연동 전용 테스트·fixtures
    spec/                      ← 지금 backend/spec 전체(스냅샷·watch.json·kis-catalog·kis-live)
  src/                         ← 앱(Express 라우트·로컬 저장소·동기화 등)
  test/
```

### 2. 빌드

- `backend/tsconfig.json`: `rootDir`를 `"."`, `include`를 `["src", "brokers/src"]`로 — 출력은 `dist/src/**`, `dist/brokers/src/**`.
  `backend/package.json`의 `main`/`types`를 `dist/src/index.js`/`dist/src/index.d.ts`로 바꾼다.
  `removeComments` 등 기존 옵션은 그대로 적용된다(같은 tsconfig).
- `backend/brokers/tsconfig.json`: 기존 옵션을 상속하되 `rootDir: "src"`, `include: ["src"]`, `noEmit: true`.
  brokers 코드가 바깥(`backend/src/**`)을 import하면 **TS6059(rootDir 밖)** 오류가 난다 → 경계 강제.
  루트 `npm run build:backend`(또는 backend `build` 스크립트)가 이 검사를 먼저 돌린다.
- 패키징: `dist/**/*`를 이미 통째로 복사하므로 `files` 설정은 그대로 두되, 패키징본에 `dist/brokers/**`가 들어갔고
  앱이 실행되는지 확인한다(검증 절).
- **단독 실행 데이터 폴더 유지:** `backend/src/paths.ts:29,32`가 `path.join(__dirname, '..', 'data')`라 출력이 `dist/src/`로 내려가면
  `backend/dist/data`로 바뀐다(tsx 실행은 `backend/data`라 갈라짐). 패키지 루트 기준으로 계산하게 고쳐 **지금처럼 `backend/data`**를 유지한다.
  Electron(userData)은 영향 없음.
- `dist/` 레이아웃이 바뀌니 `dist/…`를 직접 `require`하는 스크립트(`scripts/lib/live-check.cjs`의 `requireDist` 등)·
  electron 쪽 참조·`.gitignore`·eslint 무시 목록을 같이 고친다.

### 3. 주입 방식 — "시작할 때 한 번 설정"

인스턴스 기반으로 다시 짜는 대신(비목표), 앱이 시작할 때 한 번 넣어 준다:

```ts
// backend/brokers/src/config.ts (모양 예시 — 이름은 구현 때 정해도 됨)
export interface CredentialProvider {
  get(broker: ApiBrokerId): Promise<Record<string, string> | null>;
  has(broker: ApiBrokerId): boolean;          // isConfigured()가 동기라서
}
/** 토큰 저장은 safeStorage 복호화가 비동기라 비동기 인터페이스(지금 SecretJsonStore와 같음) */
export interface AsyncKeyValueStore<T> { read(): Promise<T | null>; write(v: T): Promise<void>; remove(): void }
export interface KeyValueStore<T> { read(): T; write(v: T): void }
export interface BrokerDeps {
  credentials: CredentialProvider;
  /** 토큰 저장(암호화) — name은 지금 파일 이름 그대로(예: tokenFileName(broker)) */
  secretStore<T>(name: string): AsyncKeyValueStore<T>;
  /** 다시 받으면 되는 캐시(KIS 휴장일·해외 상품유형) — 손상 시 비운 채로 */
  cacheStore<T>(name: string, initial: T): KeyValueStore<T>;
}
export function configureBrokers(deps: BrokerDeps): void;
```

- 설정 전에 증권사 함수를 부르면 **분명한 오류**를 던진다(조용한 undefined 금지).
- 앱(`backend/src/`)은 지금의 `credentials.ts`·`SecretJsonStore`·`JsonStore`·`getDataDir()`로 이 인터페이스를 구현한다.
  파일 이름·위치·형식은 지금과 같다(안티 목표).
- **어디서 부르나(진입점이 셋이라):** 앱 쪽 `backend/src/brokerSetup.ts`(이름 예시)에 **여러 번 불러도 되는**
  `ensureBrokersConfigured()`를 두고, ① `createApp()` 첫머리(→ `startServer`와 `createApp`만 쓰는 라우트 테스트 모두 커버),
  ② `credentials.ts`가 토큰을 지우기(`invalidateBrokerTokens`) 전, ③ 실서버 점검 공용부(`scripts/lib/live-check.cjs`)에서 부른다.
- **테스트:** 증권사 테스트(`backend/brokers/test`)는 메모리 구현으로 `configureBrokers`를 부르고 **앱 코드를 import하지 않는다**(린트로 막음).
  토큰 파일이 지금 봉투 형식·이름 그대로인지 보는 검사(지금 `setup.ts`의 `readSecretJson` 사용분)는 **앱 테스트(`backend/test`)로 옮겨**
  실제 `SecretJsonStore` 구현을 끼운 채 확인한다 — 안티 목표를 지키는 자동 확인이라 없애지 않는다.
  증권사 클라이언트와 앱 `sync*`를 한 파일에서 같이 보는 테스트(예: `kiwoomClient.test.ts`)는 그 기준으로 쪼갠다.
- 대상(지금 brokers가 앱 모듈을 import하는 곳): `*Client`/`*Core`, `kis/kisAdapter.ts`, `toss/tossAccount.ts`, `xingFamily`, `tokenManager`
  (직접 `fs.rmSync`도 `remove()`로), `kisDomestic`, `kisOverseas`, `errors.ts`(→ 4의 `logRedact`).

### 4. 공용 유틸

`kstDate`, `logRedact`, `http/fetchWithTimeout`은 brokers도 앱도 쓴다. **brokers 쪽으로 옮기고**(`brokers/src/util/`),
**두 번째 공개 입구 `brokers/src/util/index.ts`**로 내보낸다(나중 패키지의 `@…/brokers/util` 하위 경로).
앱은 거기서 가져다 쓴다 — 나중에 패키지가 되면 앱이 그 패키지에 의존하는 게 자연스럽다.
Electron(`electron/src/redact.ts:4`, 지금 `@mystock/backend/dist/logRedact`를 직접 import)은 `@mystock/backend/dist/brokers/src/util`을
가져온다 — 로그 모듈이 증권사 어댑터 전체를 불러오지 않게 하려고 메인 입구 대신 util 입구를 쓴다.

### 5. 앱 쪽으로 옮기는 것 (로컬 저장소·앱 개념)

| 지금 | 옮길 곳 | 이유 |
|---|---|---|
| `*/…DividendSync.ts`의 `sync*()` (DB 쓰기) | `backend/src/` (예: `src/dividendSync/<broker>.ts`) | `db/dividends`·`accountLabels`·`holdingsStore`·`tradesStore`·`stockNameResolver`·`accountTaxTypes` 의존 |
| 같은 파일의 `classify*`·`toHeldShareClass` 등 순수 분류 함수·상수 | **brokers에 남김** | 응답 → 배당 후보 변환은 증권사 지식 |
| `dividendSyncTypes.ts` | 앱 | 동기화 결과 타입 |
| `toss/tossCashFlows.ts`, `nh/nhCashFlows.ts` | **함수 단위로 쪼갬** — `accountLabels` 쓰는 부분만 앱. `monthRows`·`CashFlowSummary`처럼 다른 증권사 코드(`kiwoomMappers`·`nhCashFlows`)가 쓰는 순수 부분은 brokers | |
| `toss/tossMonthlyClose.ts` | **함수 단위로 쪼갬** — 캐시(`monthlyCloseCache`) 쓰는 부분만 앱, API 조회(`fetchTossPreviousClose`·`fetchTossDailyCandles` 등)는 brokers | |
| `rowOwnership.ts` | 앱 | holdings/trades 저장소의 행 구분 개념 |
| `knownBrokers.ts` | 앱 | CSV 전용 증권사(삼성·미래에셋)·KB 하이브리드 같은 앱 정책 |

`BrokerId`는 둘로 나눈다: brokers에는 API 증권사만(`ApiBrokerId = 'toss' | 'kis' | 'nh' | 'kiwoom' | 'ls' | 'db' | 'kb'`),
앱에는 `BrokerId = ApiBrokerId | 'samsung' | 'mirae'`. `HoldingPosition.memo`(CSV 전용 필드)는 앱 쪽 확장 타입으로 옮긴다.
`CREDENTIAL_FIELDS`는 brokers에선 `Record<ApiBrokerId, …>`가 되고, 설정 API 응답(`routes/settings.ts:86`)이 지금처럼
`samsung: []`·`mirae: []`를 포함하도록 앱에서 채운다(응답 모양 불변).

### 6. 공개 입구(`index.ts`)

- 공통: 타입, 오류 클래스, `configureBrokers`, 어댑터 레지스트리(`registry`), `credentialFields`, 응답 캐시 무효화, 유틸(4).
- 증권사별: `export * as toss from './toss'`처럼 **증권사 이름 묶음**으로 — 앱이 지금 직접 부르는 클라이언트 함수
  (시세·종목 정보·투자원금·배당 원천 조회·`classify*` 등)를 각 증권사 폴더의 `index.ts`가 내보낸다.
- 내보내는 범위는 **지금 앱이 실제로 쓰는 것**으로 시작한다(넓히는 건 나중에).

### 7. 앱 → brokers 방향 강제

ESLint `no-restricted-imports`(또는 동등한 규칙)를 `eslint.config.mjs`에 추가: `backend/src/**`, `backend/test/**`, `electron/src/**`가
`brokers/src/<내부 파일>`을 직접 가져오면 **오류**. 허용은 `brokers/src`(=`index`)와 `brokers/src/util`뿐.
brokers 자신의 테스트(`backend/brokers/test/**`)는 내부 파일을 봐도 되지만 **앱 코드(`backend/src/**`)는 금지**.
지금 린트 대상이 `backend/src`·`electron/src`·`frontend/src`뿐이라(`eslint.config.mjs:19`) 테스트 폴더용 설정 블록을 새로 추가한다.
**예외: 실서버 점검·명세 스크립트(`scripts/**`)** — dist 경로 문자열로 mappers·`responseShape` 같은 내부를 직접 부른다(린트가 못 봄).
개발 도구라 예외로 두고 `backend/brokers/CLAUDE.md`에 적는다. 공개 입구는 "앱이 실제로 쓰는 것" 기준을 유지한다.

### 8. 따라 고치는 곳

- 명세 감시: `scripts/spec-watch.cjs`, `scripts/kis-verify.cjs`의 경로(`backend/spec` → `backend/brokers/spec`, 생성 타입 출력 경로),
  `.github/workflows/spec-watch.yml`의 `git add` 경로, `.github/workflows/ci.yml`의 생성 타입 `git diff` 경로.
- 실서버 점검: `scripts/*-live-check.cjs`, `scripts/lib/live-check.cjs` — `dist` 경로, 그리고 brokers를 쓰기 전 `configureBrokers`가
  불리는지(지금은 앱 모듈을 바로 require하므로, 앱 쪽 설정 함수를 부르게).
- 테스트: 증권사 전용 테스트는 `backend/brokers/test/`로 이동, `backend` `test` 스크립트·`tsconfig.test.json` `include`에 추가.
  앱 테스트(라우트·동기화)는 `backend/test/`에 남기고 공개 입구로 import.
- 문서: `backend/brokers/CLAUDE.md` 신설(+`AGENTS.md` 심링크, git mode 120000 확인) — 경계 규칙·주입·"나중 패키지화 절차"를 적는다.
  루트 `CLAUDE.md` "브로커 확장 포인트", `backend/CLAUDE.md`의 brokers 경로가 나오는 절, `README.md` 87행(새 증권사 추가 경로).
  사용자 동작은 안 바뀌므로 `doc/user-manual.md`·`CHANGELOG.md` 사용자 항목은 불필요(개발 항목만 원하면).

### 9. 검증

- `npm run build`, `npm run lint`, `npm run typecheck:test`, `npm test`, `npm run spec:check`, `npm run kis:verify -- --offline`(또는 해당 오프라인 모드).
- 경계 검사가 **실제로 막는지**: brokers에서 `../../src/credentials`를 import하는 임시 변경 → 빌드 실패, 앱에서 brokers 내부 파일 import → 린트 실패를 각각 확인 후 되돌림.
- `npm run dev`로 앱을 띄워 보유종목·매매·배당 화면이 뜨고, **토큰이 재발급되지 않음**(기존 토큰 파일 재사용)을 확인.
- `npm run package:mac`으로 만든 앱을 실행해 같은 화면이 뜨는지, `app.asar`에 `dist/brokers/**`가 있고 `.js`에 주석이 없는지.
- 실서버 점검(`check:toss` 등)은 키가 있는 증권사 하나 이상으로 동작 확인.

## 빌더에게 맡기는 것

- 파일·함수 이름(`config.ts`, `configureBrokers`, `KeyValueStore` 등은 예시), 증권사 폴더별 `index.ts`가 내보낼 정확한 목록.
- `CashFlows`·`MonthlyClose`에서 순수 계산을 어디까지 brokers에 남길지(위 원칙 안에서).
- 커밋 쪼개기(예: 이동만 하는 커밋 → 주입 → 앱으로 이동 → 경계 규칙 → 문서). 동작이 같음을 각 단계에서 테스트로 확인.
- 작업 브랜치·PR 여부(소유자는 `main` 직접 push 가능하지만 변경이 크니 PR 권장).

# 증권사 연동 코드 경계 정리 — 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `backend/src/brokers/`를 앱 코드에 의존하지 않는 `backend/brokers/src/`로 옮기고, 앱은 공개 입구로만 쓰게 하며, 그 경계를 빌드·린트가 강제하게 한다 — 사용자 동작은 그대로.

**Architecture:** 같은 `tsc`(backend `tsconfig.json`, `rootDir: "."`)가 `src`와 `brokers/src`를 함께 빌드하고, 경계 검사 전용 `brokers/tsconfig.json`(`rootDir: "src"`, `noEmit`)이 brokers가 바깥을 import하면 TS6059로 실패한다. 자격증명·저장소는 `configureBrokers(deps)`로 시작할 때 한 번 주입한다. 로컬 저장소에 쓰는 코드(배당 `sync*` 등)는 앱으로 옮긴다.

**Tech Stack:** TypeScript 6.0(Node16 모듈), Node 24 `node:test` + `tsx --test`, ESLint 10 flat config, Electron, electron-builder.

**Spec:** `docs/superpowers/specs/2026-11-30-brokers-boundary-design.md` — 실행 전에 같이 읽는다. 절 번호(§)는 그 문서의 "결정된 내용" 번호다.

## Global Constraints

- 사용자 동작·API 응답 모양 불변. 토큰·캐시 파일의 이름·위치·봉투 형식 불변(`<broker>-token.json`, `kis-holidays.json`, `kis-overseas-product-types.json`).
- 별도 `package.json`·워크스페이스 등록 없음. import 경로 별칭(`paths`) 쓰지 않음(출력 JS가 안 바뀐다).
- `removeComments: true`가 brokers 출력에도 적용돼야 한다(같은 backend tsconfig).
- `*.gen.ts`는 손으로 고치지 않는다 — 경로를 옮긴 뒤 `npm run spec:types`로 다시 만들어 내용이 같은지 본다.
- 코드·주석·테스트·커밋에 실데이터 금지(가짜 값 `123-45-678901` 형식).
- 커밋 작성자는 `ultracat` 한 사람, **Claude 공동작성자 트레일러를 넣지 않는다**(저장소 규칙). 메시지는 한국어, 기존 형식(`refactor(brokers): …`).
- 작업은 브랜치 `refactor/brokers-boundary`에서. 각 Task 끝에 `npm run build && npm run lint && npm run typecheck:test && npm test`가 통과해야 커밋.

## Review Focus

1. **업데이트 후 기존 토큰 파일을 그대로 읽는가** — 옛 버전이 남긴 `kis-token.json`(keyHash 없음 포함)이 있으면 재발급 없이 써야 한다(KIS 하루 1회 제한, NH 보안 알림). → Task 2 `brokerStorage.test.ts`.
2. **설정 전에 자격증명을 바꾸는 경로** — 앱 시작 직후 사용자가 키부터 저장하면 `credentials.ts → invalidateBrokerTokens`가 주입 전이라도 동작해야 한다. → Task 2 테스트.
3. **패키징본에서만 깨짐** — `main`이 `dist/src/index.js`로 바뀌고 `dist/brokers/**`가 asar에 있어야 한다. → Task 7 검증.
4. **실서버 점검 스크립트** — `requireDist('brokers/…')` 경로가 새 레이아웃에서 실제 파일을 가리키고, 점검 전에 브로커가 설정돼야 한다. → Task 1·2의 경로 존재 확인 테스트.
5. **단독 실행 데이터 폴더** — 출력이 `dist/src/`로 내려가도 `backend/data`. → Task 1 테스트.

---

### Task 1: 폴더 이동과 빌드 레이아웃 (동작 불변)

brokers 소스·명세·공용 유틸을 새 위치로 옮기고 경로만 고친다. 이 단계에선 brokers가 아직 앱 모듈(`credentials` 등)을 import해도 된다 — 경계 검사는 Task 3에서 켠다.

**Files:**
- Move (`git mv`): `backend/src/brokers/**` → `backend/brokers/src/**`; `backend/spec/**` → `backend/brokers/spec/**`;
  `backend/src/kstDate.ts`, `backend/src/logRedact.ts`, `backend/src/http/fetchWithTimeout.ts` → `backend/brokers/src/util/`
- Create: `backend/brokers/src/util/index.ts`(세 파일 `export *`)
- Modify: `backend/tsconfig.json`(`rootDir: "."`, `include: ["src", "brokers/src"]`, `exclude` 경로 그대로), `backend/tsconfig.test.json`(`include`에 `brokers/src`),
  `backend/package.json`(`main: "dist/src/index.js"`, `types: "dist/src/index.d.ts"`), `backend/src/paths.ts`(단독 실행 기본 폴더),
  backend·electron의 모든 상대 import, `electron/src/redact.ts:4`(→ `@mystock/backend/dist/brokers/src/util`),
  `scripts/spec-watch.cjs`, `scripts/kis-verify.cjs`, `scripts/lib/*.cjs`, `scripts/*-live-check.cjs`(dist 경로·spec 경로),
  `scripts/dev-electron.cjs`(감시·재시작 경로가 `dist/index.js`를 가리키면), `.github/workflows/ci.yml:62`, `.github/workflows/spec-watch.yml:115`,
  `eslint.config.mjs`(파일 패턴에 `backend/brokers/src/**/*.ts` 추가), `.gitignore`(필요 시)
- Test: `backend/test/paths.test.ts`(새 파일), `backend/test/scriptDistPaths.test.ts`(새 파일)

**Interfaces:**
- Produces: 소스 루트 `backend/brokers/src/`, 유틸 입구 `backend/brokers/src/util/index.ts`(`kstToday` 등·`redactText`·`shapeForLog`·`maskDigitRuns`·`fetchWithTimeout`·`FetchTimeoutError`·`setDefaultFetchTimeoutForTest`), 빌드 출력 `backend/dist/src/**`·`backend/dist/brokers/src/**`, 명세 폴더 `backend/brokers/spec/`.
- Produces: `backend/src/paths.ts`의 `export function standaloneDataDir(): string` — 백엔드 패키지 루트(`backend/`)의 `data`.

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
// backend/test/paths.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { standaloneDataDir } from '../src/paths';
test('단독 실행 데이터 폴더는 빌드 레이아웃과 무관하게 backend/data', () => {
  assert.equal(standaloneDataDir(), path.resolve(__dirname, '..', 'data'));
});
```

```ts
// backend/test/scriptDistPaths.test.ts — 점검 스크립트가 require하는 dist 경로가 소스에 대응 파일을 갖는지
// scripts/*.cjs에서 requireDist('…')·ctx.require('…') 문자열을 정규식으로 모아, 각 'x/y.js'에 대해
// backend/brokers/src/<x/y 에서 'brokers/' 접두 제거>.ts 또는 backend/src/<x/y>.ts 가 있는지 assert.
test('점검 스크립트의 dist 경로가 전부 실제 소스에 대응한다', …);
```

- [ ] **Step 2: 실행해 실패 확인** — `npm run test -w backend -- --test-name-pattern "단독 실행|dist 경로"` → `standaloneDataDir` 없음, 스크립트 경로 불일치로 FAIL.

- [ ] **Step 3: 이동·경로 수정 구현** — `git mv`로 옮기고(이력 보존), `paths.ts`는 `standaloneDataDir()`를 `backend/package.json` 위치 기준(`__dirname`에서 위로 올라가며 `package.json`의 `name === '@mystock/backend'` 찾기, 또는 `require.resolve('@mystock/backend/package.json')`)으로 계산해 기존 `path.join(__dirname, '..', 'data')` 두 곳을 대체. 생성 타입 출력 경로가 스크립트에 하드코딩돼 있으면 새 경로로.

- [ ] **Step 4: 생성물 불변 확인** — `npm run spec:types` 후 `git status`에 `*.gen.ts` 내용 변경이 없어야 한다(이동만). `npm run kis:verify -- --offline` PASS 16 이상·FAIL 0.

- [ ] **Step 5: 전체 확인** — `npm run build && npm run lint && npm run typecheck:test && npm test` 통과, `ls backend/dist/src/index.js backend/dist/brokers/src/registry.js`.

- [ ] **Step 6: 커밋** — `refactor(brokers): 증권사 코드·명세를 backend/brokers로 이동, 빌드 출력 dist/src·dist/brokers(동작 불변)`

---

### Task 2: 자격증명·저장소 주입

**Files:**
- Create: `backend/brokers/src/config.ts`, `backend/src/brokerSetup.ts`
- Modify: brokers에서 앱 모듈을 import하는 곳 전부 — `*/*Client.ts`·`*/*Core.ts`(`getCredentialFields`·`hasCredential`), `kis/kisAdapter.ts:9`, `toss/tossAccount.ts:3`, `kb/kbClient.ts`, `xingFamily.ts`, `tokenManager.ts`(`getDataDir`·`SecretJsonStore`·`fs.rmSync`), `kis/kisDomestic.ts:156`, `kis/kisOverseas.ts:250`;
  `backend/src/server.ts`(`createApp` 첫머리), `backend/src/credentials.ts`(토큰 무효화 전), `scripts/lib/live-check.cjs`(브로커 모듈 require 전), `backend/test/setup.ts`(환경변수 설정 직후)
- Test: `backend/brokers/test/config.test.ts`(새), `backend/test/brokerStorage.test.ts`(새)

**Interfaces:**
- Produces (`backend/brokers/src/config.ts`):
  ```ts
  export interface CredentialProvider { get(broker: ApiBrokerId): Promise<Record<string, string> | null>; has(broker: ApiBrokerId): boolean }
  export interface AsyncKeyValueStore<T> { read(): Promise<T | null>; write(value: T): Promise<void>; remove(): void }
  export interface KeyValueStore<T> { read(): T; write(value: T): void }
  export interface BrokerDeps {
    credentials: CredentialProvider;
    secretStore<T extends object>(fileName: string): AsyncKeyValueStore<T>;
    cacheStore<T>(fileName: string, initial: T): KeyValueStore<T>;
  }
  export function configureBrokers(deps: BrokerDeps): void;       // 다시 불러도 됨(마지막 값)
  export function isBrokersConfigured(): boolean;
  export function brokerDeps(): BrokerDeps;                        // 설정 전이면 BrokersNotConfiguredError
  export class BrokersNotConfiguredError extends Error {}
  export function resetBrokersConfigForTest(): void;
  ```
  `ApiBrokerId`는 Task 3에서 생긴다 — 이 Task에선 기존 `BrokerId`를 쓰고 Task 3이 좁힌다.
- Produces (`backend/src/brokerSetup.ts`): `export function ensureBrokersConfigured(): void` — 이미 설정됐으면 아무것도 안 함. `credentials`는 `getCredentialFields`/`hasCredential`, `secretStore(name)`은 `new SecretJsonStore(name, getDataDir())` + `remove`는 `fs.rmSync(path.join(getDataDir(), name), { force: true })`, `cacheStore(name, initial)`은 `new JsonStore(name, getDataDir(), initial, { onCorrupt: 'reset' })`. **저장소 객체는 호출 때마다 만든다**(지금 코드가 `store = () => new …`로 `getDataDir()`를 늦게 부르는 것과 같게).

- [ ] **Step 1: 실패하는 테스트 작성**
  - `config.test.ts`: `resetBrokersConfigForTest()` 후 `brokerDeps()`가 `BrokersNotConfiguredError`를 던지고 메시지에 `configureBrokers`가 들어간다. 메모리 deps로 설정한 뒤 `invalidateBrokerTokens('kis')`가 그 store의 `remove`를 `'kis-token.json'`으로 한 번 부른다.
  - `brokerStorage.test.ts`(앱 테스트, `./setup` 먼저):
    - `test('옛 버전이 남긴 kis-token.json(keyHash 없음)을 재발급 없이 쓴다')` — `new SecretJsonStore('kis-token.json', DATA_DIR).write({ accessToken: 'old-tok', expiresAt: Date.now() + 3_600_000 })`, KIS 자격증명 저장, 가짜 fetch로 `/oauth2/tokenP` 호출 수를 센 뒤 잔고 조회 → 토큰 발급 0회, 요청 헤더 `authorization: Bearer old-tok`, 파일이 봉투이고 `keyHash`가 붙었다(`readSecretJson`).
    - `test('영속 토큰 파일 이름은 <broker>-token.json')` — kis·kb·nh·kiwoom·ls·db 각각 발급 1회 후 `DATA_DIR`에 정확히 그 이름의 봉투 파일이 있다(가짜 서버는 기존 클라이언트 테스트의 토큰 응답 모양을 재사용).
    - `test('설정 전에 자격증명을 바꿔도 토큰 파일을 지운다')` — `resetBrokersConfigForTest()` 후 `kis-token.json`을 써 두고 `setCredentialFields('kis', 다른 값)` → 예외 없음, 파일 없음.
- [ ] **Step 2: 실행해 실패 확인** — `npx tsx --test backend/brokers/test/config.test.ts backend/test/brokerStorage.test.ts` → `config` 모듈 없음으로 FAIL.
- [ ] **Step 3: 구현** — `config.ts`를 만들고 brokers의 앱 import를 `brokerDeps()` 호출로 바꾼다(모듈 로드 시점이 아니라 **함수 안에서** 부른다 — 설정보다 import가 먼저 일어난다). `ensureBrokersConfigured()`를 `createApp` 첫머리·`credentials.ts`의 `invalidateBrokerTokens` 호출 직전·`live-check.cjs`·`test/setup.ts`에서 부른다.
- [ ] **Step 4: 확인** — 위 두 테스트 PASS, 전체 확인 명령 통과. `grep -rn "from '\.\./\.\./\(credentials\|paths\|jsonStore\)'\|from '\.\./\(credentials\|paths\|secretJsonStore\)'" backend/brokers/src` → 0건.
- [ ] **Step 5: 커밋** — `refactor(brokers): 자격증명·토큰/캐시 저장소를 configureBrokers로 주입(파일 이름·형식 그대로)`

---

### Task 3: 앱 개념을 앱으로 옮기고 경계 검사 켜기

**Files:**
- Create: `backend/src/dividendSync/{toss,kis,nh,kiwoom,ls,db}.ts`(각 `sync*Dividends`), `backend/src/cashFlows/{toss,nh}.ts`, `backend/src/tossMonthlyCloseStore.ts`(이름 예시), `backend/brokers/tsconfig.json`
- Move: `dividendSyncTypes.ts`·`rowOwnership.ts`·`knownBrokers.ts` → `backend/src/`
- Modify: `*/…DividendSync.ts`(분류 함수·상수만 남김), `toss/tossCashFlows.ts`·`nh/nhCashFlows.ts`·`toss/tossMonthlyClose.ts`(함수 단위로 나눔, §5), `types.ts`(`ApiBrokerId`, `memo` 제거), `credentialFields.ts`(`Record<ApiBrokerId, …>`), `routes/settings.ts`(응답에 `samsung: []`·`mirae: []` 채움), `backend/src` 쪽 `BrokerId` 정의(`ApiBrokerId | 'samsung' | 'mirae'`, `HoldingPosition`에 `memo` 확장 타입), `backend/package.json` `build` 스크립트(`tsc -p brokers/tsconfig.json && tsc -p tsconfig.json`)
- Test: `backend/test/settingsCredentialFields.test.ts`(새) + 기존 테스트의 import 경로

**Interfaces:**
- Consumes: Task 2 `brokerDeps()`.
- Produces: `backend/brokers/src/types.ts`의 `export type ApiBrokerId = 'toss' | 'kis' | 'nh' | 'kiwoom' | 'ls' | 'db' | 'kb'`, `export const API_BROKER_IDS: readonly ApiBrokerId[]`. 앱 `backend/src/brokerIds.ts`(이름 예시)의 `export type BrokerId = ApiBrokerId | 'samsung' | 'mirae'`. 앱 `sync*Dividends(): Promise<DividendSyncResult>`는 지금 시그니처 그대로(호출부 `dividendSyncAll.ts`·라우트만 import 경로 변경).
- Produces (`backend/brokers/tsconfig.json`): `extends: "../tsconfig.json"`, `compilerOptions: { rootDir: "src", noEmit: true }`, `include: ["src"]`.

- [ ] **Step 1: 실패하는 테스트 작성** — `settingsCredentialFields.test.ts`: `createApp`으로 `GET /api/settings/credential-fields`(실제 경로는 `routes/settings.ts:86` 확인)의 응답 키가 `['toss','kis','nh','kiwoom','ls','db','kb','samsung','mirae']`를 모두 포함하고 `samsung`·`mirae`가 `[]`. (지금은 통과한다 — `BrokerId`를 나누는 순간 깨지는지 지키는 테스트.)
- [ ] **Step 2: 통과 확인 후 구현** — 함수 단위로 옮긴다. 증권사 코드끼리 쓰는 순수 부분(`monthRows`·`CashFlowSummary` — `kiwoomMappers.ts:3`, `nhCashFlows.ts:5`가 import)은 brokers에 남긴다. API 조회(`fetchTossPreviousClose`·`fetchTossDailyCandles`·`fetchTossMonthlyClosePrices`의 조회 부분)는 brokers, `monthlyCloseCache` 읽기·쓰기는 앱.
- [ ] **Step 3: 경계 검사 확인** — `npx tsc -p backend/brokers/tsconfig.json` 오류 0. 일부러 `backend/brokers/src/types.ts`에 `import '../../src/credentials';`를 넣으면 `TS6059`로 실패하는지 보고 되돌린다.
- [ ] **Step 4: 전체 확인** — 전체 확인 명령 통과(`build`가 경계 검사를 먼저 돈다).
- [ ] **Step 5: 커밋** — `refactor(brokers): 로컬 저장소에 쓰는 배당 동기화·현금흐름·월말 종가 캐시를 앱으로, 브로커 코드는 앱을 import하지 않음(빌드가 검사)`

---

### Task 4: 공개 입구와 앱 → brokers 방향 린트

**Files:**
- Create: `backend/brokers/src/index.ts`, `backend/brokers/src/{toss,kis,nh,kiwoom,ls,db,kb}/index.ts`
- Modify: `backend/src/**`의 brokers import 전부(33개 파일 내외) → `../brokers/src`(또는 깊이에 맞는 상대 경로)·`…/brokers/src/util`, `eslint.config.mjs`
- Test: 린트 자체가 테스트 — 음성 확인 단계로 검증

**Interfaces:**
- Produces `backend/brokers/src/index.ts`: 타입(`types.ts` 전부), 오류(`errors.ts`), `config.ts`의 공개분(`configureBrokers`·`isBrokersConfigured`·인터페이스·`BrokersNotConfiguredError`), `registry`(`getAdapter` 등), `CREDENTIAL_FIELDS`, `responseCache`의 무효화 함수, `invalidateBrokerTokens`, 그리고 `export * as toss from './toss'` … `export * as kb from './kb'`.
- 증권사별 `index.ts`는 **지금 `backend/src/**`가 실제로 import하는 이름만** 내보낸다(Task 1 직후 `grep`으로 목록을 뽑는다 — 대표: `tossClient`의 시세·종목·계좌·거래내역·시장정보 함수, `kisClient`의 시세·권리·실현손익·종목상세 함수, `classify*`). 이름 충돌이 없으면 앱 코드는 `toss.fetchTossX`처럼 묶음으로 부른다.
- 린트 규칙(`no-restricted-imports`, `patterns`): 대상 `backend/src/**/*.ts`, `backend/test/**/*.ts`, `electron/src/**/*.ts` — `**/brokers/src/*/**`와 `**/brokers/src/*.js|ts` 중 `index`·`util` 이외를 금지, 메시지 "증권사 코드는 brokers/src(index)나 brokers/src/util로만 가져온다 — backend/brokers/CLAUDE.md". 대상 `backend/brokers/test/**/*.ts` — `**/src/**`가 `backend/src`를 가리키는 import 금지(`../../src/*`). 테스트 폴더는 지금 린트 대상이 아니므로(`eslint.config.mjs:19`) 블록을 추가한다(타입 기반 규칙이 필요 없으면 `parserOptions.project` 없이).

- [ ] **Step 1: 입구 작성과 import 교체** — 앱 import를 전부 입구로 바꾼다.
- [ ] **Step 2: 린트 규칙 추가 후 확인** — `npm run lint` 통과.
- [ ] **Step 3: 음성 확인** — `backend/src/server.ts`에 `import '../brokers/src/toss/tossCore';`를 넣으면 `npm run lint`가 **error**로 실패하는지 보고 되돌린다.
- [ ] **Step 4: 전체 확인 후 커밋** — `refactor(brokers): 공개 입구(index·util)와 내부 파일 직접 import 금지 린트`

---

### Task 5: 증권사 테스트를 brokers로 옮기기

**Files:**
- Create: `backend/brokers/test/helpers.ts`
- Move: 증권사 전용 테스트 → `backend/brokers/test/`(`tossClient`·`kisClient`·`nhClient`·`nhMappers`·`kiwoomClient`·`lsDbClient`·`tokenManager`·`cacheInvalidation`·`fetchWithTimeout`·`logRedact`·`responseShape`·`kisVerification`·`specCoverage`·`tossSpecExamples`·`tossCashFlows`, 그리고 `fixtures/` 중 증권사 명세 예시). 앱 동기화를 같이 보는 파일(`kiwoomClient`·`nhClient`·`lsDbClient`·`tossDividendSync` 등의 `sync*`·`db/dividends` 부분)은 그 부분만 `backend/test/`에 남긴다(파일을 쪼갠다).
- Modify: `backend/package.json` `test` 스크립트(`tsx --test "test/*.test.ts" "brokers/test/*.test.ts"`), `backend/tsconfig.test.json` `include`(`brokers/test`), `.github/workflows/spec-watch.yml`의 fixture 경로, `scripts/spec-watch.cjs`의 `toss-spec-examples.json` 출력 경로

**Interfaces:**
- Produces (`backend/brokers/test/helpers.ts`):
  ```ts
  export function useMemoryBrokers(): void;                                        // 메모리 deps로 configureBrokers, 테스트 파일 맨 위에서
  export function setTestCredentials(broker: ApiBrokerId, fields: Record<string, string>): void; // invalidateBrokerTokens도 부름(앱 동작과 같게)
  export function clearTestCredentials(broker: ApiBrokerId): void;
  export function readStoredSecret<T>(fileName: string): T | null;                 // readSecretJson 대체(형식 검사는 Task 2 앱 테스트가 맡음)
  export function resetStores(): void;                                             // resetDataDir 대체
  ```
- 키움 등 `setCredentialFields`의 "값이 달라졌을 때만 무효화" 동작에 기대는 테스트가 있으면 `setTestCredentials`가 같은 비교를 한다.

- [ ] **Step 1: helpers 작성, 테스트 이동·수정** — `setCredentialFields`→`setTestCredentials`, `readSecretJson`→`readStoredSecret`, `resetDataDir`→`resetStores`. 단언 값은 바꾸지 않는다.
- [ ] **Step 2: 개수 확인** — 이동 전후 `npm run test -w backend`의 `# pass` 합계가 같다(쪼갠 파일 포함). 줄었으면 빠진 테스트를 찾는다.
- [ ] **Step 3: 음성 확인** — `backend/brokers/test/helpers.ts`에 `import '../../src/credentials';`를 넣으면 린트 error, 되돌림.
- [ ] **Step 4: 전체 확인 후 커밋** — `test(brokers): 증권사 테스트를 brokers/test로(메모리 저장소), 앱 동기화 테스트는 backend/test에 남김`

---

### Task 6: 문서

**Files:**
- Create: `backend/brokers/CLAUDE.md`, `backend/brokers/AGENTS.md`(→ `CLAUDE.md` 심링크)
- Modify: 루트 `CLAUDE.md`("브로커 확장 포인트"·명세 감시 경로), `backend/CLAUDE.md`(`src/brokers/`·`spec/`·`src/kstDate.ts`·`src/logRedact.ts`·`src/http/fetchWithTimeout.ts`·`test/` 경로가 나오는 곳, 브로커 어댑터 절은 새 문서로 옮기거나 링크), `electron/CLAUDE.md`(redact import 경로가 나오면), `README.md:87`, `CONTRIBUTING.md`(경로가 나오면), `CHANGELOG.md`(개발 항목 한 줄, 사용자 항목 없음)

`backend/brokers/CLAUDE.md`에 적을 것: 이 폴더의 목적(나중 패키지 루트), 의존 방향 규칙 두 개와 무엇이 강제하는지(빌드 TS6059·린트), 공개 입구 두 개와 "앱이 쓰는 것만 내보낸다", `configureBrokers`와 호출 위치 세 곳, 예외(점검·명세 스크립트), 새 증권사 추가 절차(어댑터 → registry → credentialFields → 증권사 `index.ts` → watch.json), **나중 패키지화 절차**(이 폴더에 `package.json`(`name`·`main: dist/index.js`) → 루트 workspaces 등록 → 앱 import를 패키지 이름으로 → electron-builder `files`에 복사 매핑 추가(`!node_modules/@mystock/**` 때문에) → `removeComments` 유지 → 라이선스 결정).

- [ ] **Step 1: 작성·수정**
- [ ] **Step 2: 심링크 확인** — `git ls-files -s backend/brokers/AGENTS.md`가 mode `120000`.
- [ ] **Step 3: 남은 옛 경로 확인** — `grep -rn "src/brokers\|backend/spec/" --include=*.md --include=*.cjs --include=*.yml --include=*.mjs --include=*.json . | grep -v node_modules | grep -v docs/superpowers` → 0건(의도한 역사 서술만 남으면 OK).
- [ ] **Step 4: 커밋** — `docs(brokers): 경계 규칙·주입·나중 패키지화 절차(backend/brokers/CLAUDE.md), 경로 갱신`

---

### Task 7: 최종 검증 (커밋 없음, 결과 보고)

- [ ] **Step 1: 자동 검사** — `npm run build && npm run lint && npm run typecheck:test && npm test && npm run spec:check && npm run kis:verify -- --offline` 전부 통과.
- [ ] **Step 2: dev 실행** — 사용자에게 알리고 `npm run dev`로 띄워 보유종목·매매내역·배당 화면이 뜨는지. 실행 전후 데이터 폴더의 `kis-token.json`·`nh-token.json` 등 mtime이 바뀌지 않았는지(재발급 없음).
- [ ] **Step 3: 패키징본** — `npm run package:mac` → `npx asar list release/mac-arm64/MyStock.app/Contents/Resources/app.asar | grep -c "node_modules/@mystock/backend/dist/brokers/src/"`가 0보다 크고, 앱을 실행해 같은 화면 확인. `npx asar extract`한 `dist/brokers/src/tokenManager.js`에 `//` 주석 줄이 없는지(`grep -c "^\s*//"` = 0).
- [ ] **Step 4: 실서버 점검 하나** — 사용자 동의를 받고(토스는 앱을 닫아야 함) `npm run check:kis`(파일 토큰 재사용이라 부담이 적다)로 PASS/FAIL 확인.
- [ ] **Step 5: 보고** — 각 결과를 사용자에게 그대로 보고하고, PR을 열지·`main`에 합칠지는 사용자가 정한다.

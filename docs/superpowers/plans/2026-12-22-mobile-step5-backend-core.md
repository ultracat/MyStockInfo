# 모바일 5단계 — 백엔드 코어 분리 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 1단계 모바일 화면(대시보드·보유·배당·설정의 키 입력)이 부르는 백엔드 라우트를 **Express·Node·Electron 없이 도는 "코어"** 로 옮기고, 데스크톱은 같은 코어를 Express로 감싸 지금과 똑같이 동작하게 한다.

**Architecture:** `backend/src/core/`에 (1) 플랫폼 주입점 `Platform`(저장소·종목명 캐시·자격증명·비밀값·알림), (2) 프레임워크 없는 라우트 정의 `RouteDef`(`{ method, path, handler(req) → Promise<Reply> }`), (3) 오류 → 응답 변환을 둔다. 1단계 라우트를 `RouteDef` 표로 바꾸고, 데스크톱은 `mountCoreRoutes(app, routes)`로 Express에 꽂는다. 코어 입구에서 닿는 모든 모듈에 `node:`·`electron`·`express` import가 없음을 import 그래프 테스트로 고정한다. 모바일(6단계)은 같은 표를 앱 안 라우터로 부른다.

**Tech Stack:** TypeScript, Node 24, Express(데스크톱 어댑터만), `tsx --test`.

**Spec:** `docs/superpowers/specs/2026-12-22-mobile-app-design.md` (설계 1·2절, 작업 순서 5)

## Global Constraints

- **데스크톱 동작은 바이트 단위로 같아야 한다**: 같은 경로·상태 코드·JSON 본문·오류 문구. 모든 작업은 `npm run build && npm run lint && npm run typecheck:test && npm test` 통과로 끝난다.
- 코어(`backend/src/core/**`와 거기서 import로 닿는 모든 파일)는 `node:*`·`electron`·`express`·`cors`·`adm-zip`을 import하지 않는다. `Buffer`·`process`·`__dirname`도 쓰지 않는다. `crypto.randomUUID`는 `globalThis.crypto.randomUUID()`로.
- 화면(`frontend/`)의 `api.*`와 `types.ts`는 바꾸지 않는다(경로 문자열·응답 JSON 그대로).
- 1단계 라우트 범위(설계 1절): `accounts`(목록·계좌·reconnect), `holdings`, `holdingsStore`(GET), `tradesStore`(GET), `dividends`(GET 목록·`/upcoming`), `accountLabels`(GET), `portfolioSnapshots`(GET만 — POST는 데스크톱 전용으로 남김), `planner`(GET), `stockLinks`(GET), `marketInfo`(`exchange-rate/usd-krw`·`exchange-rate/monthly-avg`·`monthly-close-prices`·`market-status`), `settings`(`fx-rate`·자격증명 상태·정보·필드 GET/저장/삭제), `kisReports`(`etf-lookthrough`), 토스·NH·키움 `cash-flows`, `kb`(`sync-holdings`). 나머지 라우트는 Express에 그대로 둔다.
- 저장소 의미는 그대로: 동기 `read/write/update`, `read()`가 돌려준 객체를 호출부가 고치지 않는다는 규칙, 손상 처리(`'block'|'reset'`)는 데스크톱 구현(`JsonStore`)이 그대로 맡는다.
- 공개 저장소: 실제 계좌·금액·종목을 테스트·주석에 쓰지 않는다. 커밋 작성자는 소유자, Claude 표시 없음. `backend/data/`를 읽지 않는다.
- `backend/brokers/`는 손대지 않는다(라이브러리 — 이미 `configureBrokers`로 주입됨).
- 새 폴더 규칙: `backend/notes/`(한국어)에 코어 분리 노트를 추가하고 `backend/CLAUDE.md` 노트 표·파일 지도에 한 줄씩.

## Review Focus

1. **바뀐 줄이 없어 보여도 응답이 달라지는 경우** — 쿼리 파싱(`req.query.x`가 배열·없음), 빈 본문, 204 응답, `next(err)`로 넘기던 오류가 전역 처리기 문구로 나가던 것 → Task 1 특성 테스트가 지금 응답을 고정하고, 각 변환 Task가 그 테스트를 그대로 통과해야 한다.
2. **오류 경로** — 증권사 오류 502, 밀려남 409, 그 밖 500(가림 적용 `redactText(userErrorMessage(err))`) → Task 4 `toErrorReply` 테스트 + Task 1의 오류 케이스.
3. **저장소 손상 파일** — `'block'` 저장소가 격리본만 있을 때 지금처럼 오류 → 데스크톱 Platform이 `JsonStore`를 그대로 쓰므로 기존 `backendHardening.test.ts`가 계속 통과해야 한다.
4. **플랫폼 미설정 상태** — 테스트·단독 실행이 `createApp()`만 부를 때도 데스크톱 Platform이 설치돼야 한다 → Task 2 `ensureDesktopPlatform` 테스트.
5. **코어 오염 재발** — 나중 변경이 코어에 `node:fs`를 다시 끌어들이는 것 → Task 8 import 그래프 테스트.

---

### Task 1: 1단계 라우트 특성 테스트(지금 동작 고정)

**Files:**
- Create: `backend/test/phase1Routes.test.ts`

**Interfaces:**
- Produces: 이후 모든 Task가 통과해야 하는 회귀 그물. 공용 도우미가 필요하면 `backend/test/helpers/`에 둔다(이미 있는 패턴 확인 — `nhRealizedRoute.test.ts`의 가짜 fetch·`createApp().listen(0,'127.0.0.1')`·임시 데이터 폴더).

- [ ] **Step 1:** 임시 데이터 폴더에 가짜 데이터(가짜 계좌 `123-45-678901` 류, 가짜 종목·금액)를 심고, 아래 각 요청의 **상태 코드와 JSON 본문 전체**를 단언한다(`assert.deepEqual`). 외부 HTTP는 가짜 fetch로(토스·KIS·NH·키움·KB 중 필요한 것만, 127.0.0.1만 통과):
  - `GET /api/holdings-store`(쿼리 없음·`broker`·`accountId`), `GET /api/trades-store`, `GET /api/dividends`, `GET /api/dividends/upcoming`(KIS 미설정 상태 응답), `GET /api/account-labels`, `GET /api/planner`, `GET /api/stock-links`, `GET /api/portfolio-snapshots`
  - `GET /api/accounts`, `GET /api/accounts/toss`, `GET /api/holdings/toss/<가짜 계좌>`(가짜 토스 서버), 같은 경로에서 증권사 500 응답 → 502 본문
  - `GET /api/market-info/exchange-rate/usd-krw`, `/exchange-rate/monthly-avg`, `/monthly-close-prices`, `/market-status`(가짜 토스)
  - `GET /api/settings/fx-rate`, `/settings/credentials`, `/settings/credential-info`(경로는 `settings.ts`에서 확인), 토스 자격증명 저장·삭제(204)
  - `GET /api/toss/cash-flows`(미설정 409 본문), `/api/kis/etf-lookthrough`(KIS 미설정 시 지금 응답)
  - `POST /api/kb/sync-holdings`(KB 미설정 시 지금 응답)
  - 알 수 없는 오류 → 500 본문이 가림 적용 문구인 경우 하나
- [ ] **Step 2:** 실행 — 모두 **지금 코드에서 통과**해야 한다(특성 테스트). 통과 못 하는 단언은 기대값을 지금 실제 응답으로 고친다(동작을 바꾸지 않는다).
- [ ] **Step 3:** 전체 검증 후 커밋 — `test(backend): 모바일 코어 분리 전 1단계 라우트 응답 고정`

---

### Task 2: `Platform` 주입점과 데스크톱 구현, 저장소 이음매

**Files:**
- Create: `backend/src/core/platform.ts`, `backend/src/desktopPlatform.ts`
- Modify: `backend/src/db/*.ts`의 `store()`/`rawStore()` 팩토리(accountLabels, accountTaxTypes, dividends, holdingsStore, planner, portfolioSnapshots, settings, stockLinks, tradesStore, monthlyCloseCache, watchlist), `upcomingDividends.ts`·`marketInsights.ts`·`fx/eximbankCache.ts`의 캐시 저장소, `backend/src/server.ts`(`createApp`이 `ensureDesktopPlatform()` 호출), `backend/src/index.ts`(필요하면)
- Modify: `db/dividends.ts`·`db/tradesStore.ts`의 `randomUUID` → `globalThis.crypto.randomUUID()`
- Test: `backend/test/platform.test.ts`

**Interfaces:**
- Produces (`backend/src/core/platform.ts`):
  ```ts
  export interface KvStore<T> { read(): T; write(value: T): void; update(fn: (v: T) => T): T }
  export interface StoreOptions { onCorrupt?: 'block' | 'reset' }
  export interface StockNameEntry { symbol: string; name: string; market: string | null; currency: string | null; /* db/stockNames.ts의 필드 그대로 */ }
  export interface Platform {
    store<T>(fileName: string, initial: T, opts?: StoreOptions): KvStore<T>;
    stockNames: { get(symbol: string): StockNameEntry | null; put(entry: StockNameEntry): void };
    credentials: CredentialsPort;   // Task 3
    secrets: { get(name: string): Promise<string | null>; set(name: string, value: string | null): Promise<void> }; // Task 3
    notify(title: string, body: string): void;
  }
  export function setPlatform(p: Platform): void;
  export function platform(): Platform;            // 미설정이면 PlatformNotConfiguredError
  export function isPlatformConfigured(): boolean;
  ```
  - `appStore<T>(fileName, initial, opts?)` = `platform().store(...)` 줄임 함수도 여기서 내보낸다. db 모듈은 이것만 쓴다.
- Produces (`backend/src/desktopPlatform.ts`): `ensureDesktopPlatform(): void` — 이미 설정됐으면 아무것도 안 함. `store`는 **부를 때마다** `new JsonStore(fileName, getDataDir(), initial, opts)`(지금처럼 `getDataDir()`를 늦게 부름). `stockNames`는 `db/stockNames.ts`의 `getCachedStockName`·`cacheStockName`. `notify`는 `alerts.ts`의 현재 알림 출구(`setNotifier`로 바꿀 수 있는 그것)로 — 순환을 피하려 함수 참조로 넘긴다. `credentials`·`secrets`는 Task 3 전까지 지금 모듈을 감싼 임시 구현.
- 이 Task에서는 `stockNameResolver.ts`도 `platform().stockNames`를 쓰게 바꾼다(sqlite import 제거).

- [ ] **Step 1: 실패하는 테스트** — `platform.test.ts`: `platform()`이 미설정이면 던진다 · `setPlatform(memory)` 뒤 `appStore('x.json', {a:1}).read()`가 메모리 값 · `ensureDesktopPlatform()`를 두 번 불러도 같은 인스턴스 · `createApp()`만 불러도 `isPlatformConfigured() === true`.
- [ ] **Step 2:** 실행해 실패 확인.
- [ ] **Step 3:** 구현 — db 모듈의 팩토리를 `appStore(...)`로 바꾸되 파일 이름·초기값·`onCorrupt`는 그대로. `tradesStore`의 1회 마이그레이션(`migrationChecked`)과 `monthlyCloseCache`의 옛 파일 삭제(`fs.rmSync`)는 **데스크톱 전용 부작용**이므로 `desktopPlatform.ts`(또는 데스크톱 시작 경로)로 옮기고 db 모듈에서는 `node:fs` import를 없앤다.
- [ ] **Step 4:** Task 1 특성 테스트 포함 전체 검증 통과.
- [ ] **Step 5:** 커밋 — `refactor(backend): 저장소·종목명 캐시를 Platform 주입점 뒤로 — 데스크톱 동작 그대로`

---

### Task 3: 자격증명·비밀값 이음매

**Files:**
- Modify: `backend/src/core/platform.ts`(`CredentialsPort` 확정), `backend/src/desktopPlatform.ts`
- Modify: 1단계 범위에서 `credentials.ts`·`secureStorage.ts`·`fx/eximbankKey.ts`·`google/*`를 직접 import하는 코어 쪽 모듈(`brokerIds.ts`, `exchangeRateResolver.ts`/`fx/eximbankClient.ts`, settings 1단계 라우트가 쓰는 함수들)
- Test: `backend/test/platform.test.ts`(추가)

**Interfaces:**
- Produces:
  ```ts
  export interface CredentialsPort {
    has(broker: ApiBrokerId): boolean;
    list(): ApiBrokerId[];                                    // 설정된 API 증권사
    get(broker: ApiBrokerId): Promise<Record<string, string> | null>;
    set(broker: ApiBrokerId, fields: Record<string, string>): Promise<{ changed: boolean }>;
    clear(broker: ApiBrokerId): Promise<void>;
  }
  ```
  데스크톱 구현은 지금 `credentials.ts`의 `hasCredential`·`listConfiguredBrokers`·`getCredentialFields`·`setCredentialFields`·`clearCredential`을 그대로 감싼다(토큰 무효화·밀려남 알림 기록 지우기 등 지금 부작용 그대로 — 토스는 같은 키 재저장도 무효화).
  `brokerSetup.ts`의 `configureBrokers` 자격증명 공급도 `platform().credentials`를 거치게 한다(데스크톱 동작 동일).
- 수출입은행 키: `fx/eximbankKey.ts`의 키 읽기를 `platform().secrets.get('eximbank-key')`(이름은 지금 저장 파일 이름과 맞춰 데스크톱 구현이 기존 `SealedValueStore`를 그대로 읽게)로. `createHash`가 쓰이는 목적을 확인해 코어에 남아야 하면 `globalThis.crypto.subtle`(비동기)로, 데스크톱 전용이면 데스크톱 쪽으로 옮긴다.

- [ ] **Step 1: 실패하는 테스트** — 메모리 Platform에서 `credentials.set('toss', {...})` 뒤 `has('toss') === true`·`list()`에 포함 · 데스크톱 Platform에서 Task 1의 자격증명 저장·삭제 특성 테스트가 그대로 통과.
- [ ] **Step 2~4:** 실패 확인 → 구현 → 전체 검증.
- [ ] **Step 5:** 커밋 — `refactor(backend): 자격증명·비밀값을 Platform 뒤로`

---

### Task 4: 프레임워크 없는 라우트 정의와 Express 어댑터

**Files:**
- Create: `backend/src/core/http.ts`, `backend/src/core/errors.ts`, `backend/src/expressAdapter.ts`
- Modify: `backend/src/routes/brokerApiError.ts`(→ `core/errors.ts`를 쓰는 얇은 래퍼), `backend/src/server.ts`(전역 처리기가 `toErrorReply` 사용)
- Test: `backend/test/coreHttp.test.ts`

**Interfaces:**
- Produces (`core/http.ts`):
  ```ts
  export interface CoreRequest { params: Record<string, string>; query: Record<string, string | undefined>; body: unknown }
  export interface CoreReply { status: number; json?: unknown }          // json 없음 = 본문 없음(204 등)
  export type CoreHandler = (req: CoreRequest) => Promise<CoreReply>;
  export interface RouteDef { method: 'GET' | 'POST' | 'PUT' | 'DELETE'; path: string; handler: CoreHandler } // path는 '/api' 아래, Express 문법('/holdings/:broker/:accountId')
  export const ok = (json: unknown): CoreReply => ({ status: 200, json });
  export const noContent = (): CoreReply => ({ status: 204 });
  export const fail = (status: number, error: string): CoreReply => ({ status, json: { error } });
  export function matchRoute(routes: RouteDef[], method: string, path: string): { route: RouteDef; params: Record<string, string> } | null;
  ```
  - 쿼리: 지금 라우트들이 `typeof req.query.x === 'string'`으로만 읽으므로, `CoreRequest.query`는 **문자열만** 담는다(배열·객체는 `undefined`). Express 어댑터가 이렇게 변환한다.
- Produces (`core/errors.ts`): `toErrorReply(err: unknown): CoreReply` — 밀려남이면 409(지금 `respondIfTokenRevoked`와 같은 본문, 알림은 `platform().notify` + `brokerRevokedNotice`로 한 번), 증권사 오류면 502(`redactText` 적용, 지금 본문 그대로), 그 밖은 500(`redactText(userErrorMessage(err))`). `alerts.ts`를 import하지 않는다.
- Produces (`expressAdapter.ts`): `mountCoreRoutes(router: express.Router, routes: RouteDef[]): void` — 핸들러 결과를 `res.status().json()`/`.end()`로, 던진 오류는 `toErrorReply`로. 등록 순서는 배열 순서(Express와 같은 첫 일치 규칙).

- [ ] **Step 1: 실패하는 테스트** — `matchRoute`(정적 경로가 매개변수 경로보다 먼저 등록되면 정적이 이김, `:param` 추출, 메서드 불일치 null, 끝 슬래시 처리는 Express 기본과 같게), `toErrorReply` 세 갈래, 어댑터가 쿼리 배열을 `undefined`로 넘기는지.
- [ ] **Step 2~4:** 실패 확인 → 구현 → 전체 검증(Task 1 포함).
- [ ] **Step 5:** 커밋 — `feat(backend): 코어 라우트 정의(RouteDef)와 Express 어댑터, 오류 응답 변환`

---

### Task 5: 저장소만 쓰는 GET 라우트를 코어로

**Files:**
- Create: `backend/src/core/routes/stores.ts`(또는 라우트 묶음별 파일 — 아래 경로들이 한 파일 300줄을 넘으면 나눈다)
- Modify: `routes/accountLabels.ts`, `routes/planner.ts`, `routes/stockLinks.ts`, `routes/portfolioSnapshots.ts`, `routes/holdingsStore.ts`, `routes/tradesStore.ts`, `routes/dividends.ts` — 1단계 GET 핸들러를 코어로 옮기고, 나머지(쓰기·가져오기·동기화) 핸들러는 그 파일의 Express 라우터에 그대로 둔다. `server.ts`는 같은 마운트 지점에서 `mountCoreRoutes`로 코어 GET을 먼저, 이어서 남은 Express 핸들러를 등록(경로 우선순위가 지금과 같게).
- Test: Task 1 특성 테스트(그대로 통과), 필요하면 `backend/test/coreRoutes.test.ts`에 메모리 Platform으로 같은 GET을 Express 없이 부르는 테스트.

**Interfaces:**
- Produces: `export const storeRoutes: RouteDef[]` — 경로는 `/account-labels`, `/planner`, `/stock-links`, `/portfolio-snapshots`, `/holdings-store`, `/trades-store`, `/dividends`, `/dividends/upcoming`.

- [ ] **Step 1:** 메모리 Platform 테스트를 먼저 쓴다 — 메모리 저장소에 가짜 배당 2건을 넣고 `matchRoute(storeRoutes,'GET','/dividends')`의 핸들러가 데스크톱 특성 테스트와 같은 모양을 돌려준다.
- [ ] **Step 2~4:** 실패 확인 → 이동 → 전체 검증.
- [ ] **Step 5:** 커밋 — `refactor(backend): 1단계 저장소 GET 라우트를 코어로`

---

### Task 6: 증권사 라우트를 코어로

**Files:**
- Create: `backend/src/core/routes/brokers.ts`
- Modify: `routes/accounts.ts`, `routes/holdings.ts`, `routes/tossReports.ts`·`nhReports.ts`·`kiwoomReports.ts`(cash-flows만), `routes/kisReports.ts`(etf-lookthrough만), `routes/kb.ts`(sync-holdings만), `server.ts`
- Test: Task 1 + `backend/test/brokerRevoked.test.ts`(그대로 통과)

**Interfaces:**
- Produces: `export const brokerRoutes: RouteDef[]` — `/accounts`, `/accounts/:broker`, `POST /accounts/:broker/reconnect`, `/holdings/:broker/:accountId`, `/toss/cash-flows`, `/nh/cash-flows`, `/kiwoom/cash-flows`, `/kis/etf-lookthrough`, `POST /kb/sync-holdings`. 핸들러 안의 `try/catch → handleBrokerApiError`는 `catch → return toErrorReply(err)`로.

- [ ] **Step 1~4:** (Task 5와 같은 흐름) 메모리 Platform + 가짜 토스 fetch로 `/holdings/toss/<가짜 계좌>`를 Express 없이 부르는 테스트 → 이동 → 전체 검증.
- [ ] **Step 5:** 커밋 — `refactor(backend): 1단계 증권사 라우트를 코어로`

---

### Task 7: 시장 정보·설정 라우트를 코어로

**Files:**
- Create: `backend/src/core/routes/marketSettings.ts`
- Modify: `routes/marketInfo.ts`(1단계 4개), `routes/settings.ts`(fx-rate·자격증명 상태/정보/필드 GET·저장·삭제 — Google·수출입은행 키 입력·보안 저장 상태 등 나머지는 Express에 남김), `server.ts`
- Test: Task 1 + `settingsCredentialFields.test.ts`(그대로 통과)

**Interfaces:**
- Produces: `export const marketSettingsRoutes: RouteDef[]`.

- [ ] **Step 1~4:** 메모리 Platform으로 `GET /market-info/exchange-rate/usd-krw`(가짜 토스)와 `POST /settings/credentials/toss`를 Express 없이 부르는 테스트 → 이동 → 전체 검증.
- [ ] **Step 5:** 커밋 — `refactor(backend): 1단계 시장 정보·설정 라우트를 코어로`

---

### Task 8: 코어 입구와 import 그래프 테스트, 메모리 Platform, 문서

**Files:**
- Create: `backend/src/core/index.ts`, `backend/src/core/memoryPlatform.ts`, `backend/test/coreNeutral.test.ts`, `backend/notes/코어-분리.md`
- Modify: `backend/package.json`(`exports["./core"]` → `./src/core/index.ts` 소스 조건과 `dist/src/core/index.js`, 지금 패키지 exports 모양을 따름), `backend/CLAUDE.md`(노트 표·파일 지도 한 줄씩), 테스트들이 각자 만든 메모리 Platform을 이것으로 통일

**Interfaces:**
- Produces (`core/index.ts`): `export const phase1Routes: RouteDef[]`(= `[...storeRoutes, ...brokerRoutes, ...marketSettingsRoutes]`), `export { setPlatform, platform, isPlatformConfigured, type Platform, type KvStore, ... } from './platform'`, `export { matchRoute, type RouteDef, type CoreRequest, type CoreReply } from './http'`, `export { toErrorReply } from './errors'`.
- Produces (`core/memoryPlatform.ts`): `createMemoryPlatform(opts?: { onWrite?: (fileName: string, value: unknown) => void }): Platform` — Map 기반, 동기 읽기·쓰기, `onWrite`는 6단계 모바일 저장(비동기 파일 쓰기 큐)이 붙을 자리. 자격증명은 메모리 Map(모바일은 6단계에서 보안 저장 플러그인 구현으로 바꿈).

- [ ] **Step 1: 실패하는 테스트** — `coreNeutral.test.ts`: `backend/src/core/index.ts`에서 시작해 상대 경로 import를 재귀로 따라가며(정규식으로 `from '…'`·`import('…')`·`require('…')` 추출, `.ts`·`/index.ts` 해석, `import type`은 제외), 닿는 모든 파일에 `node:` 접두 import, 그리고 `electron`·`express`·`cors`·`adm-zip`·Node 내장 모듈 이름(`fs`·`path`·`crypto`·`http`·`os`·`child_process`) import가 없음을 단언. 패키지 import는 `@ultracat/korea-broker-api`(대표 진입점)과 `@ultracat/korea-broker-api/util`만 허용. 본문에 `Buffer.`·`process.`·`__dirname` 사용이 없음도 단언.
- [ ] **Step 2:** 실행 — 남은 오염이 있으면 실패 목록이 나온다. 하나씩 Platform 뒤로 옮기거나 데스크톱 전용 파일로 분리해 0이 될 때까지(이 Task 범위 안에서 — 1단계 라우트가 닿는 파일만).
- [ ] **Step 3:** `coreRoutes.test.ts`: `createMemoryPlatform()` + `phase1Routes`로 Task 1의 대표 GET 5개(배당·보유 저장소·계좌 별칭·계획·환율)를 Express 없이 불러 성공.
- [ ] **Step 4:** 노트(`backend/notes/코어-분리.md`, 한국어): 왜 나눴나(모바일 WebView), 무엇이 코어인가(1단계 라우트 목록), 새 라우트를 코어에 넣는 법, 데스크톱 전용 부작용을 어디에 두나, import 그래프 테스트가 막는 것. `backend/CLAUDE.md`에 "코어 파일은 node:/electron/express 금지 — coreNeutral 테스트" 한 줄.
- [ ] **Step 5:** 전체 검증 후 커밋 — `feat(backend): 코어 입구·메모리 Platform·import 그래프 테스트 — 코어에 Node 전용 모듈이 다시 섞이지 않게`

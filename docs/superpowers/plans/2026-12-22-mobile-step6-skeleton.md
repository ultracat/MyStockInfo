# 모바일 6단계 — `mobile/` 골격 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Capacitor 9 Android 앱 골격을 만든다. 앱 안에서 5단계 백엔드 코어(`phase1Routes`)를 직접 부르고, 모바일 Platform(메모리 + 파일 저장, 보안 저장, 네이티브 HTTP)을 붙인다. 앱은 증권사 키를 넣으면 계좌 목록이 뜨는 데까지만 동작한다(화면은 7단계). CI에서 웹 빌드·테스트와 Android 디버그 빌드가 돈다.

**Architecture:** `frontend/src/api.ts`에 전송 이음매 `setTransport`를 둔다(기본은 지금 HTTP). `mobile/`은 Vite 앱으로, 별칭 `@frontend` → `frontend/src`를 두고, 코어는 패키지 경로 `@mystock/backend/core`(5단계에서 `exports`에 추가, `@ultracat/source` 조건이면 `backend/src/core/index.ts`)로 번들한다. 시작 순서: 모바일 Platform을 만들고 파일을 메모리로 읽은 뒤 `setPlatform` → 라이브러리 `configureBrokers`(네이티브 HTTP `fetch`, 토스 `throw`) → `setTransport(inAppTransport)` → React 렌더.

**Tech Stack:** Capacitor 9.2(`@capacitor/core`·`cli`·`android` 9.2.0, `@capacitor/filesystem` 9.0.0, `@capacitor/app` 9.0.2), `capacitor-secure-storage-plugin` 0.15.0(MIT), React 19, Vite 8, TypeScript 6.0.3, `tsx --test`.

**Spec:** `docs/superpowers/specs/2026-12-22-mobile-app-design.md` (설계 1·2·7절, 조사 결과 1·3절, 작업 순서 6)

## Global Constraints

- 키·데이터는 기기 밖으로 나가지 않는다: 분석·크래시 SDK 금지, Android `android:allowBackup="false"`와 `android:fullBackupContent="false"`, `android:dataExtractionRules`로 클라우드 백업·기기 이전 모두 제외.
- 새 의존성은 모두 MIT(위 목록). 다른 플러그인을 더하지 않는다.
- 데스크톱 동작은 그대로: `frontend/src/api.ts`의 기본 전송은 지금과 같은 URL·헤더·오류 문구. 모든 작업은 루트 `npm run build && npm run lint && npm run typecheck:test && npm test` 통과로 끝난다.
- 모바일 앱 id `io.github.ultracat.mystock`, 앱 이름 `MyStock`. 모바일 버전은 `mobile/package.json` `version`(0.1.0)과 Android `versionCode`(1)로 따로 관리한다. 데스크톱 `version.json`은 건드리지 않는다.
- 증권사 요청은 네이티브 HTTP로 보내고 제한 시간을 둔다(조사 결과 1절: 패치된 fetch는 POST에서 signal·timeout을 무시한다). 그래서 `CapacitorHttp` 전역 패치(`plugins.CapacitorHttp.enabled`)는 **켜지 않고**, 라이브러리에 `fetch`를 주입한다.
- WebView CSP: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'`(증권사 호출은 네이티브라 connect-src에 필요 없음).
- 공개 저장소: 실제 계좌·금액·종목 금지. 커밋 작성자는 소유자만, Claude 표시 없음. `backend/data/` 읽지 않음. `backend/brokers/` 수정 금지.
- 문서: `mobile/CLAUDE.md`(영어) + `mobile/AGENTS.md` 심링크 + `mobile/notes/`(한국어). 루트 `CLAUDE.md` "Where to read" 표에 한 줄. `backend/test/docsLanguages.test.ts`의 영어 전용 목록에 `mobile/CLAUDE.md`.
- 로컬 PC에는 Java·Android SDK가 없다 → Android 빌드 확인은 GitHub Actions(ubuntu, JDK 21)에서 한다. 개발자 PC에 도구를 설치하지 않는다.

- 수출입은행 키는 모바일에서 입력하지 않는다(설계 5-1: 환율은 토스 키가 있으면 토스). 월평균 환율 라우트는 키가 없을 때의 지금 응답 그대로 둔다.

## Review Focus

1. **앱 시작 중 저장 파일이 깨져 있음** — 손상 JSON은 데스크톱 `JsonStore`처럼 격리(`<name>.corrupt-<시각>`)하고 `'reset'`이면 초기값, `'block'`이면 그 저장소 접근이 오류 → Task 3 테스트.
2. **쓰기 직후 앱이 꺼짐** — 쓰기 큐가 같은 파일의 쓰기를 순서대로 처리하고 마지막 값이 남는다(임시 파일에 쓴 뒤 이름 바꾸기) → Task 3 테스트.
3. **응답 없는 증권사 서버** — 네이티브 HTTP `fetch`가 15초 뒤 실패하고 AbortSignal도 존중 → Task 4 테스트.
4. **모바일에 없는 라우트를 화면이 부름** — 404 `{ error: '모바일에서는 지원하지 않는 기능입니다.' }` → Task 2 테스트.
5. **보안 저장소가 비었거나 읽기 실패(기기 잠금 등)** — 자격증명 없음으로 다루고 앱은 뜬다 → Task 4 테스트.

---

### Task 1: frontend `api.ts` 전송 이음매

**Files:** Modify `frontend/src/api.ts` · Test `frontend/test/apiTransport.test.ts` · Modify `frontend/notes/공용-패턴.md`(한 단락)

**Interfaces:**
- Produces:
  ```ts
  export interface TransportResponse { status: number; json: unknown }   // json: 본문 없음(204)이면 undefined
  export type Transport = (method: string, path: string, body: unknown) => Promise<TransportResponse>;
  export function setTransport(t: Transport): void;
  ```
  `request()`는 `revocationClock`·`markDataChanged`·`parseRevoked`·오류 문구 조립을 지금처럼 하고, `fetch` 호출만 현재 전송을 거친다. 기본 전송은 지금 HTTP(해시에서 port·token을 **처음 쓸 때** 읽음 — 모듈 로드 시 `window` 접근 제거).
  `downloadBackup`은 데스크톱 전용으로 그대로 두고, 전송이 바뀌어 있으면 `Error('모바일에서는 지원하지 않는 기능입니다.')`.

- [ ] **Step 1:** 테스트 — `setTransport(fake)` 뒤 `api.getAccounts()`가 fake에 `('GET','/accounts',undefined)`를 넘기고 결과를 돌려준다 · fake가 `{status:409, json:{error:'…', code:'BROKER_TOKEN_REVOKED', broker:'toss'}}`이면 지금과 같은 문구로 던지고 `revokedBrokers()`에 `toss` · 204면 `undefined` · `window`가 없어도 `api.ts` import가 실패하지 않는다.
- [ ] **Step 2~4:** 실패 확인 → 구현 → 전체 검증(기존 frontend 테스트 그대로 통과).
- [ ] **Step 5:** 커밋 — `refactor(frontend): api 요청에 전송 이음매 — 데스크톱은 지금 HTTP 그대로`

### Task 2: `mobile/` 워크스페이스와 앱 안 전송

**Files:** Create `mobile/package.json`, `mobile/tsconfig.json`, `mobile/tsconfig.test.json`, `mobile/vite.config.ts`, `mobile/index.html`, `mobile/src/main.tsx`, `mobile/src/inAppTransport.ts`, `mobile/src/App.tsx`(임시: 계좌 목록과 키 입력 링크만), `mobile/test/inAppTransport.test.ts` · Modify 루트 `package.json`(workspaces, `build`에 `build:mobile`, `test`·`typecheck:test`에 mobile), `eslint.config.mjs`(mobile/src를 frontend와 같은 규칙에, `mobile/android`·`mobile/ios` 무시)

**Interfaces:**
- Consumes: Task 1 `Transport`/`setTransport`; 5단계 `@mystock/backend/core`의 `phase1Routes`, `matchRoute`, `parseQuery`(쿼리 정규화 — Express 어댑터와 같은 규칙), `unhandledErrorReply`.
- Produces (`mobile/src/inAppTransport.ts`): `createInAppTransport(routes: RouteDef[]): Transport` — 경로에서 쿼리를 떼어 `CoreRequest.query`(문자열만)로, `matchRoute` 실패 시 404 `{ error: '모바일에서는 지원하지 않는 기능입니다.' }`. 단 화면이 뒤에서 조용히 부르는 쓰기 중 모바일에 없는 것(`POST /portfolio-snapshots` — 대시보드 진입 때 자동 저장, 스냅숏은 모바일에서 Sheets만 씀 설계 5-1)은 오류 대신 204로 조용히 넘긴다(목록 상수 `MOBILE_SILENT_SKIPS`), 핸들러가 던지면 `unhandledErrorReply(err)`(데스크톱 전역 처리기와 같은 409·500).
- `mobile/package.json`: name `@mystock/mobile`, private, version `0.1.0`, scripts `build`(vite build), `test`(`tsx --conditions=@ultracat/source --test "test/*.test.ts"`), `typecheck`. Vite `resolve.alias` `@frontend`→`../frontend/src`, `resolve.conditions`에 `@ultracat/source`(코어 `@mystock/backend/core`와 증권사 패키지를 소스로), 의존성에 `"@mystock/backend": "*"`. 빌드 결과 `mobile/dist`.

- [ ] **Step 1:** 테스트 — 메모리 Platform(코어의 `createMemoryPlatform`) + `createInAppTransport(phase1Routes)`로 `GET /planner`가 200, `GET /holdings-store?broker=kb`가 필터됨, `GET /backup`이 404 지원 안 함 문구, 핸들러가 던지는 일반 오류가 500 가림 문구.
- [ ] **Step 2~4:** 실패 확인 → 구현 → 루트 전체 검증 + `npm run build --workspace @mystock/mobile` 성공(번들에 `node:` 모듈이 끌려오면 빌드가 실패해야 정상 — 실패하면 코어 쪽 누수이므로 보고).
- [ ] **Step 5:** 커밋 — `feat(mobile): 모바일 워크스페이스와 앱 안 전송 — 코어 라우트를 HTTP 없이 부름`

### Task 3: 모바일 저장소(메모리 + 파일, 쓰기 큐)

**Files:** Create `mobile/src/platform/fileStore.ts`, `mobile/test/fileStore.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface FileBackend {            // Capacitor Filesystem을 감싼 얇은 층, 테스트는 메모리 구현
    list(): Promise<string[]>; read(name: string): Promise<string | null>;
    write(name: string, data: string): Promise<void>; rename(from: string, to: string): Promise<void>;
  }
  export async function loadStores(backend: FileBackend): Promise<FileStores>;
  export interface FileStores {
    store<T>(fileName: string, initial: T, opts?: StoreOptions): KvStore<T>;  // core Platform.store와 같은 모양
    flush(): Promise<void>;                                                    // 대기 중 쓰기를 모두 끝냄(테스트·앱 일시정지 때)
  }
  export function capacitorFileBackend(): FileBackend;  // Directory.Data, 폴더 'mystock/'
  ```
  `loadStores`가 시작 때 폴더의 `*.json`을 모두 읽어 메모리에 둔다. 읽기는 메모리, 쓰기는 메모리 갱신 + 파일별 직렬 큐(`<name>.tmp`에 쓰고 `rename`). 손상 JSON: `<name>.corrupt-<Date.now()>`로 이름 바꾸고 `'reset'`이면 초기값, `'block'`(기본)이면 그 저장소의 `read`가 `JsonStoreCorruptError`와 같은 문구로 던진다(데스크톱 `jsonStore.ts`의 문구를 확인해 같게).

- [ ] **Step 1:** 테스트 — 메모리 백엔드로: 쓰기 3번 뒤 `flush()`하면 파일 내용이 마지막 값 · 다시 `loadStores` 하면 그 값 · 손상 파일 + `'reset'` → 초기값과 격리 파일 생성 · 손상 + `'block'` → `read`가 던짐 · `read()`가 같은 객체를 돌려줌(데스크톱처럼 호출부가 고치지 않는 규칙).
- [ ] **Step 2~4:** 실패 확인 → 구현 → 검증.
- [ ] **Step 5:** 커밋 — `feat(mobile): 메모리+파일 저장소와 쓰기 큐`

### Task 4: 모바일 Platform 조립 — 보안 저장, 네이티브 HTTP, 시작 순서

**Files:** Create `mobile/src/platform/secureCredentials.ts`, `mobile/src/platform/nativeFetch.ts`, `mobile/src/platform/mobilePlatform.ts`, `mobile/src/boot.ts`, tests `mobile/test/nativeFetch.test.ts`, `mobile/test/mobilePlatform.test.ts`

**Interfaces:**
- Consumes: 코어(`@mystock/backend/core`) `Platform`·`CredentialsPort`(5단계 Task 3의 모양 그대로), Task 3 `FileStores`.
- Produces:
  - `createNativeFetch(request: (opts: HttpOptions) => Promise<HttpResponse>, opts?: { timeoutMs?: number }): typeof fetch` — `CapacitorHttp.request`를 감싼다. 기본 `timeoutMs` 15000 → `connectTimeout`·`readTimeout`. `init.signal`이 이미 중단됐거나 도중 중단되면 `DOMException('Aborted','AbortError')`로 거부. 본문: 문자열·`URLSearchParams`(문자열화)·없음. 응답은 `new Response(JSON 또는 문자열, { status, headers })`.
  - `createSecureCredentials(storage: { get(key): Promise<string|null>; set(key, value): Promise<void>; remove(key): Promise<void>; keys(): Promise<string[]> }): Promise<CredentialsPort>` — 키 `cred:<broker>`에 JSON. 시작 때 목록을 읽어 동기 `has`/`list`를 위해 메모리에 둔다. 저장소 오류는 "자격증명 없음"으로 다룬다(로그만).
    **부작용은 포트가 맡는다**(5단계 Task 3 결정): `set`은 코어의 `invalidatesTokensOnSave(broker, changed)`가 참이면, `clear`는 항상 `invalidateTokensFor(broker)`를 부른다(데스크톱 `credentials.ts`·코어 `createMemoryPlatform`과 같은 규칙, 밀려남 기록도 지움). 테스트로 고정.
  - `createMobilePlatform(deps): Platform` — 저장소는 Task 3, 종목명 캐시는 `store('stockNames.json', {})` 위 키·값, `secrets`는 보안 저장 `secret:<name>`, `notify`는 화면 배너로 충분하므로 아무것도 하지 않음(1단계).
  - `boot(): Promise<void>` (`mobile/src/boot.ts`) — `loadStores(capacitorFileBackend())` → `setPlatform(createMobilePlatform(...))` → `configureBrokers({ credentials: platformBrokerCredentials, secretStore, cacheStore, tokenRevocation: BROKER_TOKEN_REVOCATION, fetch: createNativeFetch(CapacitorHttp.request) })` — 두 상수는 코어에서 가져와 데스크톱 `brokerSetup.ts`와 같게. `secretStore(fileName)`(증권사 토큰)은 보안 저장 `secret-file:<fileName>`에 JSON, `remove`는 그 키 삭제. `cacheStore(fileName, initial)`은 Task 3 저장소 `store(fileName, initial, { onCorrupt: 'reset' })`. **`configureBrokers`는 자격증명 포트를 쓰기 전에 부른다**(저장 시 토큰 무효화가 설정된 증권사 모듈을 필요로 함) → `setTransport(createInAppTransport(phase1Routes))`. 앱이 백그라운드로 갈 때(`App.addListener('pause')`) `flush()`.

- [ ] **Step 1:** 테스트 — `nativeFetch`: 가짜 request가 응답 안 하면 `timeoutMs`(테스트는 50) 뒤가 아니라 **네이티브 옵션으로 넘긴 값**을 확인하고, 중단 신호로 거부되는지, `URLSearchParams` 본문이 문자열과 `application/x-www-form-urlencoded`로 가는지, 응답 상태·헤더가 `Response`에 그대로인지. `secureCredentials`: set → has/list/get, storage가 던지면 빈 목록으로 시작. `mobilePlatform`: `appStore`·`stockNames` 왕복.
- [ ] **Step 2~4:** 실패 확인 → 구현 → 검증.
- [ ] **Step 5:** 커밋 — `feat(mobile): 모바일 Platform — 보안 저장·네이티브 HTTP·시작 순서`

### Task 5: Android 프로젝트·CSP·백업 차단·CI·문서

**Files:** Create `mobile/capacitor.config.ts`, `mobile/android/**`(`npx cap add android`로 생성, 생성물 그대로 커밋), `.github/workflows/mobile-android.yml`, `mobile/CLAUDE.md`, `mobile/AGENTS.md`(심링크), `mobile/notes/모바일-골격.md` · Modify `mobile/index.html`(CSP meta), `mobile/android/app/src/main/AndroidManifest.xml`(백업 끔), `mobile/android/app/src/main/res/xml/data_extraction_rules.xml`, 루트 `CLAUDE.md`(표 한 줄), `backend/test/docsLanguages.test.ts`, `.gitignore`(mobile/android 빌드 산출물 — Capacitor 템플릿 .gitignore를 따름)

**Interfaces:**
- `capacitor.config.ts`: `appId: 'io.github.ultracat.mystock'`, `appName: 'MyStock'`, `webDir: 'dist'`, `android.allowMixedContent: false`, `plugins.CapacitorHttp.enabled: false`.
- 워크플로: `on: pull_request/push` with `paths: ['mobile/**','frontend/src/**','backend/src/core/**', ...이 워크플로 파일]`, ubuntu, `actions/setup-java`(temurin 21), Node는 `.nvmrc`, `npm ci` → `npm run build --workspace @mystock/mobile` → `npx cap sync android`(mobile 안) → `./gradlew assembleDebug`(mobile/android). 권한 `contents: read`.

- [ ] **Step 1:** `docsLanguages` 테스트에 `mobile/CLAUDE.md`를 넣어 실패 확인 → 문서 작성 후 통과.
- [ ] **Step 2:** Android 프로젝트 생성 후 매니페스트 백업 설정·데이터 추출 규칙(클라우드 백업·기기 이전 모두 `exclude domain="root"`·`file`·`database`·`sharedpref`·`external`)을 넣는다.
- [ ] **Step 3:** 루트 전체 검증. 브랜치를 올려 `mobile-android` 워크플로가 녹색인지 확인(`gh run watch`).
- [ ] **Step 4:** 노트: 구조, 시작 순서, 네이티브 HTTP를 주입하는 이유(조사 결과 1절), 저장소 규칙, 로컬에 Android 도구가 없을 때 CI로 확인하는 법, 실기기 점검 목록(헤더 대소문자·URLSearchParams·KIS `tr_cont`).
- [ ] **Step 5:** 커밋 — `feat(mobile): Android 프로젝트·CSP·백업 차단·CI·문서`

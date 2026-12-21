# 모바일 1~3단계 — 조사 · 라이브러리 0.4.0 · 데스크톱 "밀려남" 처리 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 모바일 설계의 작업 순서 1~3을 끝낸다 — (1) 남은 기술 조사 결과를 설계에 반영, (2) 증권사 라이브러리를 폰에서도 import 가능하게 하고 토큰 무효화 정책 훅을 넣은 0.4.0 배포, (3) 데스크톱 앱이 토스에서 "다른 기기에 밀려남"을 감지해 재발급 핑퐁 없이 알리고 다시 연결하게 한다.

**Architecture:** 라이브러리 `tokenManager`의 `getToken(staleToken)`이 증권사별 정책(`'reissue' | 'throw'`)을 보고, `throw`면 만료 전 401을 "밀려남"으로 판단해 `BrokerTokenRevokedError`를 던지고 그 뒤 호출도 네트워크 없이 같은 오류로 끊는다(다시 연결 = 기존 `invalidateBrokerTokens`). MyStock 백엔드는 그 오류를 409 + `code: 'BROKER_TOKEN_REVOKED'`로 바꾸고 OS 알림을 한 번 띄우며, 프론트 `request()`가 그 응답을 보고 전역 "밀려남" 상태·배너·다시 연결을 처리한다.

**Tech Stack:** TypeScript, Node 24 (`globalThis.crypto.subtle`), `tsx --test`, Express, React 18.

**Spec:** `docs/superpowers/specs/2026-12-22-mobile-app-design.md` (3절·4절·작업 순서 1~3)

## Global Constraints

- 라이브러리 작업은 **라이브러리 저장소 클론 `~/work/korea-broker-api`** 에서 한다(0.2.0·0.3.0과 같은 흐름). 커밋·PR·주석은 **공개** — MyStock 앱 내부 사정·실데이터를 쓰지 않는다. 검증은 `npm run verify`.
- MyStock에는 라이브러리 배포 뒤 `npm run brokers:pull`로만 들인다(`backend/brokers/`를 직접 고치지 않는다). 그 PR은 **merge commit**으로 머지(squash 금지).
- 정책 기본값은 **지금 동작(`reissue`)** — 다른 라이브러리 사용자를 깨지 않는다. MyStock은 **토스만** `throw`(설계 4절, Claude 결정).
- 화면 문구(설계 4절): `다른 기기에서 사용 중이라 {증권사 이름} 연결이 끊어졌습니다.` + 버튼 `다시 연결`.
- 다시 연결은 **사용자가 버튼을 누를 때** 또는 **앱 창이 포커스를 받을 때**만.
- 커밋 작성자는 소유자 본인만, Claude 표시(Co-Authored-By 등) 넣지 않는다. 실제 계좌·금액·종목을 테스트·문서에 쓰지 않는다(가짜 값).
- 사용자에게 보이는 동작이 바뀌므로 `doc/user-manual.md`·`doc/user-manual.en.md`를 같은 커밋에서 고친다.
- 관리자 머지(`gh pr merge --admin`)는 매번 사용자 승인을 받는다.

## Review Focus

1. **설정 안 한 다른 라이브러리 사용자** — `tokenRevocation`을 안 넘기면 401 재발급이 지금과 완전히 같아야 한다 → Task 4 테스트 `기본 정책은 지금처럼 재발급`.
2. **동시에 401을 받은 요청 둘**(대시보드가 계좌 여러 개를 한 번에 조회) — 발급 0회, 오류 둘 다 `BrokerTokenRevokedError`, OS 알림은 한 번 → Task 4 `동시 401`, Task 6 `알림은 한 번`.
3. **밀려난 상태에서 키를 저장·삭제** — 자격증명 저장 시 부르는 `invalidateBrokerTokens`가 밀려남도 풀어야 새 키로 바로 동작 → Task 4 `invalidateBrokerTokens가 밀려남을 푼다`.
4. **진짜 만료로 생긴 401**(우리 `expiresAt`이 이미 지남) — 밀려남이 아니라 지금처럼 재발급 → Task 4 `만료 뒤 401은 재발급`.
5. **다른 이유의 409 응답** — 프론트가 `code`가 없는 409나 모르는 증권사 id를 "밀려남"으로 표시하면 안 된다 → Task 7 `parseRevoked` 테스트.

---

### Task 1: 남은 기술 조사 → 설계 문서에 반영

**Files:**
- Modify: `docs/superpowers/specs/2026-12-22-mobile-app-design.md` (끝에 `## 조사 결과 (YYYY-MM-DD)` 절 추가, 3·5절의 "확인 필요" 문장을 결과로 바꿈)

조사는 **공식 문서**로 한다(Google Identity/Sheets API·OAuth 검증 문서, Capacitor 공식 문서, 플러그인 저장소). 기억으로 답하지 않는다. 각 결론에 출처 URL을 단다.

- [ ] **Step 1: Google 모바일 로그인·권한 범위** — 답할 것: (a) Android에서 Sheets/Drive 권한을 받는 Google 권장 방식(Credential Manager의 Authorization API / AppAuth 등)과 Capacitor에서 쓰는 방법(공식·커뮤니티 플러그인, 라이선스), (b) `spreadsheets.readonly`·`drive.file` 각각이 민감/제한 범위인지와 앱 검증 필요 여부, 검증 전 사용자 수 제한, (c) 폰이 읽기만 하므로 가장 좁은 범위 조합. 클라이언트 ID를 빌드에 넣어도 되는지(비밀 아님 여부)도 적는다.
- [ ] **Step 2: Capacitor 네이티브 HTTP 호환** — `CapacitorHttp`(전역 `fetch` 대체)가 라이브러리가 쓰는 기능을 지원하는지: `AbortController` 시간 제한(`src/util/fetchWithTimeout.ts`), 응답 헤더 읽기(KIS `tr_cont`, 리미터 `learnFromHeaders`), `URLSearchParams` 본문, JSON POST, 401·429 상태 코드 전달. 지원 안 되는 것이 있으면 설계 3절의 대안("`BrokerDeps`에 선택적 `fetch` 주입")이 필요하다고 적는다.
- [ ] **Step 3: 보안 저장 플러그인 선정** — 조건(설계 2절): 관리가 이어짐(최근 1년 안 릴리스), Android Keystore·iOS Keychain 사용, AGPL-3.0과 호환되는 라이선스. 후보 2~3개 비교표 + 선택.
- [ ] **Step 4: 갈림길 처리** — Step 1에서 앱 검증이 필수로 나오면 설계 "작업 순서"에 이미 정한 대로(사용자 결정) Sheets를 화면 작업 뒤로 미루는 문장이 맞는지 확인만 한다. 그 밖에 **사용자가 정해야 하는 새 갈림길**(예: 유료 검증 비용, 플러그인이 하나도 조건을 못 맞춤)이 나오면 멈추고 사용자에게 묻는다.
- [ ] **Step 5: 커밋**

```bash
git add -- docs/superpowers/specs/2026-12-22-mobile-app-design.md
git commit -m "docs: 모바일 설계 — Google 로그인·네이티브 HTTP·보안 저장 조사 결과" -- docs/superpowers/specs/2026-12-22-mobile-app-design.md
```

---

### Task 2 (라이브러리): 키 해시를 Web Crypto로

**Files:**
- Modify: `~/work/korea-broker-api/src/tokenManager.ts`
- Test: `~/work/korea-broker-api/test/tokenManager.test.ts`

**Interfaces:**
- Produces: `credentialKeyHash(key: string): Promise<string>` (비동기로 바뀜, 결과 형식 동일 — sha256 hex 앞 16자)

- [ ] **Step 1: 실패하는 테스트** — `tokenManager.test.ts`에 추가:

```ts
test('credentialKeyHash는 sha256 hex 앞 16자 — 예전(node:crypto) 값과 같다', async () => {
  assert.equal(await credentialKeyHash('abc'), 'ba7816bf8f01cfea');
});
```

- [ ] **Step 2: 실행해 실패 확인** — `npx tsx --test test/tokenManager.test.ts` → 실패(Promise가 아니라 문자열이라 `await`는 통과할 수 있으니, 함수가 `Promise`를 돌려주는지 `assert.ok(credentialKeyHash('abc') instanceof Promise)`도 함께 넣어 실패를 만든다).
- [ ] **Step 3: 구현** — `import crypto from 'node:crypto'` 제거, `globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))` → hex → `slice(0, 16)`. `getToken` 안의 호출을 `await`로. 파일 머리 주석 3번의 "sha256 앞 16자" 설명은 그대로 맞다.
- [ ] **Step 4: 전체 테스트** — `npm test` → 전부 통과(예전 해시 파일을 이어 쓰는 테스트가 값 동일성을 보장).
- [ ] **Step 5: 커밋** — `git commit -am "refactor: 자격증명 키 해시를 Web Crypto로 — 브라우저·WebView에서도 돈다"`

---

### Task 3 (라이브러리): 파일 저장소를 `/stores` 하위 경로로 분리

**Files:**
- Modify: `src/index.ts`(stores 재내보내기 삭제), `package.json`(`exports["./stores"]`, `typesVersions.stores`)
- Modify: `test/fileStores.test.ts`(import를 `'../src/stores'`로), `README.md`·`README.en.md`(있으면)·`docs/usage.md`·`docs/usage.en.md`·`docs/try.md`·`docs/try.en.md`의 import 예시
- Create: `test/platformNeutral.test.ts`
- Possibly modify: `test/publicApi.test.ts`(공개 export 목록을 고정하고 있으면 갱신)

**Interfaces:**
- Produces: `import { createEncryptedFileStore, createPlainFileStore } from '@ultracat/korea-broker-api/stores'`. 대표 진입점 `'@ultracat/korea-broker-api'`는 더 이상 이 둘을 내보내지 않는다.

- [ ] **Step 1: 실패하는 테스트** — `test/platformNeutral.test.ts`:
  - `src/` 아래 `.ts` 파일 중 `src/stores/` 밖의 파일은 `from 'node:` import가 없다.
  - `src/index.ts`에 `'./stores'` 문자열이 없다.
  - `package.json`의 `exports['./stores']`가 `{ '@ultracat/source': './src/stores/index.ts', types: './dist/stores/index.d.ts', default: './dist/stores/index.js' }`.
- [ ] **Step 2: 실행해 실패 확인** — `npx tsx --test test/platformNeutral.test.ts` → index.ts·exports 단언 실패(Task 2 뒤라 node: 단언은 통과).
- [ ] **Step 3: 구현** — index.ts의 stores 줄 삭제, package.json exports·typesVersions 추가(`./util`과 같은 모양), 문서·테스트 import 갱신.
- [ ] **Step 4: 검증** — `npm run verify` → 통과(빌드 산출물에 `dist/stores/index.js` 존재, docsExamples 통과).
- [ ] **Step 5: 커밋** — `git commit -am "feat!: 파일 저장소를 /stores 하위 경로로 — 대표 진입점에서 node:fs를 빼 번들러·WebView에서 쓸 수 있게"`

---

### Task 4 (라이브러리): 토큰 무효화 정책 훅

**Files:**
- Modify: `src/config.ts`(`BrokerDeps.tokenRevocation`), `src/errors.ts`(`BrokerTokenRevokedError`), `src/tokenManager.ts`(정책 적용·밀려남 상태), `src/index.ts`(새 오류는 `export * from './errors'`로 자동 공개 — 확인만)
- Modify: `docs/usage.md`·`docs/usage.en.md`(옵션 설명 한 절)
- Test: `test/tokenManager.test.ts`

**Interfaces:**
- Produces:
  - `BrokerDeps.tokenRevocation?: Partial<Record<ApiBrokerId, 'reissue' | 'throw'>>` — 없으면 모두 `'reissue'`.
  - `class BrokerTokenRevokedError extends Error { readonly broker: ApiBrokerId; name = 'BrokerTokenRevokedError' }` — 메시지 `토큰이 다른 곳에서 새로 발급되어 무효화됐습니다(${broker}). 다시 연결하려면 invalidateBrokerTokens를 부르세요.` `status`·`body`가 없어 `isBrokerApiError`는 `false`.
  - `invalidateBrokerTokens(broker)` — 기존 동작 + 그 증권사의 밀려남 상태도 푼다(= 다시 연결).
- 판정 규칙(`getToken(staleToken)` 안, 캐시를 채운 뒤): 정책이 `throw`이고 `staleToken`이 있고 `cached?.accessToken === staleToken`이며 `cached.expiresAt > Date.now()`면 → `revoked = true`로 두고 던진다. `revoked`가 `true`인 동안 `getToken()`은 **자격증명 읽기·발급·네트워크 없이** 즉시 같은 오류를 던진다. `resetters`의 리셋 함수가 `revoked = false`도 한다.

- [ ] **Step 1: 실패하는 테스트** — 기존 가짜 토스 서버(`tossValid`와 다른 Bearer는 401)를 그대로 쓰고, 테스트마다 "다른 기기가 새로 발급"을 `tossValid = 'other-device'`로 흉내 낸다. `configureBrokers`에 정책을 넣는 방법은 `test/helpers.ts`의 `useMemoryBrokers`에 선택 인자(`{ tokenRevocation }`)를 더하거나 테스트 안에서 다시 `configureBrokers`를 부른다(빌더 선택).
  - `기본 정책은 지금처럼 재발급` — 정책 없음: 다른 기기 발급 뒤 `tossFetch` 성공, 토큰 발급 호출 2회.
  - `throw 정책: 만료 전 401은 BrokerTokenRevokedError, 발급하지 않는다` — `assert.rejects(..., (e) => e instanceof BrokerTokenRevokedError && e.broker === 'toss')`, `/oauth2/token` 호출 1회 그대로.
  - `밀려난 뒤 호출은 네트워크 없이 같은 오류` — 두 번째 `tossFetch` 전후 `calls.length` 같음.
  - `동시 401: 둘 다 같은 오류, 발급 0회 추가` — `Promise.allSettled([tossFetch(a), tossFetch(b)])` 둘 다 `rejected`·같은 오류 형.
  - `만료 뒤 401은 재발급` — 발급 응답 `expires_in: 60`(버퍼 60초 빼면 바로 만료) → 401 뒤 재발급해 성공.
  - `invalidateBrokerTokens가 밀려남을 푼다` — 밀려난 뒤 `await invalidateBrokerTokens('toss')` → 다음 `tossFetch` 성공, 발급 1회 추가.
  - `정책은 증권사별` — `{ toss: 'throw' }`일 때 KIS(`EGW00123`/401 경로, 기존 KIS 가짜 서버)는 지금처럼 재발급.
- [ ] **Step 2: 실행해 실패 확인** — `npx tsx --test test/tokenManager.test.ts` → 새 테스트 실패(`BrokerTokenRevokedError` 없음).
- [ ] **Step 3: 구현** — 위 Interfaces 그대로. `tossCore.ts` 등 호출부는 바꾸지 않는다(모두 이미 `getToken(token)`을 쓴다). 파일 머리 주석에 5번 항목(정책 훅)을 한 단락 추가.
- [ ] **Step 4: 전체 검증** — `npm run verify` → 통과.
- [ ] **Step 5: 커밋** — `git commit -am "feat: 토큰 무효화 정책(tokenRevocation) — 다른 곳의 새 발급으로 밀려나면 재발급 대신 BrokerTokenRevokedError"`

---

### Task 4a (라이브러리): 선택적 `fetch` 주입 *(Task 1 조사 결과로 추가 — Capacitor 네이티브 HTTP는 POST에서 AbortSignal·시간 제한을 무시)*

**Files:**
- Modify: `src/config.ts`(`BrokerDeps.fetch`), 라이브러리의 모든 HTTP 호출 지점(`src/util/fetchWithTimeout.ts`와 그 밖에 전역 `fetch`를 직접 부르는 곳 — `grep -rn "fetch(" src`로 찾는다)
- Modify: `docs/usage.md`·`docs/usage.en.md`(옵션 한 줄)
- Test: `test/fetchWithTimeout.test.ts` 또는 새 `test/fetchInjection.test.ts`

**Interfaces:**
- Produces: `BrokerDeps.fetch?: typeof fetch` — 주어지면 라이브러리의 모든 HTTP 요청이 이것을 쓰고, 없으면 `globalThis.fetch`(지금 동작). 부를 때마다 `brokerDeps().fetch ?? globalThis.fetch`로 읽는다(모듈 로드 시점 고정 금지 — 테스트가 전역 fetch를 바꿔 끼운다).

- [ ] **Step 1: 실패하는 테스트** — `fetch`를 주입하면 전역 `fetch`는 한 번도 불리지 않고 주입한 함수가 토큰 발급·조회 요청을 모두 받는다(토스 `tossFetch` 한 번으로 확인: 주입 함수 호출 2회 — `/oauth2/token`과 조회). 주입하지 않으면 전역 `fetch`가 불린다. 주입한 `fetch`에도 `fetchWithTimeout`의 `signal`이 전달된다.
- [ ] **Step 2: 실행해 실패 확인.**
- [ ] **Step 3: 구현.** 전역 `fetch`를 직접 부르는 곳이 `src/` 안에 남지 않게 한다(`platformNeutral.test.ts`에 "`src/` 안의 `fetch(` 직접 호출은 주입 지점 한 곳뿐" 단언을 추가해도 좋다 — 빌더 선택).
- [ ] **Step 4: 전체 검증** — `npm run verify` 통과.
- [ ] **Step 5: 커밋** — `feat: BrokerDeps.fetch — HTTP 구현을 주입할 수 있게(WebView 네이티브 HTTP 등)`

---

### Task 5 (라이브러리): 0.4.0 배포

**Files:**
- Modify: `package.json`(`"version": "0.4.0"`), `CHANGELOG.md`·`CHANGELOG.en.md`(0.4.0 — **깨지는 변경**: stores 하위 경로 이동과 옮기는 법 한 줄; 추가: `tokenRevocation`·`BrokerTokenRevokedError`·`BrokerDeps.fetch`; 바뀜: 키 해시 Web Crypto, Node 전용 모듈 없이 대표 진입점 사용 가능)

- [ ] **Step 1:** 버전·CHANGELOG 수정 → `npm run verify` 통과.
- [ ] **Step 2:** 브랜치 `feat/0.4.0-platform-neutral`로 푸시, PR 생성(본문은 공개 — 앱 언급 없이). CI 통과 확인.
- [ ] **Step 3:** **사용자 승인 후** 머지 → `git tag v0.4.0 && git push origin v0.4.0` → `release.yml`(verify → npm publish with provenance → GitHub Release) 성공 확인, `npm view @ultracat/korea-broker-api@0.4.0 version` → `0.4.0`.

---

### Task 6 (MyStock 백엔드): 라이브러리 들이기 + 토스 밀려남 처리

**Files:**
- Sync: `backend/brokers/**` (`npm run brokers:pull`)
- Modify: `backend/src/brokerSetup.ts`(`tokenRevocation: { toss: 'throw' }`)
- Modify: `backend/src/routes/brokerApiError.ts`(밀려남 매핑 함수), `backend/src/server.ts`(전역 오류 처리기에서 같은 함수 사용)
- Modify: `backend/src/alerts.ts`(`notifyBrokerRevoked`)
- Modify: `backend/src/routes/accounts.ts`(`POST /accounts/:broker/reconnect`)
- Modify: `backend/notes/`의 토큰 관련 노트(어느 파일인지 `backend/CLAUDE.md` 노트 표에서 찾는다) — "밀려남" 한 단락
- Test: `backend/test/brokerRevoked.test.ts` (새 파일, `nhRealizedRoute.test.ts`의 가짜 fetch + `createApp().listen(0,'127.0.0.1')` 패턴)

**Interfaces:**
- Consumes: `BrokerTokenRevokedError`, `invalidateBrokerTokens`, `BrokerDeps.tokenRevocation` (Task 4)
- Produces:
  - `respondIfTokenRevoked(err: unknown, res: Response): boolean` (`brokerApiError.ts`) — 밀려남이면 `409 { error: '다른 기기에서 사용 중이라 {이름} 연결이 끊어졌습니다.', code: 'BROKER_TOKEN_REVOKED', broker }`로 응답하고 `true`. `handleBrokerApiError`와 `server.ts` 전역 처리기가 맨 앞에서 부른다. 증권사 이름은 앱에 이미 있는 증권사 이름 표를 쓴다.
  - `notifyBrokerRevoked(broker: ApiBrokerId, label: string): void` (`alerts.ts`) — 증권사마다 **다시 연결 전까지 한 번만** OS 알림(제목 `연결 끊김 — {이름}`, 본문 위 문구). `clearBrokerRevokedNotice(broker)`로 초기화. `respondIfTokenRevoked`가 부른다.
  - `POST /api/accounts/:broker/reconnect` → `invalidateBrokerTokens(broker)` + `clearBrokerRevokedNotice(broker)` → `204`. 알 수 없는 증권사 id는 `400`.

- [ ] **Step 1: 동기화** — `npm run brokers:pull` → `npm run brokers:sync-status`가 "같음". `npm run build && npm test` 통과(0.4.0의 stores 이동으로 깨지는 import가 앱에 없는지 — 앱은 자체 저장소를 쓴다).
- [ ] **Step 2: 실패하는 테스트** — `brokerRevoked.test.ts`: 가짜 토스 서버(발급마다 새 토큰, 테스트가 `tossValid`를 바꿔 다른 기기 발급 흉내), `setNotifier`로 알림 가로채기.
  - `밀려나면 409와 code` — 보유 조회(`GET /api/holdings/toss/<가짜 계좌>`) → `409`, `body.code === 'BROKER_TOKEN_REVOKED'`, `body.broker === 'toss'`, `/oauth2/token` 추가 호출 0.
  - `알림은 한 번` — 같은 조회 두 번 더 → 알림 1회.
  - `다시 연결` — `POST /api/accounts/toss/reconnect` → `204`, 다음 조회 `200`, 발급 1회 추가. 그 뒤 다시 밀려나면 알림이 또 1회.
  - `모르는 증권사 다시 연결은 400`.
- [ ] **Step 3: 실행해 실패 확인** — `npx tsx --test backend/test/brokerRevoked.test.ts` → 실패.
- [ ] **Step 4: 구현** — 위 Interfaces 그대로.
- [ ] **Step 5: 전체 검증** — `npm run build && npm run lint && npm run typecheck:test && npm test` → 통과.
- [ ] **Step 6: 커밋 둘로** — (a) 동기화 커밋(brokers:pull이 만든 병합 커밋 그대로), (b) 앱 변경 `feat(backend): 토스 "다른 기기에 밀려남" — 재발급하지 않고 409·알림 한 번, 다시 연결 경로`.

---

### Task 7 (MyStock 프론트): 밀려남 배너 · 다시 연결 · 문서

**Files:**
- Create: `frontend/src/brokerSession.ts`, `frontend/src/components/RevokedBanner.tsx`
- Modify: `frontend/src/api.ts`(`request()`에서 감지, `api.reconnectBroker`), `frontend/src/App.tsx`(배너 배치, 창 포커스 시 다시 연결)
- Modify: `frontend/notes/공용-패턴.md`(한 단락), `frontend/CLAUDE.md` 파일 지도에 `brokerSession.ts` 한 줄
- Modify: `doc/user-manual.md`·`doc/user-manual.en.md`(증권사 연결 장에 "다른 기기에서 사용 중" 소절)
- Test: `frontend/test/brokerSession.test.ts`

**Interfaces:**
- Consumes: 409 응답 모양(Task 6), `POST /accounts/:broker/reconnect`
- Produces (`brokerSession.ts`):
  - `parseRevoked(status: number, body: unknown): BrokerId | null` — `status === 409` && `body.code === 'BROKER_TOKEN_REVOKED'` && `body.broker`가 알려진 API 증권사 id일 때만 그 id.
  - `markRevoked(b: BrokerId): void`, `clearRevoked(b: BrokerId): void`, `revokedBrokers(): BrokerId[]`, `subscribeRevoked(fn: () => void): () => void`, `useRevokedBrokers(): BrokerId[]`(`useSyncExternalStore`).
  - `reconnectRevoked(): Promise<void>` — 밀려난 증권사마다 `api.reconnectBroker(b)` → 성공하면 `clearRevoked(b)`, 끝나면 `resetAllHoldingsCache()` + `markDataChanged()`.

- [ ] **Step 1: 실패하는 테스트** — `brokerSession.test.ts`:
  - `parseRevoked(409, { code: 'BROKER_TOKEN_REVOKED', broker: 'toss' }) === 'toss'`
  - `parseRevoked(409, { error: 'x' }) === null`, `parseRevoked(502, { code: 'BROKER_TOKEN_REVOKED', broker: 'toss' }) === null`, `parseRevoked(409, { code: 'BROKER_TOKEN_REVOKED', broker: 'nope' }) === null`
  - `markRevoked('toss')` 두 번 → `revokedBrokers()`가 `['toss']`, 구독자 호출은 상태가 바뀐 1회. `clearRevoked('toss')` → `[]`.
- [ ] **Step 2: 실행해 실패 확인** — `npm test -w frontend` → 실패.
- [ ] **Step 3: 구현** — `request()`: `!res.ok`일 때 본문을 읽은 뒤 `parseRevoked`가 id를 주면 `markRevoked`(오류는 지금처럼 던진다 — 호출부 동작 그대로). `RevokedBanner`: `useRevokedBrokers()`가 비면 아무것도 안 그림, 아니면 증권사마다 문구(Global Constraints) + `다시 연결` 버튼(누르는 동안 비활성) — 공용 부품·색 규칙은 `frontend/CLAUDE.md` 따름. `App.tsx`: 메인 영역 맨 위에 배너, `window` `focus` 이벤트에서 `revokedBrokers().length > 0`이면 `reconnectRevoked()`.
  - 자동 새로고침은 따로 멈추지 않는다: 밀려난 동안 라이브러리가 네트워크 없이 즉시 오류를 내므로 1분 주기 호출은 증권사에 닿지 않는다(설계 4절 "자동 새로고침 정지"의 의도 = 증권사 호출·재발급 없음을 이렇게 만족).
- [ ] **Step 4: 검증** — `npm run build && npm run lint && npm run typecheck:test && npm test` → 통과.
- [ ] **Step 5: 실제 확인(사용자와)** — `npm run dev`로 앱을 띄운 상태에서 같은 토스 키로 `backend/brokers`의 `npm run try`(또는 다른 PC)로 토큰을 새로 받게 한다 → 앱 보유 화면이 다음 1분 갱신 때 배너·OS 알림 1회 → `다시 연결`로 복구. 사용자의 실제 키가 필요하므로 사용자에게 진행 여부를 묻고 함께 한다. 화면 캡처는 저장소에 넣지 않는다.
- [ ] **Step 6: 커밋** — `feat(frontend): "다른 기기에서 사용 중" 배너와 다시 연결 — 창 포커스 때도 다시 연결` (매뉴얼 ko/en·노트 포함)
- [ ] **Step 7: PR** — Task 6·7을 한 PR로(동기화 병합 커밋 포함 → merge commit으로 머지). CI 통과 후 **사용자 승인** 받아 머지.

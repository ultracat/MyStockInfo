# backend/brokers — 증권사 연동 모듈

증권사 Open API에 접속해 계좌·보유종목·매매내역·시세·배당 원천 자료를 가져오는 코드. 이 폴더는 **나중에 독립 패키지(다른 앱·CLI·스크립트에서도 쓰는
라이브러리)의 루트가 될 자리**다 — 지금은 `package.json`·워크스페이스·배포 없이 **위치와 의존 방향만 나중 모양 그대로** 맞춰 뒀다(2026-11-30).
사용자에게 보이는 동작은 이 정리로 바뀐 게 없다. 브로커별 상세(인증·Rate Limit·제약·gotcha)는 `backend/notes/`의 각 증권사 노트(`증권사-어댑터.md`·`KB증권.md`·`키움-NH-LS-DB.md`).

```
backend/brokers/
  tsconfig.json   경계 검사 전용(rootDir=src, noEmit)
  src/            index.ts(공개 입구) config.ts(주입) registry.ts types.ts errors.ts tokenManager.ts responseCache.ts …
                  util/(kstDate·logRedact·fetchWithTimeout, 두 번째 입구) toss/ kis/ nh/ kiwoom/ ls/ db/ kb/
  test/           증권사 전용 테스트·fixtures/·helpers.ts(메모리 저장소)
  spec/           공식 명세 스냅샷·watch.json·kis-catalog.json·kis-live 기록
```

## 의존 방향 규칙 두 개 (강제됨 — 경고가 아니라 CI 실패)

1. **brokers는 앱(`backend/src/**`)을 import하지 않는다.** 강제: `backend`의 `build`가 `tsc -p brokers/tsconfig.json`을 먼저 돌린다 —
   `rootDir`가 `src`라 바깥을 import하면 **TS6059**로 빌드가 깨진다. 자격증명·파일 저장소는 앱이 밖에서 넣어 준다(아래 "주입").
2. **앱·앱 테스트·electron은 공개 입구로만 가져온다**: `brokers/src`(=`index.ts`)와 `brokers/src/util`뿐. 강제: `eslint.config.mjs`의
   `no-restricted-imports`(`backend/src`·`backend/test`·`electron/src`). `backend/brokers/test`는 내부 파일을 봐도 되지만 `backend/src`는 못 가져온다(역시 린트).
   - ⚠ **린트는 동적 `import()`·`require()`를 못 본다.** 그렇게 우회하면 경계가 조용히 무너진다 — 쓰지 않는다.
   - **예외: `scripts/**`**(실서버 점검 `*-live-check.cjs`·`spec-watch`·`kis-verify`) — 개발 도구라 `dist/brokers/src/...`를 `requireDist`로 직접 불러 mappers·`responseShape` 같은 내부를 쓴다.
     경계 밖이니 내부 파일을 옮기거나 이름을 바꾸면 이 스크립트들(과 `backend/test/scriptDistPaths.test.ts`)도 같이 본다.

## 공개 입구 두 개

- **`src/index.ts`** — 타입·오류 클래스·`configureBrokers`·`getAdapter`(registry)·`CREDENTIAL_FIELDS`·`withCache`/`invalidateCacheByPrefix`·`invalidateBrokerTokens`와
  증권사별 묶음. 증권사 이름은 **두 방식 다** 된다: `export * as toss from './toss'`(네임스페이스, `toss.fetchTossPrices`) **그리고**
  각 증권사 `index.ts`의 `export *`(평평하게 `fetchTossPrices`). 평평하게도 내보내는 이유: 앱 코드가 예전에 이름으로 바로 가져오던 모양을 유지하려고,
  그리고 이름이 증권사 접두(`fetchToss…`·`fetchKis…`·`nh…`)라 겹치지 않아서다.
  ⚠ **다른 증권사 이름과 겹치는 이름을 내보내면 tsc가 재내보내는 `index.ts`에서 TS2308("Module … has already exported a member named …")로 알려 준다**
  — 빌드가 잡는다. 새 이름을 내보낼 땐 증권사 접두를 붙이고, 그 오류가 나면 이름 충돌이다.
- **`src/util/index.ts`** — `kstDate`·`logRedact`·`fetchWithTimeout`. brokers도 앱도 쓰는 것이라 brokers 쪽에 두고 앱이 가져간다
  (나중 패키지의 `…/brokers/util` 하위 경로). **Electron 로그 가림(`electron/src/redact.ts`)은 `@mystock/backend/dist/brokers/src/util`을 가져온다** —
  로그 모듈이 증권사 어댑터 전체를 불러오지 않게 메인 입구 대신 이쪽이다.
- **증권사별 `index.ts`는 앱이 실제로 쓰는 이름만 내보낸다**(넓히는 건 필요할 때). 앱에서 새 내부 함수가 필요하면 그 증권사 `index.ts`에 한 줄 추가.
- **테스트 전용 export 둘**(앱 코드는 쓰지 않는다 — 소스에 주석): `resetBrokersConfigForTest`(`src/index.ts`, 설정 전 상태로 되돌림)와
  `setNhMaxPagesForTest`(`src/nh/index.ts`). 테스트가 입구를 거치도록 둔 것.

## 주입 — `configureBrokers(deps)` (`src/config.ts`)

brokers는 앱이 시작할 때 **한 번** 넣어 준 것만 쓴다(인스턴스 기반으로 다시 짜지 않았다 — 모듈 단위 함수 구조 유지).
`BrokerDeps` = `credentials`(`get`은 비동기, `has`는 동기 — `isConfigured()`가 동기라서) + `secretStore(fileName)`(토큰, 비동기·암호화 — `read`/`write`/`remove`) +
`cacheStore(fileName, initial)`(KIS 휴장일·해외 상품유형처럼 다시 받으면 되는 캐시, 동기·손상 시 비운 채로).
- ⚠ **설정 전에 증권사 함수를 부르면 `BrokersNotConfiguredError`**(조용한 undefined 아님). `brokerDeps()`는 **함수 안에서** 부른다 — 모듈 로드 시점엔 아직 설정 전이다.
- **앱 쪽 구현·호출 위치**: `backend/src/brokerSetup.ts`의 `ensureBrokersConfigured()`(여러 번 불러도 됨, 저장소는 부를 때마다 새로 만들어 `getDataDir()`를 늦게 부른다).
  불리는 곳 — ① `createApp()` 첫머리(`startServer`와 라우트 테스트 모두 커버) ② `credentials.ts`(토큰 무효화 전) ③ `scripts/lib/live-check.cjs`(실서버 점검 공용부) ④ `backend/test/setup.ts`.
  새 진입점(스크립트 등)이 brokers를 쓰면 **brokers를 require하기 전에** 이걸 부른다.
- ⚠ **토큰·캐시 파일의 이름·위치·암호화 형식은 정리 전과 바이트 단위로 같다**(`<브로커>-token.json` = `tokenFileName(broker)`). 어기면 사용자가 업데이트 뒤 재로그인·
  토큰 재발급을 겪고, 토스는 계정당 토큰 1개라 다른 기기까지 끊긴다. 봉투 형식 검사는 **앱 테스트** `backend/test/brokerStorage.test.ts`가 실제 `SecretJsonStore`로 한다(없애지 않는다).
- **brokers 테스트**: 파일 맨 위에서 `helpers.ts`의 `useMemoryBrokers()`(메모리 저장소로 `configureBrokers`). 같은 파일의 `setTestCredentials`·`clearTestCredentials`
  (앱 `setCredentialFields`/`clearCredential`처럼 값이 **달라졌을 때만** 토큰·캐시 무효화)·`readStoredSecret`·`resetStores`. 앱 코드·`MYSTOCK_DATA_DIR`·`test/setup.ts`에 기대지 않는다.
  증권사 클라이언트와 앱 `sync*`를 같이 보던 테스트는 쪼개 앱 쪽은 `backend/test/`에 있다.

## 앱 쪽에 남은 것 (brokers가 모르는 것)

`BrokerId`는 둘로 나뉜다: brokers는 API 증권사만(`ApiBrokerId` = toss·kis·nh·kiwoom·ls·db·kb), 앱은 `backend/src/brokerIds.ts`의 `BrokerId = ApiBrokerId | 'samsung' | 'mirae'`
(+`isApiBrokerId`·`getBrokerAdapter`(CSV 전용이면 예전 오류 그대로)·`invalidateTokensFor`). `CREDENTIAL_FIELDS`는 `Record<ApiBrokerId,…>`고 설정 API 응답의
`samsung: []`·`mirae: []`는 앱이 채운다. `HoldingPosition.memo`(CSV 전용)는 앱 확장 타입.
로컬 저장소를 건드리는 것은 전부 앱: `backend/src/dividendSync/{toss,kis,nh,kiwoom,ls,db}.ts`(`sync*` — 배당 DB 쓰기), `dividendSyncTypes.ts`,
`cashFlows/{toss,nh}.ts`(계좌 별칭 `accountLabels` 사용), `tossMonthlyClose.ts`(월말 종가 캐시), `rowOwnership.ts`, `knownBrokers.ts`(CSV 전용·KB 하이브리드 정책).
**응답 → 배당 후보 변환(`classify*`·`toHeldShareClass`·`fetch*DividendCandidates`)과 순수 계산(`monthRows`·`CashFlowSummary`)·API 조회는 brokers에 남았다** — 증권사 지식이라서.
- 의도한 동작 차이 하나: 토스·NH 입출금(투자원금) 카드의 **계좌 라벨은 요청마다 조회**한다(브로커 1시간 캐시 밖) — 계좌 별칭을 고치면 바로 보인다.

## 빌드·출력

`backend/tsconfig.json`이 `rootDir "."`, `include ["src","brokers/src"]` → 출력 `backend/dist/src/**`·`backend/dist/brokers/src/**`, `backend/package.json`의 `main`은 `dist/src/index.js`.
brokers는 **Express를 모른다**(2026-12-08) — 오류는 `isBrokerApiError`로 판정만 하고, HTTP 응답(`handleBrokerApiError`)은 앱 `src/routes/brokerApiError.ts`.
`brokers/tsconfig.json`의 `"types": ["node"]`는 지우지 않는다 — 예전엔 `express` 타입이 Node 타입을 딸려 와서 가려져 있었고, 빼면 `console`·`setTimeout`·`Response`를 못 찾는다.
`removeComments`는 같은 tsconfig라 그대로 적용된다(2026-11-26 계좌번호 유출 대응 — **새 폴더에서도 주석이 설치 파일에 안 실린다**; 패키지로 떼어도 유지).
단독 실행 데이터 폴더는 `paths.ts`의 `standaloneDataDir()`가 패키지 루트 기준으로 계산해 **`backend/data`** 그대로다(출력이 `dist/src/`로 내려가도 `dist/data`로 바뀌지 않게).
`dist/…`를 직접 require하는 스크립트(`scripts/lib/live-check.cjs`의 `requireDist` 등)는 `dist/src/…`·`dist/brokers/src/…` 경로를 쓴다.

## 새 증권사 추가 절차

1. `src/<broker>/`에 어댑터 구현(`BrokerAdapter`, `src/types.ts`) — 토큰은 `createTokenManager`, 응답은 `withCache`(키는 `'<브로커>:'` 시작), 외부 요청은 `fetchWithTimeout`, 자격증명·저장소는 `brokerDeps()`(앱 import 금지).
2. `src/registry.ts`에 등록, `src/types.ts`의 `ApiBrokerId`에 추가.
3. `src/credentialFields.ts`에 필드 선언 → 설정 화면 폼이 자동으로 맞춰진다.
4. `src/<broker>/index.ts`에 **앱이 쓰는 이름만** 내보내고 `src/index.ts`에 `export * as <broker>`와 `export *` 한 줄씩(이름에 증권사 접두).
5. 쓰는 API를 `spec/watch.json`에 한 줄 + `npm run spec:update`(생성 타입 `*Spec.gen.ts`는 손으로 안 고침 — CI가 `git diff`로 확인).
6. 앱 쪽: 배당·입출금 동기화가 필요하면 `backend/src/dividendSync/<broker>.ts` 등에(로컬 저장소는 앱), `BrokerId` 쓰는 곳은 `ApiBrokerId`가 자동 포함.

## 나중 패키지화 절차 (지금은 하지 않는다)

1. 이 폴더에 `package.json`(`name`, `main: dist/index.js` — 그에 맞춰 tsconfig를 emit하게) 추가.
2. 루트 `package.json` workspaces에 등록.
3. 앱의 `brokers/src`·`brokers/src/util` import를 패키지 이름(`@…/brokers`, `@…/brokers/util`)으로 바꾼다(린트 규칙의 경로 패턴도 같이). electron `redact.ts`의 `@mystock/backend/dist/brokers/src/util`도.
4. **electron-builder `files`에 복사 매핑 추가** — 루트 `build.files`가 `!node_modules/@mystock/**`를 제외하고 `backend`만 `dist/**`로 넣고 있어서, 새 패키지는 따로 안 넣으면 **패키징본에서만** 빠진다.
5. `removeComments` 유지(설치 파일 주석 금지).
6. 라이선스 결정(지금은 저장소 전체가 AGPL-3.0 + 상업 이중 — 패키지를 따로 공개하면 별도 결정).
7. `scripts/**`의 `dist/brokers/src` 경로와 `spec/` 경로(`spec-watch.cjs`·`kis-verify.cjs`·`ci.yml`·`spec-watch.yml`)도 같이.

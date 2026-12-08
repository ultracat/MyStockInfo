# backend

Express 서버. `@mystock/backend`로 `electron/`에서 직접 `import`되어 Electron 메인
프로세스 안에서 구동된다(별도 프로세스 아님). 단독 실행(`npm run dev`)도 되지만 그때는
`Electron safeStorage`를 못 써서 자격증명이 암호화 없이 저장된다 — dev/테스트 전용 폴백.

상세·경과는 `notes/`에 있다 — 고칠 파일이 속한 주제의 노트를 먼저 읽는다.
이 파일은 지도와 여러 작업에 걸치는 함정만 둔다. 노트 안의 `notes/X.md` 표기는 이 폴더 기준 경로다.

## 노트 목록

| 주제 | 문서 | 언제 읽나 |
|---|---|---|
| 진입점·비밀 저장소·JsonStore·토큰 관리 | [notes/기반-진입점.md](notes/기반-진입점.md) | `index.ts`·`server.ts`·`secureStorage.ts`·`credentials.ts`·`secretJsonStore.ts`·`jsonStore.ts`·`paths.ts`·`tokenManager.ts`·`logRedact.ts`를 고칠 때, 키체인 함수에 `await`를 붙일 때 |
| 증권사 어댑터 공통·토스·KIS(국내·해외)·라우트 | [notes/증권사-어댑터.md](notes/증권사-어댑터.md) | `brokers/src/` 공통(`types`·`responseCache`·`fetchWithTimeout`·`kstDate`·`registry`·`knownBrokers`·`credentialFields`·`rateLimiter`), `toss/`·`kis/` 클라이언트, Express 5·TypeScript 버전, 라우트 오류 처리 |
| KB증권 Open API·계좌별 예수금 | [notes/KB증권.md](notes/KB증권.md) | `kb/kbClient.ts`·`routes/kb.ts`, KB 동기화, 예수금 타일 |
| 키움·NH·LS·DB증권 | [notes/키움-NH-LS-DB.md](notes/키움-NH-LS-DB.md) | `brokers/src/kiwoom/`·`nh/`·`ls/`·`db/`·`xingFamily.ts`, 해당 `routes/*Reports.ts`, 모의투자 |
| 로컬 저장소·write-through·CSV 가져오기 | [notes/로컬저장소-CSV.md](notes/로컬저장소-CSV.md) | `db/holdingsStore.ts`·`db/tradesStore.ts`, `routes/holdings*.ts`·`trades*.ts`, 가져오기, 행 소유권(`rowOwnership.ts`) |
| 배당 기록·동기화·다가오는 배당·KIS 공식 실현손익 | [notes/배당.md](notes/배당.md) | `db/dividends.ts`, `dividendSync/`, `upcomingDividends.ts`, `routes/kisReports.ts`, 휴장일 달력 |
| 토스 투자원금·시장 정보·자산 스냅샷·월별 종가 | [notes/시장정보-부가기능.md](notes/시장정보-부가기능.md) | `cashFlows/toss.ts`, `marketInsights.ts`·`routes/marketInfo.ts`(섹터 포함), `portfolioSnapshots`, `fetchTossMonthlyClosePrices`·`monthlyCloseCache.ts` |
| 계좌 별칭·세금 유형 | [notes/계좌-별칭-세금유형.md](notes/계좌-별칭-세금유형.md) | `db/accountLabels.ts`·`db/accountTaxTypes.ts`, 표시용 계좌번호 |
| 종목 링크·관심종목·종목명 자동조회 | [notes/종목-관심종목-종목명.md](notes/종목-관심종목-종목명.md) | `db/stockLinks.ts`·`db/watchlist.ts`·`db/stockNames.ts`·`stockNameResolver.ts`·`routes/stockInfo.ts`, 일봉·등락률 |
| 환율(토스·수출입은행·월평균) | [notes/환율.md](notes/환율.md) | `exchangeRateResolver.ts`, `fx/*`(인증키·캐시·월평균) |
| Google Sheets 연동 | [notes/Google-Sheets.md](notes/Google-Sheets.md) | `src/google/*`, `routes/google.ts`, OAuth·재로그인·전체 교체 가져오기 |
| 백업/복원·자동 로컬 백업 | [notes/백업.md](notes/백업.md) | `backup.ts`·`backupCrypto.ts`·`autoBackup.ts`·`routes/backup.ts`, 새 데이터 파일·비밀 파일을 만들 때 |
| 계획·알림·보고서 PDF·새 버전 알림·앱 정보 | [notes/계획-알림-앱정보.md](notes/계획-알림-앱정보.md) | `db/planner.ts`·`alerts.ts`·`dividendSyncAll.ts`·`routes/report.ts`·`updateCheck.ts`·`routes/about.ts`·`generate-app-info.cjs` |
| 검증·명세 감시·자동 테스트 | [notes/검증-명세감시-테스트.md](notes/검증-명세감시-테스트.md) | `spec:*`·`kis:*`·`check:*` 스크립트, `brokers/spec/`, `test/`·`brokers/test/`, CI |

## 파일 지도

앱 코드는 `backend/src/`, 증권사 코드는 `backend/brokers/src/`(앱 코드를 import하지 않음 — `brokers/CLAUDE.md`).

- `src/index.ts` — `startServer(port = 4317, apiToken?)`, listen `'error'` 처리, 백업·알림 일정 시작.
- `src/server.ts` — `createApp({ apiToken })`: 라우터 등록, `/api/*` Bearer 토큰 검사, CORS, 마지막 오류 처리기, `express.json` 20mb.
- `src/secureStorage.ts` — 키체인 봉투(`sealJson`/`openJson`)와 `getSecureStorageState`의 단일 소스.
- `src/credentials.ts` — 증권사 키(`hasCredential` 안 던짐 / `getCredentialFields` 복호화).
- `src/secretJsonStore.ts` — 증권사 접속 토큰(`<브로커>-token.json`) 봉투 저장소, `src/sealedValueStore.ts` — 사용자 입력 키(환율 키·Google 클라이언트).
- `src/jsonStore.ts` — `JsonStore<T>`(atomic write, 손상 격리, 메모리 캐시). `src/paths.ts` — `getDataDir()`.
- `src/routes/` — 라우트. `asyncRoute.ts`, `brokerApiError.ts`(`handleBrokerApiError`), `importResult.ts`.
- `src/db/` — 로컬 저장소(보유·매매·배당·별칭·세금 유형·링크·관심종목·종목명 SQLite·스냅샷·planner·월별 종가 캐시).
- `src/rowOwnership.ts` — 가져오기가 건드리면 안 되는 API·동기화 행 판정.
- `src/dividendSync/`, `src/dividendSyncAll.ts`, `src/upcomingDividends.ts`, `src/krMarketCalendar.ts`·`src/usMarketCalendar.ts` — 배당.
- `src/stockNameResolver.ts`, `src/exchangeRateResolver.ts`, `src/fx/` — 종목명·현재가·환율 폴백.
- `src/google/` — Sheets 연동. `src/backup.ts`·`backupCrypto.ts`·`autoBackup.ts` — 백업. `src/alerts.ts` — OS 알림. `src/updateCheck.ts` — 새 버전 확인.
- `brokers/src/types.ts`·`registry.ts`·`knownBrokers.ts`·`credentialFields.ts` — 어댑터 계약·등록·증권사 id 단일 소스·설정 폼 필드.
- `brokers/src/responseCache.ts`·`rateLimiter.ts`·`tokenManager.ts` — 캐시·속도 제한·토큰 발급(전 증권사 공용).
- `brokers/src/util/` — `fetchWithTimeout.ts`·`kstDate.ts`·`logRedact.ts`.
- `brokers/src/<증권사>/` — `toss`·`kis`(진입 파일 `tossClient.ts`·`kisClient.ts`는 다시 내보내기만)·`kb`·`nh`·`kiwoom`·`ls`·`db`(+공용 `xingFamily.ts`).
- `brokers/spec/` — 명세 감시 목록·스냅샷, `*Spec.gen.ts`·`liveFields.gen.ts`는 생성물.
- `test/`(앱)·`brokers/test/`(증권사) — `node:test` + `tsx --test`.

## ⚠ 여러 작업에 걸치는 함정

**비동기·키체인**
- 키체인을 거치는 함수는 전부 **async**(safeStorage 비동기 API만, 2026-11-16) — `getCredentialFields`·`SecretJsonStore.read/write`·`SealedValueStore`·`getKisAccountId` 등.
- ⚠ **`await` 빠뜨림은 타입 검사로 안 잡힌다** — `x() !== null`, `res.json({ configured: f() })`, `try { setX() } catch`가 조용히 틀린다. 새로 부를 땐 `await` 확인(린트 `no-floating-promises`가 일부 잡음).
- Electron 안인데 안전한 암호화가 없으면(키링 없는 Linux의 `basic_text` 포함) **저장을 거부한다**(409). 평문 저장은 Electron 밖에서만.

**저장소**
- `JsonStore.read()` 결과는 캐시와 공유되는 객체 — **제자리 수정 금지**, 새 배열/객체로 `write`/`update`.
- 손상 파일은 격리 후 읽기·쓰기를 막는다(기본 `onCorrupt: 'block'`). **새 저장소가 캐시면 `{ onCorrupt: 'reset' }`**.
- 데이터 폴더 0700, `JsonStore` 파일 0600(2026-11-16).
- 토큰 파일을 직접 `JSON.parse`하지 말 것 — `SecretJsonStore`(테스트는 `readSecretJson`/`readStoredSecret`).
- 새 브로커 토큰은 **`<브로커>-token.json` 이름 + `SecretJsonStore`** — 백업이 이름 규칙으로 뺀다.

**외부 요청·로그**
- 새 외부 요청은 `fetch` 대신 **`fetchWithTimeout`**(2026-11-26 — 날 `fetch(`가 남아 있지 않다). 큰 다운로드엔 쓰지 않음.
- 증권사 응답을 로그에 남길 땐 **`shapeForLog`/`redactText`** — `JSON.stringify(raw)` 금지(2026-11-16). 502·500 응답 문장도 `redactText`.
- 한국 날짜는 **`brokers/src/util/kstDate.ts`에서만** — `getDate`/`getDay`·인라인 `+9*3600_000` 금지(2026-11-26). 예외: `autoBackup.ts`의 파일 이름.

**토큰·캐시**
- 브로커 토큰은 전부 **`createTokenManager`** 하나로(2026-11-26) — 동시 발급 공유, `getToken(staleToken)`으로 한 번만 재시도, `keyHash`로 키 변경 감지. 새 브로커도 이걸 쓴다.
- `withCache` 키는 **반드시 `'<브로커>:'`로 시작** — 자격증명이 바뀌면 `invalidateCacheByPrefix`로 버린다.
- 실패·일부만 성공한 결과를 긴 TTL로 캐시하지 말 것(`ttlMs` 함수·0 이하 = 캐시 안 함).
- KIS 토큰은 1일 1회 발급 제한(`EGW00133`), NH는 재발급마다 계좌주 보안 알림, 토스는 계정당 토큰 1개(재발급 시 이전 토큰 무효) — 불필요한 재발급을 만들지 않는다.

**숫자·응답 해석**
- 토스 금액/수량/비율은 **문자열** — 클라이언트 경계에서 `toNum()`/`parsePrice()`로 number로(문자열 `+` 접합 사고 전례).
- KIS는 **`msg_cd` 체크가 `res.ok`보다 먼저**(레이트리밋을 HTTP 500으로도 보냄).
- 연속조회는 페이지 상한(200)에 닿으면 **던진다**(토스·KIS·NH·키움, 토스·KIS는 같은 키 반복도) — 잘린 목록으로 배당 기록을 통째 교체하지 않게.
- 토스 일봉을 새로 부를 땐 **`adjusted=false`**(실제 가격, 2026-11-19).

**저장·동기화 규칙**
- 일부 시장만 실패한 조회는 `failedMarkets`를 싣고 `replaceSnapshot(..., { keepMarkets })` — 실패를 삭제로 바꾸지 않는다.
- 모의투자 계좌(NH 03)는 write-through·배당 동기화·원금·실현손익에서 뺀다.
- 행 소유권: API·동기화 계좌 행은 CSV·Sheets 가져오기가 건너뛴다(`skipped`). 배당은 `isDividendSyncOwned`(증권사 단위, KIS·LS는 원화만).
- 배당 `amount`는 **세후**, `tax`는 원천징수(세전 = 합). ISA·연금저축·IRP는 세후 = 세전, 세금 0(`isTaxDeferredAccount`).
- `replaceSyncedDividends`는 0건 응답이면 기존 기록을 지우지 않는다.
- Sheets 가져오기는 실패 행이 하나라도 있으면 아무것도 바꾸지 않는다(`aborted: true`).
- 보유종목 CSV의 `lastPrice`/`marketValue`는 API 시세 우선, `profitLossAmount`/`profitLossRate`는 항상 다시 계산(CSV 값 무시).

**Express·TypeScript**
- **Express 5**(2026-11-26): 빈 `req.body`는 `server.ts`가 `{}`로 맞춤, 경로 문법 변경(`/*splat`, `{/:x}`).
- **TypeScript 6.0에 머문다**(7.0은 `typescript-eslint` 미지원, Dependabot이 `>=6.1.0` 막음). 올릴 땐 `rm -rf node_modules && npm ci`로 peer 충돌 먼저.

**테스트**
- **`test/setup.ts`를 각 테스트 파일에서 가장 먼저 import** — 안 그러면 `backend/data/` 실데이터에 쓴다.
- 테스트는 Electron 밖이라 `sealJson`이 평문 봉투 — 예전 형식 백업은 `{ data, encrypted: true }`를 직접 만든다.
- 증권사 테스트(`brokers/test/`)는 앱 코드를 import하지 않는다.

## 건드리지 말 것 / 하지 않기로 한 것

- **KB증권은 `registry.ts`에 등록하지 않는다** — 앱키가 계좌 하나에 고정돼 `BrokerAdapter`에 안 맞음, `routes/kb.ts`가 `kbClient.ts`를 직접 쓰는 동기화만. KB 예수금·배당은 연동하지 않는다.
- 계좌별 예수금은 API 증권사만 — CSV 전용 증권사용 별도 저장소·가져오기를 만들지 않는다(2026-08-19 사용자 결정).
- KIS 해외 현재가 대체는 하지 않는다(거래소 코드를 추측하지 않음). KIS 해외 배당은 계좌 기준 API가 없어 수동.
- 자동 업데이트 설치는 하지 않는다(코드 서명 없음) — 새 버전 **알림만**.
- 명세 자동 업데이트 PR은 **앱 코드를 고치지 않는다**, 실행 중 필드를 추측해 바꿔 읽지 않는다.
- 생성물(`*Spec.gen.ts`, `liveFields.gen.ts`, `src/generated/appInfo.ts`)은 손으로 고치지 않는다.
- 로컬 DB의 토스 `accountSeq`를 실제 계좌번호로 바꾸지 않는다 — 표시·내보내기 때만 변환.
- 세법 한도 기본값은 2025년 확정치 — 개정안을 기본값으로 넣지 않는다.
- 네이티브 addon 의존성 금지(`asar: true` + `npmRebuild: false` 전제) — 종목명 캐시는 `node:sqlite`, zip은 `adm-zip`.
- 증권사 공식 Python 라이브러리를 들이지 않는다 — TS로 직접 구현하고 공식 명세를 정본으로 감시.

## 함께 고쳐야 하는 곳

- 새 증권사(API): 어댑터 + `registry.ts` + `credentialFields.ts`(+전용 리미터) + `knownBrokers.ts` + `createTokenManager` + `spec/watch.json` 한 줄 + `npm run spec:update`. 절차는 `brokers/CLAUDE.md`.
- 새 증권사(CSV 전용): `knownBrokers.ts` 한 줄.
- 새 API(TR)를 쓰기 시작하면 `spec/watch.json`에 한 줄 + `npm run spec:update`(`specCoverage.test.ts`가 검사).
- 새 프론트 `fetch` 경로는 `AUTH_HEADER`를 꼭 싣는다(`request<T>` 밖의 `downloadBackup`처럼).
- 보유종목 Sheets 헤더(`sheetSchemas.ts`의 `HOLDINGS_SHEET_HEADER` 등)와 프론트 `HOLDINGS_CSV_HEADER`의 컬럼 이름·순서를 같이 맞춘다.
- 새 비밀 파일 → `backup.ts`의 `KEYCHAIN_FILES`·`secrets.enc.json` 처리. 새 데이터 파일은 `SAFE_FILENAME_RE`면 자동으로 백업된다.
- 새 런타임 의존성 → 루트 `package.json`에도 같은 버전(electron-builder 패키징 대상).
- 앱 버전은 루트 `version.json` 하나만.
- `upcoming-dividends.json` 저장 형식을 바꾸면 `SNAPSHOT_VERSION`을 올린다.
- 해마다 6월쯤 다음 해 월력요항이 나오면 `src/krMarketCalendar.ts`에 한 해를 더한다.

## 다시 빌드·다시 시작

- `tsconfig.json`의 `include`는 `src`·`brokers/src`뿐 — 테스트 타입 검사는 `npm run typecheck:test`.
- 백업 복원 뒤엔 앱을 다시 시작한다(열린 `stockNames.sqlite` 핸들) — 패키징본은 `requestRestart`, dev는 넘기지 않는다.
- 실서버 점검 `check:<증권사>`(`-- --record`로 응답 모양 기록)는 Electron으로 돈다. `check:toss`는 앱이 떠 있으면 시작하지 않는다(토큰 1개).
- 키움·LS·DB는 실키로 한 번도 호출하지 않았다 — 키를 받으면 `check:<증권사> -- --record`부터.

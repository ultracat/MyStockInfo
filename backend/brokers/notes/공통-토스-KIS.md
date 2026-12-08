# 공통 모듈·토스증권·한국투자증권(국내·미국)

한국어 | [English](공통-토스-KIS.en.md)

> 이 패키지의 증권사 지식 노트. 지도·함정 요약은 [../CLAUDE.md](../CLAUDE.md).

## 공통 (`src/`)

- `types.ts` — `BrokerAdapter`(`isConfigured`, `listAccounts`, `getPortfolio`, 선택적 `getExchangeRate`/`getTradeHistory`), `FetchOpts.forceRefresh`, `ApiBrokerId`.
- `registry.ts` — `getAdapter`. **KB증권은 여기 없다** — 앱키가 계좌 하나에 고정돼 여러 계좌를 넘겨받는 `listAccounts`/`getPortfolio(accountId)` 구조에 안 맞아서
  `kb/kbClient.ts`를 직접 쓴다(`notes/KB증권.md`).
- `credentialFields.ts` — 증권사별 자격증명 필드 명세(`CREDENTIAL_FIELDS`). 쓰는 쪽이 이걸 읽어 입력 폼을 만들 수 있다. `secret`은 입력란 가림 여부,
  `kind: 'account'`는 "비밀은 아니지만 계좌를 식별하는 값"(계좌번호) 표시.
- `responseCache.ts` — `withCache(key, ttlMs, fetcher, opts)`: 기본 5초 TTL(보유종목·예수금·현재 환율과 토스·LS 계좌 목록은 30초 `PORTFOLIO_TTL_MS`, NH 계좌 목록 10분·키움 계좌번호 1시간, 시세·부가 조회 일부는 따로 정함) +
  **진행 중인 요청 공유**(같은 키로 거의 동시에 온 호출은 하나만 실제로 요청). 화면 프레임워크의 이중 실행 같은 중복 호출이 증권사 속도 제한과 무관해 보이는
  오류(토스 `account-not-found` 등)로 새지 않게 하는 장치 — 새 클라이언트도 이걸로 감싼다.
  - 진행 중 항목 삭제·캐시 쓰기는 **지금 진행 중인 요청이 자기일 때만**(`forceRefresh`가 끼어들면 먼저 시작한 요청의 늦은 결과가 새 값을 덮던 경합).
  - 키는 **반드시 `'<증권사>:'`로 시작** — 자격증명이 바뀌면 `invalidateCacheByPrefix`로 버린다.
  - `ttlMs`는 값을 보고 정하는 함수도 되고 0 이하면 캐시하지 않는다 — 실패·일부만 성공한 결과를 긴 TTL로 캐시하지 말 것.
- `rateLimiter.ts` — `RateLimiter`(직렬 스케줄링 + `learnFromHeaders` 자가 보정 + `penalizeUntil`), `withRateLimitRetry`.
- `tokenManager.ts` — `createTokenManager`: 동시 발급 공유, `getToken(staleToken)`으로 한 번만 재시도, `keyHash`로 키 변경 감지. **새 증권사도 이걸 쓴다.**
  토큰은 `configureBrokers`로 받은 `secretStore('<증권사>-token.json')`에 둔다(토스만 메모리).
- `util/fetchWithTimeout.ts` — **새 외부 요청은 `fetch` 대신 이걸 쓴다.** 기본 15초, 호출부 signal과 `AbortSignal.any`로 합치고 **본문까지** 제한 시간 안에 읽어
  같은 상태·헤더의 Response로 돌려준다(헤더 뒤 본문이 멈추는 경우도 끊음 — JSON API 전용, 큰 다운로드엔 쓰지 않음). 시간 초과는 `FetchTimeoutError`(status 0,
  **메시지에 URL 없음** — NH 토큰 요청은 쿼리에 앱키가 있다). 매번 `globalThis.fetch`를 불러 테스트 가짜 서버가 그대로 통한다(`setDefaultFetchTimeoutForTest`).
  제한이 없던 때는 토큰 발급이 걸리면 그 증권사 요청 전체가 수 분 멈췄다.
- `util/kstDate.ts` — 한국 날짜·시각(`kstToday`·`kstTodayCompact`·`kstHour`·`kstWeekday`·`kstMinuteOfDay`·`kstMonthsAgo`·`addDays`·`weekdayOf`·`daysInMonth`·`compactYmd`).
  **한국 날짜는 여기서만** — `getDate`/`getDay`(OS 시간대 — 해외 시간대 PC면 하루 어긋남)나 인라인 `+9*3600_000`을 쓰지 않는다.
- `util/logRedact.ts` — 증권사 응답을 로그에 남길 땐 `shapeForLog`/`redactText`(원문 본문에 계좌번호가 섞일 수 있다). `JSON.stringify(raw)`를 로그에 쓰지 않는다.
- `errors.ts` — 오류 클래스와 `isBrokerApiError`. 이 패키지는 HTTP 프레임워크를 모른다 — 오류를 HTTP 응답으로 바꾸는 일은 쓰는 쪽.
- **TypeScript 6.0에 머문다** — 7.0은 Go로 다시 짠 컴파일러라 JS API가 없고, 타입 기반 lint 규칙을 돌리는 `typescript-eslint`가 `typescript <6.1.0`만 지원한다
  (Dependabot이 `>=6.1.0`을 막아 둠). `openapi-typescript`(spec:types)는 peer가 `typescript ^5`라 이 저장소의 `package.json`에 `overrides`를 둬서 프로젝트 TypeScript를 쓰게 한다 —
  없으면 깨끗한 `npm ci`가 ERESOLVE로 실패한다(이 패키지를 설치하는 쪽과는 무관한 개발 의존성 문제). 올릴 땐 `rm -rf node_modules && npm ci`로 peer 충돌을 먼저 본다.
  같은 소스·같은 TypeScript면 같은 `dist`가 나와야 한다(배포본과 바이트 비교의 전제) — 버전은 정확히 고정한다.

## 진입 파일 나누기

`toss/tossClient.ts`·`kis/kisClient.ts`는 **다시 내보내기만 하는 진입 파일**이다(둘 다 1,000줄 안팎이라 나눴다). 실제 코드는 같은 폴더의
`tossCore`(응답 타입·숫자 변환·토큰·요청)·`tossAccount`·`tossMarketInfo`·`tossOrders`·`tossQuotes`·`tossMonthlyClose`·`tossNames`,
`kisCore`(기본 URL·속도 제한·토큰 파일 캐시·`kisGet`)·`kisDomestic`·`kisStockDetail`·`kisOverseas`에 있다. 토큰 캐시 같은 모듈 상태는 각 `*Core.ts` 한 곳.
새 함수는 맞는 파일에 두고 진입 파일엔 손대지 않는다(`export *`라 자동으로 나간다).

## 토스증권 (`src/toss/`)

- OAuth2 client_credentials. **클라이언트(계정)당 유효 토큰이 하나** — 새로 받으면 같은 키를 쓰던 다른 프로그램의 토큰이 무효가 된다. 토큰은 메모리에만 둔다.
  발급 응답이 JSON이 아니거나 `access_token`이 없으면 `TossApiError`로 던진다(빈 토큰을 저장해 이어지는 요청이 전부 401이 되지 않게).
- **금액·수량·비율 필드는 전부 문자열**(`{type:"string",format:"decimal"}`, 공식 OpenAPI) — `toNum()`/`parsePrice()`가 클라이언트 경계에서 number로 바꾸므로
  그 밖 코드는 진짜 number를 받는다. 문자열이 새면 `+`가 문자열 접합을 해 조용히 깨진다(실제 있었던 일).
- 속도 제한은 `rateLimitGroups.ts`(엔드포인트 묶음별 tps, `X-RateLimit-*` 헤더로 보정 — ASSET 5tps=보유종목, ORDER_HISTORY 5tps=매매내역, ACCOUNT 1tps).
- 매매내역은 `status=CLOSED` 커서 페이지네이션 후 `filledQuantity > 0`만. `TradeRecord.name`은 항상 `null`(Order 스키마에 없음 — 쓰는 쪽이 심볼로 대신 표시).
- 일봉은 **`adjusted=false`**(실제 거래 가격)로 부른다.
- 연속조회가 같은 커서를 반복하거나 페이지 상한(200)에 닿으면 **던진다** — 잘린 목록으로 배당 기록 같은 것을 통째로 교체하지 않게.

## 한국투자증권 국내 (`src/kis/`)

- 토큰 발급은 JSON 바디(토스와 다름). 오류는 HTTP 상태가 아니라 바디의 `rt_cd`/`msg_cd`로 판단한다.
  발급 응답이 JSON이 아니거나 `access_token`이 없으면 `KisApiError`로 던진다.
- **토큰 만료는 401뿐 아니라 HTTP 200 + `msg_cd` `EGW00123`으로도 온다**(공식 예제 `legacy/rest/current_price_samle.py`가 이 코드로 재발급) — 401처럼 보고
  호출마다 한 번만 다시 받아 재시도한다. 저장된 토큰이 만료 시각 전에 무효가 돼도 만료 시각까지 계속 실패하지 않게.
- **`msg_cd` 검사가 `res.ok` 검사보다 먼저** — KIS는 EGW00201/EGW00215(속도 제한)를 문서상 HTTP 200 바디로 보낸다지만 부하 때 **HTTP 500으로도** 보낸다(실측).
  `res.ok`를 먼저 보면 재시도에 닿기 전에 던져 리미터가 무력화된다.
- 리미터 두 개: `kisLimiter`(4tps, 토큰·잔고 공용), `kisDailyCcldLimiter`(1tps, 매매내역 전용 — 잔고보다 속도 제한에 훨씬 잘 걸린다).
- 토큰은 `kis-token.json`(secretStore)에 영속화 — 재시작마다 다시 받으면 **발급 1분에 1회 제한(`EGW00133`)**에 걸리고, KIS는 유효기간(약 24시간) 안의 잦은 재발급을 자제하라고 안내한다.
- 계좌 목록 조회 API가 없어 CANO(8자리)·상품코드(2자리)를 자격증명으로 받는다. 실전투자만 지원.
- 매매내역(`inquire-daily-ccld`)은 조회 기간이 3개월 이내/이전이냐에 따라 TR_ID가 다르고(`TTTC0081R`/`CTSC9215R`) 연속조회(`tr_cont`+`ctx_area_*`)가 필요해서,
  `kisGet`이 `limiter`/`maxRetries`를 받아 TR별로 다른 페이싱·재시도 예산(기본 3회, 이 TR은 5회 + 1/2/4/8/16초 백오프)을 쓴다.
- 국내 체결 id는 `{ord_dt}-{odno}`(`kisDomesticTradeId`) — 주문번호가 영업일마다 새로 매겨져 `odno`만으로는 다른 날 체결끼리 겹친다(실측: 다음 거래일 번호가
  전날 최댓값보다 작아지는 날이 흔하다).
- 연속조회가 이미 받은 `ctx_area_nk*`로 되돌아오거나 `MAX_PAGES`(200)에 닿으면 **던진다**(권리현황·실현손익·체결·해외) — 권리현황은 배당 원천이라 잘리면 안 된다.

## 한국투자증권 해외(미국) (`kisOverseas.ts`, `kisAdapter.ts`)

**⚠ 실데이터 미검증** — 요청 형식(`rt_cd 0`, 빈 결과)까지만 확인했다. 필드는 공식 예제 `examples_llm/overseas_stock/*`의 COLUMN_MAPPING 그대로 — 해외 거래가
있는 계좌로 `check:kis -- --record`를 돌려 확인할 것.
- **미국(USD)만** — 거래소 `NASD`(=미국 전체), 다른 통화 줄은 걸러낸다.
- 잔고: 체결기준현재잔고(`CTRP6504R`, `WCRC_FRCR_DVSN_CD=02` 외화, `NATN_CD=840`) — output1 보유(`cblc_qty13`·`avg_unpr3`·`ovrs_now_pric1`·`frcr_pchs_amt`·
  `frcr_evlu_amt2`·`evlu_pfls_amt2`·`evlu_pfls_rt1`), output2의 USD 줄 `frcr_dncl_amt_2`가 달러 예수금. `TTTS3012R`(잔고)는 예수금이 없어 안 쓴다.
- 체결: 주문체결내역(`TTTS3035R`, `PDNO=%`, `CCLD_NCCS_DVSN=01` 체결만, `FK200/NK200` 연속조회, 1tps). 날짜는 현지 주문일. id는 `ovrs-{ord_dt}-{odno}`(국내와 안 겹치게).
- `kisAdapter`는 국내와 **독립**으로 부른다 — 해외가 실패해도 국내 보유·매매내역은 그대로(경고 로그만). 해외 보유가 있으면 `totalXxxUsd`가 채워지고 없으면 null.
- 해외 배당은 계좌 기준 API가 없다.

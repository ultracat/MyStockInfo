# backend — 로컬 저장소·write-through·CSV 가져오기

> backend/CLAUDE.md에서 옮긴 상세. 요약·함정은 [../CLAUDE.md](../CLAUDE.md).

## 로컬 저장소 + write-through 동기화

보유종목(`src/db/holdingsStore.ts`, `holdings.json`)과 매매내역(`src/db/tradesStore.ts`,
`trades.json`)은 삼성증권/미래에셋증권처럼 API 연동이 없는 브로커의 데이터를 다루기
위해 만든 로컬 저장소다 — `dividends.ts`/`JsonStore` 패턴 그대로. `core/routes/brokers.ts`(`/holdings/:broker/:accountId`)/`routes/trades.ts`는
실시간 조회가 성공할 때마다(브로커 무관) 이 저장소도 같이 갱신한다(write-through, 저장
실패는 try/catch로 삼켜서 라이브 응답을 막지 않음) — 그래서 API 연동 브로커도 로컬에
최신 상태가 항상 반영돼 있다. 보유종목은 `replaceSnapshot`(해당 broker+accountId의 기존
행을 통째로 교체 — "현재 상태" 스냅샷이라 히스토리가 아님)을, 매매내역은
`upsertTrades`(브로커 `id` 기준 upsert — 누적 히스토리라 반복 조회에도 중복 안 쌓임)를
쓴다. CSV 가져오기(아래)는 보유종목이 `replaceHoldingsFromImport`, 매매내역이
`upsertFromImport`로 별도 경로를 쓴다 — 보유종목은 실시간 동기화와 마찬가지로 CSV에
등장한 (broker,accountId)를 통째로 덮어쓰고(같은 CSV를 다시 가져와도 안 쌓임), 매매내역은
누적 히스토리라 `id` 기준 upsert로 남긴다.
**일부 시장만 실패한 조회**: 어댑터는 해외 잔고만 실패하면 국내만 돌려주되 `PortfolioOverview.failedMarkets: ['US']`를 붙이고(KIS·NH·LS·DB),
`core/routes/brokers.ts`(`/holdings/:broker/:accountId`)가 `replaceSnapshot(..., { keepMarkets })`로 그 시장의 저장 행은 그대로 둔다 — 예전엔 통째 교체가 실패를 **삭제**로 바꿔
다가오는 배당·알림·내보내기에서 미국 보유가 빠졌다. 실패를 격리하는 조회를 통째 교체 저장에 쓸 땐 항상 이런 표시를 같이 싣는다.
**KB증권**은 이 write-through를 `routes/kb.ts`의 동기화 라우트가 호출될 때 한다는
점만 다르고(프론트가 보유종목/매매내역 화면 진입 시 자동으로 이 라우트를 호출한다
— "KB증권 Open API" 절(notes/KB증권.md) 참고), 쓰는 함수(`replaceSnapshot`/`upsertTrades`)는 동일하다.

**`replaceSnapshot`은 내용이 전과 같으면 디스크 쓰기 자체를 건너뛴다.** 보유종목
화면은 `PORTFOLIO_TTL_MS`(30초) 캐시 때문에 짧은 시간 안에 화면을 오가면 같은
포지션 데이터로 이 함수가 반복 호출되는데, `getPortfolio`가 돌려주는 `positions`를
매번 `.map()`으로 새 배열/객체로 바꾸므로 참조 비교로는 "같은 데이터"를 못 거른다
— `sameHoldingsIgnoringUpdatedAt`이 `updatedAt`을 뺀 내용을 직접 비교해서, 같으면
`store().write()` 자체를 안 부른다(Electron 메인 프로세스에서 매번 전체 파일을
다시 stringify+쓰기 하는 비용을 줄임). 키 순서가 항상 같은 같은 코드에서 만든
객체끼리의 비교라 `JSON.stringify` 비교로 충분하다 — 혹시 순서가 달라지는 입력이
들어와도 "달라졌다"고 오판해 다시 쓰는 쪽으로만 안전하게 어긋난다.

따라서 **`updatedAt`은 "마지막으로 받은 시각"이 아니라 "마지막으로 바뀐 시각"**이다. 받은 시각이 필요하면 `holdingFetchTimes()`를 쓴다
(값이 그대로인 조회를 `holdings-fetched.json`에 10분에 한 번까지 적는다 — notes/Google-Sheets.md "holdingsFetchedAt").

**모의투자 계좌(NH 계좌구분 03)는 write-through하지 않는다**(`adapter.isPaperAccount?.(accountId)`) — 로컬 저장소는
다가오는 배당 예상·실현손익·세금 계산·CSV 내보내기가 "실제 보유·체결"로 읽는다. "NH투자증권(나무)" 절(notes/키움-NH-LS-DB.md).

`GET /api/holdings-store`, `GET /api/trades-store`(둘 다 `?broker=&accountId=` 필터)로
저장된 걸 조회한다 — CSV 전체 내보내기와 CSV 전용 브로커(실시간 조회가 안 되는)의 데이터
확인용.

## 매매의 증권사 결제일 `settlementDate`·체결 시각 `filledAt` (2026-12-31)

`trades.json`의 선택 항목(지금은 토스만) — 양도세 신고 자료가 결제일과 같은 날 순서에 쓴다. `filledAt`은 응답에 있던 글자 그대로이고 `executedAt`(날짜)의 뜻은 바뀌지 않는다. `filledAt: null`은 "물었는데 없었다", 항목이 없으면 "이 칸이 생기기 전에 받았다"이다. **CSV·시트·휴대폰 파일에는 칸을 넣지 않았다**: 휴대폰은 `TRADES_SHEET_HEADER`의 칸이 모두 있어야 탭을 읽어서, 칸을 더하면 새 앱이 옛 시트를 못 읽는다.
대신 `keepBrokerTimes`(db/tradesStore.ts)가 같은 id이고 종목·매매·수량·단가·날짜가 같은 행의 저장된 값을 이어받는다(가져오기·시트 교체·수정·값 없이 온 조회). 데이터 백업은 파일을 그대로 담아 남는다.
비운 앱에 CSV만 가져오면 값이 없다 — 토스 매매내역을 다시 열면 채워진다.

## CSV 가져오기 (배당금/보유종목/매매내역 공통 패턴)

세 `POST .../import` 라우트(`routes/dividends.ts`, `routes/holdingsStore.ts`,
`routes/tradesStore.ts`) 모두 `{ records: [...] }`를 받아 행별로 검증하고, 실패해도
나머지는 계속 저장한 뒤 `{ added, failed: [{row, error}], skipped }`로 응답한다
(`routes/importResult.ts` — 수동 작성 CSV라 오타가 흔해서, 몇백 건 중 실패한 몇 건만
골라 고칠 수 있게).

**행 소유권(`src/rowOwnership.ts`의 `loadSyncOwnership()` — KB 연동 계좌 id를 한 번 비동기로 읽고 행마다 쓰는 동기 판정 함수를 돌려준다)**: 토스/KIS의 모든 계좌와 KB 연동
계좌 하나는 **실시간 조회·동기화만 쓴다** — 보유종목/매매내역 가져오기(CSV·Sheets
둘 다)는 그 행을 이름/시세 조회 전에 걸러 `skipped`로 세고 쓰지 않는다(실패 아님 —
내보낸 파일을 그대로 다시 가져오면 늘 생긴다). 수동 입력 브로커(삼성/미래에셋)와 KB의
나머지 계좌만 가져오기가 쓴다. 이 구분이 없던 때 같은 체결이 import UUID와 브로커 id로
두 번 저장되거나(2026-10-19), Sheets 가져오기가 API 계좌 행까지 지웠다. **내보내기는
이 구분 없이 모든 계좌를 쓴다.** 배당금은 기준이 다르다 — 토스·한국투자증권(키가 있을 때)의 배당이 동기화
소유(`isDividendSyncOwned`, 계좌가 아니라 증권사 단위 — KIS는 원화 기록만)라 그 행을 건너뛰고, Sheets 전체 교체에서도 그 기록은
남긴다("배당 동기화(토스·한국투자증권)" 절, notes/배당.md). 단점: API 계좌의 과거 매매내역을 다른 머신에서 복구하려면
가져오기가 아니라 zip 백업/복원을 써야 한다. CSV 파싱/직렬화 자체는
프론트(`frontend/src/csv.ts`)가 하고 백엔드는 파싱된 배열만 받는다. 세 라우트 다
`name`(종목명)을 심볼로 자동조회한다(`src/stockNameResolver.ts`의 `resolveStockNames` —
아래 "종목명 자동조회" 절의 토스→KIS→KB 3단계 우선순위 참고). **배당금/보유종목은 이름
조회 실패를 행 실패로 처리**하지만(이름이 화면 표시에 필수), **매매내역은 CSV에 `name`
컬럼이 있으면 그 값을 그대로 쓰고(override), 없거나 조회에 실패해도 행을 막지 않는다**
(`routes/tradesStore.ts`) — 화면이 이미 심볼로 폴백 표시하므로, API 연동이 하나도 없는
사용자도 이름을 직접 CSV에 적어 넣으면 되게 하려는 것. 매매내역 `id`는 선택 컬럼이다
(CSV/Sheets 내보내기 맨 뒤에 들어감). **예전엔 내보내기에 `id`가 없어서 내보냈다
다시 가져올 때마다 같은 체결이 새 `randomUUID()`로 한 벌씩 쌓였고**, 그 뒤 실시간
조회가 브로커 id로 또 저장해 토스/KIS 체결이 최대 4벌까지 중복된 실사례가 있다
(배당금 화면 연도별 투자금이 2배로 부풀려져 발견, 2026-10-19 — 350행 정리).
지금은 `db/tradesStore.ts`가 내용(broker/accountId/symbol/side/quantity/price/
executedAt)으로도 같은 거래를 식별한다: `id` 없는 가져오기 행은 같은 내용의 기존
행 id를 1:1로 물려받고(`createIdReuser`, Sheets 전체 교체도 동일 — 같은 파일의 다른 행이
직접 적은 id는 물려주지 않는다), 실시간 조회
(`upsertTrades`)는 같은 내용의 UUID 사본을 지운다. 이미 쌓였던 중복은 일회성 정리
엔드포인트(`POST /api/trades-store/dedupe`, `removeImportedDuplicates`)로 정리했고, 그 도구는 2026-11-16에 지웠다 —
화면에서 부르지 않고(API 토큰이 실행마다 바뀌어 손으로도 못 부름) 원인은 그 전에 고쳐져 공개 릴리스엔 해당 중복이 없다.
다시 필요하면 git 이력에서 되살린다.
**한 파일 안에서 같은 `id`가 되풀이되면**(스프레드시트에서 행을 `id`까지 복사해 고친 경우, 2026-12-31) `resolveCopiedIds`가 푼다 — 예전엔
CSV는 뒤 행이 앞 행을 덮어써 한 건이 사라졌고, 시트는 두 건이 한 id라 하나를 지우면 둘 다 지워졌다.
- 저장된 그 id의 행과 내용이 전부 같은 행이 id를 갖는다(파일을 다시 정렬해도 그대로). 없으면 남은 행 중 하나가 갖는다 — 고친 것으로 본다.
- 나머지는 저장된 다른 행(파일이 직접 적지 않은 것)과 내용이 전부 같으면 그 행으로 보고(지난번에 나눈 복사본), 아니면 무작위 새 id를 받는다.
- ⚠ 파일에는 옛 id가 그대로라, 다시 내보내지 않고 복사본을 또 고치면 다른 거래로 쌓인다. 그래서 `newIds`로 수를 돌려주고 화면이 다시 내보내라고 알린다.
- 예전 버전이 이미 한 id로 저장한 거래는 저장소를 열 때 한 번 나눈다(`splitSharedTradeIds`, desktopPlatform.ts) — API 연동 증권사 행과 KB의 체결번호는 빼고.
- 화면의 인라인 수정은 이 처리를 거치지 않는다 — `POST /import`의 `update: true` → `updateTrade`가 적힌 id의 행을 그대로 바꾼다.
- 금액·수수료·세금까지 전부 같은 행은 CSV에서만 하나로 치고 `duplicates`로 알린다. 시트(전체 교체, 휴대폰도 씀)는 실제 두 체결일 수 있어 둘 다 남긴다.

**배당 CSV는 추가만 한다(교체하지 않는다)** — `id` 컬럼이 없어, 저장된 기록과 계좌·종목·통화·지급일·금액·세금이 같은 행은 1:1로 짝지어
건너뛰고 `duplicates`로 알린다(`db/dividends.ts`의 `addDividends`, 2026-12-31 — 예전엔 같은 파일을 다시 가져오면 전부 두 벌이 됐다).
금액 등을 고친 행은 새 기록으로 들어가므로 옛 기록은 화면에서 지워야 한다. 메모만 고친 행은 같은 기록으로 보고 바꾸지 않는다.

**보유종목 CSV는 현재가/평가금액/손익도 자동으로 채운다** — 필수 컬럼(`broker,accountId,
symbol,quantity,averagePurchasePrice,currency`, `market`은 KR 심볼 0-패딩용으로 사실상
필수)만 채운 최소 CSV를 지원하려는 목적. `routes/holdingsStore.ts`가 `resolveStockNames`와
함께 `resolveStockPrices`(`stockNameResolver.ts`)를 호출해 `lastPrice`/`marketValue`/
`profitLossAmount`/`profitLossRate`를 계산한다(`marketValue = quantity * lastPrice`,
`profitLossAmount = marketValue - purchaseAmount`). **넷 다 사용자가 CSV/Google
Sheets에 뭘 적어놨든 서버가 항상 다시 계산해서 덮어쓴다** — "평가금액/손익금액/
손익률은 항상 접근 가능한 API로 자동 계산돼야 한다"는 요청(2026-09-18)에 따른
것. `lastPrice`/`marketValue`는 **API(토스→KIS) 시세 조회가 성공하면 그 값을
항상 우선**하고, CSV/시트의 값은 API로 그 종목을 못 찾을 때만(해외 종목이라 KIS
대체가 안 되는 경우, 토스 미연동 등) 쓰이는 폴백이다 — 처음엔 반대(CSV 값 우선,
API는 값이 없을 때만 보충)로 짜여 있었는데(시세를 못 받았고 `lastPrice`만 적혀 있으면 — `marketValue`가 비었거나 0 —
`수량 × lastPrice`로 계산한다. 예전엔 0원·-100%로 저장됐다, 2026-12-31), 그러면 사용자가 예전에 적어 넣었거나
잘못 입력한 값이 실제 API로 조회 가능한 시세보다 항상 이겨버려서 뒤집었다.
**`profitLossAmount`/`profitLossRate`는 폴백조차 없다** — `marketValue -
purchaseAmount`의 순수 산술 결과라 값을 몇 번 다시 계산해도 항상 같은 답이 나와야
하므로, CSV/시트에 값이 들어 있어도 무조건 무시하고 매번 새로 계산한다. 처음엔 이
둘도 override였는데, 사용자가 Google Sheets에 새 보유종목 행을 직접 추가하면서
이 두 컬럼에 placeholder로 `0`을 적어 넣은 경우, 그 행의 실제 `marketValue`/
`purchaseAmount`가 정상적으로 채워진 뒤에도 손익만 영원히 `0`으로 고정되는
버그가 있었다(실사용자 리포트로 발견, 2026-09-18) — override를 완전히 없애서 고쳤다.
**현재가 조회는 토스 우선,
토스 미연동이면 한국투자증권으로 대체한다**(`kisClient.ts`의 `fetchKisDomesticPrice`,
`inquire-price` TR `FHKST01010100` — 계좌 무관 공개 시세라 CANO 불필요, 공식 예제
`examples_llm/domestic_stock/inquire_price/inquire_price.py` 확인, checked 2026-08-17).
**KIS 대체는 국내(KR) 심볼만 지원** — 해외주식 현재가는 거래소코드(EXCD, NAS/NYS 등)가
필수인데 이 앱은 그 정보를 안 받으므로(CSV엔 통화만 있고 거래소는 없음) 임의로 추측해
넣지 않는다. 이름 조회 실패는 행을 실패 처리하지만 현재가 조회 실패는 그냥 0으로 남긴다
(이름은 화면 표시에 필수, 현재가는 부가 정보). **KR 심볼은 6자리로 0-패딩한다**
(`normalizeSymbol`, 숫자 1~6자리면 `padStart(6,'0')` — 통화가 원화이면, `HK`·`홍콩`처럼 해외 시장이 적힌
행만 빼고 — 국내 시장은 코스피·국내·KOR·NXT 등 적는 말이 많아 해외 쪽을 센다, `marketOf`, 2026-12-31) — CSV에
"5930"처럼 앞자리 0이 빠진 채로 들어와도 이름/현재가 자동조회가 정상 동작하게.

**보유종목 CSV 가져오기는 "덮어쓰기"다** — `replaceHoldingsFromImport`(`db/holdingsStore.ts`)가
이번에 가져온 CSV에 등장한 (broker,accountId) 조합마다 그 계좌의 기존 저장 행을 전부
지우고 CSV로 받은 행으로 통째로 교체한다(실시간 동기화 `replaceSnapshot`과 같은 방식).
같은 CSV를 여러 번 가져와도 행이 계속 누적되지 않고, CSV에서 뺀 종목은 자연히
사라진다 — 처음엔 심볼 기준 upsert였다가, "다시 가져오면 쌓이지 말고 덮어써야 한다"는
피드백으로 이 방식으로 바꿨다. CSV에 없는 다른 (broker,accountId)는 안 건드린다.
단 **실패한 행의 종목은 기존 저장 행을 남긴다**(`failedKeys` → `keep`) — 이번에 못 읽은 종목이
교체에 휩쓸려 지워지지 않게. 그 종목의 **다른 행이 이번에 하나라도 성공했으면 남기지 않는다**
(2026-12-09) — IRP 개인·회사 부담분처럼 한 종목이 여러 행인데 일부만 실패하면, 기존 행 전부 +
새 성공 행이 겹쳐 수량이 이중으로 잡혔다. 그 종목은 성공한 새 행으로 교체되고 실패 행은 `failed`로 알린다.

**선택 컬럼 `memo`로 같은 심볼의 중복 행을 화면에서 구분한다** — IRP 계좌처럼 한 계좌
안에 같은 종목을 "개인납입액"/"회사납입액"처럼 나눠서 관리하는 경우를 위한 것. 위
덮어쓰기 방식 덕분에 memo는 더 이상 행 식별에 쓰이지 않는다 — CSV에 같은 심볼이 여러
번 나오면(memo가 있든 없든) 그대로 각각 별도 행이 된다. 실시간 동기화(`replaceSnapshot`)는
이 필드를 채우지 않는다(라이브 브로커 API가 이런 구분을 안 줌) — CSV 가져오기 전용.
- **앞자리 0이 빠진 옛 원화 행 이관(2026-12-30)**: `trades.json`·`dividends.json`을 열 때 `5930` → `005930`으로 한 번 고친다(`migrateKrwTradeSymbols`·`migrateKrwDividendSymbols`, `desktopPlatform.ts`). 그대로 두면 새로 가져온 `005930`과 다른 종목으로 계산된다.
  id는 유지, 달러·영문 코드는 그대로, 바뀔 게 없으면 쓰지 않는다. 옛 백업을 복원해도 다시 열 때 고쳐진다. 매매는 내용이 같은 `005930` 행이 이미 있으면 가져오기 id인 옛 행만 1:1로 버린다(배당은 버리지 않는다).

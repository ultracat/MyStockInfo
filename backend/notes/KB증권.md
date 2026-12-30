# backend — KB증권 Open API·계좌별 예수금

> 증권사 API 자체의 지식(계좌 고정 앱키·인증·TR·명세 고정·검증 상태·권한 없는 TR)은 라이브러리 노트 [../brokers/notes/KB증권.md](../brokers/notes/KB증권.md)에 있다 — 여기는 앱 쪽만.
> backend/CLAUDE.md에서 옮긴 상세. 요약·함정은 [../CLAUDE.md](../CLAUDE.md).

### KB증권 동기화 (`routes/kb.ts`, 조회는 `brokers/src/kb/kbClient.ts`)

KB는 앱키가 계좌 하나에 고정돼 `BrokerAdapter`로 표현할 수 없다(→ 라이브러리 노트). **설계: `BrokerAdapter`를 구현하지 않고, CSV 전용 브로커의 로컬 저장소를 채우는
"동기화" 액션으로만 노출한다.** `knownBrokers.ts`의 `hasApiIntegration`은 `false`로 유지(=`registry.ts`에 등록 안 함, 기존 CSV 전용 브로커 라우팅 그대로 재사용) —
`credentialFields.ts`의 `kb: [appKey, appSecret, accountId]`로 Settings.tsx가 자격증명 입력 폼을 보여주고, `core/routes/brokers.ts`의 `POST /api/kb/sync-holdings`·`routes/kb.ts`의
`POST /api/kb/sync-trades`가 `kbClient.ts`의 조회 함수를 호출해 결과를 `holdingsStore.replaceSnapshot`/`tradesStore.upsertTrades`(토스/KIS의 write-through와
같은 함수)로 로컬 저장소에 써 넣는다. **세 번째 필드 `accountId`는 KB에 보내는 값이 아니라** "동기화 결과를 어느 로컬 accountId에 쓸지"를 로컬에서만 쓰는 값이다
(`getKbLinkedAccountId()`가 읽음). 두 라우트는 요청 본문에 `accountId`가 없으면 이 값으로 자동 폴백한다(있으면 그쪽 우선 — 다른 계좌로 한 번만 동기화하고 싶을 때의
탈출구) — 프론트가 accountId를 다시 안 물어봐도 된다. "계좌 별칭"에 등록한 accountId와 같은 문자열이면 라벨이 자동 연결된다.
**이 두 라우트는 Settings.tsx가 아니라 Dashboard.tsx/Trades.tsx가 호출한다** — 그 계좌가 화면에 보이는 시점에 자동으로(+수동 새로고침 버튼) 백그라운드 동기화가
일어난다(`frontend/notes/구조.md`의 `kbSync.ts` 절 — 예전 Settings.tsx의 "KB증권 실시간 동기화" 카드는 없앴다). 동기화 후엔 다른 CSV 전용 계좌와 완전히 동일하게 보인다
(별도 프론트 분기 불필요).
- **계좌번호 표기 — 알려진 한계**(2026-12-24): 자격증명에 적은 번호와 CSV·시트로 들어온 행의 번호가 표기만 다르면(하이픈·공백 유무) 데스크톱은 같은 계좌를
  두 계좌로 본다 — 동기화 행과 가져온 행이 함께 남아 합계에 두 번 들어간다. 계좌 비교가 전부 문자열 그대로라서다(`rowOwnership.ts`의 KB 소유 판정, 배당 키 매칭,
  별칭·세금 유형 조회, 매매 계좌). 보유 행만 지우는 식으로 고치면 가져오기가 그 행을 다시 만들고 옛 표기에 붙은 배당·별칭·세금 유형이 떨어져 나가므로(PR #114 리뷰 I1·I2),
  고치려면 위 비교를 모두 `src/accountNumber.ts` `sameAccountNumber`(숫자·구분 기호로만 된 6자리 이상끼리 숫자만 비교)로 함께 바꿔야 한다. 지금 피하는 법: 자격증명의 계좌번호를
  CSV·시트와 같은 표기로 적는다. 휴대폰은 시트를 받을 때 KB 계좌번호를 이 기기 키의 표기로 바꿔 받아 이 문제가 없다(`mobile/src/sheets/sheetImport.ts` `ApplyOptions.kbAccountId`).

- 앱 쪽 결과: 보유 시장은 통화로 정한다(`marketFromCurrency`)는 매핑은 라이브러리에 있다. KB 종목코드 형식(6자리/ISIN)은 아직 실데이터로 확인 못 했다 — 동기화된 값이 화면에서 맞는지 재확인할 것(→ 라이브러리 노트 "검증 상태").
- 잔고의 종목명(`is_nm`)이 비어 오면 `POST /kb/sync-holdings`가 저장 전에 `resolveStockNames`(캐시→토스→KIS→KB)로 채우고, 못 찾으면 그 계좌에 저장돼 있던 이름을 남긴다. 조회 실패는 동기화를 실패시키지 않는다(2026-12-23).
- 매매내역 동기화는 "올해 1/1~오늘"로 부르고, 앱을 켤 때마다 한 번 **지난해 마지막 거래**(저장된 지난해 마지막 거래 한 달 전~12/31, 없으면 그해 전체 —
  `frontend/src/pages/trades/previousYear.ts`)를 따로 부른다(2026-12-31). 예전엔 올해만 받아서 12월에 마지막으로 연 뒤 생긴 거래가 새해에 영영 빠졌고,
  연동 계좌라 CSV로도 못 채웠다. 1월 8일 전엔 켜 둔 채로도 날마다 한 번이다. 둘은 따로 저장돼 한쪽 실패가 다른 쪽을 막지 않는다.
  연동 전에 CSV로 넣은 행과 겹칠 때 종목코드 형식(6자리·`KR7…` 표준코드)이 달라도 같은 거래로 본다(`tradesStore.ts` `fingerprint` — 비교에만, 저장값은 그대로). KB가 얼마나 오래된 기간까지 주는지는 확인하지 못했다. 라이브러리는 연속조회가 없어 한 페이지를 넘으면 `KbHasMorePagesError`를 던지므로,
  그때만 달마다 나눠 다시 받는다(`src/kbTradeHistory.ts`, 2026-12-08). 한 달도 넘으면 그 달만 하루씩 나눈다(2026-12-09 — 동기화 기간은 앱이 정해 사용자가 줄일 수 없고, 연동 계좌는 CSV로도 못 채우므로). 하루치도 넘으면 잘린 목록을 저장하지 않고 오류를 보인다.
- KB 예수금(`SWQM2302`)은 권한이 없어 연동하지 않는다(→ 라이브러리 노트 "권한이 없어 실패하는 TR") — 아래 "계좌별 예수금".
- 실서버 점검은 `npm run check:kb`(래퍼 `scripts/kb-live-check.cjs`, `notes/검증-명세감시-테스트.md`).

### 계좌별 예수금

**마지막으로 받은 값**(`db/cashBalances.ts`, `cash-balances.json`, 2026-12-30) — 보유 조회가 성공할 때마다 계좌·통화별 금액과 시각을 남긴다(모의투자 제외). 대시보드 총자산과 리밸런싱의
현금 목표가 조회 실패 때 쓴다(`GET /api/cash-balances`, 30일까지 — 키움 달러는 하루). `null`은 앞의 값을 지우지 않는다. 다만 한투·NH·LS·DB는 해외 조회가 실패하지 않았는데 달러가 `null`이면 "달러 줄 없음"이라 지운다.
계좌 목록에서 사라진 계좌와 키를 바꾼 증권사의 값은 지운다. 아래 화면 타일은 이 값을 쓰지 않고 이번 조회 값만 보인다.

보유종목 화면 상단에 "예수금" 타일이 있다 — **토스/KIS(API 연동 브로커)만
지원**하고, KB/삼성/미래에셋(CSV·Google Sheets로 관리하는 브로커)은 값을 알
방법이 없어(KB는 위 TR 권한 문제, 삼성/미래에셋은 API 자체가 없음) "미지원"으로
고정 표시한다 — 계좌별로 별도 저장소나 CSV/Sheets 가져오기/내보내기를 두면
UI만 복잡해지고 실제로 채울 방법이 없는 브로커가 더 많아 배제했다(사용자 결정,
2026-08-19).

- **토스**: `GET /api/v1/buying-power?currency=KRW|USD`(`ORDER_INFO` 그룹, 공식
  스펙 확인) — "매수 가능 금액(미수 미발생 기준)"이라 T+2 미정산분이 있으면 실제
  예수금과 약간 다를 수 있는 근사치다. `tossAdapter.getPortfolio`가 KRW/USD 두
  통화를 `Promise.allSettled`로 독립 조회하므로 한쪽이 실패해도 나머지와 보유종목
  조회 자체는 안 막힌다.
- **KIS**: 이미 호출 중인 `inquire-balance`의 `output2.dnca_tot_amt`(예수금총금액)를
  그대로 씀 — 추가 API 호출 없음. 달러 예수금은 해외 체결기준현재잔고(`CTRP6504R`) output2의 USD 줄
  `frcr_dncl_amt_2`("KIS 해외주식(미국)" 절, notes/증권사-어댑터.md).

`PortfolioOverview.cashBalanceKrw`/`cashBalanceUsd`(브로커 API가 못 주거나 조회
실패 시 null)에 실려서 프론트로 그대로 전달된다 — 매 조회마다 라이브로 채워지는 값이고
(마지막 값 저장은 위 `cash-balances.json`), CSV/Sheets 대상이 아니다.

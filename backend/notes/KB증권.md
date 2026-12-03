# backend — KB증권 Open API·계좌별 예수금

> backend/CLAUDE.md에서 옮긴 상세. 요약·함정은 [../CLAUDE.md](../CLAUDE.md).

### KB증권 Open API (`kb/kbClient.ts`, `routes/kb.ts`)

kbsecurities/kb-openapi(공식 레포, `example/python/README.md`·
`frontend/src/app/openapi-test/samples.generated.json`의 TR 스펙 93종, 2026-08-17
실제 appKey로 호출해 인증/요청 포맷까지 확인)를 기준으로 구현했다. **다른 두 브로커와
근본적으로 다른 제약이 있다: `appKey`/`appSecret` 자체가 발급 시점에 계좌 하나에 이미
고정 바인딩된다** — 토스처럼 계좌 목록을 조회하는 TR도, KIS처럼 계좌번호를 매 요청에
실어 보내는 방식도 없다(93종 TR spec 어디에도 계좌번호 입력 필드가 없음, 실측으로도
확인 — 계좌 관련 TR을 계좌번호 없이 호출해도 정상적으로 그 연결된 계좌의 데이터가
나온다). 그래서 한 사람이 가질 수 있는 KB 계좌 여러 개(종합위탁/연금저축/IRP 등,
`frontend/notes/구조.md`의 계좌 별칭 참고) 중 **API로 접근 가능한 건 그 중 하나뿐**이고,
`BrokerAdapter`의 `listAccounts()`(여러 계좌를 돌려줌)로는 이 모델을 표현할 수 없다.

**설계: `BrokerAdapter`를 구현하지 않고, CSV 전용 브로커의 로컬 저장소를 채우는
"동기화" 액션으로만 노출한다.** `knownBrokers.ts`의 `hasApiIntegration`은 `false`로
유지(=`registry.ts`에 등록 안 함, 기존 CSV 전용 브로커 라우팅 그대로 재사용) —
`credentialFields.ts`에 `kb: [appKey, appSecret, accountId]`를 추가해서 Settings.tsx가
자격증명 입력 폼을 보여주게 하고, `routes/kb.ts`의 `POST /api/kb/sync-holdings`/
`POST /api/kb/sync-trades`가 `kbClient.ts`의 조회 함수를 호출해 그 결과를
`holdingsStore.replaceSnapshot`/`tradesStore.upsertTrades`(Toss/KIS의 write-through와
정확히 같은 함수)로 로컬 저장소에 써 넣는다. **세 번째 자격증명 필드 `accountId`는
KB에 실제로 보내는 값이 아니다** — 어느 계좌에 연결돼 있는지 API가 알려주지 않으므로
(계좌번호를 돌려주는 필드가 없음), "동기화 결과를 어느 로컬 accountId에 쓸지"를
로컬에서만 쓰는 값이다. `kbClient.ts`의 `getKbLinkedAccountId()`가 이 값을 읽고,
`routes/kb.ts`의 두 동기화 라우트는 요청 본문에 `accountId`가 없으면 이 값으로
자동 폴백한다(있으면 그쪽을 우선 — 다른 계좌로 한 번만 동기화하고 싶을 때의
탈출구) — 그래서 프론트가 동기화를 호출할 때 accountId를 다시 안 물어봐도 된다.
이미 "계좌 별칭"에 등록해둔 accountId와 같은 문자열을 쓰면 라벨이 자동으로
연결된다. **이 두 라우트는 Settings.tsx가 아니라 Dashboard.tsx/Trades.tsx가
호출한다** — 그 계좌가 화면에 보이는 시점에 자동으로(+수동 새로고침 버튼) 백그라운드
동기화가 일어나는 방식으로 바뀌었다(`frontend/notes/구조.md`의 `kbSync.ts` 절 참고,
예전엔 Settings.tsx에 "KB증권 실시간 동기화" 카드가 따로 있었지만 없앴다). 동기화
후에는 보유종목/매매내역 화면에서 다른 CSV 전용 계좌와 완전히 동일하게 보인다
(별도 프론트 분기 불필요).

**인증**: `POST /oauth2/token`, OAuth2 client_credentials, 요청/응답 전부
`{dataHeader:{ipAddr,macAddr}, dataBody:{...}}` 포맷으로 감싼다(공식 example
`auth_example.py`). `access_token`은 `dataBody.access_token`. TR 호출 헤더는
`appKey`와 `Authorization: bearer <token>`(소문자 `bearer` 고정, KIS의 `Bearer`와
다름). **`ipAddr`/`macAddr`를 빈 문자열로 보내면 계좌 관련 TR이 거부된다**(실측,
"입력 전문 [dataHeader.ipAddr]를 확인해 주세요") — example README는 "서버에서
호출하면 비워도 된다"고 했지만 이건 투자정보(시세) 카테고리 얘기였고, 계좌 데이터는
형식만 맞춘 placeholder(`127.0.0.1`/`00:00:00:00:00:00`)가 필요하다(실제 값 검증은
안 하는 것으로 보임). `expires_in`이 응답에 명시적으로 안 잡혀서 55분을 보수적
기본값으로 쓰고, `kis-token.json`과 같은 이유로 `kb-token.json`에 영속화한다. Rate
limit 수치가 공식 문서에 없어 KIS(4tps)보다 보수적인 2tps로 시작(`kbLimiter`) —
근거가 생기면 조정.

**사용하는 TR**(93종 중 계좌번호 없이 호출 가능한 것으로 실측 확인된 것만):
- `SSQM2952`(계좌자산평가, `/api/v1/ssqm2952`) — 보유종목+평가정보. `is_cd`/`is_nm`/
  `hld_q`/`byng_amt`/`now_prc`/`byng_avr_prc`/`val_amt`/`val_pl`/`val_yld`/`crncy_cd`/
  `mkt_clsf`를 `HoldingPosition`에 매핑(`val_yld`는 KIS의 `evlu_pfls_rt`와 같은 관례로
  가정해 100으로 나눔). 입력은 `excg_mktpr_ccd`(거래소시세구분코드, 필수)만 필요.
- `SWQA2301`(계좌원장 거래내역 조회, `/api/v1/swqa2301`) — 매매내역. `strt_dt`/
  `end_dt`로 기간 조회가 되는 유일한 후보였다(같은 목적의 `SSQM2341`은 실측 결과
  `ordr_dt`(단일 날짜) 없이는 거부돼서 기간 조회에 안 맞음). `inq_clsf5`/`inq_clsf6`을
  `'1'`로 켜서 매수/매도만 서버 단에서 필터링하고, side는 `smry_nm`(적요명)의 "매수"/
  "매도" 한글 텍스트로 판정한다(숫자 코드 `dl_typ_cd`의 정확한 의미를 실측으로 확인
  못 해서 — KB가 이미 사람이 읽을 수 있는 라벨을 내려주는 쪽을 신뢰).

**⚠ 공개 명세에서 계좌 TR이 빠졌다(2026-09-14, 공식 저장소 커밋 "불필요 sample 삭제" — 97 → 31종, 남은 건 "투자정보"뿐).** 그래서 감시·타입은
그 직전 공개본 `159480c`(2026-07-29)을 고정 기준으로 쓴다(`spec/watch.json` kb, `spec/snapshots/kb.json`, `kb/kbSpec.gen.ts` — `kbPost<TR>`이
요청·응답을 타입으로). 명세는 한 줄 목록이고 `grid_cnt1` 뒤가 반복 줄(`dataBody.Record1`)이다. 2026-11-17 `check:kb -- --record`: API는 그대로
응답하고 요약 필드가 고정 기준과 **정확히 같다**(봉투 `o_lngth·o_clsf·o_msg`만 더 있음). 생성 타입이 짚은 것: 보유의 시장을 명세에 없는 `mkt_clsf`로
읽어 **늘 null**이었다 → 통화로 정한다(`marketFromCurrency`, KRW→KR·USD→US). 거래내역 `SWQA2301`엔 연속조회 키 `nxt_key`(입출력)가 있는데
첫 페이지만 받는다 — 0건이라 확인 못 해 그대로 두고 `check:kb`가 `nxt_key`가 오면 WARN으로 알린다. 실서버 점검: `npm run check:kb`.

**검증 상태(중요)**: 위 매핑은 공식 TR 스펙과 실제 appKey로의 인증/요청 포맷 검증까지는
마쳤지만(2026-08-17), **연결된 계좌가 그 시점에 보유종목·매매내역이 전부 0건이라 0이
아닌 실제 값으로 필드 단위 검증은 못 했다** — 특히 `is_cd`/`stnd_is_cd`(종목코드)가
다른 브로커처럼 6자리 단축코드인지 12자리 표준(ISIN)코드인지조차 확인 불가라 변환 없이
있는 그대로 저장한다. 실제 보유종목/거래가 동기화되면 반드시 화면에서 숫자가 맞는지
재확인할 것.

**시도했지만 권한이 없어 실패하는 TR**: `SWQM2302`(예수금조회, `/api/v1/swqm2302`,
`tfnd_amt` 필드) — 93종 스펙엔 있고 계좌번호 없이 호출하는 패턴도 위 두 TR과
동일하지만, **실제로 호출하면 `I446 "API 사용 권한이 없습니다"`(HTTP 500)로
거부된다**(실측 확인, 2026-08-19). 즉 스펙에 있다고 다 되는 게 아니라 계좌 등록
시 권한이 열린 TR만 호출 가능하다는 뜻 — 그래서 KB의 예수금은 이 앱에서 연동하지
않는다(아래 "계좌별 예수금" 절 참고). SSQM0005와 같은 전례.

### 계좌별 예수금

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
실패 시 null)에 실려서 프론트로 그대로 전달된다 — 별도 저장소 없이 매 조회마다
라이브로 채워지는 값이라 write-through나 CSV/Sheets 대상이 아니다.

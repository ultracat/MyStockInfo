# 키움·NH·LS·DB증권

한국어 | [English](키움-NH-LS-DB.en.md)

> 이 패키지의 증권사 지식 노트. 지도·함정 요약은 [../CLAUDE.md](../CLAUDE.md).

## 네 증권사 공통: 연속조회·부분 결과·오류 모양

- **같은 연속조회 키가 다시 오면 던지지 않고 멈춘다**(토스·KIS는 던진다) — 일부러 그렇게 둔다. NH 공식 SDK가 같은 처리를 하고, NH는 실측으로 마지막 페이지에도
  `cts`가 와서 키 반복이 정상적인 끝 신호일 수 있다. 키움·LS·DB는 실키로 확인하지 못했다 — 실키로 반복이 실제로 잘림을 뜻하는지 확인되면 던지게 바꾼다.
  200페이지 상한에 닿으면 넷 다 던진다(증권사 오류 클래스, `body` ''). 키움·LS·DB는 "다음 있음"(Y)인데 다음 키가 비어 있어도 던진다(`status` 502, 2026-12-09 —
  다음 페이지를 부를 방법이 없어 조용히 멈추면 잘린 목록이 된다). HTTP 200인데 라이브러리가 실패로 판정한 오류(해석 실패·업무 오류·KB 다음 페이지)는 `status` 502로 싣는다. 조회 요청의 연결 실패는 NH·LS·DB가 `status` 0 오류로 감싸고(시간 초과는 감싸지 않고 `FetchTimeoutError` 그대로 — 2026-12-08),
  키움과 LS·DB 토큰 발급(`xingFamily.ts`)은 Node `fetch`의 `TypeError`·`FetchTimeoutError`가 그대로 나간다(NH 토큰 발급은 연결 오류만 `status` 0으로 감싸고 시간 초과는 그대로).
- **해외만 실패한 부분 결과**: `getPortfolio`는 국내만 담고 `failedMarkets: ['US']`(키움·NH·LS·DB 모두). `getTradeHistory`(`TradeRecord[]`)는
  NH·DB에서 해외 매매내역이 실패하면 국내만 돌려주고 옵션 `onFailedMarkets(['US'])`로 한 번 알린다(`console.warn`도, KIS도 같다). 키움은 한 TR(`kt00015`)로 국내·미국을 같이 받아 해당 없음,
  LS는 해외 잔고(ISIN→단축코드 변환용)만 실패를 무시한다.

## 키움증권 REST API (`src/kiwoom/`)

**⚠⚠ 실제 키로 한 번도 호출하지 않았다**(2026-11-09 — 개발자에게 키움 계좌가 없어 명세와 GitHub만 보고 구현했다). **키를 받으면
`npm run check:kiwoom`부터** 돌려 FAIL·WARN을 고친다(배당 세후 가정·실현손익 계산식·매매 줄 해석까지 자동 판정하게 만들어 뒀다).
정본: 공식 저장소 `github.com/Kiwoom-Securities/Kiwoom-REST-API`의 `kiwoom/_data/kiwoom_api_spec.json`(337개 API 명세 +
요청/응답 예시) + 공식 SDK `kiwoom/core/client.py`·`auth.py`. 포털 가이드 페이지엔 토큰 발급 정보뿐이다.

- **규약**: 모든 API가 `POST` + JSON, 헤더 `api-id`(TR, 예 `kt00018`) + `authorization: Bearer`. 국내 계좌 TR은 `/api/dostk/acnt`,
  미국은 `/api/us/acnt`. **업무 오류도 HTTP 200**이라 본문 `return_code`(0=정상)로 판정한다(SDK와 같음). 연속조회는 응답 **헤더**
  `cont-yn`(Y)/`next-key` → 다음 요청 헤더로(NH와 같은 헤더 방식), 같은 next-key가 다시 오면 멈춘다.
- **토큰**: `POST /oauth2/token` JSON(`grant_type`·`appkey`·`secretkey`) → `token`·`expires_dt`(YYYYMMDDHHmmss, KST로 해석 —
  ⚠ 실키로 시간대 확인). `kiwoom-token.json`(앱키 해시)에 저장해 재사용. 재발급 조건: 8005(토큰 무효 — SDK는 `return_code=3` +
  메시지 "[8005:"로도 온다)·**8010(토큰 발급 IP ≠ 요청 IP)**·401. 한도 초과 1700/1701/1702·429는 백오프 재시도.
- **IP 등록**: 포털에 쓸 PC의 IP를 등록해야 한다(최대 10개, 외부 글 기준). IP가 바뀌면 8010 → 새 토큰으로도 안 되면 포털 등록 문제.
- **앱키 = 계좌 하나**: 계좌번호조회(`ka00001`)가 `acctNo` 하나만 주고, 잔고·거래 TR 요청에 계좌번호 칸이 없다. 계좌가 하나라
  `getPortfolio`/`getTradeHistory`는 accountId를 쓰지 않는다. 키움 계좌 여럿 = 키 여러 벌 → 증권사당 키 한 벌 구조로는 미지원.
  실전 키만 지원한다(모의투자는 키가 따로 발급되고 도메인 `mockapi.kiwoom.com` — 미지원).
- **숫자**: "000000017598258"·"-00000000196888"·"+61.28"·"56,900"·"156464.6701" — `kwNum` 하나로 읽는다. 국내 종목코드는
  "A005930"(접두어 A 주식/J ELW/Q ETN) → `kwSymbol`로 6자리. 가격 필드는 전일 대비 부호가 붙을 수 있어 절댓값.
- **보유**: `kt00018`(`qry_tp=1` 합산, `dmst_stex_tp=KRX`) — 요약은 본문 최상위, 종목은 `acnt_evlt_remn_indv_tot`. **공식 예시에도
  같은 종목이 두 줄**(현금·신용 등)이라 종목별로 합치고 평균가·수익률을 다시 구한다. 예수금 `kt00001.entr`, 미국 `ust21070`
  `result_list`(USD만), 달러 예수금 `ust21110`의 USD 줄 `fc_entra`. 예수금·미국은 실패해도 국내와 격리한다(미국 잔고 실패면 `failedMarkets: ['US']`).
  오류 메시지의 `return_msg`는 `redactText`로 가린다(원문은 `body`).
- **위탁종합거래내역 `kt00015`가 매매·배당·입출금의 원천**: `tp` 4 매수·5 매도(방향을 요청 코드로 — 적요 해석 불필요)·6 입금·1 입출금·
  2 입출고, `gds_tp=0` 전체. 고유 거래번호 `trde_no` → id `kw-{trde_dt}-{trde_no}`. 원화 줄 = 국내, USD 줄 = 미국. 조회 기간 제한이
  명세에 없어 **1년 단위로 나눠** 부른다(`yearWindows`, ⚠ 실키로 제한 확인). 미국 줄 단가는 `trde_unit`("거래단가/환율")이 애매해
  외화 거래금액 ÷ 수량으로 구한다.
- **배당**: 입금(6) 중 배당·분배 적요(⚠ 가정) — 원화 `exct_amt`(정산금액)=세후·`incm_resi_tax`=세금, 달러 `fc_exct_amt`=세후·
  `frgn_pay_txam`(외국납부세액)=세금. 원화·달러 모두 계좌 기준으로 받을 수 있다. 조회 시작일 2015-01-01.
  `check:kiwoom`이 "거래금액 = 정산금액 + 소득/주민세"로 세후 가정을 판정한다.
- **공식 실현손익**: 국내 `ka10073`(매도 건별) — 공식 예시로 `tdy_sel_pl` = 매도 − 매입 − 수수료 − 세금
  (158200 − 97602.96 − 500 − 284 = 59813.04, 테스트로 고정). 미국 `ust21530`(`fc_krw_tp=1` 원화) `pl_amt`.
- **입금 기준 원금**: 입출금(1)의 입금/출금(입출구분명·적요)만, 배당·이자·환전 등 제외, 원화만. 입고 건수는 입출고(2).
- **타입·연속조회**: 요청 본문과 응답 목록 줄은 공식 명세에서 생성한 `kiwoomSpec.gen.ts`(`KiwoomRequests`·`KiwoomListRow<TR, 필드>`) —
  명세상 전부 문자열·선택. 연속조회는 이미 받은 next-key면 멈추고 200페이지 상한에 닿으면 던진다(NH와 같은 이유).
- **테스트**: `test/kiwoomClient.test.ts` — 응답은 **명세의 공식 응답 예시**(`test/fixtures/kiwoom-spec-examples.json`, 예시 JSON의
  빠진 쉼표만 보정)로 돈다. 배당·입출금 줄은 명세에 예시가 없어 지어낸 값이다.

## NH투자증권(나무) Open API (`src/nh/`)

**⚠ 실데이터 미검증(행 해석)** — 실키로 인증·계좌 목록·모든 조회 엔드포인트(실전·모의투자)가 정상 응답하는 것까지
확인했지만(2026-11-09) 연동 계좌에 보유·거래·입출금 기록이 없었다. 거래가 생기면 `npm run check:nh`로 다시 확인한다.
명세 정본: 포털 `llms-full.txt` + 자산군별 `www.nhplug.com/openapi-docs/{common,krstock,gbstock}/llms-full.txt`·`README.md`(2026-12-03 개정 —
그전의 자산군별 `openapi.json`은 이때 사라졌고, 명세 감시는 Markdown을 읽는다. 쓰는 API의 필드는 그대로였다), 공식 SDK
`github.com/PLUG-OpenAPI/nhplug-sdk`(`nhplug/client.py`·`auth.py`). 필드명은 전부 거기서.

- **규약**: 전부 `POST` + `{"Input_0": {...}}`, 응답 `Output_0`/`Output_1`(객체일 수도 배열일 수도, 0건이면 블록이 없다 —
  `rowsOf`) + `rsp_cd`/`rsp_msg`. 인증 헤더는 `Bearer` 하나. **HTTP 200이 곧 성공이 아니고 정상 `rsp_cd`가 API마다 달라**
  코드로 판정하지 않는다 — 200 아님(IGW*)만 던지고, 요약 블록이 반드시 와야 하는 잔고는 블록이 없으면 `rsp_msg`를 담아 던진다.
  숫자 필드는 실측상 JSON number(명세 그대로)이고 `nhNum`은 문자열도 받는다.
- **토큰**: `POST /oauth2/token`(쿼리 `appkey`·`appsecretkey`, form 헤더, 운영 도메인만). 24시간, **재발급마다 계좌주에게 보안
  알림이 간다** → `nh-token.json`에 저장한다(앱키 해시 `keyHash`로 키 변경 감지, 원문 미저장). 동시 요청은 발급 하나를 공유하고,
  재발급은 401·IGW40043("유효하지 않은 token")·IGW40044("기간이 만료된 token", 공식 오류코드표 www.nhplug.com/testbed-howto)·
  본문 "유효하지 않은 token"(SDK 판정)일 때만 한다(429엔 안 함). **동시에 401을 받은 요청은 한 번만 재발급한다** —
  `getToken(staleToken)`이 캐시 토큰이 이미 바뀌었으면 그걸 쓴다(예전엔 늦게 401을 받은 쪽이 또 발급해 보안 알림이 두 번 갔다).
  발급은 연결 오류·IGW40054(인증 서버 일시 장애)에 두 번 더 시도한다. **시간 초과는 다시 보내지 않는다** — 요청이 이미 서버에 닿았을 수 있어
  다시 보내면 발급이 겹쳐 보안 알림이 여러 번 간다.
- **연속조회**: 응답 **헤더** `cts`/`cts_flag`(본문 아님). 플래그가 없으면 응답코드 `00165`/`00218`/`XA109`면 계속(SDK 실측값).
  **이미 받은 cts가 다시 오면 멈춘다**(본 것 전부와 전체 문자열 비교 — 끝 2~3자만 바뀌는 경우, A→B→A 순환). **200페이지 상한에
  닿으면 던진다** — 예전엔 50에서 조용히 끊어, 2000년부터 받는 배당 조회가 잘린 목록을 정상 결과처럼 돌려줄 수 있었다
  (2026-11-17 SDK 대조, SDK는 기본 무제한). 잔고는 "끝까지 조회해야 요약이 채워진다"는 명세라 마지막 페이지 `Output_0`을 요약으로 쓴다.
  실측: 마지막 페이지에도 `cts`가 오고 `cts_flag=N`.
- **속도**: 명세 초당 5건 → 리미터 초당 4건(SDK 기본값). IGW42901~3/HTTP 429는 백오프 재시도(`Retry-After`가 있으면 그 값) +
  `penalizeUntil`. 요청마다 **15초 제한**(SDK 10초) — 응답이 없으면 같은 캐시 키를 기다리는 호출이 다 멈춘다.
- **오류 메시지**: 게이트웨이 `error_code`·`error_description` 또는 업무 `rsp_cd`·`rsp_msg`를 담는다(SDK와 같은 순서, `redactText`).
- **타입**: 요청 `Input_0`과 응답 줄은 공식 명세에서 생성한 `nhSpec.gen.ts`(`NhInput<경로>`·`NhRow<경로, 'Output_0'|'Output_1'>`) —
  매퍼(`nhMappers.ts`·`nhCashFlows.ts`)가 명세에 없는 필드를 읽으면 컴파일 오류다. 명세 감시는 `notes/명세감시.md`.
- **계좌**: `/n2/acctinfo`가 앱키에 연결된 계좌를 섞어 준다 — `01` 일반·`02` 주문대리인(운영), `03` 모의투자. 실측: 실전 계좌와
  모의투자 계좌가 함께 온다. 모르는 구분은 버린다. 실전을 앞에 두면 첫 계좌가 기본 선택이 된다.
- **모의투자(03)**: `moapi.nhplug.com:8443`으로만 조회된다(운영 도메인에 03 계좌를 쓰면 실패). 토큰은 운영에서 받은 것 그대로
  통한다(실측). 계좌별 함수가 `baseFor(accountNo)`로 도메인을 고른다. `listAccounts({ includePaper: true })`일 때만 모의투자 계좌가
  오고 `BrokerAccount.paper=true`로 표시된다. 배당·원금·공식 실현손익은 실전 계좌만 대상이다(`fetchNhAccounts()` 기본값).
- **보유**: 국내 `krstock/inquiry/v1/balance`(`qut_dit_cd=UNT` 시장 + `aly_qut_cd=1` 정규장 — 2026-09 명세부터 **둘 다 필수**,
  다른 축). 매입금액 필드가 없어 `eal_amt − eal_pls_amt`. 미국 `gbstock/inquiry/v1/balance`(`200`·USD만), 달러 예수금 `fc_dca`.
  해외 실패는 국내와 격리한다.
- **매매**: 국내는 종합거래내역(`common/inquiry/v1/totalTransaction`, `act_trd_dtl_cd=03`) — `dailyOrderExecution`은 **주문일 하루씩만**
  조회돼 기간 조회가 비싸서 안 썼다. 매수/매도는 **적요(`sps_cd_krl_anm`)에 "매수"/"매도" 낱말**로 가른다(⚠ 가정, 명세에 값 목록
  없음). 체결 번호가 없어 id = `nh-{날짜}-{종목}-{방향}-{그날 순번}`. 미국은 해외 일별거래내역(`dailyTransaction`, `05` 매수/`06` 매도
  — 방향을 요청 코드로 정해 적요 해석 불필요), id `nh-ovrs-{trd_dt}-{trd_sno}`. 통화 필터는 `isUsdName`(USD 또는 "미국" —
  "달러"만 보면 홍콩달러가 걸린다, 테스트가 잡은 버그).
- **배당**: 국내 = 종합거래내역 입출금(`01`)의 배당·분배 적요, 미국 = 해외 일별거래내역 입금(`01`)의 배당 적요. NH는 해외 배당도
  계좌 기준으로 줘서 원화·달러 모두 API로 받을 수 있다(KIS와 다름). ⚠ 가정: `trd_amt`/`fc_trd_amt`가 세후 입금액,
  `tax_sum`/`fc_tax_sum`이 세금 — `check:nh`가 권리현황(`rightsHeld`의 세전 `rit_aloc_amt`)과 짝지어 자동 판정한다.
  해외 조회가 실패하면 배당 조회 전체를 실패시킨다(일부만 받은 결과를 정상으로 돌려주면 달러 배당이 빠진다).
- **공식 실현손익**: 국내·해외 통합 `/common/inquiry/v1/tradingPnl`(HTS 8229)을 국내만(국내해외구분 `1`·국가코드 `000`) 조회 —
  **기간 합계가 종목별 한 줄**(KIS는 매도 건별). 해외 기간손익은 통합 `/common/inquiry/v1/periodPnl`(HTS 8224, 주문일 단위·종목코드 없음).
  - 2026-12-21 NH가 국내 `/krstock/inquiry/v1/tradingPnl`·해외 `/gbstock/inquiry/v1/periodPnl`을 문서에서 없애고 통합 API로 옮겼다
    (명세 감시가 "명세에서 못 찾은 항목"으로 잡음, 라이브러리 이슈 #12). ⚠ 통합 API는 **목록이 `Output_0`(배열), 합계가 `Output_1`(객체)** —
    예전과 반대다. 필수 입력에 잔고유형(`bnc_tp_cd`)·국내해외구분·조회구분(`iqr_dit`)·국가코드가 늘었고 필드 이름도 바뀌었다
    (`sll_qty`→`sll_dcp_cns_qty`, `sll_amt`→`sll_dcp_cns_amt`, `pls_amt`→`rzt_pls_amt` 실현손익 / `sby_pls_amt` 매매손익, 세금 단독 필드는 없고
    `sll_xns_amt` 매도비용·`sdr_xps1` 제비용). 공식 문서: 수수료율을 가정해 계산하므로 실제와 차이가 날 수 있다.
  - 통합 `tradingPnl`은 해외(`2`)로 부르면 **해외도 종목별 줄**을 준다(예전 해외 `periodPnl`엔 없던 것) — `fetchNhOverseasTradingPnl`(0.3.0, 미국·USD·원화 기준, `iem_cd`=티커).
  - 2026-12-21 실키 기록: 통합 `tradingPnl`·`periodPnl` 모두 `Output_0` 배열·`Output_1` 객체로 응답(합계 필드 9개가 문서와 일치). 목록 줄은 매도 0건이라 아직 실측 전.
  - 예전 경로가 서버에서 아직 응답하는지, 새 API의 실제 응답 모양은 실키로 확인 전(`check:nh -- --record`).
- **입금 기준 원금**: 입출금내역(`depositWithdrawal`, HTS 8207)의 입금·출금 — 유형명(`act_trd_tp_nm`)·적요에 배당·분배·이자·환급·
  세금·수수료·이용료·취소·정정이 들어가면 제외(⚠ 가정), 통화 필드가 없어 원화로 본다. 타사 입고 건수는 종합거래내역 입출고(`02`)의
  "입고" 적요. 토스와 같은 `CashFlowSummary` 모양이다.
- 쓰지 않은 것: 다가오는 배당 확정분(`rightsScheduled`엔 금액이 없고 비율만), 주문 API 전부.

## LS증권·DB증권 (`src/ls/`, `src/db/`, 공용 `src/xingFamily.ts`, 2026-11-17)

**⚠⚠ 둘 다 실제 키로 한 번도 호출하지 않았다**(개발자에게 계좌가 없음) — 키를 받으면 **`npm run check:ls|check:db -- --record`부터**(가정을
PASS/WARN으로 판정하고 응답 모양을 `<증권사>-live.json`에 남긴다) → `spec:types` → `build`. 두 회사는 같은 계열 시스템이라(TR 코드
`CDPCQ04700` 등이 겹치고 토큰·응답 봉투가 같다) 공용 부분을 `xingFamily.ts`에 뒀다: 토큰 파일 캐시(`createXingTokenCache` — form
`appkey`·`appsecretkey`·`scope=oob`, 응답 `access_token|token`·`expires_in|expire_in`), 숫자(`xNum` — 정수는 JSON 숫자, 소수는 소수 문자열),
종목코드(`krSymbol` — `A005930`·ISIN `KR7005930003`), 계좌 거래내역 해석(`mapLedgerTrades`·`classifyLedgerDividends` — 적요 "매수/매도/배당",
⚠ 가정: 배당 세후 = 정산금액 `AdjstAmt`). **수익률은 평가손익 ÷ 매입금액으로 직접 낸다**(DB는 API마다 비율/퍼센트가 다르다).

- **둘 다 앱키 = 계좌 하나**(계좌 목록 TR 없음). LS는 C계열 응답 `OutBlock1.AcntNo`가 계좌번호를 되돌려 줘서 거기서 읽는다(키움처럼).
  DB는 계좌번호를 알려주는 응답이 없어 자격증명의 `accountNumber`(KB의 accountId와 같은, 쓰는 쪽이 정하는 표시용 라벨)를 계좌 id로 쓴다.
- **LS**(`openapi.ls-sec.co.kr:8080`, 전부 POST, 헤더 `tr_cd`·`tr_cont`·`tr_cont_key`, 요청 `<TR>InBlock(1)`, 응답 `<TR>OutBlockN`):
  보유 `t0424`(본문 `cts_expcode` 연속조회), 예수금·계좌 `CSPAQ12200`, 해외 `COSOQ00201`(OutBlock4 종목·OutBlock3 통화별 외화예수금 — 명세는
  객체라는데 공식 예시는 배열), 매매·입출금 `CDPCQ04700`(헤더 연속조회, 1년씩). 해외 매매 줄 종목번호가 ISIN이면 해외 잔고의 ISIN→단축코드로.
  게이트웨이 IGW 코드(토큰 무효 재발급·호출 초과 재시도)는 DB와 같은 판정(`xingFamily.classifyXingFailure`, 같은 계열이라는 가정 — 실키 미검증). 해외 잔고 `COSOQ00201`도
  C계열 헤더 연속조회로 끝까지 받는다(명세가 TR별 연속 여부를 적지 않음). ⚠ 오류코드표가 없어 **`rsp_cd`가 0으로 시작하면 정상**(00000·00001·00136·00133 계속·00200 조회내역 없음)으로 가정. 해외 배당은 이 표에서
  확인하지 못해 원화 배당만 계좌 기준으로 받는다(KIS와 같음, 달러 배당은 직접 확인 필요). 포털 "시작하기" 예제(tr_id·GET·CANO)는 명세와
  다르다 — 명세·TR 가이드만 따른다.
- **DB**(`openapi.dbsec.co.kr:8443`, POST, 헤더 `cont_yn`·`cont_key`, 요청 `{"In":{…}}`, 응답 `Out`·`Out1`…): 국내 잔고 `CSPAQ03420`(⚠ 평균단가
  필드가 없어 매입금액 ÷ 수량), 예수금 `CDPCQ00100`, 해외 `CAZCQ00400`(Out2 종목·Out1 통화별), 국내 매매·입출금 `CDPCQ04700`(최대 12개월 → 1년씩),
  해외 매매 `CAZCQ00200`(방향 2 매수·1 매도, 체결 순번 필드가 없어 id는 주문일·주문번호·결제일·수량·단가로 — 응답 순서에 기대지 않는다), 해외 배당 `CAZCQ01600`(**"배당금입금(외화)" 세전 + "배당세출금(외화)" 원천세 두 줄**을 같은 날·종목끼리
  짝지어 세후). 성공 = `rsp_cd 00000`, 2679(조회내역 없음)는 0건, IGW00121/00123 토큰 무효 → 재발급 1회, IGW00201 호출 초과 → 재시도. 토큰 발급은
  **1분 1건**·유효기간 안 재발급은 같은 토큰(공식). 원화·달러 배당 모두 계좌 기준으로 받는다. ⚠ **포털 응답 예시(resExample)엔 실제 고객 데이터로
  보이는 값**이 있어 저장소에 두지 않는다 — 명세 감시는 구조만(`db.json`), 테스트는 지어낸 값.
- **명세 감시**: LS `tr-guides.json`(공식 다운로드), DB 포털 TR 필드 명세 JSON(`guide/tr/property/{trId}` — 공개 API로 문서화된 것은 아님) →
  `spec/snapshots/ls.json`·`db.json` → `src/ls/lsSpec.gen.ts`·`src/db/dbSpec.gen.ts`(공용 생성기 `genBlockTypes`). 절차는 `notes/명세감시.md`.
  테스트 `test/lsDbClient.test.ts`(LS는 공식 TR 가이드 응답 예시 `test/fixtures/ls-spec-examples.json` — 계좌번호·계좌명은 가짜로 바꿈).
- 아직 구현하지 않은 것: 공식 실현손익 비교·입금 기준 원금 — 두 회사 모두 API는 있다(LS `FOCCQ33600`, DB `CSPAQ07800`·`CAZCQ00300`·`FOCCQ10800`).

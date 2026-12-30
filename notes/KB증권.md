# KB증권 Open API

한국어 | [English](KB증권.en.md)

> 이 패키지의 증권사 지식 노트. 지도·함정 요약은 [../CLAUDE.md](../CLAUDE.md).

구현: `src/kb/kbClient.ts`(조회 함수), `src/kb/kbSpec.gen.ts`(생성 타입). 실서버 점검은 `check:kb`(`notes/명세감시.md`).

kbsecurities/kb-openapi(공식 레포, `example/python/README.md`·
`frontend/src/app/openapi-test/samples.generated.json`의 TR 스펙 93종)를 기준으로 구현했다.
2026-08-17 실제 appKey로 호출해 인증·요청 포맷까지 확인했다.

## 계좌 하나에 고정된 앱키

**다른 증권사와 근본적으로 다른 제약: `appKey`/`appSecret`이 발급 시점에 계좌 하나에 이미 고정 바인딩된다.**
토스처럼 계좌 목록을 조회하는 TR도, KIS처럼 계좌번호를 매 요청에 실어 보내는 방식도 없다(93종 TR 스펙 어디에도
계좌번호 입력 필드가 없고, 실측으로도 계좌 관련 TR을 계좌번호 없이 호출하면 그 연결된 계좌의 데이터가 나온다).
한 사람이 KB 계좌를 여러 개(종합위탁·연금저축·IRP 등) 가져도 **API로 접근 가능한 건 그중 하나뿐**이다.
응답 어디에도 계좌번호가 없어 어느 계좌에 연결됐는지도 API가 알려주지 않는다.

그래서 `BrokerAdapter`(`listAccounts()`가 여러 계좌를 돌려주는 모델)를 구현하지 않고, `registry.ts`에도 등록하지 않는다.
`src/kb/kbClient.ts`의 조회 함수(보유·매매내역)를 쓰는 쪽이 직접 부른다.
`credentialFields.ts`의 `kb` 필드는 `appKey`·`appSecret`·`accountId`다 — **`accountId`는 KB에 보내는 값이 아니다.**
어느 계좌에 연결됐는지 API가 모르므로, 쓰는 쪽이 "조회 결과를 어느 계좌 id에 붙일지" 정하는 라벨일 뿐이다
(`getKbLinkedAccountId()`가 읽는다).

## 인증

- `POST /oauth2/token`, OAuth2 client_credentials. 요청·응답 전부 `{dataHeader:{ipAddr,macAddr}, dataBody:{...}}`로 감싼다
  (공식 example `auth_example.py`). `access_token`은 `dataBody.access_token`.
- TR 호출 헤더는 `appKey`와 `Authorization: bearer <token>` — **소문자 `bearer` 고정**(KIS의 `Bearer`와 다름).
- **`ipAddr`/`macAddr`를 빈 문자열로 보내면 계좌 관련 TR이 거부된다**(실측, "입력 전문 [dataHeader.ipAddr]를 확인해 주세요").
  example README의 "서버에서 호출하면 비워도 된다"는 투자정보(시세) 카테고리 얘기였다. 계좌 데이터는 형식만 맞춘
  placeholder(`127.0.0.1`/`00:00:00:00:00:00`)가 필요하다(실제 값은 검증하지 않는 것으로 보임).
- `expires_in`이 응답에 명시적으로 잡히지 않아 55분을 보수적 기본값으로 쓰고, KIS와 같은 이유로 `kb-token.json`에 영속화한다.
- Rate limit 수치가 공식 문서에 없어 KIS(4tps)보다 보수적인 2tps로 시작했다(`kbLimiter`). 근거가 생기면 조정.

## 쓰는 TR

93종 중 계좌번호 없이 호출 가능한 것으로 실측 확인된 것만.

- `SSQM2952`(계좌자산평가, `/api/v1/ssqm2952`) — 보유종목+평가정보. `is_cd`/`is_nm`/`hld_q`/`byng_amt`/`now_prc`/
  `byng_avr_prc`/`val_amt`/`val_pl`/`val_yld`/`crncy_cd`를 `HoldingPosition`에 매핑한다(`val_yld`는 KIS의 `evlu_pfls_rt`와
  같은 관례로 가정해 100으로 나눔). 입력은 `excg_mktpr_ccd`(거래소시세구분코드, 필수)만 필요하다. 수량(`hld_q`) 0 줄은 뺀다 — 검증하지 못한 필드라 값이 있고 정말 0일 때만.
- `SWQA2301`(계좌원장 거래내역 조회, `/api/v1/swqa2301`) — 매매내역. `strt_dt`/`end_dt`로 기간 조회가 되는 유일한
  후보였다(같은 목적의 `SSQM2341`은 실측 결과 `ordr_dt`(단일 날짜) 없이는 거부돼 기간 조회에 안 맞음).
  `inq_clsf5`/`inq_clsf6`을 `'1'`로 켜서 매수/매도만 서버 단에서 거르고, side는 `smry_nm`(적요명)의 "매수"/"매도"
  한글 텍스트로 판정한다(숫자 코드 `dl_typ_cd`의 정확한 의미를 실측으로 확인하지 못했다 — KB가 이미 내려주는 라벨을 신뢰).
  계좌원장이라 입출금·이자 같은 줄이 섞일 수 있어 **적요(`smry_nm`)에 "매수"/"매도"가 있고 종목코드(`stnd_is_cd`)가 있는 줄만** 거래로 본다.
  수수료·세금이 0이면 `null`로 돌려준다.
  연속조회 키 `nxt_key`(입출력)가 명세에 있는데 연속조회는 구현하지 않았다(0건이라 확인하지 못함) — 한 페이지만 받고, **응답에 `nxt_key`가 있으면
  잘린 목록을 돌려주지 않고 `KbHasMorePagesError`를 던진다**(`KbApiError`의 하위 클래스로 공개 export, `from`·`to`를 담는다 — 쓰는 쪽이 기간을 나눠 다시 부른다).
  `check:kb`도 `nxt_key`가 오면 WARN으로 알린다.

## 결과(`dataBody`)가 없는 응답

`kbPost`는 HTTP 200인데 `dataBody`가 없으면(업무 오류 봉투로 본다) `KbApiError`를 던진다. 예전엔 `?? []`로 넘겨 "보유 0건·거래 0건"이 됐고,
저장하는 쪽이 기존 기록을 지울 수 있었다. 성공 응답엔 늘 `dataBody`가 있다(2026-11-17 실측 기록). `dataHeader.resultCode`의 성공 값은 공식 자료에 없어
코드로 가르지 않는다 — 메시지에 결과 코드·문구를 `redactText`로 가려 붙인다.

## 공개 명세에서 계좌 TR이 빠졌다 (2026-09-14)

공식 저장소 커밋 "불필요 sample 삭제"(`a8ac610`)로 93 → 31종이 됐고(이후 "소스 정리"로 29종) 남은 건 "투자정보"뿐이다. 그래서 명세 감시·생성 타입은
그 직전 공개본 `159480c`(2026-07-29)를 고정 기준으로 쓴다(`spec/watch.json`의 kb, `spec/snapshots/kb.json`,
`src/kb/kbSpec.gen.ts` — `kbPost<TR>`이 요청·응답을 타입으로 건다). 명세는 한 줄 목록이고 `grid_cnt1` 뒤가 반복 줄
(`dataBody.Record1`)이다.

2026-11-17 `check:kb -- --record`: API는 그대로 응답하고 요약 필드가 고정 기준과 **정확히 같다**(봉투
`o_lngth·o_clsf·o_msg`만 더 있음). 생성 타입이 짚어낸 것: 보유의 시장을 명세에 없는 `mkt_clsf`로 읽어 **늘 null**이었다 →
통화로 정한다(`marketFromCurrency`, KRW→KR·USD→US).

## 검증 상태

위 매핑은 공식 TR 스펙과 실제 appKey로의 인증·요청 포맷 검증까지는 마쳤다(2026-08-17). 하지만 **연결된 계좌가 그 시점에
보유종목·매매내역이 전부 0건이라 0이 아닌 실제 값으로 필드 단위 검증은 못 했다.** 특히 `is_cd`/`stnd_is_cd`(종목코드)가 6자리
단축코드인지 12자리 표준(ISIN)코드인지조차 확인하지 못해 변환 없이 그대로 돌려준다. 실제 보유·거래가 생기면 값이 맞는지
반드시 다시 확인한다.

## 권한이 없어 실패하는 TR

`SWQM2302`(예수금조회, `/api/v1/swqm2302`, `tfnd_amt` 필드) — 93종 스펙에 있고 계좌번호 없이 호출하는 패턴도 위 두 TR과
같지만, **실제로 호출하면 `I446 "API 사용 권한이 없습니다"`(HTTP 500)로 거부된다**(실측, 2026-08-19). 스펙에 있다고 다
되는 게 아니라 계좌 등록 시 권한이 열린 TR만 호출 가능하다는 뜻이다. 그래서 KB의 예수금은 지원하지 않는다(`SSQM0005`와 같은 전례).

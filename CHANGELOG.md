# 변경 기록

한국어 | [English](CHANGELOG.en.md)

이 패키지는 [Semantic Versioning](https://semver.org/lang/ko/)을 따릅니다. 0.x 동안은 minor 버전이 호환 깨짐을 뜻할 수 있습니다.

## 0.7.1 — 2027-01-02

- 고침: 속도 제한 — 순서를 기다리던 호출이, 기다리는 사이 늘어난 대기 시간(한도 초과·남은 횟수 부족)을 무시하고 나가던 문제
- 고침: NH 입출금 요약이 `forceRefresh`를 입출금내역 조회에 넘기지 않던 문제. `fetchNhDepositWithdrawals`에 `opts`(선택)를 더했다

## 0.7.0 — 2026-12-31

- 추가: `TradeRecord.settlementDate`(선택) — 증권사 매매내역 응답에 적힌 결제일. 추정하지 않으며, 지금은 토스(`execution.settlementDate`, 한국 날짜)만 채운다. 결제 전이면 예정일이고, 토스가 값을 주지 않으면 `null`이다. 다른 증권사는 항목이 없다
- 추가: `TradeRecord.filledAt`(선택) — 증권사가 준 체결 시각 그대로(시차가 붙은 ISO 8601, 나눠 체결됐으면 마지막 체결). 지금은 토스(`execution.filledAt`)만 채운다. `executedAt`(날짜)은 그대로다

## 0.6.0 — 2026-12-31

- 추가: `hasUsableTossToken({ minRemainingMs })` — 지금 키의 토스 토큰이 메모리에 있고 만료 전인지 알려 준다. 발급도 네트워크도 하지 않는다
- 추가: `getTradeHistory` 옵션 `onFailedMarkets`(타입 `TradeHistoryOpts`) — 해외 매매내역만 실패해 국내만 돌려줄 때 `['US']`로 한 번 부른다(KIS·NH·DB). 돌려주는 값과 옵션을 주지 않았을 때의 동작은 그대로다
- 추가: `fetchDbDomesticBalance` — DB증권 국내 잔고만 조회한다(합계와 종목, 증권사 응답 필드 그대로)

## 0.5.1 — 2026-12-30

- 고침: 보유수량이 0인 잔고 줄(당일 전량 매도한 종목 등)을 보유 종목에서 뺀다 — KIS 국내(`TTTC8434R`)와 `fetchKbPortfolio`(`SSQM2952`). 수량이 없거나 숫자가 아닌 줄은 남긴다. 합계와 예수금은 그대로다

## 0.5.0 — 2026-12-28

- 추가: `HoldingPosition.previousClose`(전일 종가, 주당·실제 거래 가격)와 `HoldingPosition.dailyProfitLossAmount`(증권사가 알려 주는 일간 손익) — 둘 다 선택 항목이며
  **증권사 잔고 응답에 있는 값만** 채운다. 토스: `dailyProfitLoss.amount` → `dailyProfitLossAmount` / KIS 국내(`TTTC8434R`): 현재가 `prpr` − 전일대비증감 `bfdy_cprs_icdc` →
  `previousClose`(같은 줄의 등락율 `fltt_rt`와 맞지 않으면 `null`).
  그 밖의 증권사는 채우지 않는다(잔고 응답에 해당 필드가 없거나, 실키로 검증하지 못했다)
- 바뀜: `TossHoldingsItem.dailyProfitLoss`의 타입이 `unknown`(선택)에서 `{ amount: number; rate: number } | null`로 — 숫자로 바꿔 주며, 값이 없거나 숫자가 아니면 `null`

## 0.4.0 — 2026-12-22

대표 진입점을 번들러·WebView(브라우저 계열 런타임)에서도 쓸 수 있게 했다 — **호환 깨짐**: 파일 저장소가 하위 경로로 옮겨졌다.

- **깨지는 변경**: `createEncryptedFileStore`·`createPlainFileStore`(와 관련 타입)가 `@ultracat/korea-broker-api/stores`로 옮겨졌다(Node 전용).
  옮기는 법: import 경로만 `@ultracat/korea-broker-api` → `@ultracat/korea-broker-api/stores`로 바꾼다
- 추가: `BrokerDeps.tokenRevocation` — 증권사별로 만료 전 토큰이 거절될 때(`'reissue'` 재발급 | `'throw'`)의 정책. 기본은 지금과 같은 `'reissue'`
- 추가: `BrokerTokenRevokedError` — `'throw'` 정책에서 다른 곳의 새 발급으로 토큰이 무효화됐을 때 던지는 오류. `invalidateBrokerTokens`로 풀린다
- 추가: 선택 항목 `BrokerDeps.fetch` — HTTP 구현을 주입할 수 있다(WebView 네이티브 HTTP 등)
- 바뀜: 자격증명 키 해시를 `node:crypto` 대신 Web Crypto로 계산한다. `src/stores` 밖에는 Node 전용 모듈이 없다
- 바뀜: 토큰 발급 중 자격증명이 바뀌면(무효화) 이전 키로 발급한 토큰을 쓰지 않고 새로 시작한다

## 0.3.0 — 2026-12-21

- `fetchNhOverseasTradingPnl` 추가 — NH 공식 해외(미국) 종목별 실현손익(국내·해외 통합 `/common/inquiry/v1/tradingPnl`의 해외분, 원화 환산, `iem_cd`는 티커).
  예전 해외 기간손익(주문일 단위)에는 없던 종목별 값이다. NH 공식 문서: 수수료율을 가정해 계산하므로 실제와 차이가 날 수 있다
- NH 실제 응답 기록 갱신: 통합 손익 API가 목록 `Output_0`(배열)·합계 `Output_1`(객체)로 응답함을 실키로 확인(목록 줄은 아직 실측 전)

## 0.2.0 — 2026-12-21

NH투자증권이 국내·해외 손익 API를 통합 API로 옮긴 데 맞췄다 — **호환 깨짐**: `fetchNhDomesticTradingPnl`이 돌려주는 줄의 필드 이름이 바뀌었다.

- `fetchNhDomesticTradingPnl`: 없어진 `/krstock/inquiry/v1/tradingPnl` 대신 국내·해외 통합 `/common/inquiry/v1/tradingPnl`을 국내만 조회한다.
  줄 필드가 새 명세를 따른다 — 예: `sll_qty`→`sll_dcp_cns_qty`, `sll_amt`→`sll_dcp_cns_amt`, `pls_amt`→`rzt_pls_amt`(실현손익).
  세금 단독 필드는 없어졌다(`sll_xns_amt` 매도비용, `sdr_xps1` 제비용). NH 공식 문서: 수수료율을 가정해 계산하므로 실제와 차이가 날 수 있다
- 명세 감시(`spec/watch.json`)의 NH 목록: `krstockInquiryTradingPnl`·`gbstockInquiryPeriodPnl` → `commonInquiryTradingPnl`·`commonInquiryPeriodPnl`

## 0.1.1 — 2026-12-09

배포 절차만 바뀌었다 — 라이브러리 코드와 공개 API는 0.1.0과 같다.

- GitHub Actions의 trusted publishing(OIDC)으로 배포한 첫 버전(provenance 포함). 0.1.0은 소유자가 로컬에서 배포했다
- 배포 워크플로(`release.yml`)가 npm 배포 뒤 CHANGELOG의 그 버전 섹션으로 GitHub Release를 만든다(쓰기 권한은 그 잡에만, npm은 실행하지 않음).
  CHANGELOG에 그 버전 섹션이 없으면 npm에 올리기 전에 멈춘다

## 0.1.0 — 2026-12-09

첫 공개 배포.

- 토스증권·한국투자증권(국내·미국)·NH투자증권·키움증권·LS증권·DB증권·KB증권 Open API 클라이언트와 공통 어댑터(`BrokerAdapter`)·`configureBrokers` 주입
- 두 입구 `@ultracat/korea-broker-api`·`@ultracat/korea-broker-api/util`
- 토큰 저장소 `createEncryptedFileStore`(AES-256-GCM)·`createPlainFileStore`(평문, 테스트·개발용)
- 실서버 점검 도구 `npm run check:<증권사>`(저장소 안 개발 도구, npm 패키지에는 없음)
- 저장소 개발 도구(npm 패키지에는 없음): `npm run try -- <증권사>`(내 키로 체험, `docs/try.md`), `npm run verify`, `npm run smoke:pack`
- 문서: `docs/usage.md`(개발자 사용법)·`docs/try.md`(저장소의 `npm run try` 또는 npm 패키지 설치 후 스크립트 하나로 내 키 시험)
- 타입 선언(`.d.ts`)에 JSDoc 설명 포함 — 편집기에서 함수·필드 설명을 볼 수 있다(영어가 먼저, 한국어 원문이 아래; JS 출력에는 주석 없음)
- 사용 안내(`docs/usage.md`)에 공개 이름 전체를 증권사별로 정리한 공개 API 목록
- `/util`에 `kstMonthsAgo(n, now?)` — 한국 날짜 기준 n달 전의 `YYYY-MM`
- 증권사 함수 이름에는 증권사 이름이 붙어 있어(예: `tossDisplayName`·`fetchKisDomesticPrice`) 네임스페이스 없이 가져와도 겹치지 않는다. 날짜 도우미는 `/util`에 있다
- 자격증명이 없으면 `BrokerCredentialsMissingError`(`broker`·`label`·`fields`) — 사용자에게 보여 줄 안내 문구는 이 값으로 직접 만들 수 있다
- 잘린 목록을 정상 결과처럼 돌려주지 않는다: 연속조회가 페이지 상한에 닿거나(토스·한국투자·NH·키움·LS·DB) 같은 커서가 되돌아오면(토스·한국투자) 오류를 던진다.
  한국투자 국내 잔고도 연속조회로 끝까지 받는다
- KB증권 매매내역에 다음 페이지가 있으면 `KbHasMorePagesError`(`from`·`to`)를 던진다 — 기간을 나눠 다시 부르면 된다. KB 응답에 결과(`dataBody`)가 없으면 빈 목록 대신 오류
- 해외 잔고 조회만 실패하면 `getPortfolio`가 국내만 담고 `failedMarkets: ['US']`를 붙인다(한국투자·NH·키움·LS·DB)
- 토큰 파일 저장이 실패해도 호출은 실패하지 않는다 — 경고 로그를 남기고 그 실행 동안은 메모리 토큰을 쓴다(다시 발급하지 않음)
- LS·DB는 게이트웨이 오류 코드(토큰 무효 `IGW00121`·`IGW00123`, 호출 초과 `IGW00201`)도 보고 토큰 재발급·재시도한다. LS 해외 잔고도 연속조회로 끝까지 받는다
- 연속조회 표시는 "다음 있음"인데 다음 키가 비어 있으면 오류(키움·LS·DB). HTTP 200으로 온 실패(응답 해석 실패·업무 오류 등)의 `status`는 502
- 배당 후보 함수(키움·LS·DB)는 모두 `{ accountId, candidates }`를 돌려주고, 후보 타입 `KiwoomDividendCandidate`·`LsDividendCandidate`·`DbDividendCandidate`를 내보낸다
- `invalidateBrokerTokens`는 비동기(`Promise<void>`) — 비밀 저장소의 `remove()`는 `void | Promise<void>`
- DB증권 미국 매매 id는 체결 줄 자신의 값(주문일·주문번호·결제일·수량·단가)으로 만든다 — 조회 기간이나 줄 순서가 달라도 같은 체결은 같은 id(완전히 같은 줄만 `-2`…로 가른다)
- 명세 자동 업데이트 워크플로(`spec-watch.yml`)를 두 잡으로 나눴다: 의존성을 설치·실행하는 잡은 읽기 전용, PR을 여는 잡은 npm을 돌리지 않고 허용 경로만 담긴 패치만 적용한다. 배포 워크플로(`release.yml`)도 검사 잡과 배포(OIDC) 잡을 나눴다
- 토스 시장 정보(유의사항·지표 일봉·섹터)는 응답 모양이 예상과 다르면 빈 목록 대신 오류
- 보안 정책 `SECURITY.md`(저장소, 비공개 취약점 신고)
- 런타임 의존성 0개, Node 22 이상

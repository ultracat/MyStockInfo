# backend — 키움·NH·LS·DB증권

> 증권사 API 자체의 지식(인증·토큰·IP·연속조회·속도 제한·TR 코드·필드 매핑·세후 가정·명세 감시·실키 미확인 상태)은 라이브러리 노트 [../brokers/notes/키움-NH-LS-DB.md](../brokers/notes/키움-NH-LS-DB.md)에 있다 — 여기는 앱 쪽만.
> backend/CLAUDE.md에서 옮긴 상세. 요약·함정은 [../CLAUDE.md](../CLAUDE.md).

## 키움증권 (`routes/kiwoomReports.ts`, 배당 저장 `src/dividendSync/*`)

**⚠⚠ 실키로 한 번도 호출하지 않았다**(2026-11-09 사용자 요청: "명세와 GitHub만 보고 구현하고 실제 API Key로 연동 확인을 해야 한다는 점을 남겨 놓을 것"). 키를 받으면
`npm run check:kiwoom`부터(→ 라이브러리 노트).
- **공식 실현손익** `GET /api/kiwoom/realized`, **입금 기준 원금** `GET /api/kiwoom/cash-flows` — 라우트가 `kiwoomClient`의 결과를 그대로 화면 카드 모양으로 넘긴다
  (계산식·매핑은 라이브러리 노트).
- **배당 동기화**(분류 `brokers/src/kiwoom/kiwoomDividendSync.ts`, 저장 `src/dividendSync/*`): 배당 화면 진입 시 계좌 배당 기록을 API 내용으로 통째로 교체한다. 원화·달러 모두 동기화 소유(`isDividendSyncOwned`, `rowOwnership.ts`)
  — KIS·LS처럼 달러만 수동으로 두지 않는다.
- 계좌가 하나라 `accountId`는 조회에 안 쓰이고 로컬 저장소의 계좌 id로만 쓰인다. 키움 계좌 여럿은 증권사당 키 한 벌 구조(`credentialFields.ts`)라 미지원, 모의투자 미지원.

## NH투자증권(나무) (`routes/nhReports.ts`, 배당 저장 `src/dividendSync/*`)

**⚠ 실데이터 미검증(행 해석)** — 인증·계좌 목록·조회 엔드포인트는 정상 응답했지만(2026-11-09) 실데이터로 보유·거래·입출금 행 해석을 검증하지 못했다. 검증할 데이터가 생기면 `npm run check:nh`.
- **모의투자(03) 계좌의 앱 노출 범위**(도메인 선택 `baseFor`는 라이브러리 노트):
  - `listAccounts({ includePaper: true })`(`GET /api/accounts/nh?paper=true`)일 때만 오고 `BrokerAccount.paper=true` — 보유 종목·매매내역 화면과 설정만 붙인다.
    대시보드·종목별 수익·배당 화면은 실전만 받아 합계·순자산 스냅샷에 안 섞인다.
  - write-through 안 함(notes/로컬저장소-CSV.md), 배당 동기화·원금·공식 실현손익은 실전 계좌만(`fetchNhAccounts()` 기본값). 화면은 실전을 앞에(첫 계좌가 기본 선택).
- **배당 동기화**(분류 `brokers/src/nh/nhDividendSync.ts`, 저장 `src/dividendSync/*`): 국내·해외 **원화·달러 모두 동기화 소유**(`isDividendSyncOwned`, KIS와 다름). 해외 조회 실패 시 그 동기화를 통째로 실패시킨다 —
  일부만 받은 채 계좌 배당 기록을 교체하면 달러 배당이 지워진다.
- **공식 실현손익**(`GET /api/nh/realized`): 국내는 기간 합계가 종목별 한 줄이라(KIS는 매도 건별) 비교 카드도 종목별로 합쳐서 그대로 맞는다. 해외(미국)도 같은 통합 API의 해외분(`fetchNhOverseasTradingPnl`, 원화 환산·종목별 기간 합계, 2026-12-21) — 계좌 하나라도 실패하면 `overseasRows: null`(국내는 보여줌).
  - 2026-12-21 NH가 손익 API를 국내·해외 통합 API(`/common/inquiry/v1/tradingPnl`)로 옮겨 라이브러리 0.2.0에서 따라갔다(줄 필드 이름이 바뀜 — 라이브러리 노트).
    새 API엔 매도분 장부금액·세금 단독 필드가 없어 `buyAmount`=그 기간 매수금액(`byn_dcp_cns_amt`), `fee`=매도비용 합계(`sll_xns_amt`), `tax`=0 — 카드는 종목·수량·실현손익(`rzt_pls_amt`)만 쓴다.
  - 화면: 그 해 NH 달러 매도가 있으면 해외 비교 카드가 보인다(`SalesSections.tsx`, KIS·키움과 같은 패턴).
- **입금 기준 원금**(`GET /api/nh/cash-flows`): 토스와 같은 `CashFlowSummary` 모양이라 카드 공용.

## LS증권·DB증권 (배당 저장 `src/dividendSync/*`)

**⚠⚠ 둘 다 실키로 한 번도 호출하지 않았다** — 키를 받으면 `npm run check:ls|check:db -- --record`부터(→ 라이브러리 노트).
- **계좌 id**: 둘 다 앱키 = 계좌 하나. LS는 응답에서 계좌번호를 읽고, DB는 설정의 `accountNumber`(KB의 accountId와 같은 로컬 표시용 값)를 계좌 id로 쓴다.
- **배당 동기화 소유**: LS는 **원화 배당만** 동기화 소유(KIS와 같음, 달러는 수동), DB는 원화·달러 모두 소유.
- 앱의 부가 기능(공식 실현손익 비교·입금 기준 원금 카드)은 아직 없다 — 두 회사 모두 API는 있다(→ 라이브러리 노트).

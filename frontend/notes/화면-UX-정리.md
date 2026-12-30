# frontend — 화면 UX 정리

> frontend/CLAUDE.md에서 옮긴 상세. 요약·함정은 [../CLAUDE.md](../CLAUDE.md).

## 공용 패턴 (여러 페이지가 공유)

### 2026-11-18 화면 UX 정리 — 새 화면·카드를 만들 때 이것부터 쓴다
- **설명 문단은 `components/Hint.tsx`**(한 줄 + "자세히", 인쇄 땐 전부) — `<p style={{color:muted,fontSize:13}}>` 긴 문단을 새로 쓰지 말 것. 화면 맨 위 단독 안내는 `<Hint card>`.
- **CSV·Google Sheets 같은 버튼 묶음은 `components/ActionMenu.tsx`**(`<details>` 메뉴, 버튼을 누르면 닫힘, 바깥 클릭·Esc). 결과 문구는 메뉴 **밖**에(닫히면 안 보임).
- **요약 타일의 기간·범위 표시는 `components/TileBasis.tsx`**(2026-12-09) — 제목 오른쪽 배지(`누적`·`N년`, 상태색 금지)와 값 아래 범위 한 줄(+ⓘ `help-tip`, 오른쪽 끝 타일도 넘치지 않게 `name-tip-below-end`). 같은 이름의 금액이 화면마다 기준이 다르면 이걸로 드러낸다.
  패널은 `position:absolute`라 줌 포털 불필요. 줄 왼쪽에 놓이면 `align="left"`.
- **표 열 정렬은 `components/SortButton.tsx`**(2026-11-20 — 보유 종목·종목별 수익). 금액 열은 처음 ▼, 글자 열(`text`)은 ▲(가나다), 비활성 열은 흐린 ↕.
  금액·비율이 한 칸인 열은 `small` 버튼을 제목 아래에 하나 더(손익률 등 — 칸 모양과 같은 위/아래). `<th aria-sort={ariaSort(...)}>`를 같이 단다.
  비교는 `calc/sort.ts`의 `sortByValue`/`sortByText`(테스트 `frontend/test/sort.test.ts`) — **값이 없는 행(환율 미적용·비율 없음)은 방향과 상관없이 맨 뒤**
  (null을 0으로 치면 오름·내림에서 위치가 뒤바뀐다), 글자는 `Intl.Collator('ko', { numeric: true })`(한글이 영문보다 앞). 화면별 키는 `calc/portfolio.ts`의
  `sortHoldingRows`·`calc/stockReturns.ts`의 `sortStockReturnRows`. **정렬 상태는 표가 언마운트되지 않는 쪽에 둔다**(보유 종목 — HoldingsTable 절, notes/차트.md).
- **표 정렬·정돈 규칙(2026-11-20 표 점검)** — 새 표도 이걸 따른다.
  - `td`/`th` 기본은 오른쪽 정렬, 첫 두 열만 왼쪽(`styles.css`). **두 번째 열이 숫자면 `<table className="num2">`**, 셋째 열 이후의 글자 칸(종목·메모)은 `className="text"`.
  - 두 번째 값은 칸을 늘리지 말고 `cell-sub`(수수료·세금·취득금액·기준일·대략 수량·시장 등). 칸 첫 줄의 작은 회색 덧말은 `.cell-inline-muted`.
  - 수정 행은 같은 칸 배치에 입력칸을 `.stack-inputs`로 쌓고, 행 끝 버튼은 `.row-actions`(작은 버튼). 고칠 수 없는 행엔 버튼을 그리지 않고 이유는 표 위 `Hint`에.
  - 긴 메모는 `td.cell-memo`(200px에서 줄바꿈), 긴 주소는 `.cell-url`. **정보를 `title`에만 두지 않는다**(Electron에서 안 뜸).
  - 열 이름: 매입금액·평가금액·평가손익·손익률(실현손익만 세법 용어 "취득금액"). 비율은 `format.ts`의 `formatRatePct`(소수 둘째 자리, 손익은 부호).
  - 정렬 함수는 `calc/`에(`sortTrades`·`sortDividendRecords`·`sortRealizedSales`·`sortWatchRows`, 테스트 `frontend/test/sort.test.ts`), 페이지가 있는 표는 정렬을 바꾸면 1쪽으로.
    실현손익 매도 표는 `pages/realized/SalesTable.tsx`(해외·국내·세제혜택 세 곳 공용, 합계 줄 포함).
- **표의 종목 칸은 `components/StockCell.tsx`**(2026-11-20, 사용자 요청) — 종목코드 보통 글씨(`url`이 있으면 종목 링크) + 전체 이름 `cell-sub cell-fullname`(240px에서
  **줄바꿈, 자르지 않는다** — 예전엔 "이름 (코드)" 한 줄에 `cell-name-truncate`/`upcoming-cell-truncate`로 잘렸다). `children`은 코드 뒤 첫 줄(메모·배지·"보유 없음").
  표 거의 전부가 쓴다(보유 종목·종목별 수익·배당 목록(종목코드·종목명 두 열을 한 열로, 수정 행은 입력칸 두 개를 세로로)·매매내역·실현손익·관심종목·종목 링크·리밸런싱·
  보고서·분석 변동성·연말 절세·배당 달력·배당수익률·다가오는 배당·환율 효과·ETF 겹침·ETF 구성·공식 실현손익 대조). 대시보드 상세 팝업(`DonutDetailModal`)도 같은 모양 —
  종목 행은 코드 + 이름, 계좌 행은 `label`(번호) + `sub`(증권사·별칭, calc/overview.ts `accountTitle`). 안 바꾼 곳: 빠른 검색 목록·제목, 적립식 카드 제목, 상관계수 표 머리(짧은 이름),
  도넛 범례, 팝업 계좌 행 아래 종목 내역 줄(이미 작은 한 줄).
- **표의 계좌 칸은 `components/AccountCell.tsx`**(2026-11-20, 사용자 제안) — 계좌번호 보통 글씨 + 별칭 `cell-sub`(긴 별칭은 180px에서 줄임, `.cell-account`).
  "증권사 · 계좌" 한 칸이면 `sub`로 증권사를 별칭 앞에. 조각은 `accountLabels.ts`의 `accountParts`, select 옵션처럼 한 줄인 곳은 그대로 `formatAccountOption`.
  쓰는 곳: 보유 종목(전체 계좌)·매매내역(전체)·배당 기록 목록(표시용 번호로 적힌 배당도 `resolveDividendAccountId`로 별칭을 찾음 — 예전엔 별칭만 보였다)·
  실현손익(전체)·다가오는 배당·ISA·연금 한도. 대시보드 상세 팝업의 계좌 행 제목은 한 줄 그대로.
- **긴 화면 바로가기 `components/SectionNav.tsx`** + 카드 앞 `<div id=… className="section-anchor" />`(배당금·실현손익·설정·분석·대시보드 — 뒤 둘은 2026-12-01, 대시보드의 섹터·순자산 앵커는 `HoldingsCards`·`TrendCards` 안).
- **차트 폭은 `useContainerWidth()`(콜백 ref + ResizeObserver)** — 예전엔 480px 고정이라 넓은 카드의 절반만 썼다. ⚠ 콜백 ref인 이유: 차트가 데이터 없을 땐 상자 없이
  안내만 그리다 나중에 상자를 그려서, useRef + 마운트 effect는 상자를 놓쳤다(순자산 추이가 계속 480px). 숨긴 화면(폭 0)이면 직전 값을 둔다. 막대가 30px보다 가늘면
  막대 위 숫자를 빼고 라벨을 건너뛴다(DividendsChart). 순자산 추이는 0원이 아니라 기록 범위로 그리고 금액 눈금을 단다.
- **표 열 줄이기**: 금액 칸 안에 `<span className="cell-sub">`로 비율·두 번째 값(평균가·현재가, 손익·손익률) — 1280px 창에서 오른쪽 열이 잘렸다. `.cell-name-truncate`는
  이제 평소에도 220px(좁은 상자 140px). `.table-scroll`은 넘치면 가장자리 그림자(배경 local/scroll 4겹 — 표 행에 배경색을 주면 가려진다).
- 포지션 통화 금액은 `format.ts`의 `formatMoneyIn`(달러 `$58.00`), 수량은 `qtyFmt`. 0인 통화 줄은 타일에서 뺀다(StatTiles·PurchaseMarketTile).
- 폼 밖 `select`/`input` 기본 모양은 `styles.css`의 `:where(...)` 규칙(우선순위 0). 종목명 링크는 `a.stock-link`(평소 일반 글씨). 비활성 `button.primary`는 흐리게.
- 직접 입력 폼(배당 기록·매매내역)은 기본 접힘, 리밸런싱은 "현재 비중으로 채우기"와 1% 미만 접기, 종목별 수익은 보유 없는 종목 접기(합계엔 포함).
- 리밸런싱의 `currentPct`는 목표가 있으면 목표끼리(추가 투자금·현금 포함), 없으면 전체 평가금액 기준이라 **서로 더하지 않는다** — 둘 다 있으면 표를 두 묶음으로 나누고 합계는 "-". "현재 비중으로 채우기"(`currentWeights`)는 평가금액으로 다시 나눠 합을 100.0%로 맞춘다(2026-12-30).
- 화면 제목은 전부 `<h2 className="page-title">`(분석·리밸런싱·보고서가 h1이었다).

### 2026-12-31 접근성·안내 정리

- **이름표는 입력칸과 묶는다** — `<label htmlFor>` + 입력칸 `id`(또는 `<label>`로 감싸기). 연 화면은 숨겨진 채 남아 있으므로 `id`는 앱 전체에서 하나여야 한다(`화면-칸` 꼴, 예: `trade-add-qty`).
  `frontend/test/accessibility.test.ts`가 묶이지 않은 이름표와 겹치는 `id`를 막는다.
- **창(`role="dialog"`)은 `useDialog.ts`** — 처음 포커스, Tab 가두기, Esc, 닫은 뒤 포커스 되돌리기. `QuickSearch`·`DonutDetailModal`이 같이 쓴다. 창 상자에는 `tabIndex={-1}`도 준다(빈 곳을 눌러도 Esc가 듣게).
  포커스가 있던 칸이 사라지면 창으로 되돌리고, 한글 조합 중(`isComposing`)의 Esc·Enter·Tab은 무시한다.
- **흐린 글자 `--text-muted`는 밝은 화면에서 `#6f6d68`** — 예전 값(`#898781`)은 카드 위 3.50:1이라 작은 글씨 기준(4.5:1)에 못 미쳤다. 파란 글자는 `--accent-text`, 흰 글자를 얹는 파란 바탕은 `--accent-fill`을
  쓴다. `--series-1`은 그래프 색이라 그대로 두고 글자에 쓰지 않는다. 데스크톱·모바일 CSS를 같은 값으로 맞추고 `contrast.test.ts`가 비율을 잰다. `.cell-sub`에 `opacity`를 주지 않는다 — 빨간 실패 이유가 3.5:1로 떨어졌다.
- **`title`에만 있던 정보를 화면에 적었다** — 매수 유의사항 기간(배지 안), 적립식 계획의 달별 매수액, 52주 최저·최고 날짜, 토스 예수금 설명, Google 버튼이 막힌 이유(`GoogleConnectNote`), 보유 종목 CSV 가져오기의 덮어쓰기 안내,
  접은 사이드바의 메뉴 이름(`SidebarTip.tsx` — 사이드바가 넘침을 잘라 `position: fixed`로 `.app-shell` 아래에 그린다).

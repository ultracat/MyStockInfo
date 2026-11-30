# frontend

React + Vite 렌더러 UI (TypeScript). 라우터 라이브러리 없이 `App.tsx`가 `useState`로
페이지 상태를 직접 관리한다 — 페이지가 늘어나도 라우터를 도입하지 않는다.

## 구조

- `src/format.ts` — 공용 `Intl.NumberFormat` 인스턴스(`krw`, `usdFmt`, `formatKrw` 등).
  **렌더 바디나 행마다 호출되는 함수 안에서 `new Intl.NumberFormat(...)`을 직접 만들지
  않는다** — 로케일 데이터 조회가 있어 공짜가 아니라서, 행마다 새로 만들면 포지션
  30~50개짜리 렌더 한 번에 수백 번 생성된다(과거 `HoldingsTable.tsx`에서 실제 발생).
- `src/App.tsx` — 좌측 네비 + `page` 상태
  (`'overview'|'dashboard'|'stockReturns'|'dividends'|'trades'|'realizedGains'|'analysis'|'rebalance'|'report'|'watchlist'|'stockLinks'|'settings'|'about'`,
  기본값 `'overview'` — 사이드바 순서도 이 순서).
  새 페이지 추가 시 `Page` 타입과 `PAGES`·`NAV_ITEMS`에 항목(아이콘 컴포넌트 포함) 추가. **대시보드(Overview)만 바로 싣고 나머지 화면은
  `React.lazy`로 처음 열 때 불러온다**(2026-11-26 — 한 덩어리 622KB → 시작 288KB, 빌드 500KB 경고 해소). `PageSlot`의 `Suspense`가 "불러오는 중..."을 보이고,
  조각을 못 받으면 `PageErrorBoundary`가 받는다. 새 화면도 `lazy(() => import(...))`로. 조각도 `./assets/`라 CSP·file://와 무관(빌드 결과물을 file://로 열어 확인).
  **화면 유지(2026-11-16, 사용자 요청)**: 한 번 연 페이지(`visited`)는 지우지 않고 `display:none`으로 숨겨 둔다 — 메뉴를 옮겨도
  데이터·선택·필터가 남고, 스크롤은 페이지마다 적어 뒀다 되돌린다(`scrollByPage`, sizer 높이가 다시 재진 뒤 두 프레임 뒤에 한 번 더).
  예전엔 페이지를 새로 마운트해 매번 "불러오는 중"부터였다. 각 페이지는 `PageActivity`(`src/pageActivity.tsx`)로 보이는지 안다 —
  "고른 화면 **그리고 창이 보임**(`document.visibilityState === 'visible'`, `useSyncExternalStore`로 `visibilitychange` 구독, 2026-11-26)"이라
  창을 최소화·완전히 가리면 1분 새로고침·장 상태 폴링·`useWhenActive`가 멈추고, 다시 보이면 아래 `useResumeRefresh`가 그대로 돈다:
  - `useResumeRefresh(fn, ms)` — 다시 보일 때 마지막 갱신에서 `ms`(`RESUME_REFRESH_MS` 30초, 배당 동기화는 `HEAVY_RESUME_REFRESH_MS`
    10분)가 지났거나 데이터가 바뀌었으면 `fn`. **`fn`은 화면을 비우지 않는다** — `setLoading(true)`·`setX(null)`·선택 초기화 없이 지금
    선택(증권사·계좌·연도) 그대로 다시 받아 덮어쓰고, 실패하면 이전 값을 둔다. 선택을 초기화하는 마운트 effect 체인을 다시 돌리지 말 것.
  - **데이터 변경 신호** `markDataChanged()` — `api.ts`의 `request`가 쓰기 요청(POST/PUT/DELETE)마다 부른다. 화면 진입 때 저절로
    나가는 쓰기(배당 동기화·순자산 스냅샷·KB 동기화·Google 연결/내보내기, `BACKGROUND_WRITES`)는 빼고, 배당 동기화는 바뀐 게 있을 때만
    Dividends.tsx가 직접 부른다. 숨겨진 화면은 다음에 보일 때 간격과 상관없이 갱신하고, 변경을 한(보이는) 화면은 이미 반영했다고 본다.
    설정 화면은 데이터 변경 때만 계좌 목록을 다시 모은다(시간 간격으로 하면 입력 중인 별칭 칸을 덮어씀).
  - 숨겨진 동안 주기 작업을 멈춘다: 보유 종목 1분 자동 새로고침(`pageActiveRef`), 장 상태 10분 폴링(`useMarketStatus`), 다가오는 배당
    "갱신 중" 재요청·섹터 ETF 표 재요청(`useWhenActive` — 다시 보일 때 실행).
  - 실측(2026-11-16, CDP): 30초 안 복귀 시 API 호출 0건·즉시 표시, 숨긴 보유 종목 65초 동안 호출 0건, 30초 뒤 복귀 시 즉시 표시 + 뒤에서 갱신.
  - ⚠ 새 페이지·주기 작업을 만들면 위 셋(다시 볼 때 갱신, 숨김 중 정지, 화면 안 비우기)을 같이 챙긴다. `position: fixed` 모달은 포털이라
    숨긴 페이지에서 열려 있으면 그대로 보인다 — 지금 모달은 사이드바까지 덮어 열린 채로 메뉴를 못 옮기므로 문제없다.
  **`'overview'`(대시보드, `pages/Overview.tsx`)와 `'dashboard'`(보유 종목,
  `pages/Dashboard.tsx`) 이름이 헷갈리기 쉽다** — `Dashboard.tsx`는 이 세션
  훨씬 이전부터 있던 "보유 종목" 화면 파일명이라 그대로 두고, 나중에 추가된
  진짜 "대시보드"(전체 브로커/계좌 요약)는 이름 충돌을 피해 `Overview.tsx`로
  만들었다 — 페이지 id도 `'dashboard'`가 이미 선점돼 있어서 새 페이지는
  `'overview'`를 쓴다.
  **사이드바 접기**: `collapsed` 상태(로컬, 새로고침 시 초기화됨 — 영속화 안 함) +
  `.sidebar.collapsed` CSS(너비만 200px→56px로 줄임, `transition`으로 애니메이션).
  접힌 상태에서는 라벨(`<span>`)을 숨기고 아이콘만 남긴다(`nav-item`이 항상
  아이콘+라벨을 같이 렌더하다가, 접혔을 때만 라벨을 조건부로 뺌) — 아이콘은 외부
  라이브러리 없이 최소한의 인라인 SVG로 직접 그렸다(Feather 아이콘 스타일: grid/
  percent/repeat/sliders). 접기/펼치기 토글 버튼(`ChevronIcon`)은 사이드바 상단
  `sidebar-header`에 있고, 접힌 상태에서 `title`(hover 툴팁)로 라벨을 대신 보여준다.
  **레이아웃(`styles.css`)**: `html,body,#root`를 `height:100%`로 고정하고 `body`에
  `overflow:hidden`을 줘야 `.main`의 `overflow-y:auto`가 실제로 동작한다 — 예전엔
  `#root`가 `min-height:100vh`라 컨테이너 높이가 콘텐츠만큼 계속 늘어났고, 그래서
  `.main`이 절대 자기 안에서 스크롤 못 하고 body(문서 전체)가 스크롤돼 사이드바까지
  같이 밀려 올라갔다. `.sidebar`도 `height:100%`+`overflow:hidden`으로 뷰포트에 고정해
  스크롤에 안 따라오게 한다. 메뉴가 10개라, 창 높이를 아주 낮추면 `overflow:hidden` 때문에 아래쪽 항목이
  잘린다 — 문제가 되면 `.sidebar`의 메뉴 영역에 `overflow-y:auto`를 준다.
- `src/api.ts` — 백엔드 호출 레이어. 백엔드 포트와 API 토큰은 Electron이 렌더러 URL 해시(`#token=…&port=…`)로
  넘긴다 — `BASE_URL`을 그 `port`로 만들고(없으면 4317), 모든 요청에 `AUTH_HEADER`를 싣는다(포트는 고정이 아니다,
  `electron/CLAUDE.md`의 "포트는 고정이 아니다"). 에러 응답은 `{error, detail?}`을 기대.
- `src/types.ts` — 백엔드 응답 타입 미러링(`backend/brokers/src/types.ts`와 형태 유지). CSV 관련
  로컬 저장소 타입은 `StoredHolding`/`StoredTrade`.
- `src/brokers.ts` — `BROKER_LABELS`/`BROKER_ORDER`/`API_BROKER_IDS`/`CSV_ONLY_BROKER_IDS`.
  브로커 표시 이름/순서의 단일 소스(백엔드 `backend/src/knownBrokers.ts`와 짝) —
  Dividends.tsx/Settings.tsx/Dashboard.tsx/Trades.tsx가 전부 여기서 가져다 쓴다.
  `API_BROKER_IDS`(토스/KIS/NH/키움/LS/DB)에 없는 브로커는 CSV 전용(KB/삼성/미래에셋) — 실시간
  조회 없이 로컬 저장소로만 동작한다, 아래 "CSV 전용 브로커" 참고. `CSV_ONLY_BROKER_IDS`는
  `API_BROKER_IDS`의 여집합(`BROKER_ORDER.filter`) — Settings.tsx의 계좌 별칭 등록
  대상, Trades.tsx의 매매내역 수동 입력 대상 브로커 선택지가 이걸 쓴다(각 파일에서
  따로 필터링하지 않도록 여기 한 곳으로 뺌).
- `src/csv.ts` — RFC4180 최소 파서/직렬화(`parseCsv`/`toCsv`/`downloadCsv`, 라이브러리
  없이 직접 구현). `downloadCsv`는 UTF-8 BOM을 붙인다(없으면 엑셀/한글 스프레드시트가
  UTF-8로 안 열림). 배당금/보유종목/매매내역 세 화면이 공용으로 쓴다.
- `src/components/CollapseToggle.tsx` — 카드 헤더 우측 접기/펼치기 토글(공용, 처음엔
  Dividends.tsx 안에 있다가 Trades.tsx도 필요해져서 공용 컴포넌트로 뺌).
- `src/components/HoldingsTable.tsx`, `DividendsChart.tsx` — 표시 전용 컴포넌트. **표 열 정렬**(2026-11-20): `HoldingsTable`(보유 종목)과
  종목별 수익 표가 같은 `components/SortButton.tsx`를 쓴다(아래 "화면 UX 정리" 절). 보유 종목의 정렬 상태는 **Dashboard.tsx가 든다**(`holdingSort`) —
  증권사를 바꾸면 `portfolio`가 null이 돼 표가 언마운트됐다 다시 생겨서, 표 안의 state로는 고른 정렬이 초기화됐다. 비교는 `calc/portfolio.ts`의 `sortHoldingRows`
  (원화·달러를 `fxRate`로 환산). 행의 `account`는 `accountParts`로 나눈 `{number, label}` — "전체 계좌" 모드에서만 있다.
  종목 칸은 `StockCell`(아래 "화면 UX 정리" 절). 정렬 "종목"은 여전히 이름 가나다순.
  `DividendsChart`의 `fxRate` prop은 고정 숫자(`number|null`)뿐 아니라
  `(month: string) => number|null` 형태의 함수도 받는다 — Dividends.tsx/
  Overview.tsx 둘 다 이제 함수를 넘겨서, 막대 하나(= 한 달)마다 그 달의
  평균 환율로 환산한다(오늘 환율 하나로 전체 막대를 환산하던 예전 방식
  대신 — 아래 "배당금 월평균 환율" 절 참고). 내부에서
  `typeof fxRate === 'function' ? fxRate : () => fxRate`로 감싸서 두 형태를
  같은 코드 경로로 처리한다. 선택 prop `expectedRows`(Dividends.tsx만 넘김)는 **지급 전 예상 배당**을 같은 색
  `--series-1`의 흐린 막대(`EXPECTED_OPACITY` 0.35, 받은 배당과 2px 틈)로 위에 얹는다 — 새 색을 안 쓰는 건 "같은 측정값의
  미확정분"이라서다. 범례(받은 배당/예상)는 `expectedRows`가 있을 때만. Dividends.tsx는 다가오는 배당을 받아
  (`upcoming` state, `loadUpcoming` — 응답이 `refreshing`이면 5초 뒤 다시 부르고, 카드의 새로고침은 `refresh=true`) 표(`UpcomingDividends`의 `state` prop)와 이 막대(`upcomingMonthlyRows`)에 같이 넘긴다. 배당 기록이
  세후라 예상도 세후로 맞춘다 — 확정은 세전 − 세금, 나머지는 국내 15.4%·미국 15% 원천징수 가정(`KR_WITHHOLDING`/
  `US_WITHHOLDING`). 그래프의 증권사·연도 필터를 같이 탄다. 받은 배당이 없는 달(예상만)은 클릭해도 상세 팝업을 안 연다.
  막대 위 숫자는 예상이 얹힌 달만 둘 — 받은 배당은 **진한 막대 바로 위**(흐린 막대와 겹쳐서 `--surface-1` 테두리, `paintOrder="stroke"`),
  예상 포함 합계는 흐린 막대 위 `--text-muted`(흐린 막대가 낮아 겹치면 `LABEL_LINE`만큼 위로, 위 여백도 그만큼 늘림) — 사용자 요청 2026-11-16(합계 하나만 보이면 받은 금액을 모른다).
- `src/components/DonutChart.tsx` — 범용 도넛 차트(Overview.tsx의 보유종목/배당금
  비중 카드가 씀). `slices: {label,value,color}[]`만 받는다 — "어떤 데이터를
  카테고리로 접을지"는 전부 호출부 책임이고, 이 컴포넌트는 그리기만 한다. dataviz
  스킬은 파이/도넛을 기본으로는 권장하지 않지만(값이 비슷하면 구분이 어려움)
  사용자가 "원형 그래프"를 명시적으로 요청해서 그대로 쓰되, 품질 기준은 지킨다:
  카테고리 최대 6개(그 이상은 "기타"로 접어서 호출부가 넘김 — `--baseline` 회색),
  색은 검증된 categorical 팔레트(`--series-1`~`6`, `styles.css`), 조각마다 항상
  라벨을 보여주는 범례(호버에만 의존하지 않음 — 3~5번 슬롯이 대비 WARN이라 라벨이
  완화 조건이기도 함), 호버 시 해당 조각 강조 + 범례 항목 딤아웃.
- `src/components/DonutDetailModal.tsx` — Overview.tsx의 상세 팝업(보유종목 상세,
  연간 배당금 상세, 월별 배당 내역) 공용 목록 모달. 선택 prop `views`(`{id, label,
  rows, countLabel}[]`)를 넘기면 제목 아래에 보기 전환 버튼이 생긴다 — 월별 배당
  내역·연간 배당금 상세·전체 계좌 보유종목 상세 세 팝업 모두 "종목별"(기본, 예전
  화면 그대로)/"계좌별" 두 보기를 넘긴다(`rows` 하나만 넘기면 전환 버튼 없이 예전
  모양). 보유종목의 계좌별 보기(`holdingAccountRows`)는 계좌마다 평가금액·매입금액·
  손익률과 그 아래 종목별 수량·평가금액을 보여준다 — 이를 위해 `FlatHolding`에
  `broker`/`accountId`를 남긴다(API 브로커 포지션엔 accountId가 없어서 계좌별
  포트폴리오를 펼칠 때 붙인다). IRP처럼 memo로 나뉜 같은 종목은 계좌 안에서 합친다. 행의 선택 필드 `label`(심볼 없는 행의
  제목)·`details`(행 아래에 펼치는 하위 내역)는 계좌별 보기용이다 — 계좌 한 줄
  아래에 그 계좌의 종목별 배당금을 펼친다. 계좌별 묶음은 Overview.tsx의
  `calc/overview.ts`의 `accountDividendRows(…, 날짜 접두어)`(월별 `2026-10` / 연간 `2026` 공용, 달러는
  기록마다 지급월 평균 환율)가 만들고, 배당 기록의 `accountId`가 토스처럼 표시용 계좌번호
  (별칭의 `accountNumber`)로 적혀 있으면 내부 accountId로 되돌려 같은 계좌로 묶는다.
- `src/components/MonthlyReturnChart.tsx` — 월별 diverging 막대(0% 기준선 위/아래로
  자람, Overview.tsx의 "누적 수익률 (매월 말, 투자금 대비)" 카드 — 2026-11-18 전엔 "매월 보유종목 투자금 대비 수익률" — 가 씀). 카테고리 색이 아니라
  `--good`/`--critical`(status 색)을 쓴다 — 이 값 자체가 손익(좋다/나쁘다)을
  뜻해서 color-formula.md의 "series가 곧 good/bad면 status를 입는다" 규칙에 해당.
  **기준선 위/아래 영역 높이가 비대칭이다** — 값이 전부 양수(또는 음수)인 흔한
  경우, 안 쓰는 쪽 절반이 통째로 빈칸이 되던 걸(막대와 아래 월 라벨 사이가
  불필요하게 벌어짐) 고쳐서, 양수/음수 각 쪽 최대값에 비례해 위/아래 높이를
  따로 잡는다(막대 하나당 픽셀 비율은 전체 공통이라 크기 비교는 그대로 정확함).
  **툴팁이 위/아래·좌/우로 자동 뒤집힌다**(`vAlign`/`hAlign`) — 값이 큰 막대는
  꼭대기가 차트 그리기 영역 맨 위에 바싹 붙어서, 기본 배치(막대 위에 툴팁)로
  두면 카드 안내 문구나 제목과 겹쳐 잘린 것처럼 보였다(뷰포트 좌표가 아니라 이
  차트 자기 그리기 영역 안에서의 여유로 판단 — 페이지 어디에 있든 동일 기준).
  좌우도 마찬가지로, 가장자리 막대는 가운데 정렬 툴팁이 차트의
  `overflowX:auto` 스크롤 영역 밖으로 반쯤 튀어나가 잘렸던 걸, 그 경우 막대
  안쪽 모서리에 붙여서 항상 스크롤 영역 안에 들어오게 했다.
- `src/components/MonthlyInvestmentChart.tsx` — 총 투자금(파랑, `--series-1`)과 총
  수입금=평가금액(주황, `--series-2`) 두 선을 겹쳐 그리는 line chart(Overview.tsx의
  "월별 총 투자금 · 총 수입금" 카드가 씀) — 비율이 아니라 절대금액 두 계열을
  비교하는 거라 diverging 막대가 아니라 카테고리컬 색 2개짜리 line이 맞다.
  `Overview.tsx`의 `monthlyAmountRows`와 `MonthlyReturnChart`의 입력이 같은
  월별 보유수량 체크포인트에서 파생되므로 그 계산은 한 번만 하고 두 컴포넌트가
  나눠 쓴다. **투자금은 매매내역에서 재구성하지 않고 오늘 보유종목의 실제
  매입금액을 그대로 쓴다** — 처음엔 매매내역을 시간순으로 훑으며 평균원가법으로
  "그 달까지 누적 투자금"을 재구성했는데, 계좌마다 매매내역이 다 안 모여있을 수
  있어(write-through 캐시 한계) 최신 달 투자금이 상단 "총 매입금액" 통계와
  어긋날 수 있다는 문제가 있었다 — 사용자가 "매입 원가로 계산하지 말고
  보유종목을 가지고 투자금을 계산해달라"고 명시적으로 요청해서, 지금은 오늘
  기준 평단가(`avgCostKrwBySymbol` = 오늘 매입금액 ÷ 오늘 수량, 이미 신뢰할 수
  있는 값)를 고정해두고 매달 보유수량(매매내역에서 재구성하는 건 이 부분뿐)에
  곱하는 방식이다. `MonthlyReturnChart`와 툴팁 자동 뒤집힘 로직(`vAlign`/
  `hAlign`)을 그대로 공유하되, 3줄짜리 텍스트라 위쪽 여유 판단 기준값을 조금
  더 크게(40→60) 잡았다 — headroom 배수(1.1배)의 경계값이라 40 기준으론
  최고점이 카드 안내 문구와 살짝 겹치는 경우가 있었음. **평가금액(총 수입금)은
  오늘 현재가가 아니라 그 달의 실제 종가를 쓴다** — 처음엔 두 카드 다 그 달
  보유수량에 오늘 현재가를 곱했는데(그래서 그래프가 사실상 "수량 증감만
  반영된 오늘 가격 기준" 곡선이었다), 사용자가 "오늘 현재가 말고 해당 달의
  금액으로 계산할 수 있냐"고 물어서 토스 일봉 API(`GET /market-info/monthly-close-prices`,
  `backend/CLAUDE.md`의 "월별 종가 조회" 절 참고)를 새로 연동했다. `loadAll()`이
  지금 보유 중이면서 매매내역도 있는 종목만 대상으로 이 API를 한 번 호출해
  `monthlyClosePrices` state에 담고, `closePriceBySymbolMonth`(useMemo)가
  `symbol → month → {closePrice, currency}` 조회용 맵으로 바꾼다.
  `monthlyAmountRows` 계산에서 그 종목·그 달의 종가가 있으면 그걸, 없으면
  (토스 미연동, 그 달 봉을 못 찾음 등) 오늘 현재가로 그대로 대체한다 — 이
  fallback 덕에 토스 연동이 없어도 카드 자체는 예전처럼 계속 동작한다.
  **이 종가 조회는 `loadAll()`을 안 막는다** — 종목 수만큼 API를 호출해서(종목당
  1~2페이지) 콜드 캐시 기준 수 초가 걸리는데(`backend/CLAUDE.md`의 "월별 종가
  조회" 절 참고), 처음엔 `loadAll()` 안에서 그냥 `await`해서 대시보드 진입 시
  화면 전체가 몇 초간 "불러오는 중..."으로 멈추는 문제가 있었다. 지금은
  `loadMonthlyClosePrices(heldSymbols, allTrades)`를 `loadAll()`의 나머지가
  끝나고 `setLoading(false)` 되기 전에 `void`로(=await 안 하고) 호출만 해두고,
  응답이 오면 그때 `monthlyClosePrices` state만 갱신한다 — 화면은 오늘
  현재가로 즉시 뜨고, 이 두 카드만 몇 초 뒤 조용히 더 정확한 값으로 바뀐다.
  진행 중엔 두 카드 설명문 아래에 안내 문구가 붙는다(`loadingClosePrices`
  state). 새로고침을 연타해도 오래된 응답이 최신 상태를 덮어쓰지 않도록
  `monthlyCloseRequestId`(useRef 카운터)로 마지막 호출만 반영한다.
- `src/components/NetWorthChart.tsx` — "순자산 추이(기록 시작 이후)" 카드(위 두
  카드 바로 아래) 전용. **2026-11-18부터 0원이 아니라 기록 범위(최저~최고 ±여백)로 그리고 왼쪽 금액 눈금(`Y_AXIS`)·카드 폭 맞춤·날짜 라벨 건너뛰기**(아래 "화면 UX 정리" 절). `MonthlyInvestmentChart`와 그리는 방식(2-series line,
  `--series-1`/`--series-2`)은 똑같지만 입력이 다르다 — 매매내역 재구성 근사치가
  아니라 `backend/CLAUDE.md`의 "일별 자산 스냅샷" 절에서 하루 한 번 실제로 기록해둔
  값을 그대로 그린다. `loadAll()`의 나머지 로직(합계 계산)이 끝난 직후 그 합계를
  `api.capturePortfolioSnapshot(...)`으로 서버에 기록한 다음(실패해도 무시),
  `api.listPortfolioSnapshots()`로 전체 이력을 다시 받아 `netWorthSnapshots`
  state에 채운다 — 기록 자체가 실패해도 목록 조회는 별도로 항상 시도해서, 이미
  쌓여 있는 과거 기록은 그대로 보여준다.
- `src/accountLabels.ts` — `(broker, accountId) → label`(백엔드 `account-labels`) 조회용
  공용 유틸. `accountLabelKey(broker, accountId)`(맵 키 조합 — accountId만으로는 브로커
  간에 우연히 겹칠 수 있어서 broker도 같이 묶는다), `formatAccountOption(account, label?)`
  (계좌 select 옵션 텍스트 — `accountType`이 있을 때만 괄호를 붙인다: CSV 전용 브로커의
  로컬 저장소 계좌는 `accountType`이 없어서, 예전엔 여기서 무조건 괄호를 붙이다가
  "123-45-678901 (undefined)"가 그대로 찍히는 버그가 있었다). Dashboard.tsx/Trades.tsx/
  Dividends.tsx/RealizedGains.tsx가 전부 여기서 가져다 쓴다. `formatAccountOption`은
  라벨 문자열이 아니라 라벨 엔트리 전체(`findAccountLabel`)를 받는다 — 엔트리의
  `accountNumber`(표시용 계좌번호, 토스 accountSeq "1" 대신 보여줄 실제 번호)를
  `displayAccountNumber`로 같이 반영하기 위함(`backend/CLAUDE.md`의 "계좌 별칭" 절).
- `src/marketInsights.ts` — 토스 시장 정보 보조 기능 훅(백엔드 `src/marketInsights.ts`와 짝):
  `useStockWarnings(symbols)`(종목 집합이 바뀔 때만 조회 → `components/WarningBadges.tsx` 배지, 보유 종목 표·관심종목 표),
  `useMarketStatus()`(10분마다), `anyMarketOpen()`(둘 다 모르면 true — 토스 미연동이면 예전처럼 새로고침),
  `describeMarket()`. Dashboard.tsx는 `marketOpenRef`로 인터벌 콜백이 최신 장 상태를 보게 해서, 국내·미국이 모두
  `closed`면 1분 자동 새로고침 호출을 건너뛴다(수동 새로고침은 그대로). Overview.tsx는 "섹터 비중" 도넛
  (`sectorSlices` — 백엔드 `weights`대로 평가금액을 섹터에 배분, `sector: null`·응답 없는 종목은 회색 "분류 안 됨", 첫 로딩
  수십 초라 별도 상태, `etfPending`이면 30초마다 최대 6번 다시 받아 ETF 분류를 채움)과
  월별 수익률 카드 아래 "그 달 수익률 — 지수와 비교" 표(`indexComparisonRows` — 내 보유종목은 `monthlyAmountRows`로 단순 Dietz 근사:
  (평가 변화 − 투자금 변화) ÷ 전월 평가)를 둔다.
- `src/components/UpcomingDividends.tsx`(배당금 화면, 월별 카드 아래) / `src/components/OfficialRealizedCompare.tsx`(실현손익
  화면, `broker` kis|nh|kiwoom — 증권사 필터가 전체이거나 그 증권사일 때) — 키가 없으면 비교 카드는 안 그리고(409), 다가오는 배당은
  `available:false`일 때 **카드 자리에 "한국투자증권 키를 등록하라"는 안내**를 그린다(사용자 요청 2026-11-16). 다가오는 배당의 미국 행은
  `currency: 'USD'`라 "국내"/"해외 (미국)" 두 묶음(`DividendSection`, 소제목 + 표 + 합계)으로 나눠 그린다 — 금액은 달러(`usdFmt`, 주당은
  `usd4dp`), 합계도 묶음마다 따로(환율로 합치지 않는다, 사용자 요청 2026-11-16).
  줄 순서는 **지급일 → 계좌**(`calc/dividends.ts`의 `sortUpcoming` — 지급일(미정은 뒤) → 증권사 `BROKER_ORDER` → 계좌 → 종목명, 사용자 요청 2026-12-01). 지급일(`upcomingDateKey`)이
  바뀌는 줄은 `tr.date-break`(위 테두리 2px `--series-1` 60%)로 날짜 묶음을 구분한다.
  비교 카드는 응답의 계좌(KIS `accountId`=`CANO-상품코드` 하나, NH `accountIds`=실전 계좌 전부)와 같은 계좌의 **KRW 매도 전부**
  (세금 유형 무관)를 앱 쪽 값으로 쓴다. NH 증권사 값은 종목별 기간 합계라 카드가 종목별로 합치는 방식과 그대로 맞는다.
  해외 카드는 KIS만(NH 해외 기간손익엔 종목코드가 없음).
- `src/components/KisStockInsights.tsx` — 관심종목 상세(통화 KRW일 때) 아래 "종목 정보 (한국투자증권)". `kind`로
  ETF(NAV·괴리율·구성 종목 상위 30)와 주식(현재가 기준 투자지표 PER·PBR·EPS·BPS·시가총액·52주 고저 + 재무비율·투자의견)을 가르고 뉴스 제목은 둘 다.
  키 없음(409)·해외(400)면 안 그린다. 재무비율은 2026-11-17부터 KIS 재무 API가 막혀 "응답하지 않음" 안내가 나온다(`backend/CLAUDE.md` 종목 상세).
- `src/components/PrincipalCard.tsx`(`broker` toss|nh|kiwoom) — 보유 종목 화면(토스·NH, API 계좌)의 "입금 기준 투자원금과 수익". 자산 =
  평가금액 + 예수금(달러는 `effectiveFxRate`), 원금 = 백엔드 순입금(달러 입출금은 그때 환율). "전체 계좌"면 실전 계좌 전부를 합친다
  (모의투자 계좌를 고르면 카드를 안 그린다). 증권사를 바꿀 때 상태가 섞이지 않게 `key={broker}`로 다시 마운트한다.
- **모의투자 계좌(NH, `BrokerAccount.paper`)** — `api.listAccounts(b, { includePaper: true })`는 보유 종목(Dashboard.tsx)·
  매매내역(Trades.tsx)·설정(Settings.tsx)만 부른다. Dashboard의 "전체 계좌" 합산(`loadLivePortfolioAll`)은 `paper`를 빼고
  선택지 이름을 "전체 계좌 (모의투자 제외)"로 바꾼다. Overview·StockReturns·Dividends는 옵션 없이 불러 실전만 받는다 —
  합계·순자산 스냅샷에 가상 자산이 섞이지 않게. 설정의 계좌 별칭 표는 모의투자에 "(모의투자)"·세금 유형 "해당 없음".
  타사 입고 건수가 있으면 수익이 부풀 수 있다고 굵게 알린다. 연도별 표는 기본 접힘.
- `src/kbSync.ts` — `getKbLinkStatus()`: `api.getCredentialStatus()`(KB 자격증명
  저장 여부) + `api.getCredentialInfo()`(KB `accountId` 필드, `kind:'account'`로
  이미 노출됨)를 합쳐 `{configured, linkedAccountId}`를 돌려준다. KB Open API는
  appKey/appSecret이 계좌 하나에 고정 바인딩돼(backend/CLAUDE.md의 "KB증권 Open
  API" 참고) `BrokerAdapter`로 등록할 수 없으므로, Dashboard.tsx/Trades.tsx가 각자
  마운트 시 이걸 불러 "KB가 API로 연동돼 있는지, 어느 계좌인지"를 알아내고, 그
  계좌가 화면에 보일 때 `api.syncKbHoldings`/`syncKbTrades`를 백그라운드로 호출해
  로컬 저장소를 최신화한다(**Settings.tsx엔 더 이상 수동 동기화 버튼이 없다** —
  아래 "CSV 전용 브로커 분기" 절 참고). Toss/KIS처럼 60초 폴링은 하지 않는다(KB
  rate limit이 공식 문서에 없어 보수적으로 잡아둔 상태라, 화면 진입 시 한 번 +
  수동 새로고침 버튼으로 충분하다고 판단).
- `src/pages/Settings.tsx` — 브로커별 자격증명 폼. **하드코딩이 아니라 백엔드의
  `GET /api/settings/credential-fields`를 읽어 동적 렌더링** — 새 브로커/필드는
  백엔드 `credentialFields.ts`만 고치면 여기는 자동 반영됨. "API 키 등록" 폼은 처음 열 때 **아직 연결 안 된 증권사**를 고른다(`status` prop, 사용자가 한 번 고르면 그대로 — 2026-11-18). 이 폼의 브로커
  선택지는 `API_BROKER_IDS`가 아니라 **자격증명 필드가 실제로 있는 브로커**
  (`fieldSpecs[id]?.length > 0`)로 고른다 — KB증권처럼 CSV 전용이면서 자격증명은
  받는 브로커(아래 `kbSync.ts` 절 참고)가 생기면서 `API_BROKER_IDS`만으로는
  "이 브로커가 자격증명 폼이 필요한가"를 못 가려서 갈라놨다. "증권사 연동 상태" 표도
  같은 기준(`fieldSpecs`)으로 "CSV 전용" vs 상태 표시를 가르고, `API_BROKER_IDS`에
  없는데 자격증명은 있는 브로커(KB)는 상태 뒤에 "(CSV 전용 + 동기화 가능)"을 덧붙인다.
  "계좌 정보" 컬럼은 `api.getCredentialInfo()`(`GET /settings/credential-info`)로
  받은, 저장된 자격증명 중 `kind === 'account'`인 필드(KIS의 계좌번호/상품코드, KB의
  계좌번호)만 보여준다 — appKey/Client ID 같은 나머지 비밀 아닌 필드는 이 표에서도
  안 보여준다(백엔드가 애초에 응답에서 뺌, `backend/CLAUDE.md`의 `credentialFields.ts`
  참고). 자격증명 저장/해제(`ApiKeyCard`의 저장 / `Settings.tsx`의 `onClearCredential`)가 성공하면
  `refresh()`를 다시 불러서 이 컬럼도 같이 갱신된다.
  "계좌 별칭 · 세금 유형"
  카드는 `(broker, accountId) → label`(별칭)과 `(broker, accountId) → taxType`
  (ISA/연금저축/IRP/일반) 둘 다 관리하는 **유일한 화면**이다 — 편집 UI를
  여러 화면에 중복해서 두지 않으려는 결정으로, Dashboard.tsx/Trades.tsx/
  Dividends.tsx는 별칭을, `RealizedGains.tsx`는 세금 유형을 표시/계산할 때
  읽기만 한다(`api.listAccountTaxTypes()`, `backend/CLAUDE.md`의 "계좌별 세금
  유형" 절 참고 — 처음엔 세금 유형 편집 UI가 RealizedGains.tsx 안에 따로
  있었지만, "설정의 기존 별칭 화면에서 같이 설정되게 해달라"는 피드백으로 여기로
  옮겼다). "알려진 계좌" 목록은 라벨/세금 유형이 이미 붙은 계좌 +
  holdings-store/trades-store/배당 기록에 실제로 나온 accountId(CSV 전용
  브로커) + **API 브로커(토스/KIS)의 실시간 계좌 목록**(자격증명이 설정된
  경우만, `listAccounts`)까지 전부의 합집합이다(`refreshAccounts()`) — 별칭은
  CSV 전용 브로커 전제라 API 브로커 계좌엔 거의 안 쓰지만, 세금 유형은
  **API 브로커 계좌에도 똑같이 필요하다**(API 증권사에도 ISA 계좌가 있어
  이 목록에 API 브로커를 추가하게 됐다). 데이터가 없어도 "새 계좌
  등록" 폼으로 라벨만 미리 등록해둘 수 있고(사용자가 실제로 이렇게 씀 — 계좌부터
  이름 붙이고 나중에 CSV로 채움), 반대로 라벨이 없어도 실제 데이터가 있으면
  목록에 뜬다. 세금 유형은 "세금 유형" 열의 `<select>`(`taxTypeFor`/
  `onChangeTaxType`)로 고르는 즉시 저장된다(별도 저장 버튼 없음) —
  `GENERAL`(일반계좌)로 되돌리면 엔트리 자체를 지운다(저장 안 돼 있으면
  기본값이 `GENERAL`이라 결과가 같음). **KB증권 실시간 동기화는 이 화면에 없다**
  — "API 키 등록" 폼에서 appKey/appSecret/계좌번호를 저장하기만 하면, 실제
  동기화는 Dashboard.tsx/Trades.tsx에서 그 계좌를 선택할 때 자동으로 일어난다
  (아래 `kbSync.ts` 절 참고, 예전엔 여기 별도 카드에 수동 버튼이 있었지만
  "화면 들어가면 알아서 최신화"가 더 낫다는 피드백으로 없앴다).
  **"한국수출입은행 환율 인증키" 카드**(2026-11-16 — 다시 사용자 입력으로): 제목 옆 "입력 필요/저장됨", password 입력칸,
  "확인 후 저장"(백엔드가 실제 조회로 키를 확인 — 틀린 키는 400, 한도 마감·연결 실패는 저장 + `warning`), "지우기".
  **키 값은 받아 오지 않는다**(`getEximbankKeyStatus()`는 `{configured}`뿐) — 저장 뒤 입력칸은 비우고 "바꿀 때만 입력".
  결과 문구는 화면 맨 위 공용 message가 아니라 카드 안(`EximbankKeyCard`의 `note`)에 — 카드가 아래쪽이라 위 문구는 안 보인다.
  키링 없는 Linux면 저장 버튼을 막는다(`secureStorage.available`). `Dividends.tsx`는 키가 없고 달러 배당이 있으면
  화면 위 `notice`로 알린다(`loadEximbankStatus`, 다시 보일 때도 갱신 — 설정에서 키를 넣고 돌아오면 사라진다).
  ⚠ 이력: 이 칸은 ① 처음엔 여기서 입력(평문 저장) → ② 개발자 키를 빌드에 내장하며 없앴다가 → ③ 다시 생겼다.
  ②는 개발자 PC의 로컬 빌드에서만 동작했고 **GitHub Actions로 만든 배포본엔 키가 없어 원래 동작하지 않았다**
  (`backend/CLAUDE.md`의 "환율 조회" 절). 그 아래 "USD/KRW 환율" 카드는 수동 환율(`1 USD = ? KRW`) 입력이다.
  "Google Sheets 연동" 카드는 **먼저 사용자 OAuth 클라이언트(Client ID/Secret)를 넣는다**(2026-11-16 — 예전엔 빌드에 박혀 입력칸이
  없었지만 배포본엔 실제로 들어간 적이 없었다, `backend/CLAUDE.md`의 "Google Sheets 연동" 절). 클라이언트가 없거나 "바꾸기" 중이면
  입력칸(`GoogleSheetsCard`의 `editing`), 있으면 `clientId`만 보여 주고 "바꾸기/지우기". Secret은 받아 오지 않는다. 클라이언트를 바꾸면 서버가
  연결을 끊고 `disconnected: true`를 준다 → 카드 안 문구(`clientNote`)로 다시 연결하라고 알린다. 그다음 `api.getGoogleStatus()`로 연결 상태(`connectStatus`: `idle`/
  `waiting`/`connected`/`error`)를 1.5초 간격 재귀 `setTimeout`으로 폴링하다가
  `waiting`이 아니게 되면 멈춘다. "Google 계정 연결" 클릭 시 `api.connectGoogle()`이
  시스템 브라우저를 열게 만들고(백엔드가 즉시 응답, 실제 로그인은 그 브라우저에서),
  연결되면 이메일과 스프레드시트 링크(`target="_blank"`, electron/CLAUDE.md의
  `setWindowOpenHandler`로 시스템 브라우저로 열림)를 보여준다.
  "데이터 백업/복원" 카드(맨 아래) — 백업 다운로드는 `api.downloadBackup()`이
  받은 `Blob`을 `csv.ts`의 `downloadBlob`(CSV 전용이던 다운로드 트리거를
  범용으로 뺌)으로 저장한다. **복원은 파일을 고른다고 바로 실행되지 않는다** —
  `restoreFile` state에 담아두고 "현재 데이터가 전부 대체된다"는 경고 문구 +
  "정말 복원하기" 버튼을 보여주는 2단계 확인을 거친다(네이티브 `confirm()` 없이
  인라인 state로 확인 단계를 두는 이 앱의 기존 관례 — Dividends.tsx의 인라인
  수정 저장/취소와 같은 패턴). 업로드는 `File.arrayBuffer()` → 로컬
  `arrayBufferToBase64`(32KB씩 청크 처리 — `String.fromCharCode(...bytes)`를
  통째로 spread하면 파일이 커질 때 "Maximum call stack size exceeded"가 날 수
  있어서) → `api.restoreBackup(base64, password)`. **백업 비밀번호**(선택, 8자 이상 +
  확인 입력)를 정하면 API 키·Google 연결도 그 비밀번호로 암호화해 zip에 들어가고,
  비워 두면 빠진다 — 복원 확인 상자에도 비밀번호 칸이 있다(`backend/CLAUDE.md`의
  "백업/복원" 절). 복원 뒤 재시작은 렌더러가 하지 않는다(IPC 없음) — 패키징된 앱은
  백엔드가 Electron 메인이 넘긴 콜백으로 직접 재시작하고(응답 `restarting: true`면
  "잠시 후 다시 시작됩니다"), dev 실행은 "앱을 다시 시작해주세요" 안내로 끝낸다
  (`restoreMessage`가 `secrets`/`restarting`에 맞춰 문구를 만든다).

## 화면 줌 (돋보기 줌)

트랙패드 핀치·⌘휠·⌘`+`/`-`/`0`으로 화면을 확대/축소한다. **`src/useZoom.ts`의 state
하나가 배율의 단일 원천**이고, `App.tsx`가 그걸 `.app-shell`에 CSS 변수 `--z`로
내려보낸다 — "실제 적용된 값"을 DOM에서 역산해 읽는 경로를 만들지 말 것(두 곳에서
읽으면 반드시 어긋난다).

**레이아웃 줌이 아니라 돋보기 줌이다.** 둘은 다른 기법이고, 사용자가 명시적으로
후자를 골랐다(2026-10-27):

| | 레이아웃 줌 (`setZoomFactor`) | **돋보기 줌 (이 앱)** |
|---|---|---|
| 글자가 커지면 | 한 줄 글자 수가 줄고 다시 흐른다 | 그대로, 전체가 비례해서 커진다 |
| 사이드바 | 같이 커진다(일부만 제외 **불가능**) | 그대로 — 배율 밖에 있다 |
| 확대하면 | 창 안에 다 들어감 | 넘치고 **스크롤** |

### 래퍼 3겹
```
.app-shell (style={{ '--z': zoom }})
  .sidebar         ← 배율 밖. 항상 같은 크기
  .zoom-viewport   ← overflow: auto (스크롤 담당 — 예전엔 .main이 했다)
    .zoom-sizer    ← 레이아웃에서 "확대된 크기"를 차지
      .main        ← 뷰포트 크기로 배치된 뒤 scale
  .zoom-indicator  ← 배율 밖. 100%일 때는 아예 안 뜬다
```

- ⚠ **`.zoom-sizer`가 필요한 이유**: CSS `transform`은 **레이아웃 공간을 차지하지
  않는다.** `.main`에 `scale(2)`만 걸면 부모가 보기엔 여전히 원래 크기라 **스크롤이
  안 생기고** 넘친 부분에 영원히 닿을 수 없다.
- ⚠ **sizer의 높이만 JS로 잰다**(`ResizeObserver` → `mainHeight * zoom`). 폭은
  뷰포트에서 바로 나오지만(`calc(100% * max(1, var(--z)))`), 이 앱의 `.main`은
  뷰포트에 맞춰진 작업영역이 아니라 **내용만큼 늘어나는 문서**라 높이를 CSS만으로는
  알 수 없다. `offsetHeight`는 `transform`에 영향받지 않는 레이아웃 높이라 배율로
  나눌 필요가 없다(`getBoundingClientRect()`는 반대로 배율이 곱해진 값을 준다).
- ⚠ **확대와 축소는 비대칭이다**(`max(1, var(--z))`). sizer 폭을
  `calc(100% * var(--z))`로만 쓰면 축소할 때 화면 절반만 쓰고 나머지가 빈 공간이
  된다 — **축소는 "더 많이 보려고" 하는 것**이다. 실측(뷰포트 1330×987):

  | 배율 | sizer | .main 레이아웃 | 화면에 보이는 크기 | 결과 |
  |---|---|---|---|---|
  | 100% | 1330×2202 | 1330×2202 | 1330×2202 | 그대로 |
  | 140% | 1862×3083 | **1330**×2202 | 1862×3083 | 리플로우 없이 넘침+스크롤 |
  | 50% | 1330×1085 | **2660**×2169 | 1330×1085 | 여백 없이 더 많이 보임 |

### ⚠ `position: fixed`는 줌 밖으로 빼야 한다
`transform`이 걸린 요소는 그 안의 `position: fixed`의 **기준(containing block)이
된다.** `DonutDetailModal.tsx`가 `createPortal(…, document.body)`을 쓰는 이유가
이것 — 그냥 두면 `.modal-overlay`의 `inset: 0` 배경이 화면이 아니라 `.main` 기준이
되고 배율만큼 같이 확대된다. **새로 `position: fixed` 요소를 만들면 똑같이
포털하거나 `.app-shell` 직속에 둘 것.** (`.tooltip`은 `position: absolute`라
내용과 같이 커지는 게 맞으므로 그대로 둔다.)

### 이 앱에서 안 깨진 것
`getBoundingClientRect()`는 scale된 **화면 좌표**를 주므로 절대 픽셀로 쓰면
배율만큼 틀어지는데, **이 프로젝트엔 그런 코드가 한 군데도 없다**(`clientX`/
`getBoundingClientRect` 사용처 0건 — 차트가 전부 선언형 SVG 호버라 포인터 좌표를
직접 계산하지 않는다). 나중에 드래그 선택·히트 테스트를 손으로 구현하게 되면
`new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse())`로
역변환해야 한다. 비율로 쓰는 값(`(x - left) / width`)과 `scrollTop`/`clientHeight`
(레이아웃 좌표)는 배율과 무관하므로 안전하다.

### 입력 처리
- 트랙패드 핀치는 **`ctrlKey`가 붙은 `wheel` 이벤트**로 온다(실제 Ctrl은 안 눌려
  있다). `{ capture: true, passive: false }`로 등록해야 `preventDefault()`가 먹는다.
- **키보드 단축키(⌘/Ctrl + `+` `-` `0`)는 필수다** — 핀치가 ctrl+wheel로 오는 것은
  Chromium의 변환이라 OS·트랙패드 드라이버에 의존한다(리눅스 터치패드는 보장 못 함).
- 수식어 없는 휠은 **가로채지 않는다** — 평범한 스크롤이 그대로 동작해야 한다.
- Electron 쪽에도 짝이 있다(`electron/CLAUDE.md`의 "화면 줌" 절): 메뉴의 줌 항목
  제거 + `setVisualZoomLevelLimits(1,1)` + `did-finish-load`의 `setZoomFactor(1)`.
  **이 셋이 없으면 한 제스처에 두 줌이 곱해진다.**

## 공용 패턴 (여러 페이지가 공유)

### 2026-11-16 추가된 것
- **화면별 오류 경계**(`components/PageErrorBoundary.tsx`, App.tsx가 각 페이지를 감쌈) — 화면 유지 구조라 숨은 화면 하나의 렌더 오류가
  앱 전체를 흰 화면으로 만들었다. 이제 그 자리에 안내 + "다시 불러오기"(`generation`을 올려 다시 마운트), 오류는
  `api.reportClientError`로 백엔드 로그 파일에.
- **환율 규칙은 `fx.ts`(순수 함수, `frontend/test/fx.test.ts`)** — `effectiveRate(manual, live)`(수동 우선, 0·음수·NaN은 없음),
  `pickLiveRate`(midRate 우선), `toKrw`, `monthlyRateOr`. 받는 건 `fxLoader.ts`의 `loadUsdKrwRates()`(수동·실시간 **동시에**, 던지지 않음).
  **여섯 화면 모두 이걸 쓴다**(2026-11-17). 개요·종목별 수익은 증권사 목록과 `Promise.all`로 함께 받고, 렌더 시점 state가 아니라
  막 받은 값으로 합계를 낸다(첫 진입 레이스 — Overview.tsx 주석). 새 화면도 `manualFxRate ?? liveFxRate`를 직접 쓰지 말 것.
- **useMemo가 쓰는 헬퍼는 `useCallback`으로**(2026-11-17) — 예전엔 렌더마다 새로 만드는 함수(`toKrw`·`monthlyRateFor`·`taxTypeFor`)를
  메모에서 부르면서 의존성엔 그 함수가 읽는 state를 대신 적었다(맞긴 했지만 함수를 고치면 깨지기 쉬움, 린트 경고 8건). 지금은 헬퍼를
  `useCallback`으로 만들고 의존성에 헬퍼 자체를 넣는다. 대시보드의 `loadLivePortfolioAll`은 **계좌 목록을 ref로 읽는다** — 1분 자동
  새로고침 타이머가 만들어질 때의 옛 계좌 목록을 붙잡던 문제를 같이 고쳤다. 린트 경고 0이 기준이다(CI는 경고로 실패하진 않는다).
- **계산은 `src/calc/`의 순수 모듈로**(2026-11-17, 테스트 `frontend/test/`): `realizedGains.ts`(이동평균법 실현손익·양도세 추정·세금
  상수), `dividends.ts`(평단가 맵·연도 말 투자금 재구성 — 오늘 수량 상한), `portfolio.ts`(CSV 보유종목 합산·전체 계좌 합치기·`ALL_ACCOUNTS`),
  `trades.ts`(체결금액·키·월별 합계·`DisplayTrade`). 공통 표시 함수는 `format.ts`(`formatKrwValue`·`formatSignedKrw`·`formatDividendMeta` —
  네 화면에 복사돼 있던 것). 화면 파일엔 상태·조회·렌더만 남기는 방향으로, 계산을 새로 쓸 땐 `calc/`에 두고 테스트를 붙인다.
- **새 버전 알림**: App.tsx가 시작 때·6시간마다 `api.getUpdateStatus()` → 새 버전이면 사이드바 아래 `.nav-item.update-link`
  (`target="_blank"` → 시스템 브라우저). 정보 화면 "업데이트와 로그" 카드에 켜기/끄기·지금 확인·로그 폴더 열기.
- **자동 백업 목록**: 설정 백업 카드 아래(`listAutoBackups`/`createAutoBackup`/`restoreAutoBackup`), 되돌리기는 확인 한 번 더.
- `api.ts`의 `BACKGROUND_WRITES`에 `/about/(client-error|update-check|open-logs)`·`/backup/auto` 추가 — 다른 화면을 다시 불러오게
  하지 않는 쓰기.
- 프론트엔드 테스트: `frontend/test/*.test.ts`(`npm run test -w frontend`, 루트 `npm test`가 같이 돈다). `api.ts`는 `window`를 읽으니
  테스트할 로직은 api를 import하지 않는 순수 모듈(`fx.ts`, `csv.ts`)에 둔다.

### 2026-11-18 화면 UX 정리 — 새 화면·카드를 만들 때 이것부터 쓴다
- **설명 문단은 `components/Hint.tsx`**(한 줄 + "자세히", 인쇄 땐 전부) — `<p style={{color:muted,fontSize:13}}>` 긴 문단을 새로 쓰지 말 것. 화면 맨 위 단독 안내는 `<Hint card>`.
- **CSV·Google Sheets 같은 버튼 묶음은 `components/ActionMenu.tsx`**(`<details>` 메뉴, 버튼을 누르면 닫힘, 바깥 클릭·Esc). 결과 문구는 메뉴 **밖**에(닫히면 안 보임).
  패널은 `position:absolute`라 줌 포털 불필요. 줄 왼쪽에 놓이면 `align="left"`.
- **표 열 정렬은 `components/SortButton.tsx`**(2026-11-20 — 보유 종목·종목별 수익). 금액 열은 처음 ▼, 글자 열(`text`)은 ▲(가나다), 비활성 열은 흐린 ↕.
  금액·비율이 한 칸인 열은 `small` 버튼을 제목 아래에 하나 더(손익률 등 — 칸 모양과 같은 위/아래). `<th aria-sort={ariaSort(...)}>`를 같이 단다.
  비교는 `calc/sort.ts`의 `sortByValue`/`sortByText`(테스트 `frontend/test/sort.test.ts`) — **값이 없는 행(환율 미적용·비율 없음)은 방향과 상관없이 맨 뒤**
  (null을 0으로 치면 오름·내림에서 위치가 뒤바뀐다), 글자는 `Intl.Collator('ko', { numeric: true })`(한글이 영문보다 앞). 화면별 키는 `calc/portfolio.ts`의
  `sortHoldingRows`·`calc/stockReturns.ts`의 `sortStockReturnRows`. **정렬 상태는 표가 언마운트되지 않는 쪽에 둔다**(보유 종목 — 위 HoldingsTable 절).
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
- 화면 제목은 전부 `<h2 className="page-title">`(분석·리밸런싱·보고서가 h1이었다).

### 2026-11-17 대시보드·분석 데이터 공유(`overview/overviewStore.ts`)
- 예전엔 `useOverviewData`가 화면마다 상태와 받기를 따로 가져서, 분석을 처음 열거나 다시 볼 때 대시보드가 받은 전 증권사 보유·배당·매매·월별 종가·
  월평균 환율·지수를 처음부터 다시 받았다. 지금은 **모듈 저장소 한 벌 + `useSyncExternalStore` 구독**이다.
- `reloadOverview({ maxAgeMs, forceRefresh })`: 진행 중인 받기는 같이 기다리고, `maxAgeMs` 안에 (어느 화면에서든) 받았으면 건너뛴다. 처음 마운트·다시 보일 때는
  `RESUME_REFRESH_MS`(30초), 숨긴 동안 데이터가 바뀌었으면(`dataChanged`) 나이 상관없이 다시. 새로고침 버튼은 진행 중인 일반 받기가 끝난 뒤 캐시를 건너뛰고 한 번 더.
  실패하면 이전 값을 두고 `error`만. 월별 종가·월평균 환율은 요청 번호로 늦게 온 옛 응답을 버린다. 순자산 기록은 받을 때마다(오늘 날짜로 덮어씀) —
  단 **증권사·계좌 일부 실패(`failedBrokers`·`failedAccounts`)나 환율이 없어 달러 보유가 빠진 날은 기록하지 않는다**(줄어든 합계가 추이에 찍히던 것, 2026-11-26).
- 실측(데이터 사본): 대시보드 로딩 뒤 분석 진입 4초 동안 `/api/accounts` 재요청 0건(분석 전용 SPY·QQQ 종가·세금 유형·planner만).
- 테스트 `frontend/test/overviewStore.test.ts` — `api.ts`가 불러올 때 `window.location.hash`를 읽어 가짜 `window`·`fetch`를 먼저 두고 `before`에서 동적 import한다
  (tsx 테스트 변환이 최상위 await를 못 받는다).

### 2026-11-17 분석 화면·절세·적립·검색(두 번째 묶음)
- `pages/Analysis.tsx` — **대시보드와 같은 `useOverviewData()`**(보유·매매·배당·월별 종가·국내 지수)를 그대로 쓰고 SPY·QQQ 월말 종가와 세금 유형만 더 받는다.
  데이터는 **공용 저장소 `overview/overviewStore.ts` 한 벌**(아래 "대시보드·분석 데이터 공유")이라 대시보드를 본 뒤 분석을 열면 다시 받지 않는다.
  카드: `analysis/AnalysisCards`(벤치마크·위험·분산·비용, calc/analysis.ts), `analysis/SimulationCard`(calc/simulation.ts, 입력은 planner.simulation).
  ⚠ 내 월간 수익률은 `monthlyAmountRows`(최근 12개월, 지금 보유 종목의 매매내역 재구성) 기준이라 기간이 최대 11~12개월이다. 자산군은 이름 정규식(`assetClassOf`).
- 위험 카드(2026-11-18): 종목별 변동성 표와 상관계수 표를 나누고 행·열 머리를 짧은 이름 + `NameTip`(CSS `::after` 즉시 툴팁, 열 머리는 아래·행 머리는
  오른쪽 — `.table-scroll` 안에서 안 잘리게). `holdingRisk`는 최근 12개월만(백엔드가 캐시한 전체 이력이 섞여 종목마다 기간이 달랐다). 대시보드 저장소의 월별 종가는
  "보유 + 매매내역" 종목뿐이라, 분석 화면이 상위 종목 중 빠진 것만 `getMonthlyClosePrices(…, 13)`로 따로 받는다.
- 실현손익 `realized/YearEndTaxCard`(calc/yearEndTax.ts — 올해·일반 계좌·해외 상장만, 평가손익은 지금 환율 근사), 매매내역 `trades/SavingsPlanCard`(calc/savings.ts).
- **빠른 종목 검색** `components/QuickSearch.tsx`(calc/stockSearch.ts) — App.tsx가 ⌘K/Ctrl+K와 사이드바 "종목 검색"으로 연다. 열 때마다 로컬 저장소 네 개만 읽는다(API 호출 없음).
  `position: fixed` 모달이라 `document.body`로 포털(화면 줌 절). 이동은 App의 `goTo`.
- 테스트: `frontend/test/analysis.test.ts`.
- **2026-11-17 UI 점검 반영**: `usePlanner`는 **모듈 저장소 하나 + `useSyncExternalStore`**(화면마다 따로 받아 어긋나던 것), `PUT /planner`는 `BACKGROUND_WRITES`
  (데이터 변경으로 잡혀 숨긴 화면의 무거운 재조회를 부르던 것), `loadAllHoldings`는 진행 중 공유 + 30초 재사용, App의 화면은 `memo(PageSlot)`(App 상태 —
  검색 창·줌 높이 — 가 바뀔 때 열어 둔 화면 전부가 다시 그려지던 것), 네트워크 effect의 배열 의존성은 `join(',')` 키, 분석 화면은
  `useOverviewData()`(공용 저장소). 배당금 화면은 다가오는 배당을 **12개월치로 한 번** 받아 목록(확정 + 이번 달 예상)·12개월 카드·달력이 같이 쓴다.
  상태 색은 손익에만 — 상관 높음·한도 초과·기준 근접은 굵게 + 글자로. QuickSearch는 `role=dialog aria-modal`, Tab 가둠, 닫으면 포커스 복귀, listbox/option.

### 2026-11-17 계획·분석·알림·보고서
- **사용자 설정은 `usePlanner()`**(`src/usePlanner.ts`, 백엔드 `planner.json`) — 월 배당 목표·ISA/연금·목표 비중·알림·목표가. 보낸 필드만 바뀐다.
- **모든 계좌 보유는 `loadAllHoldings()`**(`src/allHoldings.ts`) — 대시보드 loadAll과 같은 경로(API 증권사 실시간 + CSV 전용 로컬), 환율 같이. 리밸런싱·보고서·배당수익률 카드·종목별 수익이 쓴다.
  실패는 `failedBrokers`(계좌 목록부터 실패)와 `failedAccounts`(계좌 하나 실패)로 돌려주고 안내 문구는 `holdingsFailureMessage()` —
  ⚠ `.catch(() => null)`로 삼키지 말 것(예전에 계좌 실패가 묻혀 상위의 "일부 실패면 기록 건너뜀" 보호가 안 돌았다).
  **해외 잔고만 실패한 계좌**(`PortfolioOverview.failedMarkets`, 백엔드가 지난 기록은 보존)는 `partialAccounts` — 같은 문구에 "○○ 계좌 N개의 미국 잔고"로 들어가
  대시보드가 그날 순자산을 기록하지 않는다. 보유 종목 화면은 `calc/portfolio.ts`의 `failedMarketsNotice`로 안내하고, `mergePortfolios`가 전체 계좌의 `failedMarkets`를 모은다.
  **2026-11-18부터 대시보드·분석(`overviewStore`)도 이 함수 하나를 쓴다** — `AllHoldings`에 수동·실시간 환율과 `failedBrokers`(실패한 증권사 — 대시보드가
  나머지를 보여 주고 `error`로 알리며 그날 순자산 기록은 건너뜀)를 같이 준다. `skipCache`는 이 모듈의 30초 재사용만 건너뛴다(데이터가 바뀐 뒤 다시 받을 때 —
  `reloadOverview`가 나이 제한 없이 부르면 켠다). 테스트는 `resetOverviewStore`가 `resetAllHoldingsCache`도 부른다.
- 새 화면: `pages/Rebalance.tsx`(calc/rebalance.ts — 목표 종목끼리만, 합≠100이면 비례, 매수만 배분), `pages/Report.tsx`(calc/report.ts, "PDF로 저장" → 백엔드 printToPDF).
- 새 카드: 배당금 `DividendProjectionCard`(12개월, calc/projection.ts — 2026-11-18부터 따로 된 카드가 아니라 `DividendSummaryCard`의 "앞으로 12개월 예상" 보기 안에 `embedded`로 그린다, `.seg` 보기 전환)·`DividendCalendarCard`·`DividendYieldCard`(calc/insights.ts), 실현손익
  `realized/TaxAccountLimitsCard`(calc/taxAccounts.ts), 대시보드 `overview/InsightCards`(환율 효과·ETF 겹침, calc/insights.ts), 보유 종목 `PrincipalCard`에 XIRR(calc/xirr.ts),
  설정 `settings/AlertsCard`, 관심종목 상세 `components/WatchTargetEditor`. 접힌 채 시작하는 카드는 펼쳤을 때만 조회한다(ETF 구성·월평균 환율·전체 보유).
- **인쇄 CSS**(`styles.css` `@media print`): 사이드바·`.no-print`·줌 표시를 숨기고 줌 래퍼(transform)와 스크롤 컨테이너를 풀고 **밝은 색 토큰을 다시 선언**한다
  (다크 모드에서 PDF가 검게 나오던 것). 숨긴 다른 화면은 이미 display:none이라 안 찍힌다.
- 매수·매도 금액에 상태 색(--good/--critical)을 쓰지 않는다(리밸런싱 표 — TradesChart와 같은 규칙). 사이드바는 넘치면 세로 스크롤(메뉴 12개).
- 테스트: `frontend/test/planning.test.ts`.

### 2026-11-17 큰 화면 파일 분할
큰 화면 파일 다섯 개를 나눴다(동작 그대로 — 실데이터 화면 지문·카드 글자 해시를 분할 전후로 비교해 확인). **화면 본체엔 여러 카드가 같이
쓰는 상태·선택·배치만** 두고, 데이터 조회는 `use*` 훅, 계산은 `calc/`(테스트), 카드·폼·표는 화면 이름의 하위 폴더에 둔다.
아래 "페이지" 절의 설명은 기능 기준이라 함수가 지금 어느 파일에 있는지는 이 표를 본다.

| 화면 | 본체 | 하위 폴더 | 계산 |
|---|---|---|---|
| 대시보드 | `Overview.tsx` | `overview/`: `overviewStore`(공용 저장소 — 조회·환율·월별 종가/월평균 환율 지연 로딩·순자산 기록, `reloadOverview`) + `useOverviewData`(구독·다시 보일 때 갱신·환율 함수), `HoldingsCards`(보유·섹터 비중 + 상세 팝업), `DividendCards`, `TrendCards` | `calc/overview.ts` — 비중·계좌별 묶음·`accountDividendRows`·`heldDividendTotal`·`monthlyAmountRows`(평단가·월 종가 맵 포함)·`indexComparisonRows` |
| 보유 종목 | `Dashboard.tsx` | `holdings/`: `useHoldings`(선택·포트폴리오·1분 새로고침·`loadLivePortfolioAll`·KB 동기화), `HoldingsTransfer`(CSV·Sheets), `StatTiles`(`AmountTile`·`RateTile`) | `calc/portfolio.ts` — `holdingRows`(비중·배당 포함 손익), `dividendTotals` |
| 관심종목 상세 | `watchlist/WatchDetail.tsx` | `watchlist/`: `useWatchData`(`useWatchData`·`useMonthlyCloses`·`useCompareCandles` — 받기), `WatchCompareSection`(비교·배당 포함 수익), `WatchSections`(월별 등락률·배당·내 매매·미국 종목 정보), `WatchActions`(만약 산다면·메모), `watchUi`(price/pct/Seg) | `calc/watchDetail.ts` |
| 실현손익 | `RealizedGains.tsx` | `realized/`: `useRealizedGainsData`(매매·배당·별칭·세금 유형·보유·planner·환율/월평균 환율 받기, 다시 보일 때 갱신), `OverseasGainsCard`(연도·증권사 필터 + 해외 양도소득), `SalesSections`(`DomesticSalesCard`·`OfficialCompareCards`·`TaxAdvantagedSalesCard`), `DividendIncomeCard`, `SalesTable`, `YearEndTaxCard`, `TaxAccountLimitsCard` | `calc/realizedGains.ts` — `dividendIncomeSummary`·`overseasGeneralGainForYear`·`generalGrossDividendKrwForYear`·`isaRealizedSales` |
| 배당금 | `Dividends.tsx` | `dividends/`: `useUpcomingDividends`, `useDividendSync`(`isRowSyncOwned` → `src/dividendOwnership.ts`), `useInvestedByBroker`, `DividendSummaryCard`, `DividendAddCard`, `DividendListCard`, `DividendTransferBar` | `calc/dividends.ts` — `upcomingMonthlyRows`, `brokerDividendSums`, `brokerLines`, `grandTotal` |
| 매매내역 | `Trades.tsx` | `trades/`: `useTradesData`(선택·조회·KB 동기화 + 저장소를 바꾼 뒤 화면 맞추기 `refreshAfter*`), `TradesToolbar`, `TradeAddCard`, `TradeListCard` | `calc/trades.ts` — `tradeBuckets`, `tradeTotals`, `toDisplayTrades` |
| 설정 | `Settings.tsx` | `settings/`: 카드 7개(`BrokerStatusCard`·`ApiKeyCard`·`EximbankKeyCard`·`FxRateCard`·`GoogleSheetsCard`·`AccountLabelsCard`·`BackupCard`), `useSettingsAccounts`(알려진 계좌 목록), `notify.ts`(맨 위 공용 안내) | — |

- **연도·보기를 바꾸면 첫 페이지로**: 페이지 번호는 이제 목록 카드 안에 있어서, 위 화면의 필터 값(`year`·`periodKey`)이 바뀐 걸
  **렌더 중에** 알아채 `setPage(1)`한다(effect가 아니라 "이전 값을 state로 들고 비교" — React 권장 패턴). 필터 select의 onChange에서 하던 일이다.
- 대시보드·배당금의 월 팝업 종목별 합계는 같은 `dividendSymbolRows`(calc/overview.ts)를 쓴다 — 예전엔 두 파일에 같은 계산이 복사돼 있었다.
- 같은 맥락의 백엔드 분할: `kis/kisClient.ts`·`toss/tossClient.ts`(`backend/CLAUDE.md`).

이 프로젝트 화면 대부분(Dashboard/Dividends/Trades)이 아래 패턴을 반복해서 쓴다 —
페이지별 절에서는 그 패턴을 벗어나는 부분만 적는다.

- **늦게 온 응답은 "지금 선택"과 비교해 버린다**(2026-11-26): `useHoldings`·`useTradesData`는 지금 증권사·계좌(매매는 연도까지)를 `selectionRef`에 두고,
  응답을 반영하기 직전에 `isSelected(요청 때 선택)`로 확인한다 — KB 동기화·새로고침·다시 보일 때 갱신·CSV 로더 모두. 요청 번호(`kbSyncRequestId`)는
  같은 종류 요청끼리의 순서만 가려서, 그 사이 증권사를 바꾸면 이전 계좌 결과가 새 화면을 덮어썼다.
- **"오늘"·연도는 `format.ts`의 `localToday()`·`formatLocalDate()`·`currentYear()`·`recentYears()`**: `toISOString().slice(0,10)`은 UTC라 한국 오전 9시 전에 어제가 된다 —
  ESLint `no-restricted-syntax`(eslint.config.mjs frontend 블록)가 막는다. 연도도 모듈 상수로 두지 않는다(화면 유지 구조라 앱을 켠 채 해가 바뀌면 그대로 남음).
- **배당 행 소유 규칙은 `src/dividendOwnership.ts` 하나**(`DIVIDEND_SYNC_BROKERS`, `USD_MANUAL_DIVIDEND_BROKERS = ['kis','ls']`, `isDividendRowSyncOwned`,
  `canAddDividendManually`, `manualDividendUsdOnly`) — 백엔드 `rowOwnership.ts`의 `isDividendSyncOwned`와 같아야 한다. 예전엔 폼·목록에 `'kis'`가 하드코딩돼 LS 달러 배당을 입력할 수 없었다.
- **삭제는 확인 창 + 오류 표시**: 매매·배당 행 삭제는 `window.confirm`(날짜·종목·수량/금액)으로 묻고, 실패하면 표 위 `text-critical`에 "삭제하지 못했습니다: …".
- **브로커/계좌 선택 + `accountId` 동기 리셋**: 브로커 `<select>`의 `onChange`에서
  `accountId`를 **같은 커밋에 동기적으로** `null`로 리셋한다. 계좌 재조회 effect의
  비동기 본문 안에서 리셋하면, `selectedBroker`는 새 값인데 `accountId`는 이전 브로커
  것인 렌더가 한 번 존재해서, 포트폴리오/매매내역 조회 effect가 그 잘못된 조합으로
  즉시 실행된다(과거 실제로 KIS 계좌번호를 토스 accountSeq로 보내는 버그가 있었음 —
  토스는 `account-not-found`로 거부하지만 요청 자체는 그대로 나간다).
- **페이지네이션**: `pageSize`(10/20/30/전체) + `page`. `page`를 effect로 되돌리지
  않고 매 렌더 `currentPage = Math.min(page, pageCount)`로 clamp — 필터가 좁아져
  `pageCount`가 줄어도 이 값 하나로 슬라이스/표시를 다 처리한다. 필터/표시개수를 바꿀
  때만 명시적으로 `setPage(1)`. 페이지 번호 버튼은 `PAGE_GROUP_SIZE`(10) 단위로만
  그리고 그룹 양 끝에 "이전 10개"/"다음 10개" 버튼으로 그룹 자체를 점프시킨다.
- **환율 처리**: `manualFxRate`(설정에서 직접 입력) > `liveFxRate`(실시간 조회)를
  `effectiveFxRate`로 합친다. 환율을 못 가져오면 "환율 미적용"으로 표시하고 합산을
  생략한다(조용히 틀린 숫자를 보여주지 않기 위함). `liveFxRate`는 `api.getUsdKrwRate()`
  (`Dashboard.tsx`/`Trades.tsx`/`Dividends.tsx`/`Overview.tsx` 네 곳 전부 동일 호출) —
  브로커를 지정하는 `api.getExchangeRate('toss', ...)`(2026-11-16 삭제)를 예전엔 하드코딩해서 호출하고
  실패를 `try/catch`로 삼켰는데, 지금은 백엔드가 토스→한국수출입은행 순으로 대체
  조회를 해주는 브로커 무관 엔드포인트로 바뀌면서(backend/CLAUDE.md의 "환율 조회"
  절 참고) 프론트 쪽 `try/catch`가 필요 없어졌다 — 이 엔드포인트는 완전히 실패해도
  예외를 안 던지고 `{rate: null}`을 주므로, `.catch(() => ({rate: null}))`로 방어한
  뒤 `live.rate`만 확인하면 된다.
- **CSV 내보내기/가져오기**(배당금/보유종목/매매내역 공통): 컬럼 헤더는 백엔드 필드명
  그대로 써서 내보낸 파일을 그대로 다시 가져올 수 있게 한다(헤더 이름으로 컬럼을
  찾으므로 순서가 바뀐 파일도 읽음). **`name`(종목명)은 어느 CSV에도 없다** — 배당금/
  보유종목은 백엔드가 심볼로 자동조회하고, 매매내역은 애초에 표시가 심볼 폴백이라
  자동조회 자체가 불필요. 가져오기는 백엔드에 그대로 배열로 보내고, 백엔드가 행별로
  검증해 `{ added, failed: [{row, error}] }`를 돌려주면 그 메시지를 그대로 보여준다
  (실패 행이 있어도 나머지는 저장됨 — backend/CLAUDE.md의 "CSV 가져오기" 참고).
- **CSV 전용 브로커 분기**(Dashboard.tsx/Trades.tsx): 브로커/계좌 관련 effect마다
  `API_BROKER_IDS.includes(selectedBroker)`로 갈라진다 — API 브로커는 기존 라이브
  조회(`api.listAccounts`/`getPortfolio`/`getTradeHistory`) 그대로, CSV 전용은 계좌
  목록을 `api.listHoldingsStore({broker})`/`listTradesStore({broker})` 결과의 고유
  `accountId`로 대신하고(별도 백엔드 엔드포인트 없음), 포트폴리오/매매내역도 로컬
  저장소 조회 결과를 화면이 원래 쓰는 모양(`PortfolioOverview`/`TradeRecord[]`)으로
  그 자리에서 바꿔 넣는다 — 그 아래 렌더링(스탯 타일/표/차트)은 API 브로커와 완전히
  동일하게 재사용된다. **브로커를 바꾸는 effect는 항상 이전 브로커의 데이터부터
  지운다**(`setPortfolio(null)`/`setTrades([])`) — 새 브로커의 계좌가 0개면(CSV
  전용인데 아직 아무 것도 안 넣은 경우) 그 아래 조회 effect 자체가 `accountId===null`
  이라 안 도는데, 이 reset이 없으면 이전 브로커의 데이터가 화면에 그대로 남는다(실제로
  Trades.tsx에서 한 번 발생해서 고침 — Dashboard.tsx는 원래도 이 reset이 있어서
  안 겪었음). CSV 가져오기가 성공하면 지금 보고 있는 브로커가 CSV 전용일 때 계좌
  목록/데이터를 재조회해서 브로커 재선택 없이 바로 반영한다.
- **KB증권 백그라운드 동기화**(Dashboard.tsx/Trades.tsx, `kbSync.ts` 참고): KB는
  CSV 전용 분기를 그대로 타면서(로컬 저장소를 즉시 렌더) 그 위에 한 겹 더 얹는다 —
  로컬 계좌 목록에 `kbLink.linkedAccountId`가 없으면 합쳐 넣는 별도 effect(이미
  선택된 accountId는 안 건드림, "최초 상태라 로컬에 아무 것도 없어서 그 계좌를
  선택할 방법이 없는" 문제를 막기 위함), 그 계좌가 화면에 보이면(개별 KB 계좌
  모드, 또는 "전체 계좌"/Trades.tsx의 "전체" 모드) `void triggerKbSync()`를 부르는
  독립 effect(`monthlyCloseRequestId`와 같은 useRef 요청 카운터로 stale 응답 무시).
  `triggerKbSync`는 `api.syncKbHoldings`/`syncKbTrades` 성공 시 로컬 저장소를 다시
  읽어 화면을 조용히 갱신하고, 실패해도 이미 떠 있는 로컬 데이터는 그대로 두고
  알림만 띄운다(전체 화면 로딩 스피너와 분리된 `kbSyncing`/`kbSyncNotice` state).
  `isKbSyncable`이면 수동 "새로고침" 버튼도 같이 뜬다(Toss/KIS의 자동 60초 폴링은
  KB엔 없음 — kbSync.ts 절 참고).
  **`userPickedAccountRef`(계좌를 처음 볼 때 연동 계좌를 기본 선택으로 강제)**:
  KB는 종합위탁계좌/IRP/연금저축처럼 계좌가 여러 개일 수 있는데(셋 다 로컬
  저장소에 있는 경우),
  그중 실시간 연동된 건 하나뿐이다. 위 두 effect(로컬 저장소에서 계좌 목록을
  받아오는 effect와 `kbLink.linkedAccountId`를 합쳐 넣는 effect)는 서로 독립된
  비동기라 어느 쪽이 먼저 끝나는지가 매번 다른데, 로컬 저장소 effect가 먼저
  끝나 "그때 눈에 띈 첫 계좌"(Set 순서라 사실상 임의 — 연동 계좌가 아닌 경우가
  흔함)를 이미 `accountId`로 골라버리면, KB 병합 effect의 예전 로직
  (`setAccountId(prev => prev ?? linkedId)`)은 `prev`가 이미 non-null이라 그
  잘못된 기본값을 절대 안 고쳤다 — 그 계좌는 동기화 트리거 조건
  (`accountId === kbLink.linkedAccountId`)을 못 만족해 백그라운드 동기화 자체가
  안 돌고, 화면엔 옛 로컬 데이터만 보이거나 비어 보였다. 처음 들어갔을 때
  매매내역/보유종목이 안 보이다가 계좌를 몇 번 옮기면(우연히 연동 계좌를
  직접 고르게 되어) 보이는 버그로 나타났다(실사용자 리포트로 발견,
  2026-09-02). **고친 방식**: `userPickedAccountRef`(브로커가 바뀔 때마다
  `false`로 리셋, 계좌 `<select>`의 `onChange`에서만 `true`로 세팅)가 "사용자가
  이 브로커에서 직접 계좌를 골랐는가"를 표시한다 — KB 병합 effect는 이 값이
  `false`인 동안은(=아직 사용자가 아무것도 안 골랐으면) 로컬 저장소 effect가
  이미 뭘 골라놨든 상관없이 매번 연동 계좌로 강제 덮어쓴다. 사용자가 드롭다운에서
  다른 KB 계좌(IRP 등)를 직접 고르면 그 이후로는 안 건드린다.
- **Google Sheets 내보내기/가져오기**(Dashboard.tsx/Trades.tsx/Dividends.tsx, 각 화면
  헤더의 "가져오기·내보내기 ▾" 메뉴 안 — `components/ActionMenu.tsx`, 2026-11-18 전엔 CSV 버튼 옆에 나란히): `api.exportToGoogleSheet(dataType)`/`importFromGoogleSheet(dataType)`
  (`dataType`: `'holdings'|'trades'|'dividends'`)를 그대로 부르기만 하면 되고,
  대상 선택 UI가 없다 — CSV와 같은 범위(전체 브로커/계좌)를 그대로 시트 탭
  하나에 매핑한다. **CSV 가져오기와 의미가 다르다** — CSV는 부분 병합/업서트/
  추가(페이지별로 다름, 위 참고)지만 Google Sheets 가져오기는 수동 입력 계좌의 로컬
  저장소 전체를 시트 내용으로 **완전 교체**하고, 실패 행이 하나라도 있으면 전부
  취소한다(API·동기화 계좌 행은 CSV·Sheets 둘 다 건너뜀 — 결과 문구는
  `src/importResult.ts`의 `formatImportResult` 하나로 만든다)(`backend/CLAUDE.md`의 "Google Sheets 연동" 절
  참고, 사용자가 명시적으로 요청한 동작). 연결 안 돼 있으면(`api.getGoogleStatus()`의
  `connected`가 `false`) 버튼이 비활성화되고 "설정에서 Google 계정을 먼저
  연결해주세요" 툴팁을 보여준다 — 각 페이지가 마운트 시 한 번 상태를 읽어둔다.

## 페이지

- `src/pages/Overview.tsx` — 대시보드(기본 랜딩 페이지). 다른 화면은 전부 브로커/
  계좌 하나를 골라 파고드는 화면인데, 이 화면만 유일하게 **모든 브로커·모든 계좌를
  합쳐서** 보여준다 — 카드 4개: 1) 전체 계좌 보유종목 비중(도넛, 종목별 평가금액
  상위 5 + 기타), 2) 선택 연도 월별 배당금(막대, `DividendsChart` 재사용), 3) 같은
  연도 배당금 비중(도넛, 종목별), 4) 누적 수익률(매월 말, 투자금 대비 — 예전 제목 "매월 보유종목 투자금 대비 수익률", diverging
  막대, `MonthlyReturnChart`). 데이터는 마운트 시 한 번만 불러온다(자동 새로고침 없음,
  수동 "새로고침" 버튼만) — 브로커마다 계좌 목록 조회 + 계좌마다 보유종목 조회를
  전부 병렬로 하는 호출량이 다른 화면보다 훨씬 많아서(Dashboard.tsx의 "전체 계좌"
  모드를 브로커 여러 개로 넓힌 것), 1분 간격 폴링까지 얹으면 과함. API 브로커는
  `listAccounts`→`getPortfolio`(계좌별), CSV 전용 브로커는 `listHoldingsStore
  ({broker})`로 모아서 하나의 `FlatHolding[]`으로 정규화한다. 배당금/매매내역은
  이미 전체를 한 번에 주는 기존 엔드포인트(`listDividends`/`listTradesStore`)를
  그대로 쓴다 — 새 백엔드 라우트가 필요 없었다(순수 클라이언트 집계). 2)/3)
  카드의 달러 배당금은 `toKrw`(오늘/수동 환율)가 아니라 `dividendFxRateFor`
  (그 배당금 지급월의 평균 환율, `backend/CLAUDE.md`의 "배당금 월평균 환율"
  절 참고)로 환산한다 — `loadAll()`이 `loadMonthlyAvgFxRates(divs)`를
  `void`로(=await 안 하고) 호출해 두고, 응답이 오기 전까진
  `dividendFxRateFor`가 `effectiveFxRate`로 자동 대체하므로 화면 자체는
  느려지지 않는다(아래 종가 조회와 같은 비동기 분리 패턴).
  **"매월 보유종목 투자금 대비 수익률"의 의미**: "평균 구입금액 대비 현재가"는
  종목당 스냅샷 하나뿐이라 그 자체로는 월별 축이 없다 — 처음엔 매수 시점(월)별로
  "코호트"를 나눠 그 달 매수분만 따로 보여주는 방식으로 만들었다가(격리형), "매월
  누적으로 보여달라"는 피드백을 받고 **누적형**으로 바꿨다: 지금 보유 중인 종목만
  대상으로, 그 종목의 매매내역을 시간순으로 훑어 "그 달 말 기준 누적 수량/누적
  투자금(매입원가)" 체크포인트를 종목별로 만든다(매도는 평균원가법으로 투자금에서
  그만큼 빼고 수량도 줄임 — 평균매입가 계산과 같은 방식). 거래가 없던 달은 직전
  상태를 그대로 이어간다(forward-fill). 그 뒤 월별로 전 종목의 누적 투자금/오늘
  현재가 기준 평가금액을 합산해 수익률을 낸다 — "지금까지 얼마를 넣었고 그게 지금
  얼마가 됐는지"가 매월 어떻게 바뀌어왔는지 보여주는 게 목적. 전량 매도한 종목은
  "지금 보유 중"이 아니라서 아예 대상에서 빠진다 — 이 한계를 카드 설명 문구에
  그대로 적어뒀다. 매매내역이 로컬 저장소(`trades-store`) 기준이라 한 번도
  조회/동기화/가져오기를 안 한 계좌의 과거 매수는 안 잡힐 수 있다(다른 화면의
  "전체" 모드와 같은 한계).
  **상단 카드**: 총 매입/평가는 `PurchaseMarketTile` 한 카드, 손익은 "배당 제외"/"배당
  포함" 두 카드. 금액 아래 작은 %(2026-11-20 사용자 요청)는 전부 **총 매입금액 대비**(`format.ts`의 `ratioOf`·`formatRatePct`) — 평가금액은 `PurchaseMarketTile`의
  `note`, 연간 배당은 지금 투자금 대비라 지난 연도를 고르면 그해 실제 수익률과 다르다(매뉴얼에 적음). 배당 포함 값(`heldDividends`)은 **지금 보유 중인 (증권사, 계좌, 종목)**에
  그 계좌의 그 종목 배당만 더한다 — 보유 종목 화면과 같은 `dividendMatch.ts` 규칙이라
  증권사별 보유 종목 화면의 "배당 포함" 값을 다 더하면 이 값이 된다(달러 배당 환산만
  다름: 여기는 지급월 평균 환율, 보유 종목 화면은 포지션 통화 그대로). 전량 매도한
  종목의 배당은 빠진다(그건 "종목별 수익" 화면 몫).
  **환율 처리**는 다른 화면들과 같은 패턴(`toKrw(amount, currency)` — KRW 1:1,
  USD는 `effectiveFxRate` 있을 때만 곱하고 없으면 `null` 반환해 그 항목을 집계에서
  뺀 뒤 배너로 안내).
- `src/pages/Dashboard.tsx` — 보유 종목. 브로커 선택 → 계좌/환율 조회 → 포트폴리오
  조회, 3단계 `useEffect` 체인(환율은 모든 증권사 — 한투 미국 주식·CSV 달러 종목도 있어서, 예전엔 토스만). 네 스탯 타일(`AmountTile`/
  `RateTile`)은 달러 보유분이 있으면(`hasUsdHoldings`) 원화/달러/합계(환산) 3줄(**0인 통화 줄은 뺀다** — 2026-11-18; 환율·토스 예수금 안내는 상자 두 개 대신 타일 아래 한 줄),
  없으면 한 줄만 보여준다 — **굵은 글씨는 항상 합계(환산) 한 줄에만** 쓴다.
  `hasUsd` 판단은 개별 타일 값이 아니라 포트폴리오 전체의 달러 투자금 여부로 넘겨서,
  손익금액이 우연히 0이어도 3줄 구조가 안 깨지게 한다. `RateTile`의 합계 손익률은
  브로커가 주는 단일 `profitLossRate`를 안 쓰고 `AmountTile`과 같은 `effectiveFxRate`로
  직접 계산한다(같은 환율 가정을 써야 화면 숫자들이 안 어긋남).
  **1분 자동 새로고침**: 초기 조회 + `setInterval(60_000)`을 한 effect에서 관리
  (`fetchPortfolio` 함수를 초기 호출과 인터벌이 공유). 보유종목 조회는 초당 4~5건
  한도라(backend/CLAUDE.md) 분당 한 번은 여유가 크다. **수동 새로고침 버튼**은 이제
  진짜로 `forceRefresh: true`를 보내되(예전엔 StrictMode 이중요청이 KIS 레이트리밋을
  건드린 전례 때문에 항상 5초 캐시를 타게 해뒀었음), `lastFetchedAt` 기준
  `MANUAL_REFRESH_COOLDOWN_MS`(10초) 이내 재클릭은 실제 호출 없이 "N초 후 다시
  시도해주세요" 메시지만 보여준다 — 자동 갱신이 방금 라이브 호출을 했어도
  `lastFetchedAt`을 같이 갱신하므로 직후 수동 클릭도 이 쿨다운을 탄다.
  **CSV 내보내기**는 현재 화면의 브로커/계좌 하나가 아니라 `GET /api/holdings-store`
  전체(모든 브로커/계좌)를 대상으로 한다 — 컬럼에 `accountId`가 있어서 대상을 고르는
  UI가 따로 필요 없다(배당금과 다른 점: 배당금은 계좌 개념이 없어 목록 필터를 그대로
  내보내기 범위로 재사용했지만, 보유종목은 행 자체에 이미 범위 정보가 있음).
  CSV 전용 브로커는 `buildPortfolioFromStored()`가 로컬 저장소 행을 통화별로 합산해
  `PortfolioOverview`를 그 자리에서 만든다(위 "CSV 전용 브로커 분기" 참고) — 1분
  자동갱신/새로고침 버튼은 라이브 소스가 없어서 안 돈다(새로고침 버튼 자체를 안
  보여줌). 저장된 데이터가 하나도 없으면(막 추가된 CSV 전용 브로커) 예전엔
  `if (!portfolio) return null`이라 헤더의 CSV 가져오기 버튼까지 같이 사라져서
  가져오기를 할 방법이 없어졌었다 — 지금은 `portfolio`가 없어도 헤더/선택
  드롭다운은 항상 그리고, 그 아래(스탯 타일/표)만 `portfolio &&`로 조건부 렌더링한다.
  **CSV 가져오기는 덮어쓰기다**: 가져온 CSV에 등장한 (broker,accountId)마다 그 계좌의
  기존 저장 행을 전부 지우고 CSV 내용으로 교체한다(백엔드
  `replaceHoldingsFromImport`, backend/CLAUDE.md의 "CSV 가져오기" 절 참고) — 같은
  CSV를 다시 가져와도 행이 계속 누적되지 않는다. **선택 컬럼 `memo`**: IRP 계좌처럼
  같은 종목을 "개인납입액"/"회사납입액"으로 나눠 관리하는 경우를 위한 것 — 덮어쓰기
  방식이라 CSV에 같은 심볼이 여러 번 나와도 그대로 각각 별도 행이 되고, memo는 화면
  구분 표시 용도일 뿐 행 식별에는 안 쓰인다. `HoldingsTable.tsx`가 종목명 옆에
  `· {memo}`로 표시하고, 표의 React `key`도 더 이상 `r.symbol` 단독이 아니라
  `` `${symbol}:${memo ?? ''}:${idx}` ``다 — 심볼만 쓰면 중복 심볼 행에서 key 충돌이 난다.
  **"전체 계좌" 모드**: 계좌 select에 개별 계좌들과 나란히 특수값 `ALL_ACCOUNTS`
  (`'__ALL_ACCOUNTS__'`)를 추가해서, KB증권처럼 한 브로커에 계좌가 여러 개일 때
  전부 합쳐서 한 화면에 볼 수 있게 한다 — 개별 계좌 선택 UI/동작은 그대로 두고
  옵션만 하나 추가한 것(기본 선택은 여전히 첫 번째 개별 계좌). 데이터 소스는
  브로커 종류에 따라 갈린다: CSV 전용 브로커는 `loadStoredPortfolioAll`이
  `listHoldingsStore({broker})`(계좌 필터 없이 전체)를 한 번에 받아 계좌별로 묶은
  뒤 `buildPortfolioFromStored`로 각각 만들고, API 브로커는 `loadLivePortfolioAll`이
  계좌마다 `api.getPortfolio`를 병렬로 호출한다(계좌 수가 몇 개뿐이라 레이트리밋
  걱정 없음). 두 경우 다 `mergePortfolios`(금액/손익을 통화별로 합산하고 포지션을
  이어붙이며 각 포지션에 `accountId`를 남김)로 합친다. 1분 자동 새로고침/수동
  새로고침 버튼(API 브로커)과 CSV 가져오기 후 재조회(CSV 전용 브로커) 둘 다
  `accountId === ALL_ACCOUNTS` 분기를 타도록 갈라둬야 한다 — 하나라도 빠뜨리면
  "전체 계좌"로 보고 있다가 갱신 시점에 조용히 첫 번째 개별 계좌로 되돌아간다.
  `rows` useMemo가 각 포지션의 `accountId`로 `accountLabel`(`formatAccountOption`)을
  계산해 `HoldingsTable`에 넘기고, `HoldingsTable`은 `accountLabel`이 있는 행이
  하나라도 있으면 "계좌" 열을 보여준다(개별 계좌 모드에선 이 필드가 없어서 열 자체가
  안 생김 — Trades.tsx의 `isAllMode` 전용 컬럼과 같은 패턴이지만 여긴 별도 상태
  플래그 없이 데이터 유무로 판단).
  **"배당 포함 손익" 열**(손익 뒤 — 2026-11-18부터 표는 "평균가 · 현재가"·"손익(아래 손익률)"을 한 칸씩 합쳐 열 수를 줄였다): 손익금액 + **이 계좌의 이 종목**에서 받은
  배당 합계(`rows` useMemo의 `dividendFor`) — "종목별 수익" 화면과 달리 다른 계좌의
  같은 종목 배당은 섞지 않는다(사용자 명시 요청, 2026-11-04). 배당 기록의 계좌는
  `accountLabels.ts`의 `resolveDividendAccountId`로 내부 accountId로 되돌려 비교한다
  (토스 배당은 표시용 번호 `158-01-…`로, 포지션은 accountSeq `1`로 적혀 있어서 그냥
  비교하면 0원이 된다). 계좌가 빈 배당 기록은 그 브로커 계좌가 하나뿐일 때만 그 계좌
  것으로 본다. IRP처럼 memo로 나뉜 같은 종목 여러 행은 수량 비율로 나눠 붙인다(통째로
  더하면 이중 집계). 금액은 포지션 통화 기준이라 통화가 같으면 환율 없이 더하고, 다르면
  `effectiveFxRate`(월평균 아님 — 드문 경우라 추가 조회를 안 붙임)로 환산, 없으면
  "환율 미적용". 배당 기록은 마운트·브로커 변경 시에만 다시 읽는다(1분 폴링엔 안 얹음).
  계좌 매칭 규칙(표시용 번호 변환·빈 계좌 처리)은 `src/dividendMatch.ts`의
  `groupDividendsByAccountSymbol` 하나에 있고 대시보드도 같은 걸 쓴다 — 한쪽만 고치면
  두 화면 숫자가 어긋난다. **상단 카드**: "총 매입금액/총 평가금액"은
  `components/PurchaseMarketTile.tsx` 한 카드(대시보드 공용), 손익은 "총 손익금액
  (배당 제외)"/"(배당 포함)" 두 카드다(사용자 요청, 2026-11-04). 배당 포함 카드는 배당을
  따로 다시 집계하지 않고 표 행의 `dividendAmount`를 통화별로 더한 값(`dividendTotals`)
  — 표 열과 카드가 절대 어긋나지 않게.
- `src/pages/Dividends.tsx` — 배당 기록 입력/조회. **토스·한국투자증권은 API가 원천**(`syncOwnedBrokers` — `listBrokers`에서
  둘 중 `configured`인 것): 마운트 시 `api.syncDividends()`(`POST /dividends/sync`, 그 계좌 기록을 API 내용으로 통째로
  교체)를 백그라운드로 한 번 부르고(**한국투자증권은 원화 기록만 동기화 소유** — 미국 주식 배당은 API가 없어 달러로 직접
  입력한다: `isRowSyncOwned`, 입력 폼에 "한국투자증권 (달러 배당만)" 선택지, 고르면 통화가 USD로 고정), 바뀐 게 있으면 `refresh()` + 안내 문구(`dividendSyncNotice`, 증권사별 추가/삭제
  건수와 실패). "배당 동기화" 버튼이 같은 함수를 수동으로 부른다. 그 증권사 행은 "API 연동" 표시로 수정·삭제
  버튼을 숨기고, 직접 입력 폼의 증권사 선택지에서도 뺀다(백엔드도 409로 막는다). **`amount`는 세후, `tax`(선택)는
  원천징수 세금** — 표에 "세금" 열, 추가 폼·인라인 수정에 세금 칸, CSV에 선택 컬럼 `tax`가 있다. `currency`(KRW/USD) 기준 `amount`를 원본 통화
  그대로 저장(backend/CLAUDE.md 참고). `accountId`(선택, `string | null`)로 한 증권사
  안의 여러 계좌를 구분할 수 있다 — "배당 기록 추가" 폼(2026-11-18부터 기본 접힘 — "+ 배당 기록 직접 추가")의 "계좌 (선택)" 입력칸(브로커
  종류와 무관하게 항상 노출 — CSV 전용 브로커뿐 아니라 토스/KIS도 계좌가 여러 개일 수
  있으므로), 인라인 수정 행, 목록의 "계좌" 컬럼(라벨이 있으면 라벨, 없으면 accountId
  원문, 둘 다 없으면 `-` — 라벨 조회는 `accountLabels.ts` 참고), CSV
  헤더(`DIVIDEND_CSV_HEADER`)의 선택 컬럼까지 전부 이 필드로 연결된다. **계좌
  필터(별도 드롭다운)는 의도적으로 안 만들었다** — 목록에 계좌 컬럼이 보이는 것만으로
  "구분 가능"이라는 요청은 충족된다고 판단, 필요해지면 추가 요청으로 처리. "증권사별 배당금 총계" 표는 달러 투자금/배당금이
  있으면 원화/달러/합계(환산) 3행(별도 "구분" 컬럼 없이 첫 컬럼 안에 들여쓴 라벨로
  표현). **"합계(환산)" 행의 배당금은 투자금과 환산 방식이 다르다** —
  투자금(매입원가)은 지금 이 순간의 값이라 `effectiveFxRate`(오늘/수동 환율)
  하나로 환산하지만, 배당금은 `calc/dividends.ts`의 `brokerDividendSums`(`krwTotal`)가 기록 하나
  하나를 그 기록의 지급월 평균 환율로 먼저 환산한 뒤 브로커별로 더한 값이다
  (브로커 합계를 낸 뒤 환율 하나로 한꺼번에 곱하면 서로 다른 달의 환율을 반영할
  수 없어서 — 사용자 요청으로 추가, `backend/CLAUDE.md`의 "배당금 월평균 환율"
  절 참고). `grandTotal`(총합계 스탯 타일)도 같은 맵을 그대로 합산해서 쓴다.
  "환율 미적용" 표시도 투자금 쪽(`effectiveFxRate` 유무)과 배당금 쪽(레코드별
  변환 성공 여부, `unconvertedUsd`)을 따로 판단한다 — 둘 중 하나만 환산이
  안 됐는데 나머지까지 같이 숨기지 않기 위함. 투자금(`totalPurchaseAmountKrw`/`Usd`)은 배당 DB에 없어 마운트 시 브로커별로
  따로 조회해 합산한다(브로커 하나 실패해도 나머지는 보여야 하므로 개별 try/catch) —
  **연도 필터를 안 탄다**(지금 시점의 실제 투자 원금이라 연도별로 안 나뉨). API
  브로커(`API_BROKER_IDS`)는 `listAccounts`→`getPortfolio`로, **CSV 전용 브로커는
  라이브 API가 없어 그 대신 `api.listHoldingsStore({broker})`로 로컬 저장소(CSV로
  가져온 실제 보유종목)를 읽어 `purchaseAmount`를 통화별로 합산한다**(Dashboard.tsx의
  `buildPortfolioFromStored`와 같은 집계 방식 — "라이브 API가 없다"와 "그래서 투자금을
  안 보여줘도 된다"는 다른 얘기이므로, 이 분기를 빼먹으면 CSV 전용 브로커의 투자금이
  로컬에 진짜 데이터가 있어도 항상 "-"로 뜬다). 연도 필터(`year`)는 서버에
  다시 안 묻고 클라이언트에서 걸러 월별/증권사별 집계·목록까지 전부 다시 계산한다.
  그래프 전용 증권사 필터
  (`chartBroker`)와 목록 전용 필터(`listBroker`)는 완전히 독립된 state — 후자가
  페이지네이션 대상(`listFilteredRecords`)의 기준이다. "월별 배당금"+"증권사별 배당금
  총계"는 카드 하나를 공유하며 `CollapseToggle` 하나로 같이 접힌다. 종목코드 입력 후
  500ms 디바운스로 `api.getStockInfo`를 불러 종목명을 자동으로 채운다(실패/사용자
  선택 시 "직접 입력"으로 폴백, 그 이후엔 자동조회가 name을 안 덮어씀). **디바운스
  타이머를 걸기 전에 `SYMBOL_CODE_PATTERN`(`^[A-Za-z0-9.,-]+$`, 토스 종목 기본
  정보 API가 실제로 허용하는 문자 범위와 동일)으로 먼저 걸러 안 맞으면 API를
  아예 안 부르고 즉시 "찾을 수 없음"으로 처리한다** — 한글 IME로 이 칸에 다른
  값을 잘못 입력하는 동안(조합 중인 자모 하나짜리 중간 상태 등) 매 디바운스마다
  토스 API까지 나갔다가 400으로 거부되고 `[broker]` 에러 레벨로 로그만 채우는
  문제가 있었다(실사용자 리포트로 발견, 2026-09-23). 백엔드
  `routes/stockInfo.ts`도 같은 패턴으로 한 번 더 막아서(`TOSS_SYMBOL_PATTERN`),
  이 화면이 아닌 다른 경로로 잘못된 심볼이 들어와도 토스를 안 부른다. "종목명 일괄
  갱신" 버튼은 이미 저장된 기록의 이름을 다시 채운다(`POST
  /api/dividends/refresh-names`) — 기록 자체엔 여전히 `name`을 그 당시 스냅샷으로
  저장한다(정규화해서 항상 조인하는 방식으로 안 바꿈 — 나중에 종목명이 바뀌어도 과거
  기록엔 그 당시 이름이 남는 게 맞다고 판단). **CSV 내보내기**는 `listBroker`(목록
  필터)를 그대로 범위로 쓰고, **가져오기**는 화면 표시 범위와 무관한 별도
  `importBroker` state로 대상을 고른다(옵션은 `BROKER_ORDER` 전체 — 아직 기록이 없는
  증권사의 첫 데이터를 넣는 경우가 있어서). 목록의 각 행은 **인라인 수정**이 된다
  (`editingId`/`editDraft` — 한 번에 한 행만, 다른 행 "수정"을 누르면 저장 안 한
  편집은 그냥 버려짐, 개인용 기록 관리라 별도 경고는 안 둠). "수정" 클릭 시 그 행의
  셀들이 입력 필드(날짜/증권사 select/종목코드/종목명/통화+배당금/메모)로 바뀌고
  "저장"/"취소" 버튼이 대신 뜬다 — `PUT /api/dividends/:id`(백엔드 `updateDividend`,
  단건 추가와 같은 검증) 호출 후 `refresh()`. 종목명은 자동조회를 다시 안 돌리고
  직접 입력한 값을 그대로 쓴다(추가 폼과 달리 디바운스 조회를 안 둠 — 이미 있는
  값을 고치는 상황이라 자동조회가 오히려 방해가 될 수 있어서).
- `src/pages/Trades.tsx` — 매매내역. 위쪽 증권사 `<select>`는 개별 브로커 외에
  **"전체"**(`BrokerSelection = 'ALL' | BrokerId`)도 고를 수 있다 — "전체"는 계좌
  개념이 없다(여러 브로커/계좌를 한 화면에 합쳐서 봄, 계좌 select 자체가 숨겨짐).
  개별 브로커를 고르면 기존과 동일하게 연도 `<select>`(최근 5개년)로
  `[YYYY-01-01, YYYY-12-31]`(올해면 오늘까지) 범위를 **연 단위로 한 번만**
  라이브/로컬 조회해 `trades`에 담고, "전체"를 고르면 `GET /trades-store`(필터
  없이, 모든 브로커/계좌)로 받아온 로컬 저장소 전체(`allTrades`, 마운트 시 이미
  받아둠)를 그대로 쓴다 — 어느 쪽이든 `periodTrades`(연도로 좁힌 것)/
  `visibleTrades`(연간이면 `periodTrades` 그대로, 월간이면 그 달만 추가로 좁힘)로
  정규화해 차트(`chartRows`)/스탯 타일(`totals`)/**하단 매매내역 목록** 셋 다 같은
  데이터를 쓴다 — **목록은 더 이상 별도 증권사 필터가 없고 위쪽 select를 그대로
  따라간다**(예전엔 Dividends.tsx의 `chartBroker`/`listBroker`처럼 목록 전용
  필터를 독립시켰다가, 위쪽 select 하나로 차트·목록이 같이 움직이는 게 더
  직관적이라는 피드백을 받고 되돌림). "전체" 모드는 write-through 캐시 기반이라
  API 브로커(토스/KIS)는 실제로 한 번 라이브 조회한 적 있는 연도만 나타난다
  ("CSV 내보내기 (전체)"가 이미 같은 전제로 동작함) — 완전성보다 "여러 증권사를
  한 표에서 훑어보고 CSV 전용 계좌는 바로 고칠 수 있게" 하는 게 목적이라 허용
  가능한 트레이드오프. `chartRows`가 연간 보기에서 `periodTrades`(연도로 이미
  좁힌 것)를 쓰는 게 중요한데, CSV 전용 브로커는 계좌 전체 히스토리를 한 번에
  받아와 `trades`가 여러 해를 걸쳐 있을 수 있어서 연도 필터 없이 월별로만
  묶으면 서로 다른 해의 같은 달이 합산되는 버그가 있었다(전체 모드를 만들며
  같이 고침). 상단 스탯 타일은 `effectiveFxRate`로 환산한 단일 숫자를 보여주지만
  **그래프는 원화·달러를 합치지 않고 따로 보여준다**(`TradesChart.tsx` 참고).
  "월별 매수/매도" 그래프 카드도 `CollapseToggle`로 접힌다.

  개별 브로커 모드와 "전체" 모드는 목록 행의 모양이 다르다(개별 모드의
  `TradeRecord`엔 broker/accountId가 없고, "전체" 모드의 `StoredTrade`엔 있음) —
  렌더링/수정/삭제 로직을 하나로 합치려고 둘 다 `DisplayTrade`(broker/accountId/
  id/name 포함)로 정규화한다(`displayTrades`). 개별 모드는 위쪽에서 이미 아는
  `selectedBroker`/`accountId`를 채워 넣고, "전체" 모드는 행 자체의 값을 그대로
  쓴다. 표의 증권사/계좌 컬럼은 `isAllMode`일 때만 보여준다(개별 모드는 이미
  위쪽 select로 보이므로 매 행 반복이 불필요) — "종목" 컬럼은 `name`이 있으면
  이름+심볼을, 없으면 심볼만 보여준다. **`name`은 이제 거의 항상 채워진다** —
  `StoredTrade`도 `HoldingPosition`의 `memo`처럼 `name` 필드를 갖고, 백엔드가
  실시간 조회/KB 동기화/CSV 가져오기 세 경로 전부에서 토스→KIS→KB 순으로 자동
  조회해 채운다(backend/CLAUDE.md의 "매매내역 종목명" 절 참고) — 프론트는 그냥
  받은 값을 표시만 하면 된다. 개별 모드(`mapStoredTrade`)와 "전체" 모드
  (`displayTrades`) 둘 다 `t.name`을 그대로 넘겨야 한다 — 한쪽만 고치고 다른
  쪽을 놓치면 그쪽 화면에서만 이름이 안 보이는 식으로 조용히 어긋나기 쉬우니,
  이 필드를 만질 땐 두 분기 다 확인할 것.

  **CSV 내보내기**는 Dashboard.tsx와 같은 이유로 `GET /api/trades-store` 전체를
  대상으로 하고, **가져오기**도 대상 선택 없이 CSV 행 자체의 `broker`/`accountId`를
  그대로 쓴다. `TRADES_CSV_HEADER`에 선택 컬럼 `name`이 있다 — 비우면 백엔드가
  자동조회하고, 채우면 그 값을 그대로 쓴다(API 연동이 전혀 없을 때의 유일한 채움
  경로). **"매매내역 추가"**(수동 입력, 2026-11-18부터 기본 접힘 — "+ 매매내역 직접 추가") 폼은 `CSV_ONLY_BROKER_IDS`만 증권사
  선택지로 준다(Dividends.tsx의 배당 기록 추가 폼과 다른 점 — 토스/KIS는 실시간
  API로 실제 체결 내역이 write-through 동기화되므로, 그 위에 수동 입력을 섞으면
  어느 쪽이 진짜 체결 내역인지 알 수 없어진다) — 별도 백엔드 라우트 없이 기존 CSV
  가져오기 엔드포인트(`POST /trades-store/import`)를 행 1개짜리 배열로 호출한다
  (`id`를 안 주면 서버가 새로 발급). 폼에도 "종목명 (선택)" 입력칸이 있고(비우면
  자동조회), 인라인 수정 행도 종목코드 입력 바로 아래에 같은 칸을 하나 더
  둔다(별도 테이블 컬럼을 안 늘리려고 한 `<td>` 안에 세로로 쌓음).

  **"종목명 일괄 갱신" 버튼**(`onRefreshNames`) — `POST /trades-store/refresh-names`
  호출(backend/CLAUDE.md의 "매매내역 종목명" 절 참고), Dividends.tsx와 같은 자리·같은
  패턴. 성공하면 `refreshAllTrades()`로 "전체" 모드를 갱신하고, 지금 보고 있는
  화면이 CSV 전용 브로커의 개별 계좌 모드면 그 목록도 같이 다시 읽는다.

  **수수료/세금은 표에 전용 컬럼이 있고 인라인 수정으로 고칠 수 있다**
  (`editDraft.commission`/`tax`, 단가 컬럼 뒤 `<input>` 두 칸). **표시되는
  "체결금액"은 항상 저장된 `amount`(수량*단가) + `commission` + `tax`**
  (`netTradeAmount(amount, commission, tax)`, 매수/매도 구분 없이 항상 더함)다.
  저장된 `amount` 자체는 건드리지 않고 화면에 보여줄 때만 더한다 — 표의
  "체결금액" 열, 매매내역 추가 폼의 "체결금액 (자동계산)" 미리보기, 인라인 수정
  행의 계산값 셋 다 같은 `netTradeAmount` 함수를 재사용해서 항상 같은 공식을
  쓴다. 표 셀엔 `title` 툴팁으로 원본 체결금액 + 수수료 + 세금 내역을 풀어서
  보여준다. **KIS는 `commission`/`tax`를 항상 `null`로 내려줘서**(`kisAdapter.ts`의
  `mapTrade`, backend가 이 TR에서 해당 필드를 아직 안 채움) 표시 금액이 사실상
  원본과 같다 — 실제 차이는 토스/KB증권/CSV·수동 입력 행에서만 보인다.
  **차트(`chartRows`)와 상단 스탯 타일(`totals`)은 여전히 원본 `amount` 합계를
  쓴다** — 표시용 체결금액과 집계용 금액을 일부러 다르게 둔 것이므로 통일하려고
  건드리지 말 것.

  **"매매내역 추가"/인라인 수정 둘 다 체결금액을 직접 입력받지 않는다** —
  `computeAmount(quantity, price)`(수량*단가, 숫자가 아니면 0)로 원본 금액을 계산하고,
  거기에 `netTradeAmount`로 수수료·세금을 더한 값을 `<input readOnly>`(추가 폼)
  또는 통화 select 옆 텍스트(인라인 수정, 예전엔 여기도 editDraft.amount를 받는
  입력칸이었음)로 보여주기만 한다 — CSV 전용 브로커는 브로커가 따로 내려주는
  체결금액이 없어(사용자가 직접 기록) 수량/단가만 맞으면 체결금액은 항상 그 곱과
  같아야 하고, 따로 입력받으면 두 값이 어긋날 위험만 생긴다. **저장되는 `amount`
  자체는 수수료/세금을 더하지 않은 순수 `quantityNum * priceNum`이다** — 화면에
  보여주는 값과 저장하는 값이 다른데, 이건 표시 레이어에서만 수수료/세금을 얹는
  위 규칙과 일관성을 맞춘 것(저장 단계에서 더해버리면 표시할 때 또 더해서 이중
  계산됨). `editDraft`/수동 추가 상태에서 `amount` 필드 자체를 없앴고, 저장/추가
  시점에 `quantityNum * priceNum`을 계산해 보낸다 — 검증 로직도 "체결금액(0 이상)"
  문구가 빠졌다(수량이 양수, 단가가 0 이상이면 곱도 자동으로 0 이상이라 별도 검증이
  불필요해짐). CSV 가져오기는 안 건드렸다 — 그쪽 `amount`는 여러 줄을 한 번에
  올리는 파일 컬럼이라 사용자가 이미 파일에 값을 채워서 가져오는 경우가 흔하고,
  요청도 "매매내역에서"(화면의 입력 폼)로 한정됐다고 판단했다.

  **인라인 수정/삭제는 `CSV_ONLY_BROKER_IDS` 행에만 허용한다**(그 외 행은
  "실시간 연동" 텍스트만 표시) — 토스/KIS 행은 write-through로 실시간 조회가
  성공할 때마다 같은 `id`로 덮어써지므로, 여기서 고쳐도 다음 라이브 조회에 그대로
  되돌아가 의미가 없다. 수정 저장은 추가와 같은 엔드포인트를 그 행의 기존
  `(broker, accountId, id)`를 그대로 실어 재호출한다 — `upsertFromImport`가 같은
  키를 찾아 덮어쓰므로(`backend/src/db/tradesStore.ts`) 별도 수정 전용 라우트가
  필요 없다. 삭제는 `DELETE /trades-store/:broker/:accountId/:id`
  (`api.deleteTradeStore`). 행 식별은 `id` 하나만으로는 브로커 간 우연히 겹칠 수
  있어 `tradeKey(t)` = `broker|accountId|id` 조합을 React key와 편집 상태
  (`editingKey`) 양쪽에 쓴다. 추가/가져오기/수정/삭제 전부 성공 시 `allTrades`를
  다시 받아온다(개별 모드로 보고 있어도 "전체"로 전환했을 때 바로 최신 데이터가
  보이도록) — 지금 보고 있는 화면이 그 브로커/계좌와 같으면 `trades`도 같이
  갱신한다.
- `src/components/TradesChart.tsx` — 월별 매수(`--series-1`)/매도(`--series-2`) 그룹형
  막대 그래프(2026-11-18부터 묶음 폭을 카드 폭에 맞춤 — `useContainerWidth`, 16~88px; 막대가 18px보다 가늘면 막대 위 금액을 빼고 날짜 라벨을 건너뜀). **원화·달러를 환율로 합쳐서 하나의 막대로 그리지 않는다**(단위/스케일이
  달라서 — dataviz 스킬의 "두 측정값은 두 차트로" 원칙) — 달러 거래가 있으면 원화
  패널·달러 패널을 위아래로 따로 그린다. 막대 위 금액 라벨을 항상 표시(compact 표기).
  호버 상태는 각 패널이 자기 SVG 안에서 독립적으로 관리한다(공유하면 패널별 세로
  오프셋 계산이 필요해 좌표 버그가 나기 쉬움). 매수/매도는 손익의 좋음/나쁨이 아니므로
  `--good`/`--critical`(상태色)을 재사용하지 않고 카테고리 색(마커)으로 구분한다.
- **공용 `.tooltip` 클래스**(`styles.css`, `DividendsChart`/`TradesChart`/
  `MonthlyReturnChart`가 다 씀)는 `white-space: normal` + `max-width: 200px`다 —
  예전엔 `nowrap`이라 내용이 길면(금액이 큰 손익 차트 등) 한 줄로 쭉 늘어나서
  차트 컨테이너의 `overflow-x: auto` 클리핑 영역 밖으로 잘리는 경우가 많았다.
  짧은 내용은 지금도 한 줄 그대로 유지되고, 긴 내용만 자연스럽게 줄바꿈된다.
  다만 이것만으로는 **가장자리 막대**(툴팁이 중앙 정렬이라 폭의 절반만큼
  좌우로 튀어나감)까지는 못 막아서, `MonthlyReturnChart.tsx`처럼 값 자체가
  길어질 수 있는 차트는 컴포넌트 쪽에서 좌/우/상/하 정렬을 직접 뒤집는 로직이
  따로 필요했다(위 참고).
- `src/pages/RealizedGains.tsx` — 실현손익(해외주식 양도소득세 참고용). **새
  백엔드 저장소/라우트가 없다** — `api.listTradesStore()`(필터 없이 전체
  매매내역)와 `api.getMonthlyAvgUsdKrwRates()`(Dividends.tsx와 동일 패턴)만으로
  전부 클라이언트에서 계산한다. 심볼별로 매매내역을 시간순으로 훑는 이동평균법
  구현이 핵심(`useMemo` 안의 `bySymbol` 루프) — 과거 Overview.tsx에 있다가
  "수량만 재구성"하는 지금 방식으로 바뀌면서 지워진 "BUY는 원가에 더하고 SELL은
  그 시점 평균단가만큼 뺀다" 로직을 되살린 것이고, 이번엔 원가(KRW 환산 누적)도
  같이 추적해 매도마다 실현손익 레코드를 만든다. **환율은 거래 당일이 아니라
  그 달 평균**을 쓴다 — 배당금 환산에 이미 월평균을 공식 채택해둔 기존 결정과
  일관성을 맞춘 것(`backend/CLAUDE.md`의 "배당금 월평균 환율" 절 참고), 이
  화면도 "참고용 추정치"이지 공식 세무 자료가 아니라고 캡션에 명시한다. **종목의
  달러 거래 중 하나라도 환율을 못 구하면(월평균도, `effectiveFxRate` 폴백도
  없음) 그 종목 전체를 계산에서 제외한다**(`excludedSymbols`) — 일부 거래만
  반영하면 원가 추적 자체가 깨져서 숫자가 틀어지므로, 부분 반영보다 통째로
  빼고 안내 문구로 알리는 쪽을 택했다. 매수 기록 없이 매도만 있는 경우(로컬
  매매내역이 다 안 모여있을 수 있다는, 이 앱 여러 화면의 기존 한계와 동일)는
  그 시점 보유수량만큼만 반영하고 나머지는 조용히 버린다. 추정 세액(`기본공제
  250만원 → 22%`)은 매년 바뀔 수 있는 세법 수치라 "참고용"이라고 항상 같이
  표시한다 — 개인 세무 자문으로 오인되지 않도록, 계산 근거와 한계를 화면에
  그대로 드러내는 선에서 그친다. **ISA/연금저축/IRP 계좌는 이 22% 계산에서
  제외한다** — ISA·연금 계좌의 매도를 일반 계좌와 섞어 계산하면 틀린 숫자가 나온다는
  피드백으로 추가했다(`backend/CLAUDE.md`의 "계좌별 세금 유형" 절 참고).
  **이 화면엔 세금 유형을 고치는 UI가 없다** — `api.listAccountTaxTypes()`로
  읽기만 하고(`taxTypeByAccount`/`taxTypeFor`), 분류 자체는 `Settings.tsx`의
  "계좌 별칭 · 세금 유형" 카드에서만 고친다(처음엔 이 화면 맨 위에 편집용 표가
  있었는데, "설정의 기존 별칭 화면에서 같이 설정되게 해달라"는 피드백으로
  옮겼다 — 위 `Settings.tsx` 절 참고). `GENERAL`이 아닌 계좌의 매도는
  `taxAdvantagedSales`로 갈려 "세제혜택 계좌 매도 내역" 카드에 따로 보여준다
  — 위쪽 실현손익 합계/추정 세액 스탯 타일은 `generalSales` 중 **해외 상장(통화가
  KRW가 아닌) 매도(`overseasSales`)만** 합산한다. 국내 상장(KRW) 매도는 해외주식
  양도소득세 대상이 아니라서(국내 주식·주식형 ETF는 비과세, 국내 상장 해외·기타
  ETF는 매도 시 배당소득 15.4% 원천징수) `domesticSales`로 갈라 "국내 상장 종목
  매도" 카드에 안내와 함께만 보여준다 — 예전엔 통화 구분 없이 전부 22%에 넣어서
  국내 ETF 차익에 이중과세하거나 국내 손실로 해외 이익을 상계하는 틀린 숫자가
  나왔다(2026-10-19 수정). 비과세/배당소득과세 구분은 종목 정보만으로 못 해서 안
  한다. **"배당소득" 카드**: 배당금은 양도소득과 손익통산이 안 되는 별도 소득이라
  22% 계산엔 안 넣고, `api.listDividends()`로 선택 연도·증권사의 일반계좌 배당
  합계(달러는 지급월 평균 환율)와 금융소득종합과세 기준(연 2,000만원,
  `FINANCIAL_INCOME_THRESHOLD_KRW`) 대비 비율을 따로 보여준다. 배당 기록의
  `accountId`는 자유 입력이라 토스처럼 표시용 계좌번호로 적혀 있을 수 있어서,
  세금 유형을 찾기 전에 계좌 별칭의 `accountNumber`로 내부 accountId를 되찾는다
  (`dividendTaxType`).
  **표의 증권사/계좌 컬럼은 `isAllMode`(위쪽 증권사 필터가 "전체"일
  때)에만 보여준다** — Trades.tsx의 같은 패턴 재사용. 특정 증권사를 골랐으면
  모든 행이 같은 값이라 그 두 컬럼이 불필요한데, 계좌정보(라벨이 붙으면 특히
  길어짐) + 종목명 때문에 수량/금액/손익 같은 핵심 숫자를 보려고 매번 가로
  스크롤해야 한다는 피드백으로 뺐다. "전체"일 때 보이는 계좌 셀도
  `.cell-name-truncate`로 감싸 종목명과 똑같이 반응형으로 줄어든다.
- `src/pages/About.tsx` — 사이드바 "설정" 바로 아래 "정보" 화면. `GET /api/about`
  (`api.getAppInfo()`) 하나만 마운트 시 호출해 SW 이름/버전 + Electron/Chromium/
  Node 런타임 버전 + 사용 중인 오픈소스 패키지(이름/버전/라이선스) 표를 보여준다.
  **표시되는 값은 하드코딩이 아니라 빌드 시점에 생성된
  `backend/src/generated/appInfo.ts`를 그대로 내려받은 것**이다 — 버전을 올리려면
  루트 `version.json` 하나만 고치면 되고(`backend/CLAUDE.md`의 "앱 정보(About)
  화면" 절 참고), 이 페이지 자체는 고칠 게 없다.
- `src/pages/StockLinks.tsx` — "종목 링크"(사이드바 관심종목 아래). 보유종목/배당금/
  매매내역 로컬 저장소와 관심종목에 나온 종목을 매번 모아(별도 "종목 추가" 없음 — 새 종목은
  자동으로 나타남) 종목별 외부 링크를 관리한다. 링크 해석은 `src/stockLinks.ts`의
  `resolveStockLink` 하나로 통일: **사용자 입력 > 자동 링크**, 사용자가 빈 값을
  저장하면 "링크 없음"(자동 링크도 끔), "자동으로"는 입력값을 지워 자동으로 되돌린다.
  자동 링크는 토스증권 웹 종목 페이지(`/stocks/{코드}/order`) — 국내는 `A`+6자리
  코드 규칙(KRW이고 6자리일 때), 미국은 토스 내부 코드가 규칙으로 안 나와서(대개
  `US`+상장일+순번이지만 NVDY는 `AMX0230510001`, 공식 Open API에도 없음) 직접 확인한
  종목만 `KNOWN_TOSS_US_CODES`에 둔다. 자동 링크와 같은 값을 저장하면 저장하지 않고
  자동으로 둔다(규칙이 고쳐지면 따라가게). **링크가 실제로 걸리는 곳은 보유 종목/
  배당금/매매내역/관심종목 네 표의 종목명**이고, 전부 `components/StockNameLink.tsx`의
  `StockNameLink`(링크가 없으면 텍스트) + `useStockLinkResolver()`(마운트 시 사용자
  입력 링크를 한 번 읽어 `(symbol, currency) → url`을 돌려줌)를 쓴다 — 새 화면에
  종목명 링크를 붙일 땐 이 둘만 쓰면 된다. `<a target="_blank">`는 Electron에선
  `setWindowOpenHandler`가 시스템 브라우저로 넘기고, 링크 클릭은 행 클릭으로 번지지
  않게 막는다(관심종목 표는 행을 누르면 상세가 열려서). 상장폐지 종목은 국내 규칙상 링크가
  만들어지지만 토스에 페이지가 없으니 "링크 없음"으로 저장하면 된다.
  **표 모양(2026-11-18)**: 링크가 있는 행은 주소를 짧은 글자(`https://www.` 뗌)로 보이고 "수정"(`editing` Set)을 눌러야 입력칸이 된다 —
  수십 줄이 전부 입력칸이라 빽빽하고 오른쪽 버튼이 잘렸다. "저장"은 고칠 때만 보인다.
- `src/pages/Watchlist.tsx` — 관심종목(보유하지 않은 종목의 현재가만 추적).
  다른 화면들의 "종목코드 입력 → 디바운스 자동조회" 패턴과 달리, 입력칸은
  그냥 값만 들고 있다가 "추가" 버튼을 눌러야 `api.addWatchlist(symbol)`을
  호출한다 — 백엔드가 어차피 이름을 자동조회해서 저장하므로(`backend/CLAUDE.md`의
  "관심종목" 절 참고) 프론트에서 미리보기용으로 한 번 더 조회할 필요가 없다고
  판단해 뺐다. 실패하면(종목코드가 틀렸거나 자동조회 실패) 서버 에러 메시지를
  폼 아래 그대로 보여준다. 표는 다른 화면들과 동일하게 `.table-scroll`로 감싸고
  종목명 셀도 `.cell-name-truncate`를 그대로 재사용한다. **행을 누르면 그 종목의
  상세(현재가/시장/통화 + 월별 종가 차트)가 아래 카드에 뜬다** — 처음엔 표에
  "등록일" 컬럼이 있었는데 "별로 중요하지 않다"는 피드백을 받고 빼면서, 그
  대신 클릭하면 상세를 보여주는 쪽으로 바꿨다(`selectedSymbol` state, 삭제
  버튼은 `stopPropagation`으로 행 클릭과 분리). 차트는
  `components/PriceChart.tsx`(단일 시리즈 line chart, `MonthlyInvestmentChart`류와
  같은 그리기 방식이지만 비교 대상이 없어 더 단순함) — 선택된 종목이 바뀔 때마다
  `api.getMonthlyClosePrices([symbol], 'all')`(Overview.tsx가 이미 쓰는 같은
  엔드포인트, `backend/CLAUDE.md`의 "월별 종가 조회" 절 참고)로 **상장 이후 전체**를
  한 번 받아두고, 차트 위 기간 선택(최근 12개월(기본) / 전체 기간 / 받은 데이터에
  있는 연도별)은 화면에서 거르기만 한다(기간을 바꿔도 재요청 없음). `PriceChart`는
  36개월을 넘으면 한 달 폭을 줄이고 점·매달 라벨 대신 선 + 1월에만 연도 라벨로
  그린다(수백 개월이 수만 px가 되지 않게).
  토스 미연동이거나 그 종목을 못 찾으면 빈 배열이 와서 차트 대신 안내 문구를
  보여준다. 목록의 **"등락률" 열**(2026-11-18)은 백엔드가 준 `changeRate`(직전 거래일 종가 대비, 토스 없으면 null → "-"). **"목표가" 열**(2026-11-18)은 `usePlanner()`의 `watchTargets`를 읽기만 한다(고치는 곳은 상세의
  `WatchTargetEditor`) — 지금 가격이 이상·이하 조건에 닿으면 굵게 "도달"(상태 색 아님).
  **상세는 `pages/watchlist/WatchDetail.tsx`**(2026-11-19 확장, 화면은 `key={symbol}`로 종목이 바뀌면 새로 만든다 — 보기 상태 초기화). 위 월별 종가 차트는
  이제 "월별 종가" 보기(고를 때만 받음)이고 기본은 **일봉**(`DailyPriceChart` — 종가 + 이동평균 20·60·120일(`MA_LINES`, 슬롯 3·4·6) + 목표가 점선 + 내 매수 ▲
  `--series-1`·매도 ▼ `--series-2`(TradesChart와 같은 색 규칙) + 거래량 막대 `--baseline`). 일봉은 약 2년(`CANDLE_DAYS` 800일)을 한 번 받아 기간(1·3·6개월·1년)은
  화면에서 자르고, **이동평균은 자르기 전 전체로 계산**해 기간 첫날부터 선이 있게 한다. 백엔드가 실제 가격(`adjusted=false`)으로 준다 — 수정주가면 내 매수가가 어긋남
  (`backend/CLAUDE.md` 관심종목 "상세 화면 API"). 계산은 전부 `calc/watchDetail.ts`(테스트 `frontend/test/watchDetail.test.ts`): 기간 수익률(기준은 그 날짜 이전 마지막
  종가, 올해는 작년 마지막 거래일), 52주 범위(장중 고저), 넣은 뒤 수익률(저장한 `addedPrice` 우선), 비교(`normalizedSeries`, 기준 지수는 지수 일봉이 없어 KODEX 200·SPY
  ETF — `benchmarkFor`), 내 매매(`listTradesStore` 전체에서 이 종목·같은 통화, 마지막 매도 뒤 수익률), "만약 지금 산다면"(`loadAllHoldings` 원화 환산 합계 대비 비중 —
  계산 버튼을 누를 때만 부른다, 무거워서), 배당수익률(최근 12개월 주당 합 ÷ 현재가, 세전, 주기는 기준일 간격 중간값). `CompareChart`는 모든 계열 날짜의 합집합을
  축으로 쓴다(국내·미국 휴장일이 달라도 선이 안 어긋남). 미국 종목은 `KisStockInsights` 대신 KIS 해외 현재가상세 타일. 메모는 `PUT /watchlist/:symbol/memo`
  (`BACKGROUND_WRITES` — 다른 화면 데이터와 무관), 목록 종목명 아래 첫 줄을 `cell-sub`로.
  **두 번째 묶음(2026-11-19)**: 일봉 차트에 선/봉(`mode` — 봉 색은 손익 색 `--good`/`--critical`), 볼린저 밴드(`bollinger` 20일 ±2σ, `--series-1` 8% 띠), 내 평균 매수가
  가로선(`--series-5`, `myTradeSummary.avgBuyPrice` — 매수만의 가중평균). 아래 **보조 지표** `IndicatorChart`(낙폭 `drawdownSeries`·RSI `rsi` 와일더 14일·변동성
  `rollingVolatility` 20일 연환산) — 일봉 차트와 같은 `Y_AXIS`(64)·`RIGHT`(8)·봉 폭이라 같은 날이 위아래로 맞는다(한쪽만 바꾸지 말 것). RSI·변동성·볼린저는 **자르기 전 전체
  일봉**으로 계산해 자른다, 낙폭만 보기 기간의 고점 기준. **배당 포함 수익**(`totalReturnSeries` — 실주가 + 기준일 다음 거래일부터 주당 배당 누적, 재투자 없음. 수정주가를
  쓰지 않는다는 사용자 결정의 대안), **월별 등락률 표**(`monthlyReturnGrid`, 일봉 약 2년에서 — 월별 종가 API를 따로 부르지 않음, 칸 색은 `color-mix`로 손익 색 0~35%),
  **주당 배당 막대** `DividendBars`(지난 = 진한, 다음 = 같은 색 흐리게 — DividendsChart 규칙). 이름 설명은 `.name-tip.help-tip`(즉시 CSS 툴팁, 여러 줄) —
  ⚠ `title` 속성 툴팁은 Electron에서 물음표 커서만 보이고 설명이 안 떠서(사용자 지적) 쓰지 않는다.
  **성능(2026-11-19 리뷰)**: `DailyPriceChart`는 축·선·봉·거래량을 `geo`·`staticLayer` 두 `useMemo`로 만들어 두고 마우스 이동 땐 세로선·점·툴팁만 다시 그린다
  (예전엔 봉 경계를 넘을 때마다 요소 천여 개를 새로 만들었다 — 새 요소를 넣을 땐 `staticLayer`에, hover에 따라 바뀌는 것만 밖에). 비교 차트의 일봉 요청은
  `requested` ref로 한 번만(응답 Map을 effect 의존성에 넣으면 진행 중인 요청이 다시 나갔다). 볼린저·변동성은 누적합 창(O(n)). 종목 검색 창·종목 링크는
  `listWatchlistEntries()`(`?prices=0`, 시세 없이) — 검색 창은 관심종목을 골랐을 때만 현재가를 받는다.

## 개발

- `npm run dev`(frontend 워크스페이스) → Vite `localhost:5173`. 보통 루트의
  `npm run dev`로 electron과 함께 띄운다. HMR 자동 반영(백엔드와 달리 재빌드 불필요).
- `npm run build` → `tsc` 타입체크 후 `vite build`.
- **Vite 8 · React 19 · TypeScript 6.0**(2026-11-26). TypeScript 6부터 `@types/*`를 자동으로 넣지 않고 부수효과 import(`import './styles.css'`)도
  모듈을 찾아야 해서 `src/vite-env.d.ts`(`vite/client`)와 `tsconfig.test.json`의 `types: ["node", "vite/client"]`가 필요하다.
  TypeScript 7로 못 올리는 이유는 `backend/CLAUDE.md` "TypeScript 버전" — `typescript-eslint`가 아직 지원하지 않는다.
- **`vite.config.ts`의 `base: './'`는 지우면 안 된다.** 패키징된 Electron 앱은
  `electron/src/main.ts`가 `mainWindow.loadFile()`로 `frontend/dist/index.html`을
  `file://`로 직접 연다(dev처럼 `http://localhost`가 아님) — Vite 기본값인 절대경로
  (`/assets/...`)로 빌드하면 브라우저가 그걸 파일시스템 루트 기준으로 풀어서
  `file:///assets/...`를 찾다가 전부 404가 나고, JS가 하나도 안 실행돼 흰 화면(메뉴바만
  있고 콘텐츠 없음)이 된다. 실제로 Linux 패키징 빌드를 처음 화면으로 띄워봤을 때
  이 증상으로 발견됐다 — 그 전까지는 Mac 빌드도 백엔드 API 응답만 확인했지 렌더러가
  실제로 그려지는지 눈으로 확인한 적이 없어서 안 걸렸다(플랫폼과 무관한 버그였다).
  `base: './'`로 상대경로(`./assets/...`) 빌드를 강제하면 `file://`/`http://` 어느
  쪽에서도 index.html 기준 상대 경로로 풀려서 둘 다 동작한다.

- **패키징 빌드의 `index.html`에는 CSP `<meta>`가 들어간다**(`vite.config.ts`의 `cspMeta()` — `apply: 'build'`라 dev엔 없음).
  허용은 자기 파일(`'self'`)과 백엔드(`connect-src http://127.0.0.1:*`)뿐이고 `style-src`도 `'self'`다(React `style={{}}`는
  CSSOM이라 괜찮다). **외부 폰트·이미지·스크립트, `<style>` 태그·`style=""` 문자열을 넣는 라이브러리, Web Worker를 들이면
  이 정책에 걸린다** — dev에선 멀쩡하다가 패키징하면 깨지므로 `CSP`를 같이 고치고 패키징해서 확인한다. 이유는 `electron/CLAUDE.md`의 "보안 하드닝" 절.

- **CSV 내보내기는 수식 주입을 막는다**(`csv.ts`, 2026-11-16) — `=`, `+`, `-`, `@`, 탭, CR로 시작하는 칸 앞에 `'`를 붙인다
  (엑셀·시트가 수식으로 실행하지 않게). 부호 있는 숫자(`-1234.5`, `+3`)는 금액 칸이라 그대로 둔다. `parseCsv`가 그 `'`를
  하나 떼서 왕복해도 값이 같고, 원래 `'`로 시작하던 값(`'=x`)은 하나 더 붙여 내보낸다. CSV 직렬화는 꼭 `toCsv`/`downloadCsv`로.

## 차트/시각화

새 차트 추가/수정 시 dataviz 스킬 절차(폼 선택 → 색상 배정 → 팔레트 검증 → 마크 스펙 →
인터랙션 → 접근성 점검)를 따른다. 색상은 카테고리/시퀀셜/다이버징/상태 중 용도에 맞게
고정 순서로 배정하고 임의로 순환시키지 않는다.

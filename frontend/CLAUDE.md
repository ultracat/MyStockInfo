# frontend

React + Vite 렌더러 UI (TypeScript). 라우터 라이브러리 없이 `App.tsx`가 `useState`로
페이지 상태를 직접 관리한다 — 페이지가 늘어나도 라우터를 도입하지 않는다.

상세·경과는 `notes/`에 있다 — 고칠 화면·파일이 속한 주제의 노트를 먼저 읽는다.

## 노트 목록

| 주제 | 문서 | 언제 읽나 |
|---|---|---|
| 공용 모듈·App·보조 모듈 | [notes/구조.md](notes/구조.md) | `App.tsx`(페이지 추가·화면 유지·사이드바·레이아웃), `format.ts`·`api.ts`·`types.ts`·`brokers.ts`·`csv.ts`·`accountLabels.ts`·`marketInsights.ts`·`kbSync.ts`, 다가오는 배당·공식 실현손익·KIS 종목 정보·투자원금 카드, 모의투자 계좌 |
| 차트·표시 컴포넌트 | [notes/차트.md](notes/차트.md) | `HoldingsTable`·`DividendsChart`·`DonutChart`·`DonutDetailModal`·`MonthlyReturnChart`·`MonthlyInvestmentChart`·`NetWorthChart`·`TradesChart`·`.tooltip`, 새 차트(dataviz 절차) |
| 설정 화면 | [notes/페이지-설정.md](notes/페이지-설정.md) | `Settings.tsx`·`settings/` — 자격증명 폼, 계좌 별칭·세금 유형, 수출입은행 키, Google Sheets, 백업/복원 |
| 화면 줌 | [notes/화면-줌.md](notes/화면-줌.md) | `useZoom.ts`, 줌 래퍼, `position: fixed`, 포인터 좌표, 핀치·단축키 |
| 공용 패턴 | [notes/공용-패턴.md](notes/공용-패턴.md) | 오류 경계·환율(`fx.ts`)·`calc/`·`useCallback`·업데이트 알림·자동 백업·테스트, 늦은 응답·날짜·배당 소유·삭제·브로커/계좌 선택·페이지네이션·CSV·CSV 전용 분기·KB 동기화·Google Sheets |
| 화면 UX 정리 | [notes/화면-UX-정리.md](notes/화면-UX-정리.md) | 새 화면·카드·표를 만들 때 — `Hint`·`ActionMenu`·`SortButton`·`StockCell`·`AccountCell`·`SectionNav`·`useContainerWidth`, 표 정렬·정돈 규칙 |
| 데이터 저장소·분석·계획 | [notes/데이터-저장소-계획.md](notes/데이터-저장소-계획.md) | `overview/overviewStore.ts`, 분석 화면, 빠른 검색, `usePlanner`·`loadAllHoldings`, 리밸런싱·보고서, 인쇄 CSS |
| 화면 파일 분할 | [notes/화면-파일-분할.md](notes/화면-파일-분할.md) | 기능이 지금 어느 파일(본체·하위 폴더·`calc/`)에 있는지 찾을 때 |
| 대시보드·보유 종목 | [notes/페이지-대시보드-보유종목.md](notes/페이지-대시보드-보유종목.md) | `Overview.tsx`(누적 수익률·상단 카드·배당 포함), `Dashboard.tsx`(1분 새로고침·CSV·전체 계좌·배당 포함 손익) |
| 배당금·매매내역 | [notes/페이지-배당-매매.md](notes/페이지-배당-매매.md) | `Dividends.tsx`(API 원천 동기화·세후/세금·계좌·환산·인라인 수정), `Trades.tsx`(전체 모드·종목명·수수료/세금·수동 입력·수정/삭제) |
| 실현손익·정보·종목 링크·관심종목 | [notes/페이지-실현손익-관심종목.md](notes/페이지-실현손익-관심종목.md) | `RealizedGains.tsx`, `About.tsx`, `StockLinks.tsx`, `Watchlist.tsx`·`watchlist/WatchDetail.tsx`(일봉·보조 지표·성능) |
| 개발·빌드 | [notes/개발.md](notes/개발.md) | dev/build, Vite·React·TS 버전, `base: './'`, CSP `<meta>`, CSV 수식 주입 |

## 파일 지도

- `src/App.tsx` — 좌측 네비 + `page` 상태(`Page` 타입·`PAGES`·`NAV_ITEMS`), 화면 유지(`visited`·`PageActivity`), `React.lazy` 조각, `PageErrorBoundary`.
- `src/pageActivity.tsx` — 페이지가 보이는지(`useResumeRefresh`·`useWhenActive`). `src/useZoom.ts` — 화면 배율의 단일 원천.
- `src/api.ts` — 백엔드 호출(포트·토큰은 URL 해시에서), `markDataChanged()`·`BACKGROUND_WRITES`. `src/types.ts` — 백엔드 응답 타입 미러.
- `src/format.ts` — 공용 숫자·금액·날짜 포맷(`localToday`·`formatRatePct`·`formatMoneyIn`…). `src/fx.ts`·`fxLoader.ts` — 환율 규칙·받기.
- `src/brokers.ts` — 증권사 이름·순서·`API_BROKER_IDS`·`CSV_ONLY_BROKER_IDS`. `src/accountLabels.ts` — 계좌 별칭·표시 번호.
- `src/dividendOwnership.ts`·`dividendMatch.ts` — 배당 행 소유 규칙·배당↔보유 계좌 매칭. `src/kbSync.ts` — KB 연동 상태.
- `src/csv.ts`·`importResult.ts` — CSV 파서/직렬화(수식 주입 방지)·가져오기 결과 문구. `src/stockLinks.ts` — 종목 외부 링크 해석.
- `src/marketInsights.ts` — 매수 유의·장 상태 훅. `src/usePlanner.ts` — 계획·목표 값. `src/allHoldings.ts` — 모든 계좌 보유(`loadAllHoldings`).
- `src/calc/` — 순수 계산(테스트 `frontend/test/`). 화면 파일엔 상태·조회·렌더만.
- `src/components/` — 공용 부품(`Hint`·`ActionMenu`·`SortButton`·`StockCell`·`AccountCell`·`SectionNav`·`CollapseToggle`·`QuickSearch`)과 차트.
- `src/pages/` — 화면 본체 + 화면 이름 하위 폴더(`overview/`·`holdings/`·`dividends/`·`trades/`·`realized/`·`settings/`·`watchlist/`·`analysis/`) — 표는 [notes/화면-파일-분할.md](notes/화면-파일-분할.md).
- `src/styles.css` — 레이아웃·줌 래퍼·표 규칙·팔레트(`--series-1`~`6`, `--good`/`--critical`)·인쇄 CSS. `vite.config.ts` — `base: './'`, CSP `cspMeta()`.

## ⚠ 여러 작업에 걸리는 함정

- **새 페이지**: `Page` 타입과 `PAGES`·`NAV_ITEMS`에 추가, `lazy(() => import(...))`로 싣는다(대시보드만 바로 싣는다, 2026-11-26).
- **화면 유지(2026-11-16)**: 연 페이지는 `display:none`으로 숨겨 둔다. 새 페이지·주기 작업은 ① 다시 볼 때 갱신(`useResumeRefresh`)
  ② 숨김 중 정지 ③ 화면 안 비우기(`fn`에서 `setLoading(true)`·선택 초기화 금지)를 같이 챙긴다.
- **`'overview'`(대시보드, `Overview.tsx`)와 `'dashboard'`(보유 종목, `Dashboard.tsx`) 이름이 헷갈린다** — 파일명은 그대로 둔다.
- **`new Intl.NumberFormat(...)`을 렌더·행마다 만들지 않는다** — `format.ts`의 공용 인스턴스(과거 `HoldingsTable.tsx`에서 실제 발생).
- **환율은 `fx.ts`/`fxLoader.ts`**(2026-11-17, 여섯 화면) — `manualFxRate ?? liveFxRate`를 직접 쓰지 말 것. 환율이 없으면 "환율 미적용"으로 표시하고 합산을 생략한다.
- **계산은 `src/calc/` 순수 모듈 + 테스트**. `api.ts`는 `window`를 읽으니 테스트할 로직은 api를 import하지 않는 모듈에.
- **useMemo가 쓰는 헬퍼는 `useCallback`으로, 의존성엔 헬퍼 자체**(2026-11-17). 린트 경고 0이 기준.
- **늦게 온 응답은 "지금 선택"과 비교해 버린다**(2026-11-26, `selectionRef`·`isSelected`).
- **"오늘"·연도는 `localToday()`·`formatLocalDate()`·`currentYear()`·`recentYears()`** — `toISOString().slice(0,10)`은 UTC(ESLint가 막음). 연도를 모듈 상수로 두지 않는다.
- **브로커 `<select>`의 `onChange`에서 `accountId`를 같은 커밋에 동기적으로 `null`로** — effect 안에서 리셋하면 잘못된 조합으로 조회가 나간다.
  브로커를 바꾸는 effect는 이전 브로커 데이터부터 지운다.
- **"전체 계좌"(`ALL_ACCOUNTS`)**: 1분 자동 새로고침·수동 새로고침·CSV 가져오기 후 재조회가 전부 이 분기를 타야 한다 — 빠뜨리면 첫 계좌로 조용히 되돌아간다.
- **`loadAllHoldings()` 실패를 `.catch(() => null)`로 삼키지 말 것** — `failedBrokers`·`failedAccounts`·`partialAccounts`가 있으면 그날 순자산을 기록하지 않는다(2026-11-26).
- **모의투자 계좌(NH `paper`)는 합계·순자산 스냅샷에 섞지 않는다** — `includePaper`는 보유 종목·매매내역·설정만.
- **`title` 속성 툴팁은 Electron에서 안 뜬다** — 정보를 `title`에만 두지 않는다(`.name-tip.help-tip`·`NameTip`).
- **상태 색(`--good`/`--critical`)은 손익에만** — 매수·매도 금액(TradesChart·리밸런싱), 상관 높음·한도 초과엔 쓰지 않는다.
- **배당 포함 손익의 계좌 매칭은 `dividendMatch.ts` 하나**(보유 종목·대시보드 공용) — 한쪽만 고치면 두 화면 숫자가 어긋난다.
- **화면 진입 때 저절로 나가는 쓰기는 `api.ts`의 `BACKGROUND_WRITES`에** — 안 넣으면 숨긴 화면의 무거운 재조회를 부른다.
- **패키징본 CSP**: 외부 폰트·이미지·스크립트, `<style>`·`style=""` 문자열 라이브러리, Web Worker는 dev에선 멀쩡하다가 패키징하면 깨진다.
- **CSV 직렬화는 꼭 `toCsv`/`downloadCsv`로**(수식 주입 방지, 2026-11-16).
- **관심종목 일봉 차트와 `IndicatorChart`는 같은 `Y_AXIS`·`RIGHT`·봉 폭** — 한쪽만 바꾸지 말 것. 가격은 실주가(`adjusted=false`).
- **`DailyPriceChart`는 hover에 따라 바뀌는 것만 `staticLayer` 밖에**(2026-11-19 성능).

## 건드리지 말 것 / 하지 않기로 한 것

- 라우터 라이브러리를 들이지 않는다. `Dashboard.tsx`(보유 종목) 파일명·페이지 id `'dashboard'`는 그대로 둔다.
- **`vite.config.ts`의 `base: './'`를 지우지 않는다** — 패키징본은 `file://`로 열려 절대경로면 흰 화면.
- 매매내역의 **표시 체결금액(+수수료·세금)과 차트·스탯 타일의 원본 `amount` 합계를 통일하지 않는다**(일부러 다름). 저장 `amount`는 `수량 × 단가` 그대로.
- 매매내역 인라인 수정/삭제는 `CSV_ONLY_BROKER_IDS` 행만, 수동 추가 폼도 CSV 전용 증권사만(API 증권사는 write-through로 덮어써진다).
- 배당금 화면의 계좌 필터 드롭다운은 의도적으로 안 만들었다. 배당 기록의 `name`은 그 당시 스냅샷(조인으로 안 바꿈).
- KB증권은 60초 폴링을 하지 않는다(화면 진입 시 한 번 + 수동 새로고침). 설정 화면엔 KB 수동 동기화 버튼이 없다.
- 계좌 별칭·세금 유형 편집은 **설정 화면 하나에만**(다른 화면은 읽기만).
- 레이아웃 줌(`setZoomFactor`)으로 바꾸지 않는다 — 사용자가 돋보기 줌을 골랐다(2026-10-27).
- 실현손익은 공식 세무 자료가 아니다 — "참고용"을 항상 같이 표시한다. ISA/연금저축/IRP는 22% 계산에서 뺀다.
- 수정주가를 쓰지 않는다(배당 포함 수익은 실주가 + 배당 누적).

## 함께 고쳐야 하는 곳

- `src/types.ts` ↔ `backend/brokers/src/types.ts`(형태 유지), `src/brokers.ts` ↔ `backend/src/knownBrokers.ts`, `src/marketInsights.ts` ↔ 백엔드 `src/marketInsights.ts`.
- `src/dividendOwnership.ts` ↔ 백엔드 `rowOwnership.ts`의 `isDividendSyncOwned`(같아야 한다).
- 화면 줌: `useZoom.ts` ↔ `electron/notes/로그-알림-줌.md` "화면 줌"(메뉴 줌 제거·`setVisualZoomLevelLimits(1,1)`·`setZoomFactor(1)` — 없으면 두 줌이 곱해진다).
- CSP(`vite.config.ts` `cspMeta()`) ↔ `electron/notes/보안-하드닝.md` "보안 하드닝" — 바꾸면 패키징해서 확인.
- 매매내역 `name`: 개별 모드 `mapStoredTrade`와 "전체" 모드 `displayTrades` 두 분기 다.
- 자격증명 폼은 백엔드 `credentialFields.ts`만 고치면 자동 반영된다(프론트 수정 불필요).
- Vite·React·TypeScript 버전: TypeScript 7 보류 이유는 `backend/notes/증권사-어댑터.md` "TypeScript 버전".

## 화면 UX 정리 (2026-11-18) — 새 화면·카드를 만들 때 이것부터 쓴다

전문(표 정렬·정돈 규칙, 쓰는 곳 목록 포함)은 [notes/화면-UX-정리.md](notes/화면-UX-정리.md).

- 설명 문단은 `components/Hint.tsx`(한 줄 + "자세히"), 화면 맨 위 단독 안내는 `<Hint card>`. 긴 `<p style>` 문단을 새로 쓰지 말 것.
- 버튼 묶음(CSV·Google Sheets)은 `components/ActionMenu.tsx`. 결과 문구는 메뉴 **밖**에.
- 표 열 정렬은 `components/SortButton.tsx` + `calc/sort.ts`(값 없는 행은 방향과 상관없이 맨 뒤). 정렬 상태는 표가 언마운트되지 않는 쪽에.
- 표의 종목 칸은 `components/StockCell.tsx`(코드 위, 전체 이름 아래 — 자르지 않음), 계좌 칸은 `components/AccountCell.tsx`(번호 위, 별칭 아래).
- 긴 화면은 `components/SectionNav.tsx` + `section-anchor`. 차트 폭은 `useContainerWidth()`(콜백 ref).
- 표는 금액 칸 안 `cell-sub`로 열을 줄인다. 첫 두 열만 왼쪽 정렬(두 번째 열이 숫자면 `num2`). 화면 제목은 `<h2 className="page-title">`.

## 화면 줌 (돋보기 줌)

트랙패드 핀치·⌘휠·⌘`+`/`-`/`0`. **`src/useZoom.ts`의 state 하나가 배율의 단일 원천**이고 `App.tsx`가 `.app-shell`에 `--z`로 내려보낸다 —
DOM에서 역산해 읽지 말 것. 레이아웃 줌이 아니라 돋보기 줌(CSS `transform: scale`): 사이드바는 배율 밖, 확대하면 리플로우 없이 스크롤.
래퍼 `.zoom-viewport` → `.zoom-sizer`(높이만 JS로 잼) → `.main`.
⚠ **`position: fixed`는 `createPortal(…, document.body)`이나 `.app-shell` 직속에** — 줌 `transform` 안에선 `.main` 기준이 된다.
`getBoundingClientRect()`·`clientX`는 배율만큼 틀어진다(지금은 사용처 0건). 상세는 [notes/화면-줌.md](notes/화면-줌.md).

## 차트/시각화

새 차트는 dataviz 스킬 절차(폼 → 색 배정 → 팔레트 검증 → 마크 → 인터랙션 → 접근성)를 따르고 색은 용도별 고정 순서로 — [notes/차트.md](notes/차트.md).

## 개발

- `npm run dev`(Vite `localhost:5173`, 보통 루트 `npm run dev`), `npm run build`(`tsc` → `vite build`), 테스트 `frontend/test/*.test.ts`(`npm run test -w frontend`).
- Vite 8 · React 19 · TypeScript 6.0(2026-11-26) — 상세는 [notes/개발.md](notes/개발.md).

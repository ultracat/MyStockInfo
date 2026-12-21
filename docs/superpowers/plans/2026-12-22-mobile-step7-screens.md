# 모바일 7단계 — 1단계 화면(설정·보유·대시보드·배당) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 6단계 골격 위에 좁은 화면용 1단계 화면 넷(설정·보유·대시보드·배당)과 하단 탭 내비게이션을 만든다. 데이터 훅·계산은 데스크톱 것을 그대로 쓰고 배치만 모바일 전용으로 새로 만든다.

**Architecture:** `mobile/src/App.tsx`가 셸(상단 밀려남 배너 + 화면 + 하단 탭 4개, 상태로 전환 — 라우터 없음, 데스크톱과 같음)을 그린다. 화면은 `mobile/src/pages/<화면>.tsx`, 화면 계산은 `mobile/src/view/*.ts` 순수 함수(테스트 대상). 데스크톱 모듈은 별칭 `@frontend/...`로 가져오되 **데스크톱 화면 파일은 import하지 않는다**(`pages/*.tsx`·`components/HoldingsTable.tsx` 등) — 훅·계산·작은 표시 부품만.

**Tech Stack:** React 19, Vite 8, TypeScript 6.0.3, `tsx --test`(순수 함수), 기존 데스크톱 훅·`calc/*`·`format.ts`·`DonutChart`·`NetWorthChart`·`RevokedBanner`.

**Spec:** `docs/superpowers/specs/2026-12-22-mobile-app-design.md` (설계 4·5-1·6절, 작업 순서 7)

## Global Constraints

- 데스크톱 동작은 그대로: 데스크톱 파일을 고치는 것은 순수 함수 추출(동작 동일)만, 모든 작업은 루트 `npm run build && npm run lint && npm run typecheck:test && npm test` 통과로 끝난다.
- 화면 문구는 한국어, 데스크톱과 같은 낱말(연결됨·미설정·CSV 전용·저장되었습니다. 등)을 쓴다. 금액·비율 표시는 `format.ts` 함수(`formatKrwValue`·`formatSignedKrw`·`formatRatePct` 등).
- 색은 데스크톱 CSS 변수 이름과 값(`--surface-1`·`--surface-2`·`--text-primary`·`--text-secondary`·`--text-muted`·`--border`·`--gridline`·`--baseline`·`--series-1~6`·`--good`·`--critical`, 다크 모드 포함)을 `mobile/src/mobile.css`에 같은 값으로 둔다(데스크톱 `styles.css`를 통째로 import하지 않음).
- 핀치 줌 막기(`<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">`), 글자 크기는 OS 설정을 따름(rem 기준). 하단 탭은 안전 영역(`env(safe-area-inset-bottom)`)을 띄운다.
- WebView에서 안 되는 것 쓰지 않기: `window.confirm`(삭제 확인은 화면 안 확인 단계로), 파일 내려받기·파일 선택, `target="_blank"` 링크(종목 링크는 `StockCell`에 `url={null}`).
- 1단계는 조회 전용 + 키 입력: 배당 동기화(`useDividendSync`)·CSV/Sheets 가져오기·편집 부품을 쓰지 않는다(설계 5-1 — 배당은 PC가 Sheets로 내보낸 것, Sheets는 뒤로 미룸). 스냅숏 자동 저장은 6단계 전송이 조용히 넘긴다.
- 공개 저장소: 실제 계좌·금액·종목 금지(테스트는 `123-45-678901`·가짜 종목). 작성자 소유자만, Claude 표시 없음. `backend/data/` 읽지 않음.
- 문서: 사용자 눈에 보이는 동작이 생기므로 마지막 Task에서 `doc/user-manual.md`·`README.md`(+ `.en.md`)에 "모바일 앱(Android, 미리보기)" 절을 추가한다(출시 전이라 설치 방법은 "준비 중").

- **재사용 훅이 부르는 라우트 점검**: 각 화면 Task는 가져다 쓰는 데스크톱 훅·함수가 부르는 `api.*`를 모두 나열하고, 모바일 코어(`phase1Routes`)에 없는 것을 처리한다 — 화면에 꼭 필요하지 않은 읽기(예: 지수 월말 종가 `/market-info/index-monthly`, 시장 경고, 업종)는 `mobile/src/inAppTransport.ts`의 조용히 넘김 목록에 "빈 결과"로 추가(GET은 그 라우트의 빈 응답 모양으로, 각 항목에 이유 주석), 필요한 것은 사용자 확인 후 코어로 옮기는 별도 작업으로 남긴다(이번 계획에서는 옮기지 않음). 데스크톱 훅을 고치지 않는다.

## Review Focus

1. **키 하나도 없는 첫 실행** — 대시보드·보유·배당이 오류 대신 "설정에서 증권사 키를 넣어 주세요" 빈 상태와 설정 탭 이동 버튼을 보인다 → 각 화면 Task의 view 함수 테스트(`emptyReason`).
2. **증권사 하나만 실패(밀려남 409·502)** — 상단 배너(밀려남) 또는 화면 안 오류 한 줄, 나머지 증권사 데이터는 그대로 → Task 2(셸)·Task 4(대시보드) 테스트.
3. **앱을 다시 앞으로 가져옴** — `App` `resume`에서 밀려난 증권사를 다시 연결 시도하고 보이는 화면을 새로 받는다(데스크톱 창 focus와 같은 동작) → Task 2.
4. **원화·달러가 섞인 보유** — 합계는 원화 환산(`toKrw`), 환율이 없으면 달러 종목 수를 "환산 못 함 n개"로 알린다(데스크톱 `unconvertedUsdHoldings`와 같은 규칙) → Task 4.
5. **배당 기록이 비어 있음(Sheets 전)** — 배당 화면은 예정 배당(KIS 키가 있을 때)만 보이고, 받은 배당 칸에 "PC에서 Google Sheets로 내보낸 배당은 다음 업데이트에서 볼 수 있습니다." → Task 5.

---

### Task 1: 키 입력 폼 로직 추출과 모바일 설정 화면

**Files:** Create `frontend/src/pages/settings/credentialForm.ts`, `frontend/test/credentialForm.test.ts`, `mobile/src/pages/Settings.tsx`, `mobile/src/view/settings.ts`, `mobile/test/settingsView.test.ts` · Modify `frontend/src/pages/settings/ApiKeyCard.tsx`(추출한 함수 사용 — 문구·동작 동일)

**Interfaces:**
- Produces (`credentialForm.ts`):
  ```ts
  export function missingFieldLabels(specs: CredentialFieldSpec[], values: Record<string, string>): string[]; // trim 후 빈 칸의 label, specs 순서
  export function missingFieldsMessage(labels: string[]): string;   // `다음 항목을 입력해주세요: ${labels.join(', ')}`
  export function trimmedFields(specs: CredentialFieldSpec[], values: Record<string, string>): Record<string, string>;
  export function initialBroker(order: BrokerId[], specs: Record<BrokerId, CredentialFieldSpec[]>, status: CredentialStatus | null): BrokerId; // ApiKeyCard 27-33행 규칙
  ```
- Produces (`mobile/src/view/settings.ts`): `brokerStatusRows(status, specs, info): Array<{ broker: BrokerId; label: string; state: 'connected' | 'missing' | 'csv'; text: '연결됨' | '미설정' | 'CSV 전용'; accountText: string | null }>` · `mobileHint(broker: BrokerId): string | null` — 모바일용 안내(PC IP·safeStorage 언급 없음; KIS·NH·키움·LS·DB의 "허용 IP 등록이 필요한 증권사는 휴대폰 네트워크에서 막힐 수 있음"만, 문구는 데스크톱 Hint에서 PC 부분을 뺀 것).
- 화면: 증권사 목록(상태 줄) → 하나를 누르면 폼(필드는 `credentialFields` 순서, `secret`이면 password, `autoComplete="off"`), [저장], 저장된 증권사면 [연결 끊기]를 누르면 같은 자리에 "정말 지울까요? [지우기] [취소]". 성공 "저장되었습니다.", 실패는 오류 문구 그대로. 보안 저장 불가 상태 문구는 모바일에서는 보이지 않는다(모바일은 Keystore — 해당 라우트 없음, `secureStorage`를 부르지 않음). 앱 정보 한 줄(모바일 버전 `0.1.0` — `mobile/package.json`에서 빌드 때 주입).

- [ ] **Step 1:** 테스트 — `missingFieldLabels`(공백만 있는 값은 빈 것), `missingFieldsMessage` 정확한 문구, `initialBroker`(설정 안 된 첫 증권사, 모두 설정이면 `'toss'`), `brokerStatusRows`(세 상태와 계좌 정보 줄), `mobileHint`(PC·IP·safeStorage 낱말이 없음).
- [ ] **Step 2~4:** 실패 확인 → 구현(ApiKeyCard는 함수만 바꿔 끼움) → 전체 검증.
- [ ] **Step 5:** 커밋 — `feat(mobile): 설정 화면(증권사 키 입력) — 데스크톱 폼 규칙을 함수로 뽑아 함께 씀`

### Task 2: 앱 셸 — 하단 탭·밀려남 배너·다시 앞으로 올 때

**Files:** Create `mobile/src/Shell.tsx`, `mobile/src/mobile.css`, `mobile/src/view/shell.ts`, `mobile/test/shellView.test.ts` · Modify `mobile/src/App.tsx`, `mobile/index.html`(viewport)

**Interfaces:**
- Produces: `type MobileTab = 'overview' | 'holdings' | 'dividends' | 'settings'`, `TAB_LABELS: Record<MobileTab, string>` = `{ overview: '대시보드', holdings: '보유', dividends: '배당', settings: '설정' }`, `initialTab(configuredCount: number): MobileTab`(0이면 `'settings'`, 아니면 `'overview'`).
- 셸: 상단에 데스크톱 `RevokedBanner`(그대로 import), 가운데 현재 화면, 하단 탭. `@capacitor/app` `resume`에서 `reconnectRevoked()` 뒤 현재 화면을 다시 받게 하는 신호(데스크톱 `brokerSession`의 reconnected 신호와 `useResumeRefresh`가 이미 하는 일 — 데스크톱 `App.tsx` focus 처리와 같은 함수 호출). Android 뒤로 가기(`backButton`): 설정 폼이 열려 있으면 닫고, 대시보드가 아니면 대시보드로, 대시보드면 앱 최소화(`App.minimizeApp()`).
- `PageActivity` provider를 데스크톱처럼 둘러 보이는 화면만 활성.

- [ ] **Step 1:** 테스트 — `initialTab`, `TAB_LABELS` 정확한 값, 뒤로 가기 결정 함수 `backAction(tab, formOpen): 'closeForm' | 'toOverview' | 'minimize'`.
- [ ] **Step 2~4:** 실패 확인 → 구현 → 검증(모바일 빌드 포함).
- [ ] **Step 5:** 커밋 — `feat(mobile): 앱 셸 — 하단 탭·밀려남 배너·앱 복귀 시 다시 연결`

### Task 3: 보유 화면

**Files:** Create `mobile/src/pages/Holdings.tsx`, `mobile/src/view/holdings.ts`, `mobile/test/holdingsView.test.ts`

**Interfaces:**
- Consumes: 데스크톱 `useHoldings()`(그대로), `holdingRows`·`sortHoldingRows`·`ALL_ACCOUNTS`(`calc/portfolio.ts`), `formatAccountOption`, `StockCell`(`url={null}`).
- Produces (`view/holdings.ts`): `holdingCard(row, fxRate): { symbol; name; quantityText; valueText; plText; plRateText; tone: 'good' | 'critical' | 'flat' }` · `summaryLine(portfolio): { valueText; plText; rateText; tone }` · `emptyReason(configuredBrokers: BrokerId[], loading: boolean, error: string | null, rows: number): 'noKeys' | 'loading' | 'error' | 'noHoldings' | null`.
- 화면: 위 증권사·계좌 선택(셀렉트 두 개, 증권사 바꾸면 같은 핸들러에서 `setAccountId(null)` — frontend/CLAUDE.md 규칙), 요약 줄, 정렬 선택(평가액·손익률·이름), 종목 카드 목록, 당겨서 새로고침 대신 [새로고침] 버튼(`handleRefresh`, 데스크톱과 같은 쿨다운). KB 동기화 버튼은 KB 키가 있을 때만(`isKbSyncable`·`triggerKbSync`).

- [ ] **Step 1:** 테스트 — 원화·달러 종목 카드 문구, 손익 0이면 `'flat'`, `emptyReason` 다섯 경우.
- [ ] **Step 2~4:** 실패 확인 → 구현 → 검증.
- [ ] **Step 5:** 커밋 — `feat(mobile): 보유 화면 — 계좌 선택·요약·종목 카드`

### Task 4: 대시보드 화면

**Files:** Create `mobile/src/pages/Overview.tsx`, `mobile/src/view/overview.ts`, `mobile/test/overviewView.test.ts`

**Interfaces:**
- Consumes: `useOverviewData()`(그대로), `DonutChart`, `NetWorthChart`, `heldDividendTotal`·`dividendMonthlyRows`·`yearDividendTotal`·`SERIES_COLORS`(`calc/overview.ts`), `ratioOf`.
- Produces (`view/overview.ts`): `summaryTiles(state, toKrw): Array<{ label: '총자산' | '평가손익' | '올해 배당'; value: string; sub: string | null; tone }>`(계산은 데스크톱 `Overview.tsx` 73~95행과 같은 식 — 그 식을 순수 함수로 옮기되 데스크톱 쪽도 같은 함수를 쓰게 바꾸는 것은 하지 않는다, 동작 동일을 테스트로 고정) · `brokerSlices(holdings: FlatHolding[], toKrw): DonutSlice[]`(증권사별 원화 평가액 합, 큰 순, 색은 `SERIES_COLORS` 순서, 라벨 `BROKER_LABELS`) · `unconvertedNotice(n: number): string | null`(데스크톱과 같은 문구).
- "오늘 손익"은 데이터가 없어 넣지 않는다(설계 6절 스케치와 다름 — 보유에 당일 변동 필드가 없음).
- 월별 순자산 흐름: `NetWorthChart`에 스냅숏(모바일은 Sheets 전이라 비어 있음 → "PC에서 Google Sheets로 내보낸 기록은 다음 업데이트에서 볼 수 있습니다.").

- [ ] **Step 1:** 테스트 — `summaryTiles`가 데스크톱 식과 같은 값(가짜 보유 3개·배당 2개), `brokerSlices` 정렬·합, 환산 못 한 달러 종목 문구.
- [ ] **Step 2~4:** 실패 확인 → 구현 → 검증.
- [ ] **Step 5:** 커밋 — `feat(mobile): 대시보드 — 요약·증권사 비중·순자산 흐름`

### Task 5: 배당 화면과 문서

**Files:** Create `mobile/src/pages/Dividends.tsx`, `mobile/src/view/dividends.ts`, `mobile/test/dividendsView.test.ts` · Modify `doc/user-manual.md`, `doc/user-manual.en.md`, `README.md`, `README.en.md`, `mobile/notes/모바일-골격.md`(화면 절 추가 또는 `mobile/notes/모바일-화면.md` 새로), `mobile/CLAUDE.md`(지도 한 줄)

**Interfaces:**
- Consumes: `useUpcomingDividends()`, `api.listDividends`, `monthlySummaryRows`·`excludeReceived`·`sortUpcoming`·`upcomingNet`(`calc/dividends.ts`), `dividendFxRateFor`·`loadUsdKrwRates`.
- Produces (`view/dividends.ts`): `yearOptions(records, today): number[]` · `monthTotals(records, year, rateFor): Array<{ month: number; text: string }>` · `upcomingCards(items): Array<{ dateText; name; amountText }>` · `recordsEmptyText` = `'PC에서 Google Sheets로 내보낸 배당은 다음 업데이트에서 볼 수 있습니다.'`.
- 화면: 연도 선택, 월별 합계 목록, 받은 배당 목록(비었으면 위 문구), 예정 배당(KIS 키가 없으면 데스크톱 `available=false` 문구 그대로). `useDividendSync`·편집·가져오기 쓰지 않음.
- 문서: 매뉴얼·README(한·영)에 "모바일 앱(Android, 미리보기)" 절 — 되는 것(키 입력, 보유·대시보드·배당 조회, PC와 같은 키를 쓰면 마지막에 쓴 기기만 연결), 아직 안 되는 것(Sheets로 PC 데이터 받기, 배당 동기화, 편집), 설치는 "준비 중". 스크린숏 없음(실기기 확인 뒤).

- [ ] **Step 1:** 테스트 — `monthTotals`(원화·달러 섞임, 환율 함수 적용), `yearOptions`(기록 없으면 올해만), `upcomingCards` 정렬.
- [ ] **Step 2~4:** 실패 확인 → 구현 → 검증(`docsLanguages` 테스트 포함).
- [ ] **Step 5:** 커밋 — `feat(mobile): 배당 화면, 매뉴얼·README에 모바일 미리보기 절`

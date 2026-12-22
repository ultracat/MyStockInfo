# 4단계 — Google Sheets 연동(PC → Sheets → 폰) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PC가 데이터가 바뀔 때 Google Sheets에 자동으로 내보내고, 폰이 그 시트를 읽어 CSV 계좌·배당·계좌 별칭·월별 흐름을 PC와 같게 보이며,
폰에서 못 받는 API 증권사(키 없음·허용 IP 막힘·밀려남)는 시트의 행을 "PC 기준 · 내보낸 시각"으로 대신 보여 준다.

**Architecture:** PC 백엔드에 탭 3개(AccountLabels·Snapshots·Meta)와 내용이 바뀔 때만 도는 디바운스 자동 내보내기를 더한다. 폰은 작은 자체 Capacitor
플러그인(Play 서비스 `AuthorizationClient`)으로 `spreadsheets.readonly` 액세스 토큰을 받아 네이티브 HTTP로 `values:batchGet`을 읽고, 모바일
저장소에 반영한다. 화면은 공용 `loadAllHoldings`에 선택 주입하는 "대체 보유" 공급자로 시트 행을 받는다(데스크톱은 주입 안 함 → 동작 그대로).

**Tech Stack:** TypeScript(백엔드 Express·코어, React 프론트, Capacitor 9 모바일), Java(Android 플러그인), Google Sheets API v4, `com.google.android.gms:play-services-auth`.

**진행 상태(2026-12-22):** 작업 1~5 구현·병합(#88 PC 탭, #89 폰 Google 권한 플러그인, #91 자동 내보내기, #92 휴대폰용 별도 시트, #93 폰 시트 읽기, #94 "PC 기준" 대체),
작업 6 문서 완료·실기기 일부. **계획과 달라진 점:** ① 자동 내보내기는 **기본 꺼짐 — 설정에서 켠다**(opt-in, #91). ② 자동 내보내기는 직접 고쳐 불러오는 기존
"MyStock" 시트가 아니라 **별도 "MyStock (휴대폰용)" 시트**에만 쓴다(#92 — KB처럼 시트를 고쳐 PC로 가져오는 흐름과 충돌하지 않게, 사용자 결정). 폰에 붙여 넣는 ID도 이 시트의 것.
화면별 수동 내보내기·가져오기는 그대로 "MyStock" 시트.

**Spec:** `docs/superpowers/specs/2026-12-22-mobile-app-design.md` — 5절, 5-1 표, "조사 결과" 2절, 결정 bullet "토스 허용 IP 제한"(③ 반드시 4단계에).

## Global Constraints

- 폰 범위는 `https://www.googleapis.com/auth/spreadsheets.readonly` 하나(민감 → 일반 공개 전 앱 검증, 지금은 테스트 모드). `drive.readonly`·`drive`는 쓰지 않는다.
- 폰은 시트 **주소(ID)를 사용자가 한 번 붙여 넣는다**(Drive 목록 범위가 없어 이름으로 못 찾음). PC 설정 화면에 그 ID를 보여 준다.
- 폰 빌드에 Client ID·Secret 등 어떤 값도 넣지 않는다 — `AuthorizationClient`는 패키지 이름 + 서명 SHA-1로 앱을 식별한다. 리프레시 토큰은 쓰지 않는다(액세스 토큰은 메모리만, 필요할 때 `authorize()` 다시 호출).
- 새 의존성: `play-services-auth`만(사용자 승인 2026-12-22 — Google SDK 라이선스). 그 밖의 새 의존성 없음.
- 폰의 Google 호출은 네이티브 HTTP(`nativeFetch`)만 — WebView CSP `connect-src 'self'`를 바꾸지 않는다. 전역 CapacitorHttp 패치 금지.
- 행 소유: 폰에 **키가 있는** 증권사의 보유 행은 시트에서 받지 않는다(폰이 직접). 키가 없는 API 증권사 행, 그리고 키가 있어도 그 증권사 조회가
  **허용 IP 막힘·밀려남·네트워크 실패**로 실패했을 때는 시트 행을 "PC 기준 · <내보낸 시각>"으로 보여 주고 합계에 넣는다. CSV 전용 증권사 행은 시트가 원본.
- 배당·포트폴리오 스냅숏·계좌 별칭은 폰에서 **시트가 유일한 출처**(통째로 교체). 폰은 배당 동기화·스냅숏 쓰기를 하지 않는다(설계 5-1).
- 환율: 토스 키가 있고 조회되면 토스, 아니면 시트 Meta의 `usdKrwRate`(설정 탭에 "PC 기준 환율" 한 줄).
- PC 자동 내보내기: Google에 연결돼 있을 때만, 데이터를 바꾸는 쓰기 뒤 30초 디바운스, **내보낼 내용이 지난번과 같으면 건너뛴다**(실시간 조회 write-through가
  매분 같은 내용을 다시 써도 Sheets 호출이 없게). 실패는 조용히 기록하고 설정 화면에 "마지막 자동 내보내기 시각·오류". 수동 내보내기·가져오기 버튼은 그대로.
- 시트 탭 이름(영문, 기존 관례): `Holdings`·`Trades`·`Dividends`(기존) + `AccountLabels`·`Snapshots`·`Meta`(신규) + 나중에 `FxMonthly`(작업 6에서 추가 — 배당 월평균 환율). 헤더 이름으로 컬럼을 찾는다(순서 의존 금지).
- 개인정보(실제 계좌·금액·종목·건수)를 코드·테스트·문서·커밋에 넣지 않는다. 가짜 값(예: `123-45-678901`).
- 공개 문서 한·영 동시 변경(매뉴얼·README), notes는 한국어. 커밋 작성자는 ultracat, Claude 표시 없음. `backend/brokers/`는 건드리지 않는다.

## Review Focus

1. 토스 행의 계좌 id: PC는 시트에 토스 accountSeq 대신 **표시용 계좌번호**를 쓴다(`sheetsSync.ts` 바꿔치기). 폰 대체 행은 그 번호를 그대로 계좌 id로 쓰고,
   폰에 토스 키가 있을 때 같은 계좌가 실시간 행과 시트 행으로 **두 번 합계에 들어가면 안 된다** — 대체는 "그 증권사 전체가 실패/키 없음"일 때만.
2. 시트가 비었거나 탭이 없거나(옛 PC 버전) 헤더가 모자랄 때: 폰은 오류 한 줄을 보이고 **로컬 데이터를 지우지 않는다**(빈 시트로 통째 교체 금지).
3. 액세스 토큰 만료(1시간)·권한 취소: 401이면 `authorize()`를 한 번 다시 부르고 재시도, 그래도 실패면 "Google 다시 연결" 안내.
4. 자동 내보내기가 연결 해제·클라이언트 변경 중에 돌 때, 그리고 앱 종료 직전 대기 중인 내보내기 — 오류 없이 건너뛰거나 다음 실행에서 다시 한다(데이터 손실 없음).
5. 같은 화면에서 실시간 행과 "PC 기준" 행이 섞일 때 시각 표시가 증권사 단위로 분명할 것(어느 숫자가 지금 값이고 어느 숫자가 PC 기준인지).

---

### Task 1: PC — 시트 탭 3개 추가와 전체 내보내기

**Files:**
- Modify: `backend/src/google/sheetSchemas.ts`, `backend/src/google/sheetsSync.ts`
- Test: `backend/test/googleSheetsExport.test.ts`(새 파일, `sheetsApi`·저장소를 가짜로)

**Interfaces:**
- Produces: `ACCOUNT_LABELS_SHEET_HEADER = ['broker','accountId','label','accountNumber']`, `SNAPSHOTS_SHEET_HEADER = ['date','totalMarketValueKrw','totalPurchaseAmountKrw','totalProfitLossKrw']`,
  `META_SHEET_HEADER = ['key','value']`(행: `schemaVersion`=`1`, `exportedAt`=ISO 시각, `usdKrwRate`=숫자 또는 빈칸, `appVersion`),
  `SHEET_TAB_TITLES`에 `accountLabels:'AccountLabels'`, `snapshots:'Snapshots'`, `meta:'Meta'`.
  `exportAll(): Promise<{ spreadsheetId: string; spreadsheetUrl: string; exportedAt: string }>` — 6개 탭 전부 쓰고 Meta는 맨 마지막(폰이 Meta의 시각으로 "다 쓴 내보내기"를 판단).
  `buildExportPayload(): Promise<Record<SheetTab, string[][]>>`(Meta의 `exportedAt` 제외 — Task 2가 내용 비교에 씀).
- 새 탭은 **내보내기 전용**(PC 가져오기 대상 아님 — `SheetDataType`/가져오기 라우트는 그대로 3종).
- 토스 계좌번호 바꿔치기는 AccountLabels 탭에도 적용하지 않는다: AccountLabels는 원래 `accountId`(accountSeq) + `accountNumber` 컬럼을 그대로 쓴다(폰이 시트 행의 표시 번호 → 별칭을 찾을 수 있게).

- [x] 실패하는 테스트: `exportAll`이 6개 탭을 각 헤더로 쓰고 Meta가 마지막이며 `schemaVersion`·`exportedAt`·`usdKrwRate` 행이 있다; `buildExportPayload` 두 번 호출 결과가 같다(시각 제외).
- [x] 구현, `npm test -w backend` 통과, 커밋.

### Task 2: PC — 자동 내보내기와 설정 표시

**Files:**
- Create: `backend/src/google/autoExport.ts`
- Modify: `backend/src/server.ts`(또는 라우터 등록부 — 데이터 쓰기 뒤 `scheduleAutoExport()` 호출 지점), `backend/src/routes/google.ts`(`/status`에 `spreadsheetId`·`autoExport`), `frontend/src/api.ts`·`frontend/src/types.ts`, 설정 화면 Google 카드(`frontend/src/pages/settings/` 안 Google 부분)
- Test: `backend/test/googleAutoExport.test.ts`

**Interfaces:**
- Consumes: Task 1 `exportAll`, `buildExportPayload`.
- Produces: `scheduleAutoExport(): void`(30초 디바운스, 연결 안 됐으면 아무것도 안 함), `getAutoExportStatus(): { lastAt: string | null; lastError: string | null; pending: boolean }`,
  테스트용 `_flushForTest()`. `/google/status` 응답에 `spreadsheetId: string | null`, `autoExport: { lastAt, lastError }`.
- 트리거: 모바일이 읽는 저장소(보유·매매·배당·계좌 별칭·스냅숏)를 바꾸는 모든 쓰기 — 저장소 쓰기 함수 쪽 한 곳(예: `jsonStore`/`appStore`의 쓰기 알림)에서 걸어
  라우트마다 빠뜨리지 않게. 직전 내보낸 payload의 해시와 같으면 Sheets를 부르지 않는다. 자동 재로그인(브라우저 띄우기)은 **하지 않는다** — 토큰이
  죽었으면 `lastError`만 남긴다(사용자가 모르는 사이 브라우저가 뜨면 안 됨).
- 설정 화면: 시트 ID 한 줄 + [복사] 버튼, "자동 내보내기: <시각> / 오류: <문구>". 연결돼 있을 때만.

- [x] 실패하는 테스트: 쓰기 여러 번 → 30초 안에 한 번만 내보냄; 내용 같으면 건너뜀; 연결 안 됐으면 안 부름; 토큰 오류면 `lastError`만 남고 재로그인 함수 안 부름.
- [x] 구현, 데스크톱 매뉴얼(§Google Sheets)·README(한·영)에 자동 내보내기와 "시트 ID를 폰에 붙여 넣기" 한 단락, `backend/notes/Google-Sheets.md`에 기록.
- [x] `npm test`·`lint`·`typecheck:test`·`build` 통과, 커밋.

### Task 3: 폰 — Google 권한 플러그인(Android)

**Files:**
- Create: `mobile/android/app/src/main/java/io/github/ultracat/mystock/GoogleAuthPlugin.java`, `mobile/src/platform/googleAuth.ts`
- Modify: `mobile/android/app/src/main/java/io/github/ultracat/mystock/MainActivity.java`(`registerPlugin(GoogleAuthPlugin.class)`를 `super.onCreate` 앞에),
  `mobile/android/app/build.gradle`(`implementation "com.google.android.gms:play-services-auth:<최신 안정판>"` — 버전은 Google 공식 릴리스 노트로 확인해 적는다)
- Test: `mobile/test/googleAuth.test.ts`(JS 래퍼, 플러그인 가짜)

**Interfaces:**
- 플러그인 이름 `MyStockGoogleAuth`, 메서드 `authorize({ scopes: string[] }) → { accessToken: string }`. `Identity.getAuthorizationClient(activity).authorize(AuthorizationRequest)`;
  `hasResolution()`이면 `PendingIntent`를 `startIntentSenderForResult`(Capacitor `@ActivityCallback` 또는 `ActivityResultLauncher`)로 띄우고 결과에서
  `getAuthorizationResultFromIntent`. 사용자가 취소하면 `reject("CANCELED")`. 토큰·이메일을 로그로 남기지 않는다.
- `googleAuth.ts`: `getSheetsAccessToken(opts?: { interactive?: boolean }): Promise<string>` — 성공한 토큰을 메모리에 55분 캐시, `invalidateSheetsToken()`.
  `interactive:false`일 때 권한 창이 필요하면 `GoogleAuthRequiredError`를 던진다(앱 시작·재개 자동 읽기에서 창을 띄우지 않게). 범위 상수 `SHEETS_READONLY_SCOPE`.
- 이 기기엔 Java·Android SDK가 없다 — 컴파일 확인은 CI `mobile-android.yml`(assembleDebug)로만.

- [x] 실패하는 테스트(JS): 캐시 재사용, 무효화 뒤 다시 호출, 비대화형에서 창 필요 → `GoogleAuthRequiredError`, 취소 → 구분되는 오류.
- [x] 구현, `npm test`·`typecheck:test`·`build:mobile` 통과, 브랜치 푸시 후 CI assembleDebug 통과, 커밋.

### Task 4: 폰 — 시트 읽기와 저장소 반영, 설정 화면

**Files:**
- Create: `mobile/src/sheets/sheetsClient.ts`(batchGet), `mobile/src/sheets/sheetImport.ts`(파싱·반영 순수 함수), `mobile/src/sheets/useSheetsSync.ts`(시작·재개·수동 새로고침),
  `mobile/src/view/sheets.ts`(설정 문구·시각 표시, 순수)
- Modify: `mobile/src/pages/Settings.tsx`(Google 카드), `mobile/src/Shell.tsx` 또는 `boot.ts`(시작·재개 때 비대화형 읽기), 모바일 저장소 등록(시트 대체 보유·메타 파일)
- Test: `mobile/test/sheetImport.test.ts`, `mobile/test/sheetsView.test.ts`

**Interfaces:**
- Consumes: Task 3 `getSheetsAccessToken`, `nativeFetch`, Task 1 헤더 이름(문자열을 모바일 쪽에 같은 값으로 둔다 — 워크스페이스가 달라 상수 공유 대신 테스트로 일치 확인).
- `parseSpreadsheetId(input: string): string | null` — 주소 전체(`https://docs.google.com/spreadsheets/d/<ID>/...`) 또는 ID만.
- `readSheet(id): Promise<SheetSnapshot>` — `GET https://sheets.googleapis.com/v4/spreadsheets/<id>/values:batchGet?ranges=Holdings&ranges=Trades&ranges=Dividends&ranges=AccountLabels&ranges=Snapshots&ranges=Meta&valueRenderOption=UNFORMATTED_VALUE`.
  401 → `invalidateSheetsToken()` 후 한 번 재시도.
- `applySheetSnapshot(snap, keyedBrokers): ApplyResult` — 순서: 검증(Meta `schemaVersion`·`exportedAt` 있고 Holdings 헤더가 맞을 것, 아니면 아무것도 안 바꾸고 오류) →
  배당·계좌 별칭·스냅숏 통째 교체 → CSV 전용 증권사 보유·매매 교체 → API 증권사 보유 행 전부를 **시트 대체 보유 저장소**(`sheetFallback.json`: `{ exportedAt, usdKrwRate, holdings: [...] }`)에 저장.
  (키 있는 증권사 행도 저장해 둔다 — 그 증권사 조회가 실패했을 때 쓰도록. 화면에 넣을지는 Task 5가 정한다.)
- 저장소 쓰기는 코어 저장소 함수만 사용(코어에 통째 교체 함수가 없으면 코어 `backend/src/core`에 추가 + 데스크톱 동작 불변 테스트).
- 설정 Google 카드: [Google 연결](대화형 권한) · 시트 주소 입력칸 + [저장] · [Sheets에서 새로고침] · "마지막으로 읽은 시각 · PC가 내보낸 시각" · "PC 기준 환율" · 오류 한 줄.
  시트 ID는 일반 파일 저장소(비밀 아님).

- [x] 실패하는 테스트: ID 파싱(주소·ID·잘못된 값); 헤더 순서가 달라도 읽음; 빈 시트/Meta 없음 → 아무것도 안 바꿈; 키 있는 증권사 행도 대체 저장소엔 들어감; 배당 통째 교체; 401 재시도 한 번.
- [x] 구현, 검사 통과, 커밋.

### Task 5: 화면 — "PC 기준" 대체 보유와 환율

**Files:**
- Modify: `frontend/src/allHoldings.ts`(선택 주입 `setHoldingsFallback(provider | null)` — 데스크톱은 부르지 않음), `frontend/src/pages/holdings/useHoldings.ts`(모바일 보유 화면이 쓰는 경로),
  `frontend/src/fxLoader.ts`(선택 주입 `setFallbackUsdKrwRate(provider | null)`), `mobile/src/pages/Overview.tsx`·`Holdings.tsx`(증권사별 "PC 기준 · 시각" 표시), `mobile/src/boot.ts`(공급자 주입)
- Test: `frontend/test/allHoldingsFallback.test.ts`, `mobile/test/overviewView.test.ts`·`holdingsView` 보강

**Interfaces:**
- `HoldingsFallbackProvider = (broker: BrokerId, reason: 'no-key' | 'failed') => { exportedAt: string; rows: FlatHolding-호환 행[] } | null`.
- `loadAllHoldings`: 키 없는 API 증권사 → `'no-key'`로 공급자; 조회가 허용 IP 막힘·밀려남(409 BROKER_TOKEN_REVOKED)·네트워크 실패로 **증권사 전체가** 실패 → `'failed'`.
  받은 행은 합계에 넣고 결과에 `fallbackBrokers: Partial<Record<BrokerId, string /*exportedAt*/>>`. 그 증권사의 기존 실패 문구는 "PC 기준"으로 바뀐다(IP 안내는 유지).
  계좌 하나만 실패한 경우는 대체하지 않는다(중복 위험 — Review Focus 1).
- 환율: 실시간이 없을 때 시트 Meta `usdKrwRate`. 화면 표시 "PC 기준 환율".
- 문구: "<증권사> — PC 기준 · 12월 22일 오후 3:05 내보냄"(시각은 `format.ts` 공용 함수).

- [x] 실패하는 테스트: 키 없음 → 대체 행 합계 포함 + `fallbackBrokers`; IP 막힘 → 대체; 계좌 하나 실패 → 대체 안 함; 공급자 없음(데스크톱) → 기존 결과와 같음; 환율 대체.
- [x] 구현, 검사 통과, 커밋.

### Task 6: 문서·실기기

- [x] 매뉴얼 §16(모바일)·README(한·영): Google 연결, 시트 주소 붙여 넣기, PC 기준 표시, 테스트 모드라 7일마다 다시 로그인. `mobile/notes/모바일-골격.md`·설계 문서 갱신.
  (매뉴얼 §16에 "PC 데이터를 휴대폰에서 보기" 단계별 절, "아직 안 되는 것 — PC의 데이터 받기"와 "다음 업데이트" 빈 화면 문구 정리.)
- [ ] 사용자가 Android OAuth 클라이언트를 만든 뒤 실기기: 연결 → 주소 붙여 넣기 → 읽기 → CSV 계좌·배당 표시 → LTE(토스 IP 막힘)에서 토스 "PC 기준" 표시 확인. 결과를 점검 목록에 기록.
  - [x] 연결 → ID 붙여 넣기 → 읽기 → CSV 계좌·배당 표시, 합계 PC와 같음(2026-12-22 사용자).
  - [ ] LTE에서 토스 "PC 기준" 표시 — 아직(점검 목록 `mobile/notes/모바일-골격.md`).
  - 발견: 폰 "올해 배당"이 PC보다 조금 작음 → 원인은 달러 환율 입력(폰은 수출입은행 키가 없어 현재 환율, PC는 지급월 평균). 계산 함수는 같다.
    고침: PC가 월평균을 휴대폰용 시트 `FxMonthly` 탭(계획에 없던 7번째 탭)으로 내보내고, 폰이 `sheetFxMonthly.json`에 받아 월평균 라우트를 대신 답한다.
    시트에 없는 달만 "일부 달러 배당은 현재 환율로 환산". 실기기 재확인 남음.

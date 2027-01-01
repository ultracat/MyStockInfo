# backend — Google Sheets 연동

> backend/CLAUDE.md에서 옮긴 상세. 요약·함정은 [../CLAUDE.md](../CLAUDE.md).

## Google Sheets 연동 (`src/google/`, `src/routes/google.ts`)

CSV export/import를 향후 대체할 목적으로 만들었다 — Drive 루트에 "MyStock"
스프레드시트를 하나 두고, Holdings/Trades/Dividends 세 탭에 보유종목/매매내역/
배당금을 내보내거나 가져온다. googleapis 같은 SDK 없이 순수 `fetch`로 REST를
직접 호출한다(Toss/KIS 클라이언트와 같은 이 프로젝트 관례).

- **`clientCredentials.ts`** — **사용자가 자기 Google Cloud 프로젝트에서 만든 OAuth 클라이언트**(데스크톱 앱 유형의 Client ID/Secret)를
  설정에서 넣는다(2026-11-16 사용자 결정 — 수출입은행 키와 같은 이유, 루트 CLAUDE.md "API 자격증명" 줄). `google-client.json`에
  키체인 봉투로 저장, 키링 없는 Linux면 거부(409). **Secret은 응답하지 않는다** — `GET /status`의 `clientId`만 알아보기용으로 준다.
  `validateGoogleClientInput`은 형식만 본다(`<숫자>-<영숫자>.apps.googleusercontent.com`, Secret 영숫자·`_-`) — Google에 미리 맞는지
  물어볼 API가 없어 실제 확인은 로그인 때 된다. 백업은 비밀번호 백업의 `secrets.enc.json`(`googleClient`)에만, 예전 백업엔 이 필드가
  없어 복원해도 지금 값을 둔다.
  - **클라이언트를 바꾸면 연결을 끊는다**(`POST /client`에서 이전 Client ID와 다르면 `clearAccount()`) — 이전 클라이언트로 받은
    refresh_token은 새 클라이언트로 갱신되지 않는다. 같은 Client ID로 Secret만 다시 넣으면 연결을 둔다. `DELETE /client`는 연결까지 지운다.
  - 사용자 클라이언트가 **테스트 게시 상태면 refresh_token이 7일 뒤 만료**된다(Google 정책) — 그때 `invalid_grant` → 아래
    `reconnectAndGetAccessToken()`이 다시 로그인 창을 연다. 매뉴얼은 "프로덕션으로 게시하면 안 만료되고 '확인하지 않은 앱' 경고만"이라고 안내.
  - 이력: 예전엔 gitignore된 `google/clientConfig.ts`에 개발자 클라이언트를 박아 빌드했다 — 그런데 CI Secret(`GOOGLE_CLIENT_ID`/`SECRET`)을
    등록한 적이 없어 **v1.0.0~v1.2.2 배포본엔 들어간 적이 없고**(run 로그 템플릿 경고 3건씩, 2026-11-16 확인) 배포본 설정 화면은 "지금은
    사용할 수 없습니다"였다. 개발자 PC의 로컬 빌드만 동작했다. 그 Client ID/Secret도 git 이력·reflog에 없다(2026-11-16 확인). 파일이 남아
    있어도 `backend/tsconfig.json`의 `exclude`로 컴파일·배포에서 빠진다.
- **`oauth.ts`** — 루프백 리디렉션 + PKCE(`crypto`로 code_verifier/code_challenge
  생성, SDK 불필요) + **`state`**(로그인 시도마다 무작위 — 콜백의 `state`가 다르면 400으로 무시하고 서버는 닫지 않은 채
  진짜 콜백을 기다린다. 다른 페이지가 루프백 콜백에 남의 code를 밀어 넣는 로그인 CSRF 대비, 2026-11-16). `startConnectFlow()`가 임시 로컬 서버를 임의 포트(`listen(0)`)에
  띄우고 `shell.openExternal`로 시스템 브라우저를 연다(Electron 밖 dev 실행이면
  콘솔에 URL만 출력). 진행 상태(`idle`/`waiting`/`connected`/`error`)는 모듈
  전역 변수로 관리 — 프론트가 `GET /status`를 폴링해서 확인한다(별도 push
  메커니즘 불필요, 이 앱 전체가 폴링 기반). `getValidAccessToken()`이 만료
  임박이면 refresh_token으로 자동 갱신 — Sheets API 호출 전에 항상 이걸 거친다.
  **범위는 `spreadsheets` + `drive.file` + `userinfo.email` 세 개다** —
  `drive.file`은 오직 `sheetsApi.findSpreadsheetByName()`(아래)에서 이름으로
  기존 "MyStock" 파일을 찾는 용도로만 쓴다, 업로드/삭제/공유 등 그 외 Drive
  조작은 안 함. `drive.file`은 **이 앱이 만들었거나 이 앱으로 연 파일만** 보인다 —
  찾는 파일이 이 앱이 만든 "MyStock"이라 충분하다(사용자가 Drive에서 직접 만든
  같은 이름 파일은 안 찾아진다). 예전엔 `drive.readonly`였는데 Google 공식 분류상
  `drive.readonly`는 **restricted**, `drive.file`은 **non-sensitive(권장)**,
  `spreadsheets`는 sensitive라 2026-10-30에 바꿨다. 이미 `drive.readonly`로
  연결해 둔 사용자는 재연결 전까지 옛 토큰(옛 범위)을 그대로 쓰며 문제없이 동작한다.
  **Drive 범위는 중간에 추가돼서 그 전에 이미
  연결한 사용자의 refresh_token엔 없다** — "연결 해제" 후 재연결(재동의)해야
  Drive 검색이 실제로 동작한다, 안 그러면 `findSpreadsheetByName`이 403을 조용히
  삼키고 `null`을 반환해 기존 동작(새 파일 생성)으로 자연스럽게 넘어간다.
  **refresh_token 자체가 만료/취소됐을 때(Google이 `invalid_grant`로 응답 —
  가장 흔한 원인은 사용자가 Google 계정 설정에서 이 앱 접근 권한을 직접
  취소한 경우) `getValidAccessToken()`이 에러를 던지는 대신 자동으로 재로그인한다** —
  내부적으로 `reconnectAndGetAccessToken()`이 `store.clearAccount()`로 죽은
  토큰을 지우고 `startConnectFlow()`를 다시 실행해(시스템 브라우저가 자동으로
  뜬다) `currentStatus`가 `connected`/`error`가 될 때까지 1초 간격으로 폴링한
  뒤(최대 `CONNECT_TIMEOUT_MS`=5분, 정상 로그인 플로우와 같은 타임아웃) 새
  액세스 토큰을 돌려준다. Sheets/Trades/Dividends 화면의 "Google Sheets로
  내보내기/가져오기" 버튼이 그대로 이 함수 위에 얹혀 있어서(`sheetsApi.ts`가
  전부 `getValidAccessToken()`을 거침) 사용자 입장에선 버튼을 눌렀을 때
  시스템 브라우저가 저절로 뜨고, 그 브라우저에서 로그인을 마치면 원래 누른
  내보내기/가져오기가 그대로 이어서 완료된다 — 설정 화면에서 수동으로
  "연결 해제 → 재연결"을 할 필요가 없다. **캐시된 accessToken이 로컬 만료
  시각상으로는 아직 안 지났는데 실제로는 이미 죽은 경우**(같은 원인 —
  refresh 시도 자체를 안 타는 시점에 권한이 취소된 경우)를 위해
  `invalidateAccessToken()`(로컬 accessToken만 지움, refreshToken은 유지)도
  같이 뒀다 — `sheetsApi.ts`의 각 호출이 401을 받으면 이걸로 캐시를 지우고
  `getValidAccessToken()`을 한 번 더 불러 재시도한다(정상 만료면 조용히
  refresh_token 갱신으로 끝나고, refresh_token도 죽었으면 위 자동 재로그인으로
  이어진다). **403 "insufficient authentication scopes"도 같은 자동 재로그인으로
  이어진다** — `sheetsApi.ts`가 이 정확한 Google 오류 메시지를 401과 구분해서
  잡는다(`sheetsFetch`의 `isInsufficientScopeError`). 원인은 위 `SCOPES`가 코드에
  추가/변경되기 *전에* 이미 연결해둔 오래된 refresh_token을 그대로 쓰고 있는
  경우다 — access token을 새로 받는 401 경로(`invalidateAccessToken`)로는
  refresh_token 자체에 없는 스코프가 생기지 않으므로(access token은 발급 시
  refresh_token이 가진 스코프의 부분집합만 받을 수 있음), 이 경우엔 처음부터
  `reconnectAndGetAccessToken()`으로 바로 건너뛰어 전체 재동의 화면을 다시
  띄운다. `findSpreadsheetByName()`의 Drive 검색 요청 하나만 이 처리에서 제외돼
  있다 — 그쪽은 원래부터(위 "이 범위는 중간에 추가돼서" 문단) 403을 "검색 실패
  → 새로 생성"으로 조용히 넘기는 게 의도된 동작이라, 이걸 재로그인으로 승격시키면
  이름 검색 실패만으로도 매번 브라우저가 뜨게 돼 오히려 불편해진다.
- **`sheetsApi.ts`** — `createSpreadsheet`/`spreadsheetExists`/`ensureTab`/
  `writeValues`/`readValues`/`findSpreadsheetByName`. 스프레드시트 생성·읽기·쓰기는
  전부 Sheets API만으로 되고(`spreadsheets.create`가 파일을 Drive 루트에 직접
  만들어줌), **`findSpreadsheetByName`만 예외적으로 Drive API v3
  (`files.list`, `name = '...' and mimeType = '...spreadsheet' and trashed = false`)를
  직접 호출한다** — Sheets API엔 "이름으로 검색" 기능이 없어서 불가피함, 이 앱이
  만든 파일을 찾는 것이라 `drive.file` 범위로 충분하다. `writeValues`는 범위를 탭 이름만으로
  줘서(Sheets API가 이걸 "그 탭 전체"로 해석) 쓰기 전에 항상 전체를 지운다(clear)
  — 이전 내보내기보다 행이 줄었을 때 마지막 행들이 stale하게 안 남게.
  비우기 전에 탭의 `gridProperties.rowCount`를 보고 모자라면 `appendDimension`으로 행을 늘린다(2026-12-30). 공식 문서(values.update·values 가이드·
  오류 안내)에는 그리드보다 긴 값을 쓰면 실패하는지 저절로 늘어나는지, 새 탭의 기본 행 수가 몇인지 적혀 있지 않다 — 실서버로 확인하지 않았고, 어느 쪽이든 안전하게 늘려 둔다.
- 수량 0 이하 보유는 내보내지 않는다(`exportableHoldings`, 2026-12-30) — 당일 전량 매도한 종목이 예전 버전에서 수량 0으로 저장됐고, 폰은 그 한 행 때문에 보유 탭 전체를 건너뛰었다.
  가져오기(`importHoldingsRecords`)는 동기화 소유 행을 **형식 검증보다 먼저** 뺀다 — 쓰지 않을 행의 오류로 전체 교체가 취소되지 않게.
- **`sheetsSync.ts`** — `ensureSpreadsheet()`가 먼저 로컬에 캐시해둔
  `spreadsheetId`를 재사용하고(`spreadsheetExists()`로 확인), 없거나 404면
  `sheetsApi.findSpreadsheetByName('MyStock')`으로 Drive에서 같은 이름의 기존
  파일을 찾아 재사용을 시도한 뒤, 그마저 없으면(진짜 최초 연결, 또는
  Drive 범위 동의가 없는 옛 토큰) 새로 만든다. 이 순서(캐시 → 이름 검색 →
  생성)를 둔 이유는 **`store.ts`의 `clearAccount()`(연결 해제 버튼)가 옛날엔
  `spreadsheetId`/`spreadsheetUrl`까지 지워서** 재연결할 때마다 "MyStock" 파일이
  중복 생성된 실제 사례가 있었기 때문 — 지금은 `clearAccount()`가 그 두 필드를
  보존해 1차로 캐시 재사용이 되지만, 캐시가 어떤 이유로든 유실되는 경우(수동으로
  데이터 폴더를 지웠다거나)에도 이름 검색이 2차 안전망으로 중복 생성을 막는다.
  여러 개 찾으면 가장 최근에 수정된 파일을 쓴다(사용자가 최근 편집 중이던 파일일
  가능성이 가장 높음). 다른 계정으로 연결하면 그 계정엔 저장된 spreadsheetId
  접근 권한이 없어 `spreadsheetExists()`가 자연히 404를 반환하고, 그 계정
  소유의 "MyStock" 파일이 따로 있다면 이름 검색으로 찾아 재사용하며 없으면 그
  계정용으로 새로 만든다. `exportDataType`은 로컬 저장소 전체를 헤더+행으로
  바꿔 그 탭에 덮어쓴다(`HOLDINGS_SHEET_HEADER` 등 `sheetSchemas.ts` — 프론트
  `HOLDINGS_CSV_HEADER`와 컬럼 이름/순서를 동일하게 맞춰야 한다, 워크스페이스가
  갈려 있어 상수 공유는 못 함). **`importDataType`은 CSV 가져오기와 다르게
  "전체 교체"다** — 시트에서 읽은 데이터로 수동 행 전체를 대체하고, 시트에
  없는 기존 수동 행(다른 계좌/기록 포함)은 지운다. API·동기화 계좌 행은 시트에서
  건너뛰고 로컬 것을 그대로 둔다("CSV 가져오기"(notes/로컬저장소-CSV.md)의 행 소유권 — `replaceAllHoldings`/
  `replaceAllTrades`의 `preserve` 인자). `routes/holdingsStore.ts`/
  `tradesStore.ts`/`dividends.ts`의 `importXxxRecords(records, {fullReplace})`가
  이 옵션을 받아 `db/*.ts`의 `replaceAllHoldings`/`replaceAllTrades`/
  `replaceAllDividends`(전체 교체, CSV의 부분 병합/업서트/추가와는 다른 함수)로
  분기한다 — CSV 가져오기 쪽(`fullReplace` 생략, 기본 `false`)은 기존 동작 그대로다.
  **안전장치**: 시트에 실패한 행이 **하나라도** 있으면 아무것도 바꾸지 않고
  `aborted: true`로 응답한다(예전엔 "전부 실패"만 막아서, 100행 중 5행이 일시적인
  이름 조회 실패로 떨어지면 그 5행이 경고 없이 로컬에서 지워졌다). 옮길 수동 행이
  하나도 없을 때(시트 행이 전부 API·동기화 계좌 것)도 건드리지 않는다
  (`toUpsert.length===0 && records.length>0` 가드 — 배당은 2026-12-31에야 넣었다). 시트가 완전히
  비어 있으면(`records.length===0`, 아직 한 번도 내보낸 적 없는 새 스프레드시트 등)
  아예 가져오기 자체를 건너뛴다. **토스 accountId 표시 변환**: 토스만
  내부 accountId가 Toss Open API가 요구하는 `accountSeq`(예: `"1"`)라 사람이
  못 알아본다(KIS/KB/삼성은 accountId 자체가 이미 실제 계좌번호). Local DB는
  건드리지 않고(바꾸면 다음 라이브 동기화가 깨짐 — `accountSeq`가 Toss API
  호출에 그대로 필요), 시트로 내보낼 때만 `buildTossAccountNumberMap()`으로
  `accountNo`(실제 계좌번호)로 바꿔 보여주고, 가져올 때 역맵으로 다시
  `accountSeq`로 되돌린다.
- **`routes/google.ts`** — `GET /status`(`hasClientCredentials`, `clientId`, 연결 상태), `POST /client`·`DELETE /client`(사용자 OAuth
  클라이언트, 위 `clientCredentials.ts`), `POST /connect`(클라이언트 없으면 400), `POST /disconnect`,
  `POST /sync/:dataType/export`, `POST /sync/:dataType/import` (`dataType`은 `holdings`|`trades`|`dividends`).

### 시트 두 개 — 기본 "MyStock"과 "MyStock (휴대폰용)" (2026-12-22, 사용자 결정)

사용자는 기본 "MyStock" 시트를 **손으로 고친 뒤**(KB증권처럼 API로 못 받는 계좌의 행 등) 각 화면의 "Google Sheets에서 가져오기"로 불러온다.
자동 내보내기가 그 시트를 덮으면 고친 내용이 사라지므로 **자동(전체) 내보내기는 별도 시트에만 쓴다.**

- **기본 시트**(`spreadsheetId`·`spreadsheetUrl`·`spreadsheetUnconfirmed`) — 화면별 `exportDataType`·`importDataType`만. 탭은 Holdings·Trades·Dividends
  세 개만 만들고/채운다(`MAIN_TAB_TITLES`). 1단계(내보내기 탭 추가) 때 잠깐 6탭을 만들게 했던 것을 되돌렸다 — 이미 생긴 탭은 지우지 않는다.
- **휴대폰용 시트**(`mobileSpreadsheetId`·`mobileSpreadsheetUrl`·`mobileSpreadsheetUnconfirmed`, 제목 `MOBILE_SPREADSHEET_TITLE`="MyStock (휴대폰용)") —
  `exportAll()`·`exportAllIfChanged()`(자동)만. 모든 탭. 처음 쓸 때 저장된 ID → 이름 정확히 일치 검색(drive.file) → 새로 만들기 순으로 찾는다
  (`ensureSpreadsheet(target)` 하나를 `MAIN_SHEET`·`MOBILE_SHEET` 대상으로 같이 쓴다). 이름 검색은 `name = '…'` 정확 일치라 두 시트가 서로를 찾지 않는다.
  Drive `appProperties` 표식은 쓰지 않는다 — 사용자가 휴대폰용 시트 이름을 바꾸고 저장된 ID까지 잃으면(다른 계정 확인 실패 등) 새로 만든다.
- **자동 내보내기는 기본 시트를 읽지도 쓰지도 않는다.** 잠금(`withSheetsLock`)은 두 시트 작업 전부를 한 줄로 세운다.
- 다시 연결·복원 뒤 확인(`confirmStoredSpreadsheet`)은 두 ID를 **하나씩 차례로** 같은 규칙(200 확인 / 404·파일 권한 403 → 그 ID만 지움 / 그 밖 미확인)으로 본다.
- 휴대폰용 시트로 저장된 ID나 이름으로 찾은 파일이 **기본 시트 ID와 같으면 쓰지 않고** 새로 만든다(기본 시트를 덮지 않는 마지막 방어선).
- 자동 내보내기가 켜진 채 시작했는데 휴대폰용 시트 ID가 없고 연결돼 있으면(이 기능 전 버전에서 켜 둔 경우) 데이터 쓰기 없이도 한 번 예약한다.
- ⚠ **`google-account.json`의 읽기·저장은 `store.ts` 안에서 한 줄로 선다**(`serialized`) — 저장이 "읽기 → 키체인 암호화(await) → 쓰기"라 두 저장이 겹치면
  한쪽 변경이 사라졌다(두 시트 확인이 동시에 끝날 때 재현, `test/googleStoreConcurrency.test.ts`). 그 줄 안에서 export된 store 함수를 다시 부르면 서로 기다린다.
- `/status`의 `mobileSpreadsheet {id,url}`(확인된 것만, 아니면 null) — 설정 카드가 "휴대폰용 시트" ID·복사·열기로 보여 준다. 휴대폰 앱에 넣는 ID는 이것.

### 내보내기 전용 탭과 전체 내보내기(2026-12-22, 폰 연동용)

`exportAll()`(휴대폰용 시트)은 기존 세 탭에 더해 `AccountLabels`(broker·accountId·label·accountNumber — 토스도 저장된 accountSeq 그대로, 표시 번호는
accountNumber 컬럼, 직접 넣은 번호가 없으면 API accountNo로 채움. **별칭이 없는 토스 계좌도 label 빈칸으로 한 줄씩** — 폰이 데이터 탭의 표시 번호를
accountSeq로 되돌리는 역맵이 이 탭뿐이라서, 2026-12-22. 맨 뒤 `taxType`(ISA·PENSION_SAVINGS·IRP, 일반은 빈칸)은 2027-01-02에 추가 — 폰의 예상 배당이 이 계좌들에서도
15.4%를 떼던 문제. 별칭 없이 유형만 정한 계좌도 한 줄 쓴다. 필수 컬럼이 아니라 `schemaVersion`은 그대로 1), `Snapshots`(일별 원화 총액), `FxMonthly`(month·usdKrwRate — 아래),
`Meta`(key·value: `schemaVersion`=1·`exportedAt`·`usdKrwRate`·`appVersion`)를 이 순서로 쓴다(Meta는 맨 끝).
휴대폰용 시트의 `Holdings` 탭만 맨 뒤에 `name` 컬럼이 있다(`PHONE_HOLDINGS_SHEET_HEADER`, 2026-12-23) — 매매 행이 없는 보유가 폰에서 코드만 보였다. 기본 시트·CSV 헤더는 그대로이고, 컬럼을 이름으로 찾으므로 `schemaVersion`은 1 그대로다.
`Snapshots` 탭도 같은 방식으로 맨 뒤에 선택 컬럼 `totalAssetsKrw`가 있다(`PHONE_SNAPSHOTS_SHEET_HEADER`, 2026-12-30, 모르는 날은 빈칸). 폰은 옛 헤더만 필수로 보므로 새 PC+옛 폰·옛 PC+새 폰이 모두 된다. 직접 입력 자산 목록과 예수금은 내보내지 않는다(총자산 숫자 하나만).
**키가 없는 API 증권사의 보유 행은 휴대폰용(시트·파일)에서 뺀다**(2026-12-25, `sheetsSync.ts` `phoneHoldings`, CSV 전용·KB는 그대로). 넣으면 폰 합계가 PC보다 컸다.
`upcomingHoldings`를 부르지만 계좌 목록은 주지 않아 **다가오는 배당과 규칙이 같지는 않다** — 키를 다른 계좌로 바꾼 뒤 남은 옛 계좌 행은 그대로 나간다.
키 저장 파일을 못 읽거나 손상돼 비워졌으면(`credentialsResetNotice`) "키 없음"으로 보지 않고 전부 둔다 — 손상된 경우는 **키를 하나라도 다시 넣기 전까지만**이다(그 뒤로는 아직 키를 안 넣은 증권사의 행이 빠진다). 기본 "MyStock" 시트·CSV는 저장소 그대로.
Meta는 처음에 `exportedAt` 빈칸(내보내는 중)으로 쓰고 **맨 마지막**에 시각을 채워 `exportedAt`이 "다 쓴 내보내기"의 시각이 되게 한다. `usdKrwRate`는 설정의 수동 환율 → 실시간 중간값 순, 없으면 빈칸.
새 탭 셋은 **PC 가져오기 대상이 아니다**(`SheetDataType`·가져오기 라우트는 3종 그대로). `buildExportPayload()`는 `exportedAt`을 뺀 탭별 값을
돌려줘 내용이 바뀌었는지 비교할 수 있다.

**Meta `holdingsFetchedAt.<증권사>`**(2026-12-25) — 내보낸 API 증권사 보유를 PC가 **증권사에서 마지막으로 받은 시각**. `exportedAt`은 다른 데이터(배당·다른 증권사)만 바뀌거나
파일로 다시 내보내도 새로워진다: PC의 토스 연결이 며칠 전 끊겼는데 토스 행이 "방금 것"이 되어, 폰이 몇 시간 전에 직접 받은 값을 밀어냈다. 폰은 이 시각으로 견주고 표시한다
(`mobile/notes/모바일-골격.md` "PC 기준 대체").
- **`updatedAt`만으로는 안 된다** — `replaceSnapshot`은 내용이 같으면 쓰지 않으므로 `updatedAt`은 "마지막으로 **바뀐** 조회"다(휴장일에 막 받아도 금요일). 그래서 온전히 받았는데
  그대로였던 조회만 `holdings-fetched.json`(`db/holdingsStore.ts` `markUnchangedFetch`, 계좌마다 `fetchedAt` + 그때 행들의 `updatedAt` 목록, 10분에 한 번까지)에 적는다. 행의 시각 = `updatedAt`과
  표시 중 늦은 쪽(`holdingFetchTimes`), 단 표시는 목록에 있는 `updatedAt`을 가진 행에만 맞는다 — 백업에서 옛 보유만 복원해도 옛 행에 새 시각이 붙지 않는다.
  일부 시장이 실패해 옛 행을 남긴 조회는 적지 않는다. 앞날의 시각은 모르는 것으로 본다.
- **증권사 값은 가장 오래된 행의 시각**(계좌 하나만 새로 받았어도 과장하지 않게). 지금 계좌 목록을 알면(KIS는 키, 나머지는 `knownAccounts.ts`) 거기 없는 옛 계좌 행은 이 계산에서만 뺀다 —
  다시 받을 일이 없어 증권사 전체가 늘 오래된 것이 된다. 목록을 모르면 넣는다(더 오래된 쪽 = 안전한 쪽). 모르는 행이 있으면 줄을 만들지 않는다.
- **자동 내보내기는 이 시각 때문에 돌지 않는다**: 파일이 `WATCHED_FILES`에 없고, Meta는 내용 해시에 없다. 그래서 값이 그대로인 조회가 이어지면 시트의 시각은 마지막 내보내기 때 것으로 남는다 —
  실제보다 **이를 수만 있고 늦지는 않다**. 그동안 폰이 직접 받은 값이 있으면 그것이 이기는데, PC 값이 그대로였으므로 잃는 것이 없다.
- **호환**: 줄을 더했을 뿐이라 `schemaVersion` 1 그대로. 옛 폰은 Meta를 키로 찾아 모르는 줄을 무시하고, 새 폰은 줄이 없거나 값이 틀리거나 `exportedAt`보다 늦으면 `exportedAt`을 쓴다.
  CSV 전용·KB는 줄이 없다(폰이 견주지 않고 시트 행을 그대로 받는다 — 손으로 고친 KB 행도 예전 그대로).
- 테스트: `test/holdingFetchTime.test.ts`, `test/googleAutoExport.test.ts`(시각만 바뀌면 내보내지 않음), `mobile/test/sheetImport.test.ts`·`fallbackProvider.test.ts`.

⚠ 폰은 Meta의 `exportedAt`이 비어 있는 시트를 적용하면 안 된다(내보내는 중이거나 중간에 실패한 상태).

**`FxMonthly` 탭(2026-12-22)** — 달러 배당이 있는 달(`listDividends()`의 USD `paidDate` 달, 대시보드 `overviewStore`가 묻는 달 목록과 같음)마다
PC가 배당 원화 환산에 쓰는 한국수출입은행 월평균(`fetchEximbankMonthlyAvgUsdKrwRate`). 못 구한 달(키 없음·조회 실패·던짐)은 행을 만들지 않고 내보내기는 막지 않는다.
폰에는 수출입은행 키가 없어 월평균이 늘 비었고, 그래서 같은 배당 기록인데 폰 "올해 배당"이 PC보다 조금 작았다(실기기) — 폰은 이 탭 값을 월평균 라우트 대신 돌려준다
(`mobile/src/sheets/fxMonthlyRoute.ts`). 내용 비교 해시에 들어간다: 지난 달 값은 캐시로 고정이지만 **이번 달 평균은 날마다 바뀌어** 이번 달 달러 배당이 있으면
하루 한 번쯤 자동 내보내기가 더 돈다. 테스트는 `_setMonthlyAvgRateSourceForTest`로 가짜 환율을 넣는다. 옛 휴대폰용 시트에는 다음 전체 내보내기 때 `ensureTabsExist`가 탭을 더한다.

**`Watchlist` 탭(2026-12-30)** — 폰의 관심종목 화면용. `order,symbol,name,market,currency,addedAt,targetAbove,targetBelow`(목표가는 `planner.json` `watchTargets`에서 관심종목에 있는 것만).
- `order`(1부터)를 컬럼으로 둔 이유: 자동 내보내기 해시가 행을 정렬해 견주므로, 행 순서만으로는 순서 변경을 알아채지 못한다. 메모는 화면에 쓰지 않아 넣지 않는다.
- **양방향 호환(schemaVersion 1 그대로)**: 옛 폰은 아는 탭만 읽는다(시트는 `READ_TABS`, 파일은 `parsePhoneFileContent`가 모르는 탭을 버림). 새 폰이 탭 없는 옛 시트·파일을 읽으면 로컬 목록을 두고 PC 앱 업데이트를 안내한다.
- 자동 내보내기의 "내보낼 데이터가 하나도 없으면 쓰지 않는다" 판정에서 **이 탭은 뺀다** — 관심종목만 있는 PC가 보유·매매·배당이 든 시트를 빈 탭으로 덮지 않게.
- 감시 파일에 `watchlist.json`·`planner.json`을 더했다. 다른 계획(배당 목표 등)만 바뀌면 해시가 같아 쓰지 않는다.
- ⚠ 남은 한계: 옛 버전 PC가 같은 휴대폰용 시트에 내보내면 `Watchlist` 탭은 건드리지 않으므로 전 내용이 새 Meta 시각과 함께 남는다(자동 내보내기는 PC 한 대에서만 켜는 것이 규칙).

## 자동 내보내기 (2026-12-22, `google/autoExport.ts`)

- **트리거는 저장소 쓰기 한 곳** — `jsonStore.ts`의 `onJsonStoreWrite`. 보는 파일은 `holdings`·`trades`·`dividends`·`accountLabels`·
  `account-tax-types`·`portfolio-snapshots`.json과 `credentials.json`(키를 지우면 그 증권사 행이 빠지므로). **내보내는 데이터가 새 파일에 생기면 `WATCHED_FILES`에도 넣는다.** 설정(수동 환율)은 보지 않는다.
  백업 복원은 파일을 직접 쓰므로 알림이 없다 — 다음 쓰기 때 내보낸다.
- **PC마다 켜야 한다(기본 꺼짐)** — 일부 데이터만 있는 PC(새 PC에 API 키만 등록)가 시트를 덮지 않게, 손으로 고친 시트를 모르는 사이
  덮지 않게. 상태 파일의 `enabled`, `POST /google/auto-export {enabled}`. 켜면 해시를 지우고 한 번 예약, 끄면 대기 중인 것을 취소.
  연결 해제해도 설정은 남는다.
- **토스 계좌 목록(`listAccounts`)을 못 받은 회차는 자동 경로만 건너뛴다**(`lastError`) — accountSeq가 시트에 나가지 않게. 수동은 그대로.
- **계정이 바뀌면**(연결·해제·클라이언트 변경·복원, `store.onAccountChanged`) 지난 해시·`lastError`·예약한 재시도를 버리고, **로그인을 마쳤으면**(`markNewConnection`) 30초 뒤 한 번 내보낸다.
  (2027-01-01: 오류를 남겨 두고 재시도만 취소해서, 로그인이 만료된 뒤 다시 연결해도 다음 데이터 쓰기까지 "다시 연결해 주세요"가 그대로 보였다 — 사용자가 두 번 다시 연결했다.
  도는 중이던 옛 연결의 실패도 적지 않는다.) 저장해 둔 스프레드시트는
  `spreadsheetUnconfirmed`가 되고, 로그인 직후(그리고 `/status`, 실행마다 한 번, 비대화형) `confirmStoredSpreadsheet`가 메타데이터 GET으로
  확인한다 — 200이면 그대로 보이고, 404 또는 403 `PERMISSION_DENIED`(API 미사용 설정·스코프·한도 사유 제외, `isNoAccessError`)면 ID를 지워 다음 내보내기가 찾거나 만들게 하고, 그 밖의 오류면 미확인(ID 숨김)으로 둔다. `ensureSpreadsheet`도 확인하면 풀린다. 다른 계정의 파일은 404가 아니라
  403 `PERMISSION_DENIED`라 **확인 전 상태일 때만** "없다"로 보고 이름으로 찾거나 새로 만든다.
- **실패하면 5분 뒤 한 번** 다시(Toss 건너뜀 포함). 재시도가 또 실패하면 다음 쓰기를 기다린다. 끄거나 해제하면 취소.
- 시작은 `startServer()`에서만(`startAutoExport`) — 테스트의 `createApp()`에는 걸리지 않는다.
- **첫 쓰기 30초 뒤 한 번**(쓰기가 더 와도 미루지 않는다 — 1분 자동 새로고침이 계속 밀어내지 않게).
- **같으면 건너뜀**: 데이터 탭 + `schemaVersion`의 해시. Meta의 `usdKrwRate`·`exportedAt`·`appVersion`·`holdingsFetchedAt.*`은 뺀다. 행은 정렬해서 비교한다
  (write-through가 계좌를 조회한 순서대로 다시 붙여 행 순서가 바뀐다). 해시는 내보내기를 **시작할 때 지우고 성공하면 저장** —
  중간에 실패한 시트를 "같다"고 넘기지 않는다.
- **데이터 탭이 전부 비었으면 쓰지 않는다**(새로 설치한 PC를 연결하자마자 시트를 비우지 않게). 일부만 빈 PC까지는 막지 못한다.
- **브라우저를 띄우지 않는다** — `oauth.runNonInteractive()`(AsyncLocalStorage) 안에서는 `reconnectAndGetAccessToken()`이 오류를 던진다
  (`invalid_grant`·스코프 부족 둘 다 이 함수를 거친다).
- **잠금 하나**(`sheetsSync.ts`의 `withSheetsLock`) — `exportAll`·`exportDataType`·`importDataType`·자동 내보내기가 한 줄로 선다.
  수동 탭 내보내기는 Meta를 건드리지 않으므로, 그 짧은 순간에 시트를 읽는 쪽(폰)은 빈 탭을 볼 수 있다 — 폰은 빈 탭으로 덮지 않는 규칙을 지킨다.
- 상태는 `google-auto-export.json`(`enabled`·`hash`·`spreadsheetId`(휴대폰용 시트)·`dirty`·`lastAt`·`lastError`, 백업에서 제외). 앱 종료는 막지 않고, `dirty`면
  다음 실행에서 내보낸다.
- 시트를 손으로 고쳐 가져오는 흐름과는 시트를 나눠 부딪치지 않는다(위 "시트 두 개"). 처음엔 같은 시트를 덮어 매뉴얼에 "끄고 고치기"를
  적었으나 사용자 결정으로 바꿨다.
- 설정 카드의 "복사"는 `document.execCommand('copy')` — Electron 메인이 브라우저 권한을 전부 거절해 `navigator.clipboard`는 실패한다.
- 가져오기의 시트 행 → 입력 변환(`cellsToRecords`·`*RowToInput`)은 `src/sheetRows.ts`(코어 — 폰과 같이 씀). 행 형식 검증은 `src/importRows.ts`.

## 휴대폰용 파일 — Google 없이 폰으로 보내기 (2026-12-24, `src/phoneFile.ts`·`routes/phoneFile.ts`)

휴대폰용 시트는 PC에 본인 OAuth 클라이언트, 폰에 테스트 사용자·7일 만료가 걸려 있어 대부분의 사용자가 쓰기 어렵다. 그래서 같은 내용을 파일 하나로 옮기는 길을 더했다.

- **내용은 시트와 같다** — `sheetsSync.ts` `buildPhoneFileTabs()`가 `buildExportPayload()`(휴대폰용 시트의 8개 탭 값, 보유 탭의 `name` 포함)에 시트처럼
  Meta `exportedAt`을 끼워 넣는다. 새 직렬화를 만들지 않았다 — 탭을 더하면 파일에도 저절로 들어간다. 로컬 저장소만 읽으므로 **Google 연결이 없어도 된다**
  (시트 잠금 `withSheetsLock`도 잡지 않는다). 토스 계좌 목록 조회와 월평균 환율 조회는 시트 내보내기와 똑같이 돈다(실패해도 내보내기는 된다 — 토스 계좌가 순번으로 남는다).
- **항상 암호화**(평문 내보내기 없음 — 파일에 보유·계좌번호가 들어 있고 메신저·클라우드로 옮겨진다). 암호 8자 이상 → PBKDF2-SHA256 **600,000회**(무작위 16바이트 salt)
  → AES-256-GCM(무작위 12바이트 IV, 태그 16바이트). 파일은 JSON 한 덩어리 `{ format: 'mystock-phone', v: 1, kdf: 'PBKDF2-SHA256', iter, salt, iv, data }`
  (salt·iv·data는 base64, data = 암호문 + 태그). **헤더를 GCM 추가 인증 데이터로 묶는다**(`format|v|kdf|iter|salt|iv`) — 헤더를 고치면 복호화가 실패한다.
- **받는 쪽 검사는 키를 만들기 전에** — `v`·`kdf`가 다르면 `version`(앱 업데이트 안내), `iter`가 정수가 아니거나 **310,000 미만·5,000,000 초과**면 `params`
  (낮춘 값으로 약한 키를 쓰게 하거나, 큰 값으로 폰을 멈추게 하는 조작을 막는다), salt·IV 길이가 다르면 `params`. 틀린 암호와 바뀐 파일은 GCM이 구별하지 못해 둘 다 `passphrase`.
  풀린 내용은 아는 탭만 받고(문자열 2차원 배열이 아니면 `content`), Meta `schemaVersion`이 다르면 `version`.
- **`node:crypto`를 쓰지 않는다** — 폰(WebView)이 같은 파일로 열어야 해서 `globalThis.crypto.subtle`·`btoa`/`atob`·`TextEncoder`만 쓴다. `src/phoneFile.ts`는
  코어 진입점(`core/index.ts`)에서 내보내므로 `Buffer`·`node:*`를 넣으면 `coreNeutral.test.ts`가 막는다. 백업 암호화(`backupCrypto.ts`, scrypt·`node:crypto`)와 형식을 합치지 않은 이유다.
- **암호는 저장하지 않는다** — 라우트 `POST /api/phone-file`(body `{ passphrase }`, URL·로그에 남지 않게 body로만)이 받아 쓰고 버린다. 응답은 파일 바이트(`Content-Disposition: attachment`).
- **저장은 백업 zip과 같은 길** — 렌더러가 `downloadBlob`(`<a download>`)으로 내려받고, 저장 위치는 Electron의 기본 저장 대화상자(메인 프로세스)가 묻는다.
  preload·IPC를 새로 만들지 않았다(보안 하드닝 그대로). 파일 이름 `mystock-phone-YYYYMMDD.mystock`은 화면이 이 PC 날짜로 붙인다(`frontend/src/phoneFile.ts`).
- 화면: `frontend/src/pages/settings/PhoneFileCard.tsx`(설정, Google Sheets 카드 바로 아래). 폰 쪽: `mobile/notes/모바일-골격.md` "파일에서 가져오기".
- 테스트: `backend/test/phoneFile.test.ts`(왕복·틀린 암호·암호문/태그/헤더 변조·모르는 버전·반복 횟수 범위·내용 모양·라우트), `mobile/test/phoneFileImport.test.ts`(실제 암호화 파일로 반영까지).
- 반복 횟수를 올릴 때: `PHONE_FILE_ITERATIONS`만 올린다(파일에 적혀 있어 옛 파일도 열린다). 상한(`PHONE_FILE_MAX_ITERATIONS`)을 넘기려면 **폰 앱이 먼저** 새 상한으로 배포돼야 한다.
  형식을 바꾸면 `v`를 올린다 — 옛 폰 앱은 "앱을 업데이트해 주세요"를 보인다.

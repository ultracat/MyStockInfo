# MyStock 모바일 앱(Android 먼저, iOS 다음) — 설계 (2026-12-22)

## 의도와 이유

지금 MyStock은 PC(Electron) 앱이라 보유 종목·평가손익·배당을 **PC 앞에서만** 볼 수 있다. 같은 내용을 **폰에서도** 보려는 것이 목적이다.
먼저 Android로 출시하고, 같은 코드로 iOS까지 간다. 데스크톱 앱은 그대로 유지하며, 모바일은 그 옆에 붙는 두 번째 실행 환경이다.

## 사용자가 정한 것 (2026-12-21~22)

- **언어·프레임워크**: TypeScript + **Capacitor** — Android·iOS를 한 코드로, 데스크톱과 화면·로직·증권사 라이브러리를 공유한다.
  (Flutter·Kotlin Multiplatform·.NET MAUI는 증권사 라이브러리와 화면을 다른 언어로 다시 써야 해서, React Native는 화면을 다시 짜야 해서,
  PWA는 증권사 API가 CORS를 허용하지 않아서(2026-12-21 토스·KIS·NH 사전 요청 확인) 뺐다.)
- **같은 저장소**(MyStockInfo)에 `mobile/` npm 워크스페이스를 추가한다. 오래 가는 브랜치가 아니라 **작은 PR로 main에 자주 합친다**
  (예전 `web-app` 브랜치가 main과 멀어져 지운 경험). 데스크톱이 흔들리지 않는 것은 테스트·CI로 지킨다.
- **오픈소스·무료·광고 없음**(광고는 나중에 따로 검토). 라이선스는 저장소와 같은 AGPL-3.0 + 상업 이중.
- **서버 없음**: 증권사 키·토큰·데이터는 **기기 안에만** 있다. 개발자 서버는 아무것도 받지 않는다(위키 "증권-조회-앱-출시-규제"의 전제 —
  서버가 키를 받으면 증권사 약관의 키 양도·누설 조항에 걸린다).
- **여러 기기 동시 사용**: PC 연결이 끊겨도 된다. **마지막으로 사용한 기기가 정상 동작**하고, 쉬고 있던 기기는 "다른 기기에서 사용 중이라
  연결이 끊어졌다"는 것만 알린다.
- **API로 오지 않는 데이터**(CSV로 가져온 매매·보유, 수동 배당, 계좌 별칭, 계획 등)는 PC처럼 **Google Sheets**로 옮긴다.
- **1단계 범위**: 대시보드(요약), 보유 종목, 배당 — **조회만**.
- **백엔드 방식**: 아래 "접근 방법"의 A(앱 안 백엔드).
- **Sheets 방향**: 1단계는 **PC → Sheets → 폰, 한 방향**. PC는 데이터가 바뀌면 **자동으로** Sheets에 내보낸다.
- **폰에 키가 없는 API 증권사**(2026-12-22): PC가 Sheets에 내보낸 그 증권사의 행을 **보여 주되 "PC 기준 · 내보낸 시각"을 표시**한다 —
  폰에 키를 다 넣지 않아도 PC와 같은 합계가 나온다(NH처럼 발급마다 보안 알림이 가는 곳은 폰에 키를 안 넣는 편이 낫다).
- **토스 허용 IP 제한**(2026-12-22 실기기에서 발견): 토스 Open API는 WTS에 등록한 IP에서만 받는다(토큰 발급·조회 모두). 휴대폰 모바일 데이터는
  IP가 계속 바뀌어 **밖에서는 토스가 늘 막힌다**(이미 받은 토큰도 `ip-not-allowed`). 결정: **① 지금은 받아들이고 안내**(매뉴얼·설정 안내·화면 원인 문구,
  중계 서버는 "서버 없음" 원칙과 충돌해 기각) · **③ 4단계(Sheets)에서 반드시 함께 만든다 — 토스가 허용 IP로 막히면 PC가 Sheets에 내보낸 그 증권사의
  행을 "PC 기준 · 내보낸 시각"으로 대신 보여 준다**(바로 위 "폰에 키가 없는 API 증권사"와 같은 표시, 사용자 요청 "나중에 3번 꼭 할거야").
- **Sheets 권한이 Google 심사를 요구하면**(2026-12-22): **Sheets 없이 먼저 출시**하고(API 계좌만), 심사가 끝나면 Sheets를 붙인다.
- **출시 순서**: Android 먼저. iOS는 그다음(아래 "제약" — Apple의 금융 앱 법인 제출 요건 확인 필요).

## 목표

1. 폰에서 증권사 키를 입력하면, 그 기기에서 직접 증권사 API를 불러 **보유 종목·평가손익**을 본다.
2. PC가 Sheets에 내보낸 데이터를 폰이 읽어, **CSV 전용 계좌·수동 배당·계좌 별칭**까지 PC와 같은 합계를 본다.
3. **대시보드 요약**(총자산·손익·비중·월별 흐름 등 PC 대시보드의 핵심 카드)과 **배당 목록·합계**를 본다.
4. PC와 폰이 같은 키를 번갈아 써도 **토큰을 서로 뺏는 핑퐁이 없다**.
5. 데스크톱 앱의 동작·테스트는 그대로다(백엔드 분리 PR마다 기존 테스트 전부 통과).
6. Google Play에 무료로 출시한다.

## 비목표 (1단계에 넣지 않는 것)

- 폰에서 데이터 **입력·수정·CSV 가져오기**, 폰 → Sheets 내보내기(양방향 동기화).
- 매매내역·실현손익·분석·관심종목·리밸런싱·보고서·설정의 백업/복원 등 나머지 화면.
- 푸시 알림(목표가·배당 입금), 위젯, 백그라운드 새로고침.
- 주문 기능(MyStock 전체가 조회 전용).
- iOS 출시(코드는 iOS도 빌드되게 두되 출시는 2단계).

## 반목표 (돌아가도 실패인 것)

- 키·토큰·보유 내역이 **기기 밖으로 나가는** 경로(개발자 서버, 분석·크래시 SDK, 광고 SDK 포함)가 생기는 것.
- 데스크톱과 모바일이 **같은 계산을 두 벌**로 갖게 되어 합계가 어긋나는 것.
- PC와 폰이 **토큰을 서로 자동 재발급**하며 끊임없이 뺏는 것(NH는 발급마다 계좌주에게 보안 알림이 간다).
- 데스크톱 앱이 모바일 작업 때문에 깨지거나 느려지는 것.

## 지금 구조와 바뀌는 곳

### 지금
- 화면(`frontend/src`)은 모든 데이터를 `api.ts`의 `request()`로 받는다 — `fetch('http://127.0.0.1:<port>/api…')` + 토큰 헤더.
- 백엔드(`backend/src`)는 Electron 메인 프로세스 안의 Express 서버. 라우트 27개, 로컬 저장소는 대부분 `JsonStore`(동기 `node:fs`),
  종목명 캐시만 `node:sqlite`. 자격증명·Google 토큰·수출입은행 키는 Electron `safeStorage`.
- 증권사 라이브러리(`backend/brokers`, 공개 `@ultracat/korea-broker-api`)는 저장소를 `configureBrokers`로 주입받는다.
  Node 의존은 `tokenManager.ts`의 `node:crypto`(sha256) 하나, 그리고 대표 진입점이 다시 내보내는 파일 저장소(`stores/`, `node:fs`).

### 1단계 세 화면이 쓰는 백엔드 (조사 2026-12-21)
- 대시보드: 배당·매매 저장소, 계좌 별칭, 월말 종가(토스), 월평균 환율, 포트폴리오 스냅숏(읽기·저장), ETF 투시(KIS), 장 상태.
- 보유 종목: 계좌·증권사 목록, 계좌별 보유(증권사 API), 보유 저장소(CSV 계좌), KB 동기화, 투자원금 카드(토스·NH·키움 입출금).
- 배당: 배당 저장소, 증권사 배당 동기화(`dividendSync/*`), 예정 배당(KIS).
- 공통: 환율(토스 → 수출입은행), 계획(`planner`), 종목 링크, 종목명(`stockNameResolver` → `node:sqlite`).

## 접근 방법 (검토한 셋, A 선택)

| | 방법 | 장점 | 단점 |
|---|---|---|---|
| **A (선택)** | **앱 안 백엔드** — 라우트의 처리 로직을 플랫폼과 무관한 "핸들러"로 떼어 낸다. 데스크톱은 Express가 핸들러를 부르고, 모바일은 `api.ts`의 전송 계층이 같은 핸들러를 **앱 안에서 직접** 부른다. 저장소·비밀 저장·HTTP만 플랫폼별 구현 | 로직 한 벌, 화면의 데이터 코드 그대로, 기능이 늘어도 비용이 덜 는다 | 백엔드 분리 작업이 가장 크다(작은 PR로 나눔) |
| B | nodejs-mobile로 지금 Express를 폰 안에서 실행 | 가장 빨리 돈다 | 사용자층이 작아 유지 불안, 폰의 Node 버전이 낮아 `node:sqlite` 등 불가 가능성, 앱 수십 MB 증가 |
| C | 1단계 화면만 모바일 전용으로 새로 짜고 계산만 공유 | 처음이 빠르다 | 저장소·동기화 로직이 두 벌 → 데스크톱 수정마다 어긋남(반목표 2) |

A를 고른 이유: 모바일은 기능이 계속 늘 것이고, B·C는 그때마다 비용이 커진다(사용자 승인 2026-12-22).

## 설계

### 1. 레이어

```
frontend 화면 (데스크톱·모바일 공용 데이터 훅 + 모바일 전용 배치)
   │  api.ts: request(path, init)
   ├─ 데스크톱 전송: fetch → 127.0.0.1 Express → 핸들러
   └─ 모바일 전송:   앱 안 라우터 → 핸들러          (같은 경로 문자열·같은 JSON)
핸들러 코어 (backend/src/core — 플랫폼 무관, Express·node:fs·electron import 금지)
   │ 주입: Platform { stores, secrets, http?, clock?, notify? }
   ├─ 데스크톱 Platform: JsonStore(node:fs), safeStorage, sqlite
   └─ 모바일 Platform:   메모리 캐시 + Capacitor Filesystem, Keystore/Keychain, 네이티브 HTTP
증권사 라이브러리 (@ultracat/korea-broker-api — 그대로, configureBrokers로 주입)
```

- **경로 문자열과 응답 JSON을 그대로 둔다**: 모바일 전송은 `request('/holdings/toss/123')`를 앱 안 라우터로 넘긴다. 그래서
  화면의 `api.*` 87개와 `types.ts`는 바꾸지 않는다. 앱 안 라우터는 Express와 같은 `:param`·쿼리 문법만 지원하는 작은 매처(직접 작성).
- **핸들러 시그니처**(빌더 몫으로 세부 결정): `(req: { params, query, body }) => Promise<{ status, json }>` 정도. Express 어댑터 하나가
  이것을 `(req,res)`로 감싼다. 에러 매핑(`brokerApiError.ts`)도 핸들러 쪽 공용으로 옮긴다.
- **옮기는 순서**: 1단계 화면이 쓰는 라우트만 핸들러로 옮긴다(위 목록). 나머지 라우트는 Express에 그대로 두고, 모바일 라우터에는
  등록하지 않는다(모바일에서 부르면 "지원하지 않는 기능" 오류).

### 2. 저장소

- **로컬 저장소 인터페이스**: 핸들러 코어는 `JsonStore` 대신 같은 모양의 인터페이스(`read(): T`, `write(v: T)`)를 받는다.
  지금 코드가 **동기** 읽기에 기대므로, 모바일 구현은 **앱 시작 때 모든 파일을 메모리로 읽고**(Capacitor Filesystem, 비동기),
  이후 읽기는 메모리, 쓰기는 메모리 + 비동기 파일 저장(직렬화된 쓰기 큐)으로 한다. 데이터 크기(수 MB 이하)에서 충분하다.
- **종목명 캐시(`node:sqlite`)**: 모바일에서는 같은 인터페이스의 JSON 저장소로 구현한다(조회 패턴이 키 하나 = 종목코드라 SQL이 필요 없다).
  데스크톱은 그대로 sqlite.
- **비밀 저장**(증권사 자격증명·토큰·Google 토큰): Android Keystore / iOS Keychain을 쓰는 Capacitor 보안 저장 플러그인. 어느 플러그인을
  쓸지는 조사로 **`capacitor-secure-storage-plugin`(MIT)** 으로 정했다(아래 "조사 결과" 3절). 조건: **관리가 이어지고 있는 것**·키 하드웨어 보관·백업 제외(아래).
- **Android 자동 백업 끄기**(`allowBackup=false` 등) — 기기 데이터가 Google 백업으로 기기 밖에 나가지 않게(반목표 1).

### 3. 증권사 라이브러리 변경 (공개 저장소 — 별도 PR·버전)

0.4.0(minor)으로 낸다. 공개 커밋이므로 메시지·주석에 앱 내부 사정을 쓰지 않는다.
1. **`node:crypto` → Web Crypto**: `tokenManager.ts`의 sha256을 `globalThis.crypto.subtle.digest`로(Node 24·WebView 모두 있음). 비동기가 되는 영향 정리.
2. **파일 저장소를 하위 경로로 분리**: 대표 진입점(`index.ts`)이 `stores`(node:fs)를 다시 내보내지 않게 하고 `@ultracat/korea-broker-api/stores`로
   옮긴다(번들러가 모바일 빌드에 `node:fs`를 끌어들이지 않게). 기존 사용자를 위해 깨지는 변경임을 CHANGELOG에 적는다 — 0.x라 minor에 허용.
3. **토큰 무효화 정책 훅** — 아래 4번.
4. **`BrokerDeps.fetch?: typeof fetch` 선택 주입** — 기본은 전역 `fetch`(데스크톱·다른 사용자 동작 그대로). 모바일이 네이티브 HTTP 기반 `fetch`를 넘긴다(아래 HTTP 항목).
- HTTP: 라이브러리는 전역 `fetch`를 쓴다. 기본은 전역 `fetch`이고, 모바일 앱은 Capacitor 네이티브 HTTP(CORS 우회)를 감싼 `fetch`를 `BrokerDeps.fetch`로 주입한다(조사 결과 1절: 전역 대체만으로는 POST의 제한 시간·중단이 동작하지 않음).
  **조사 결과(2026-12-22)**: 대체가 **GET은 되지만 POST는 제한 시간·중단 신호가 먹지 않는다** — 그래서 `BrokerDeps`에 선택적 `fetch` 주입을 **추가한다**
  (0.4.0에 포함, 근거와 세부는 아래 "조사 결과" 1절).

### 4. 여러 기기 동시 사용 — "밀려남" 처리

**지금**: 7개 증권사 모두 401(또는 KIS `EGW00123`)이면 **자동으로 토큰을 다시 받고 한 번 재시도**한다. 토스는 계좌당 토큰이 하나라
PC가 재발급하면 폰 토큰이 죽고, 폰이 또 재발급… 핑퐁이 생긴다.

**바꾸는 것**:
- 라이브러리에 정책 훅을 추가한다: 401을 받았는데 **우리 토큰이 아직 만료 전**이면(= 다른 곳에서 새로 발급해 무효화됨)
  자동 재발급하지 않고 `TokenRevokedError`(가칭, 증권사 id 포함)를 던진다. 만료가 지나서 생긴 401은 지금처럼 재발급.
  `configureBrokers`에 옵션(예: `onTokenRevoked: 'reissue' | 'throw'`)을 **증권사별로** 두고 **기본값은 지금 동작**(`reissue`)으로 해 다른 사용자를 깨지 않는다.
  *(Claude 결정)* MyStock은 **무효화가 확인된 증권사만** `throw`로 켠다 — 처음엔 **토스만**. 401은 키 오류·권한·시계 차이로도 올 수 있어,
  확인 안 된 증권사에 켜면 진짜 원인이 "다시 연결" 배너 뒤에 숨는다. 다른 증권사는 실키로 "새 발급이 이전 토큰을 죽이는가"를 확인한 뒤 하나씩 켠다.
- 앱: 그 오류를 받으면 해당 증권사를 **"밀려난" 상태**로 표시하고, 그 증권사의 자동 새로고침(PC 1분 주기)을 멈춘다. 화면에
  "다른 기기에서 사용 중이라 ○○증권 연결이 끊어졌습니다 — [다시 연결]"을 보여 준다. PC는 OS 알림도 한 번 띄운다.
- **다시 연결**은 사용자가 버튼을 누르거나 **앱을 다시 앞으로 가져왔을 때**(모바일: 앱 재개, PC: 창 포커스)만 한다. 그 순간 그 기기가
  "마지막으로 쓴 기기"가 되고, 다른 기기는 다음 조회 때 밀려남을 알게 된다.
- **증권사별 차이**(빌더 확인 필요): 토스는 계좌당 한 토큰이 확인됨. KIS·NH·키움·LS·DB·KB가 새 발급 시 이전 토큰을 무효화하는지는 증권사마다
  다르다 — 무효화하지 않는 곳은 원래 충돌이 없으니 이 처리가 발동하지 않을 뿐 문제는 없다. NH는 발급마다 보안 알림이 가므로 재발급 횟수를
  줄이는 게 중요하다. KIS는 발급 1분 1회 제한 — "다시 연결"이 그 제한에 걸리면 남은 시간을 안내한다.
- 즉시 푸시로 쉬는 기기에 알리는 것은 서버가 필요해 하지 않는다(서버 없음). 알림은 **그 기기가 다음에 조회할 때** 뜬다.

### 5. Google Sheets (PC → 폰, 한 방향)

**PC 쪽 변경**
- 데이터가 바뀌면 **자동 내보내기**: 보유·매매·배당 저장소와 계좌 별칭·계획 등 모바일이 읽을 표가 바뀐 뒤, 짧은 지연(예: 30초 디바운스)을 두고
  Sheets에 내보낸다. Google에 연결돼 있지 않으면 아무것도 하지 않는다. 실패는 조용히 기록하고 설정 화면에 "마지막 내보내기 시각·오류"를 보인다.
- 내보낼 표를 늘린다: 지금은 보유·매매·배당 탭. 모바일 합계에 필요한 **계좌 별칭·계좌 세금 유형·계획(목표 배당 등 1단계 화면이 쓰는 값)·포트폴리오
  스냅숏**을 탭으로 추가한다(정확한 목록은 1단계 화면이 실제로 읽는 저장소 기준으로 빌더가 확정).
- 자동 내보내기는 지금 "모두 다시 쓰기"를 그대로 쓴다. 표가 작아 충분하다.

**폰 쪽**
- Google 로그인 → 사용자가 한 번 붙여 넣은 스프레드시트 주소(ID)로 탭을 읽고(Drive 목록 범위가 없어 이름으로 못 찾음 — 조사 결과 2절), 로컬 저장소에 **통째로 반영**한다. 행 소유 규칙(`rowOwnership.ts`)은
  **폰에 키가 있는 증권사** 기준으로 적용한다: 폰에 키가 있는 증권사의 행은 건너뛰고(폰이 증권사에서 직접 받는다), **키가 없는 API 증권사의 행은
  받아서 "PC 기준 · 내보낸 시각" 표시를 붙여 보여 주고 합계에 넣는다**(사용자 결정). 그래서 내보내기에 "내보낸 시각"을 함께 기록한다.
  배당·스냅숏은 5-1 표대로 증권사와 무관하게 Sheets가 출처다.
- 읽는 시점: 앱 시작·재개 때, 그리고 수동 "Sheets에서 새로고침". 마지막으로 읽은 시각을 화면 구석에 보인다.
- **로그인 방식(조사 완료 2026-12-22)**: Android는 Credential Manager(로그인) + `AuthorizationClient`(권한 승인), 클라이언트는 개발자 명의 Android OAuth 클라이언트
  (패키지 이름 + SHA-1; 비밀 값 없음 → 빌드에 넣어도 "비밀을 넣지 않는다" 원칙과 충돌하지 않음).
  **`spreadsheets.readonly`는 민감 범위라 일반 공개 전에 앱 검증이 필요**하다(검증 전: 테스트 모드 100명·동의 7일 만료, 또는 운영 모드 평생 100명 상한).
  `drive.file`은 비민감이지만 앱이 만들었거나 사용자가 고른 파일만 보여 PC가 만든 시트를 폰이 못 찾을 가능성이 크다(추정, 조사 결과 2절 (c)). 그래서 **검증이 필요한 쪽(`spreadsheets.readonly`)이 맞고,
  작업 순서의 "Sheets를 화면 작업 뒤로 미룬다" 결정이 그대로 적용된다.** 시트 찾기는 Drive 목록 범위가 없어 **시트 주소(ID)를 사용자가 한 번 붙여 넣는 방식**이 된다. 상세·출처는 "조사 결과" 2절.

### 5-1. 폰이 직접 만드는 데이터와 PC에서 받는 데이터 *(Claude 결정)*

| 데이터 | 1단계 폰의 출처 | 이유 |
|---|---|---|
| 키를 넣은 증권사의 보유·평가 | 폰이 증권사 API로 직접 | 실시간 |
| 배당(API 증권사 포함) | **Sheets(PC가 내보낸 것)** — 폰은 배당 동기화를 돌리지 않는다 | 배당 동기화는 계좌 배당 기록을 통째로 바꾸고 토큰 발급이 늘어난다. 조회 전용 1단계엔 PC 결과로 충분 |
| 포트폴리오 스냅숏(월별 흐름) | **Sheets만** — 폰은 스냅숏을 쓰지 않는다(`POST /portfolio-snapshots`를 모바일 라우터에 등록하지 않음) | Sheets 반영이 "통째로 바꾸기"라 폰이 쓴 값과 충돌 |
| 환율 | 토스 키가 있으면 토스, 없으면 **PC가 Sheets에 내보낸 최근 환율**(설정 탭에 한 줄) | 폰에서 수출입은행 키를 다시 받지 않는다 |
| CSV 계좌·계좌 별칭·계획 | Sheets | — |

### 6. 화면

- **데이터 훅·계산 공유**: `overviewStore`, `loadAllHoldings`, `fxLoader`, `usePlanner`, `dividendMatch`, `calc/*`는 그대로 쓴다.
- **배치는 모바일 전용**: 데스크톱 화면은 넓은 표 위주라, 1단계 세 화면은 `mobile/src/pages/`에 좁은 화면용(카드·목록·하단 탭 내비게이션)으로
  새로 만든다. 공용 표시 부품(`StockCell`·금액 포맷 등)은 재사용하되, 데스크톱 화면 파일 자체를 반응형으로 바꾸지는 않는다(데스크톱 회귀 위험).
- 화면 구성(제안, 빌더가 다듬음):
  ```
  ┌──────────────────────────┐
  │ 총자산 ₩ ···   오늘 +···   │  ← 대시보드: 상단 요약 카드
  │ 평가손익 +··· (+·.·%)      │
  │ [증권사별 비중 도넛]        │
  │ 월별 순자산 흐름 차트        │
  │ ⚠ 토스 연결 끊김 [다시 연결] │  ← 밀려남 배너
  ├──────────────────────────┤
  │  대시보드 │ 보유 │ 배당 │ 설정 │  ← 하단 탭
  └──────────────────────────┘
  보유: 계좌 선택 → 종목 카드 목록(종목명·수량·평가액·손익률), 정렬
  배당: 연도·월 합계 + 목록, 예정 배당
  설정: 증권사 키 입력(데스크톱과 같은 credentialFields 기반 폼), Google 연결, Sheets 새로고침, 앱 정보
  ```
- 증권사 키 입력 폼은 `credentialFields.ts` 선언으로 자동 생성되는 지금 구조를 재사용한다.
- 화면 줌(데스크톱의 돋보기 줌)은 모바일에서 쓰지 않는다 — 기본 핀치 줌을 막고 글자 크기는 OS 설정을 따른다.

### 7. 모바일 프로젝트 구조

- `mobile/` 워크스페이스: Capacitor 설정, `android/`(그리고 나중에 `ios/`) 네이티브 프로젝트, 모바일 진입점(`mobile/src/main.tsx`), 모바일 Platform 구현,
  앱 안 라우터, 모바일 페이지. Vite로 빌드.
- 폴더 문서: `mobile/CLAUDE.md`(영어, 함정·지도) + `mobile/AGENTS.md` 심링크 + `mobile/notes/`(한국어). 루트 CLAUDE.md "Where to read" 표에 한 줄 추가.
  `docsLanguages.test.ts`의 영어 전용 목록에 `mobile/CLAUDE.md` 추가.
- **버전**: 모바일은 `mobile/version.json`(또는 `package.json` version)과 Android `versionCode`를 따로 관리한다. 데스크톱 `version.json`·릴리스 흐름은 건드리지 않는다.
- **CI**: 기존 작업은 그대로. 모바일용 작업 추가 — 모바일 웹 빌드·타입검사·테스트(모든 PR), Android 디버그 빌드(`assembleDebug`, mobile/ 변경 PR).
  출시용 서명 빌드(AAB)는 태그 기반 별도 워크플로(빌더 몫, 서명 키는 GitHub 비밀).
- **보안 하드닝**: Capacitor WebView에도 CSP를 둔다. 외부 리소스를 렌더러에 들이지 않는 데스크톱 규칙을 따른다.

### 8. 출시 (Android)

- Google Play 개발자 계정(개인). 앱 이름·아이콘은 데스크톱(`build/icon.svg`)에서 생성.
- **데이터 보안 양식**: "데이터 수집 없음·공유 없음"(서버 없음). Google 로그인으로 받는 것도 기기 안에서만 쓴다.
- **개인정보 처리방침 URL**이 필요 — 저장소 문서(한국어 원본 + `.en.md`)로 두고 GitHub 페이지 주소를 쓴다.
- 금융 앱 관련 Play 정책(개인 개발자 계정 신원 확인·테스트 기간 요건 등)은 출시 시점에 공식 문서로 확인.
- 사용자 매뉴얼(`doc/user-manual*.md`)과 README(한·영)에 모바일 장을 추가.

## 제약

- 키·데이터 기기 밖 금지(분석·크래시 SDK 포함), 개발자 서버 없음.
- 개인정보(실제 계좌·금액·종목·건수)는 코드·주석·문서·테스트·스크린숏에 넣지 않는다(공개 저장소). 매뉴얼 스크린숏은 기존 가림 절차를 따른다.
- 증권사 라이브러리 변경은 공개 저장소 규칙(별도 커밋, 앱 내부 언급 금지, `brokers:push`/`release-check` 흐름)을 따른다.
- 새 의존성은 AGPL-3.0과 호환되는 라이선스만.
- iOS: Apple 심사 지침 5.1.1(ix)는 금융 앱을 법인이 제출하도록 요구할 수 있다 — 개인 출시 가능 여부는 2단계 시작 전에 확인.
- 규제: 위키 검토(2026-12-01) 기준, 금융위 사전질의·증권사 문의 전까지 무료·광고 없음으로 유지.

**구현 결과(2026-12-22, 4단계 #88·#89·#91~#94)** — 위 설계와 달라진 점:
- 자동 내보내기는 **기본 꺼짐(설정에서 켜기)**이고, 직접 고쳐 불러오는 기존 "MyStock" 시트가 아니라 **별도 "MyStock (휴대폰용)" 시트**에만 쓴다
  (KB처럼 시트를 손으로 고쳐 PC로 가져오는 흐름과 충돌하지 않게 — 사용자 결정). 화면별 내보내기·가져오기는 그대로 "MyStock" 시트.
- 추가 탭은 `AccountLabels`·`Snapshots`·`FxMonthly`·`Meta`(계좌 세금 유형·계획은 1단계 화면이 쓰지 않아 넣지 않음). 내용이 지난번과 같으면 건너뛴다.
- 폰은 키 있는 증권사 행도 대체 저장소(`sheetFallback.json`)에 받아 두고, 그 증권사가 통째로 실패하면 "PC 기준"으로 쓴다(Task 5).
- 폰 로그인은 Credential Manager 없이 `AuthorizationClient`만 쓴다(시트 읽기 권한만 필요).
- 달러 배당 환율: 폰에는 한국수출입은행 키가 없어 처음엔 현재 환율로 바꿔 "올해 배당"이 PC와 조금 달랐다(실기기). PC가 배당 달의 월평균을
  `FxMonthly` 탭으로 내보내고 폰이 그 값을 월평균 라우트로 돌려줘 같은 금액이 된다. 시트에 없는 달만 현재 환율 + "일부 달러 배당은 현재 환율로 환산".

## 작업 순서 (각 단계는 작은 PR 여러 개, main에 바로)

1. **조사**: Google 모바일 로그인·권한 범위 심사(5절) — **심사가 필요하면 4번(Sheets)을 7번 뒤로 미루고 Sheets 없이 먼저 출시**(사용자 결정), Capacitor 네이티브 HTTP의 증권사 요청 호환(3절), 보안 저장 플러그인 선정.
2. **라이브러리 0.4.0**: Web Crypto, `stores` 하위 경로 분리, 토큰 무효화 정책 훅, `BrokerDeps.fetch` 선택 주입 + 테스트. 배포 후 `brokers:pull`.
3. **데스크톱에 밀려남 처리 적용**: `throw` 정책, 밀려남 배너·자동 새로고침 정지·다시 연결. (모바일 없이도 PC 두 대에서 쓸모 있음)
4. **PC Sheets 자동 내보내기 + 탭 추가**.
5. **백엔드 코어 분리**: Platform 인터페이스 → 1단계 라우트를 핸들러로 하나씩 이동(라우트당 PR 하나 정도). 매번 데스크톱 테스트 전부 통과.
6. **mobile/ 골격**: Capacitor 프로젝트, 모바일 Platform(메모리+Filesystem 저장소, 보안 저장, 네이티브 HTTP), 앱 안 라우터, CI.
7. **모바일 화면**: 설정(키 입력·Google 연결) → 보유 → 대시보드 → 배당.
8. **실기기 확인**: 실제 키로 증권사 조회, PC↔폰 밀려남 시나리오, Sheets 읽기.
9. **출시 준비**: 처리방침·매뉴얼·README, 서명 빌드 워크플로, Play 내부 테스트 → 출시.

## 빌더에게 맡기는 것

- 핸들러 시그니처·앱 안 라우터의 세부, Platform 인터페이스의 정확한 모양.
- 모바일 저장소의 파일 배치·쓰기 큐 구현, 손상 파일 처리(데스크톱 `JsonStore`의 격리 규칙을 따르는 게 기본).
- 모바일 화면의 세부 배치·정렬·색(데스크톱 팔레트 재사용).
- ~~보안 저장 플러그인 선택~~ — 조사로 `capacitor-secure-storage-plugin`으로 정함(2절, 조사 결과 3절).
- 자동 내보내기 디바운스 시간, Sheets 탭 이름.

## 조사 결과 (2026-12-22)

공식 문서·플러그인 저장소를 직접 읽은 결과다. 읽지 못한 부분은 "미확인"으로 적었다.

### 1. Capacitor 네이티브 HTTP ↔ 증권사 라이브러리 (3절)

`plugins.CapacitorHttp.enabled: true`로 켜면 전역 `fetch`가 네이티브 요청으로 바뀐다(기본은 꺼짐).
https://capacitorjs.com/docs/apis/http · 실제 동작은 소스 `core/native-bridge.ts`와 Android `HttpRequestHandler.java`·`CapacitorHttpUrlConnection.java`·`WebViewLocalServer.java`
(https://github.com/ionic-team/capacitor/tree/main/core · https://github.com/ionic-team/capacitor/tree/main/android/capacitor/src/main/java/com/getcapacitor)에서 읽었다.
공식 문서는 중단 신호·URLSearchParams·헤더 처리를 설명하지 않아 **소스 읽기에 근거한 결론이며 실기기 확인이 필요하다.**

| 라이브러리가 쓰는 것 | 결과 |
|---|---|
| GET 요청 | 패치된 `fetch`가 WebView의 내부 프록시 주소로 보낸다(`signal` 그대로 전달 → **AbortController 중단 동작**). 응답 헤더는 소스상 `Access-Control-Allow-Origin`만 빼고 전달되고(Content-Type은 MIME으로 옮겨짐), 여러 값은 `, `로 합쳐짐 — 실기기 확인 필요 |
| POST (JSON·`URLSearchParams`) | 네이티브 `request`로 보낸다. JSON 문자열 본문은 지원, `URLSearchParams`는 문자열(`type: 'text'`)로 바뀌어 `application/x-www-form-urlencoded`일 때 그대로 쓰인다(코드상 지원). **패치된 `fetch`는 `signal`을 읽지 않고, 제한 시간(`readTimeout`·`connectTimeout`)도 넘기지 않는다** → `fetchWithTimeout`의 15초 중단이 POST에서는 동작하지 않아 응답 없는 서버에 무한 대기할 수 있다 |
| 응답 헤더 읽기(KIS `tr_cont`, 리미터 `learnFromHeaders`) | 헤더가 `Response`로 전달됨(소스 기준). 대소문자·합치기 방식은 실기기 확인 |
| 401·429 | 던지지 않고 상태 코드와 함께 돌려준다(`buildResponse`가 `status`를 그대로 넣음) |
| 큰 본문 | 다리(bridge)로 큰 데이터를 넘기면 문제가 생길 수 있다고 문서가 경고 — 증권사 JSON은 작아서 해당 없음 |

**결론: 설계 3절의 대안이 필요하다.** `BrokerDeps`에 선택적 `fetch`를 주입받게 하고(기본은 전역 `fetch`라 데스크톱·다른 사용자는 그대로),
모바일은 `CapacitorHttp.request({ readTimeout, connectTimeout })`를 감싼 `fetch`를 넘긴다. 이 주입은 0.4.0 라이브러리 변경에 포함한다(작업 순서 2).
본문 URLSearchParams·응답 헤더는 모바일 골격(작업 6) 단계에서 증권사별 실기기 점검 항목으로 둔다.

### 2. Google 모바일 로그인·권한 범위 (5절)

**(a) 권장 방식과 Capacitor 사용법**
- Google 권장: 로그인은 Credential Manager API, 사용자 데이터 접근 승인은 `AuthorizationClient`. 승인 요청은 로그인과 분리해, 기능을 쓰는 순간에 한다.
  https://developer.android.com/identity/authorization
- OAuth 클라이언트: 콘솔에서 **Android 클라이언트 ID**를 패키지 이름 + SHA-1(Play 앱 서명이면 Play 콘솔의 SHA-1)로 만든다. 만드는 절차에 클라이언트 비밀 값이 없다. 같은 페이지.
  → **클라이언트 ID는 비밀이 아니며 빌드에 넣어도 된다**(비밀 값이 없는 식별자). 단 Credential Manager 로그인에는 **웹 클라이언트 ID**도 필요하다(아래 플러그인 README) — 이것도 ID일 뿐이고, 웹 클라이언트 **비밀**은 넣지 않는다.
- 서버 없이 쓰기: `authorize()`를 한 번 승인한 뒤에는 같은 호출로 사용자 개입 없이 새 액세스 토큰(수명 1시간)을 받는다. 리프레시 토큰은 서버에서 교환하라고 권고하므로(기기 저장 금지 주의) 쓰지 않는다. 같은 페이지 "Maintain ongoing access".
- Capacitor 플러그인: `@capgo/capacitor-social-login` 9.0.3(2026-12-13, **MPL-2.0**, Android는 Credential Manager + `AuthorizationClient`로 `accessToken` 반환).
  임의 범위를 요청하려면 `MainActivity`를 고쳐 플러그인 인터페이스를 구현해야 한다(기본 `BridgeActivity`에서는 `scopes`가 거부됨).
  https://github.com/Cap-go/capacitor-social-login · https://www.npmjs.com/package/@capgo/capacitor-social-login
  이전 `@codetrix-studio/capacitor-google-auth`는 마지막 릴리스가 2024-05(Capacitor 6)라 조건에 맞지 않는다. 대안은 `AuthorizationClient`만 부르는 작은 자체 플러그인.
  MPL-2.0은 AGPL-3.0과 함께 배포할 수 있다(MPL 2.0 1.12·3.3: AGPL v3가 "Secondary License"). https://www.mozilla.org/en-US/MPL/2.0/ (법률 자문 아님)

**(b) 범위별 민감도·검증** (https://developers.google.com/workspace/sheets/api/scopes · https://developers.google.com/workspace/drive/api/guides/api-specific-auth)

| 범위 | 분류 | 앱 검증 |
|---|---|---|
| `drive.file` | 비민감(Google 권장) | 기본 OAuth 검증만 |
| `spreadsheets` | 민감 | 필요 |
| `spreadsheets.readonly` | **민감** | 필요 |
| `drive.readonly`·`drive` | 제한(restricted) | 별도 제한 범위 검증 |

- 민감 범위 검증: 홈페이지 도메인 소유 확인, 같은 도메인의 개인정보 처리방침, 동의 흐름을 보여 주는 시연 영상(비공개 YouTube), 범위별 사유서가 필요하다. 해당 문서에는 비용 언급이 없고, 제한 범위만 별도 검증 문서로 연결된다(보안 평가·비용은 **미확인**).
  https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification
- 검증 전 제한: 테스트 모드는 **테스트 사용자 100명**, 동의는 **7일 뒤 만료**. 운영 모드에서 검증 전 민감 범위는 "미검증 앱" 경고가 뜨고 **평생 100명** 상한(초기화 불가).
  https://support.google.com/cloud/answer/15549945
- 같은 도움말은 Personal/Internal 유형이나 Testing 상태에서는 검증이 필요 없다고 한다. https://support.google.com/cloud/answer/10311615

**(c) 가장 좁은 범위 조합**
- `drive.file`은 비민감이지만 문서상 "앱이 만들었거나 사용자가 앱에 공유(Picker 등)한 파일"만 다룬다. 다른 OAuth 클라이언트가 만든 파일에 대한 설명은 문서에 없다(**미확인**).
  PC는 사용자 본인의 데스크톱 클라이언트로 시트를 만들고 폰은 개발자 클라이언트를 쓰므로 폰이 그 시트를 자동으로 보지 못할 가능성이 크다 — 이 경로를 쓰려면 Google Picker 같은 파일 선택이 필요해 설계가 커진다.
- 그래서 **폰은 읽기만 하므로 `spreadsheets.readonly` 하나**가 가장 좁은 현실적 선택이다(민감 → 일반 공개 전 검증 필요). `drive.readonly`는 제한 범위라 쓰지 않는다.
- 부작용: Drive 목록 조회는 `drive` 계열 범위가 필요해 "MyStock" 시트를 이름으로 못 찾는다. **시트 주소(ID)를 PC 설정 화면에 보여 주고 폰에서 한 번 붙여 넣는** 방식으로 한다(5절 폰 쪽 "찾아"를 이렇게 바꾼다).

**갈림길 확인(작업 순서 1)**: 앱 검증이 필수로 나왔으므로 설계 "작업 순서"의 결정 — **Sheets(4번)를 화면 작업(7번) 뒤로 미루고, Sheets 없이 API 계좌만으로 먼저 출시** — 이 그대로 맞다.
새로 사용자가 정할 갈림길은 없다(검증 비용은 문서에 없어 확정 못 했으며, 검증 신청 시점에 확인).

### 3. 보안 저장 플러그인 (2절)

조건: 최근 1년 안 릴리스 · Keystore/Keychain · AGPL-3.0 호환 라이선스. 버전·날짜는 npm 레지스트리(https://registry.npmjs.org/<패키지>), 동작은 각 저장소 README.

| | `capacitor-secure-storage-plugin` | `@aparajita/capacitor-secure-storage` | `@capgo/capacitor-secure-storage` |
|---|---|---|---|
| 최신 | 0.15.0 (2026-12-01) | 8.0.1 (2026-09-23) | 9.0.3 (2026-12-19) |
| 라이선스 | MIT | MIT | MPL-2.0(AGPL 호환, 위 2절) |
| Capacitor | core `>=9.0.0` | 8 대상(README "Capacitor 8") | `^9.0.0` |
| Android | AndroidKeyStore + SharedPreferences, **자동 백업 주의사항을 README에 명시**(`allowBackup=false` 또는 규칙 제외) | AES-GCM 키를 Keystore에서, SharedPreferences 저장. 앱 삭제 시 데이터도 삭제 | Keystore AES-256-GCM, 전용 SharedPreferences, minSdk 24+ |
| iOS | Keychain, **iCloud 동기화 안 함**(README), 첫 잠금 해제 뒤 접근 | Keychain, iCloud Keychain 동기화 **선택 가능**(기본 끔) | Keychain, iCloud 동기화 선택 가능 |
| 저장소 | github.com/martinkasa/capacitor-secure-storage-plugin (별 217) | github.com/aparajita/capacitor-secure-storage (별 177) | github.com/Cap-go/capacitor-secure-storage (별 0, 신규) |

**선택: `capacitor-secure-storage-plugin`** — Capacitor 9 대응이 확인되고, 릴리스가 최근이며, 가장 오래된 저장소고, iCloud로 안 나가며(반목표 1), 자동 백업 함정을 문서로 알려 준다.
대안은 `@capgo/capacitor-secure-storage`(활발하지만 신규·MPL). `@aparajita`는 Capacitor 8 대상이라 제외. 모바일 골격(작업 6)에서 Android `allowBackup=false`를 반드시 함께 설정한다.
(Capacitor 최신 메이저는 소스 저장소 기준 9.x — https://github.com/ionic-team/capacitor)

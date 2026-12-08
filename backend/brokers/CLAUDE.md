# korea-broker-api — 증권사 Open API 라이브러리

`@ultracat/korea-broker-api`(MIT, npm 공개). 토스증권·한국투자증권·NH투자증권·키움·LS·DB·KB증권 Open API에서 계좌·보유종목·매매내역·시세·배당 원천 자료를
가져오는 TypeScript(CommonJS + `.d.ts`) 라이브러리. 런타임 의존성 0개(Node 내장 `fetch`·`node:crypto`), Node 22 이상.
이 파일은 지도와 여러 작업에 걸치는 함정만 둔다 — 상세는 `notes/`.

| 주제 | 노트 |
|---|---|
| 공통 모듈(캐시·리미터·토큰·`fetchWithTimeout`·`kstDate`)·토스증권·한국투자증권 국내·미국 | [notes/공통-토스-KIS.md](notes/공통-토스-KIS.md) |
| KB증권(앱키 = 계좌 하나, 어댑터 밖) | [notes/KB증권.md](notes/KB증권.md) |
| 키움·NH(모의투자 포함)·LS·DB(`xingFamily.ts`) | [notes/키움-NH-LS-DB.md](notes/키움-NH-LS-DB.md) |
| 공식 명세 감시·KIS 검증 묶음·응답 모양 기록·실서버 점검·자동 테스트 | [notes/명세감시.md](notes/명세감시.md) |

## ⚠ 이 폴더는 두 저장소에 똑같이 있다

공개 저장소 `ultracat/korea-broker-api`의 루트 = MyStock 저장소의 `backend/brokers/`(git subtree 양방향 동기화). MyStock은 이 라이브러리의 **테스트 애플리케이션**
(실키로 점검하는 곳)이다. 그래서:
- **쓰는 프로그램(MyStock 포함) 이야기를 이 폴더에 쓰지 않는다** — 주석·문서는 "쓰는 쪽"으로. `test/publicText.test.ts`가 앱 낱말을, `test/pathNeutral.test.ts`가
  `backend/brokers` 경로 표기를 막는다. 경로는 전부 패키지 루트 기준(`src/…`, `spec/…`).
- **공개 저장소다** — 실제 계좌번호·금액·보유 종목·실데이터 건수를 코드·주석·문서·테스트·**커밋 메시지**에 쓰지 않는다(동기화로 MyStock 커밋 메시지도 공개된다).
  예시는 가짜 값(`123-45-678901`). gitleaks(`.gitleaks.toml`)는 키 모양만 본다.
- 버전(`package.json` version)은 라이브러리 저장소가 정한다. 배포는 `v*` 태그 → `release.yml`(trusted publishing, provenance).

## 구조

```
src/        index.ts(공개 입구) util/index.ts(두 번째 입구 — kstDate·logRedact·fetchWithTimeout) config.ts(주입) registry.ts types.ts errors.ts
            tokenManager.ts responseCache.ts rateLimiter.ts responseShape.ts stores/(암호화·평문 파일 저장소) toss/ kis/ nh/ kiwoom/ ls/ db/ kb/
test/       node:test + tsx, 가짜 서버(실키 없음), helpers.ts(useMemoryBrokers)
spec/       공식 명세 스냅샷·watch.json·kis-catalog.json·<증권사>-live.json — MIT 대상 아님(NOTICE)
scripts/    spec-watch.cjs·kis-verify.cjs·lib/kis-catalog.cjs, live-check/(실서버 점검 — core·증권사별·cli), try/(체험 도구), verify.cjs·smoke-pack.cjs
docs/       usage.md(개발자 사용법 — 예시는 test/docsExamples.test.ts가 타입 검사)·try.md(내 키로 체험)
```

## 공개 API와 경계

- 입구는 `package.json` `exports`의 둘뿐: `@ultracat/korea-broker-api`(= `src/index.ts`)와 `/util`. 깊은 경로는 Node가 막는다(`ERR_PACKAGE_PATH_NOT_EXPORTED`).
- 증권사 이름은 두 방식 다 된다: `export * as toss from './toss'`(네임스페이스) **그리고** 평평하게(`fetchTossPrices`). 이름에 증권사 접두를 붙여 겹치지 않게 —
  겹치면 tsc가 TS2308로 알려 준다.
- 증권사별 `index.ts`는 **쓰는 쪽에 필요한 이름만** 내보낸다(넓히는 건 필요할 때).
- **테스트 전용 export 둘**(`resetBrokersConfigForTest`·`setNhMaxPagesForTest`)은 semver 보장 밖(README에 적혀 있다).
- 개발용 export 조건 `@ultracat/source`(→ `src/*.ts`): 이 폴더를 workspace로 쓰는 저장소의 테스트·타입 검사가 dist 대신 소스를 보게 한다. 배포본엔 `src`가 없어 무관.
- 0.x 동안 minor가 호환 깨짐을 뜻할 수 있다 — 공개 이름을 바꾸거나 빼면 CHANGELOG에 적는다.

## 주입 — `configureBrokers(deps)` (`src/config.ts`)

`BrokerDeps` = `credentials`(`get` 비동기, `has` 동기 — `isConfigured()`가 동기) + `secretStore(fileName)`(토큰 — async `read`/`write`, `remove`) +
`cacheStore(fileName, initial)`(다시 받으면 되는 캐시 — 동기, 손상 시 비운 채로). 인스턴스 기반으로 다시 짜지 않았다 — **모듈 단위 전역 설정**이라 한 프로세스에서
계정 둘을 동시에 못 쓰고, 패키지 사본이 둘 생기면 설정이 갈린다.
- ⚠ 설정 전에 증권사 함수를 부르면 `BrokersNotConfiguredError`. `brokerDeps()`는 **함수 안에서** 부른다(모듈 로드 시점엔 설정 전).
- ⚠ **토큰 파일 이름 `<증권사>-token.json`(`tokenFileName(broker)`)과 저장 형식을 바꾸지 않는다** — 쓰는 쪽의 저장된 토큰을 못 읽으면 재발급이 일어나고,
  토스는 계정당 토큰 1개(다른 연결이 끊김)·KIS는 하루 1회 발급 제한(`EGW00133`)·NH는 재발급마다 계좌주에게 보안 알림.
- 바로 쓰는 저장소: `createEncryptedFileStore({ dir, key })`(AES-256-GCM, 파일 0600·폴더 0700, 원자적 쓰기, 키 32바이트 — 틀리면 오류, 복호화 실패는 "토큰 없음" + 경고)와
  `createPlainFileStore({ dir })`(평문 — 테스트·개발용, `cacheStore`도). `src/stores/`.

## ⚠ 여러 작업에 걸치는 함정

- 새 외부 요청은 `fetch` 대신 **`fetchWithTimeout`**. 응답을 로그에 남길 땐 **`shapeForLog`/`redactText`**(원문에 계좌번호가 섞일 수 있다).
- 한국 날짜는 **`util/kstDate.ts`에서만** — `getDate`/`getDay`·인라인 `+9*3600_000` 금지.
- 토큰은 전부 **`createTokenManager`**(동시 발급 공유, 한 번만 재시도, 키 변경 감지). `withCache` 키는 **`'<증권사>:'`로 시작**. 실패·일부 성공을 긴 TTL로 캐시하지 말 것.
- 토스 금액·수량·비율은 **문자열** — 클라이언트 경계에서 `toNum()`/`parsePrice()`. KIS는 **`msg_cd` 검사가 `res.ok`보다 먼저**(속도 제한을 HTTP 500으로도 보냄).
- 연속조회는 같은 커서 반복·페이지 상한(200)에서 **던진다**(토스·KIS·NH·키움) — 잘린 목록을 정상 결과처럼 돌려주지 않게.
- 토스 일봉은 **`adjusted=false`**(실제 거래 가격).
- `removeComments: true` — npm 산출물에 주석이 실리지 않는다(주석에도 실데이터를 쓰지 않는 건 그대로). 빌드는 `dist`를 먼저 지운다(낡은 파일이 배포되지 않게).
- TypeScript는 **정확히 고정**(지금 6.0.3) — 같은 소스·같은 버전이면 같은 `dist`(MyStock 릴리스 관문이 npm 배포본과 바이트 비교한다). 7.0은 `typescript-eslint` 미지원.
- 생성물(`*Spec.gen.ts`·`liveFields.gen.ts`)은 손으로 고치지 않는다 — `npm run spec:types`, CI가 `git diff`로 확인.
- 증권사 API 필드·엔드포인트는 **공식 문서로 확인**한다 — 추측하지 않는다. 공식 Python 라이브러리를 들이지 않는다(`notes/명세감시.md`).

## 새 증권사·새 API

1. `src/<증권사>/`에 클라이언트·어댑터(`BrokerAdapter`, `src/types.ts`) — `createTokenManager`·`withCache`·`fetchWithTimeout`·`brokerDeps()`.
2. `src/registry.ts`에 등록, `ApiBrokerId`에 추가. `src/credentialFields.ts`에 자격증명 필드.
3. `src/<증권사>/index.ts`에 내보낼 이름, `src/index.ts`에 `export * as <증권사>`와 `export *`.
4. 쓰는 API를 `spec/watch.json`에 한 줄 + `npm run spec:update`(`test/specCoverage.test.ts`가 검사).
5. 실서버 점검 `scripts/live-check/<증권사>.cjs`(`run(ctx)`, `ctx.require('<증권사>/<파일>')`) + `package.json` `check:<증권사>`.
6. README의 지원 증권사 표·CHANGELOG.

## 명령

`npm run verify`(PR 전에 — build·lint·typecheck:test·test + `audit:public --auto-only` + `smoke:pack`), `smoke:pack`(배포본을 빈 프로젝트에 설치해 확인),
`try -- <증권사>`(개발자가 자기 키로 체험 — `scripts/try/`, npm 패키지에 안 들어감, `docs/try.md`), `spec:check|update|types`, `kis:verify|catalog|types|record`,
`check:<증권사>`(실서버 — 실키·토큰 주의, `notes/명세감시.md`), `audit:public`(공개 전 점검).

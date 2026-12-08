# 증권사 연동 라이브러리 npm 공개 배포 — 설계 (2026-12-08)

## 의도와 이유

MyStock의 증권사 연동 코드(`backend/brokers/` — 토스·KIS·NH·키움·LS·DB·KB Open API 클라이언트·어댑터)를 **MIT 라이선스의 공개 npm
패키지 `@ultracat/korea-broker-api`** 로 떼어내, **ultracat 계정의 새 공개 GitHub 저장소**에서 관리한다. 다른 앱·CLI·스크립트(남의 것 포함)가
한국 증권사 Open API를 쓸 수 있게 하는 것이 목적이고, MyStock은 그 패키지의 **첫 사용자**가 된다.

2026-11-30 "경계 정리"(`docs/superpowers/specs/2026-11-30-brokers-boundary-design.md`)로 위치·의존 방향·주입(`configureBrokers`)은 이미
패키지 모양이고, 2026-12-08 PR #45(`dfb40db`)로 Express 의존도 뺐다. 이번 일은 **떼어내기 · 공개 · 배포 자동화 · 앱 전환**이다.

## 사용자가 정한 것

- **원본은 새 저장소**(안 A): 라이브러리 소스는 `github.com/ultracat/korea-broker-api`(공개)에만 있고, MyStock은 npm에 배포된 버전을
  일반 의존성(`"@ultracat/korea-broker-api": "^0.x"`)으로 받아 쓴다. MyStock 안의 `backend/brokers/`는 없어진다.
- **패키지 이름** `@ultracat/korea-broker-api`(npm 계정 `ultracat`의 scope, 이름 비어 있음 확인 2026-12-08).
- **라이선스 MIT**(라이브러리만). MyStock 앱은 AGPL-3.0 + 상업 이중 그대로, `LICENSE` 원문도 그대로.
  저작권: 저장소 커밋은 전부 소유자 본인(외부 기여 코드 없음, 봇 커밋만) — 소유자가 재허락할 수 있다.

## 목표

1. 새 공개 저장소에 라이브러리 소스·테스트·공식 명세 감시를 옮기고, 거기서 빌드·테스트·CI가 독립적으로 돈다.
2. `@ultracat/korea-broker-api@0.1.0`을 npm에 공개 배포한다. 이후 배포는 GitHub Actions + **trusted publishing(OIDC, provenance)**.
3. MyStock이 npm 패키지로 전환한다 — **사용자에게 보이는 동작 변화 없음**, 개발(`npm run dev`)·패키징본 둘 다 정상.
4. 두 저장소의 문서(README·CLAUDE.md·notes·CHANGELOG)를 새 구조에 맞춘다.

## 비목표

- API 재설계(인스턴스 기반 `new TossClient(creds)` 식, 이름 정리) — 지금의 모듈 함수 + `configureBrokers` 그대로 0.x로 낸다.
- ESM/CJS 이중 빌드 — CommonJS + `.d.ts` 하나(ESM 쪽에서도 `import`로 쓸 수 있다).
- 브라우저 지원, 새 증권사·새 기능, 버그 수정(떼어내기에 꼭 필요한 것 외).
- 예전 git 이력 옮기기 — 새 저장소는 **이력 없이 새로 시작**한다(2026-11-26 계좌번호 유출 같은 것이 따라올 여지를 없앤다).
- 배당 DB 쓰기·계좌 별칭·CSV 전용 증권사 같은 앱 쪽 코드(`backend/src/dividendSync/` 등)를 라이브러리로 옮기기.

## 안티 목표 (기술적으로 동작해도 실패)

- **실데이터·주석이 npm에 올라간다** — npm은 72시간 뒤 삭제 불가, 같은 버전 번호 재사용 불가. 저장소 공개도 같다. **되돌릴 수 없으므로 공개 전 점검이 이 일의 핵심이다.**
- **사용자가 업데이트 뒤 재로그인·토큰 재발급을 겪는다** — 토큰·캐시 파일 이름·위치·암호화 형식은 앱이 주입하는 저장소가 정하고, 라이브러리의
  `tokenFileName(broker)` 등 파일 이름 규칙은 **바이트 단위로 그대로**. 토스는 계정당 토큰 1개, KIS는 하루 발급 제한, NH는 재발급마다 보안 알림.
- **패키징본에서만 깨진다** — dev는 되는데 `app.asar`에 패키지가 빠지거나, `npm link` 심볼릭 링크가 패키징에 들어가는 경우.
- 장기 토큰을 저장소 비밀값에 넣어 배포한다(2027-01 무렵 npm이 2FA 우회 토큰의 직접 배포를 막는다 — 처음부터 OIDC).

## 제약

- 빌드는 `tsc` 하나(번들러 없음), `module: Node16` → CommonJS 출력. `removeComments: true` 유지(2026-11-26 유출 대응 — npm 산출물에도 주석 없음).
- 런타임 의존성 0개(Node 내장 `fetch`·`node:crypto`만). `@types/node`는 devDependency, tsconfig `"types": ["node"]` 명시(PR #45 참고).
- Node 지원 범위: `engines.node ">=22"`(Node 20은 2026-04 EOL). CI는 22·24.
- MyStock 쪽 제약은 그대로: 백엔드는 Electron 메인 프로세스 안, 새 런타임 의존성은 **루트 `package.json`에도 같은 버전**(electron-builder 패키징 대상),
  커밋 작성자는 소유자만(Claude 공동작성자 트레일러 없음), 공개 텍스트에 실데이터 금지.
- 라이브러리는 **모듈 단위 싱글턴 설정**(`configureBrokers`) — 한 프로세스에 패키지 사본이 둘 생기면(중복 설치) 설정이 갈린다. MyStock에서 한 사본만 설치되게.

## 접근 (고려한 것과 선택)

| 안 | 내용 | 득실 |
|---|---|---|
| **A. 새 저장소가 원본, 앱은 npm 버전 사용 (선택)** | 라이브러리는 `korea-broker-api` 저장소에만, MyStock은 일반 의존성 | 원본 하나·공개 이슈/PR을 그 자리에서 처리·electron-builder `files` 함정 소멸. 대신 증권사 수정이 "라이브러리 릴리스 → 앱 버전 올림" 두 단계(개발 중엔 `npm link`로 완화) |
| B. 모노레포가 원본, 공개 저장소는 미러 | `git subtree split`으로 밀어 넣고 거기서 배포 | 앱 개발 흐름 그대로. 공개 PR을 되가져와야 하고 AGPL 저장소 안 MIT 폴더가 헷갈림 |
| C. git submodule | MyStock이 라이브러리 저장소를 하위 모듈로 | 클론·업데이트 절차가 번거롭고 CI·패키징 설정이 늘어 제외 |

사용자가 **A**를 골랐다(2026-12-08).

## 결정된 내용

### 1. 새 저장소 `ultracat/korea-broker-api` 구성

```
korea-broker-api/
  package.json        name @ultracat/korea-broker-api, version 0.1.0, license MIT, type 없음(CJS), engines node >=22,
                      main dist/index.js, types dist/index.d.ts,
                      exports { ".": dist/index, "./util": dist/util/index, "./package.json": "./package.json" },
                      files ["dist"], repository/homepage/bugs, author "ultracat"(이메일 없음), publishConfig { access: public }
                      (provenance는 넣지 않는다 — 로컬 첫 배포가 실패한다. release.yml이 `--provenance`를 붙인다)
  tsconfig.json       emit(outDir dist, rootDir src, declaration, removeComments, types [node], strict) — 지금 backend/tsconfig 설정을 이어받음
  tsconfig.test.json  테스트 타입 검사(noEmit)
  src/                ← backend/brokers/src 그대로(생성물 *Spec.gen.ts·liveFields.gen.ts 포함)
  test/               ← backend/brokers/test 그대로(fixtures·helpers.ts)
  spec/               ← backend/brokers/spec 그대로(watch.json·kis-catalog.json·snapshots/)
  scripts/            ← spec-watch.cjs, kis-verify.cjs, lib/kis-catalog.cjs (경로만 새 구조로)
  .github/workflows/  ci.yml(build·lint·typecheck:test·test·npm audit·gitleaks, Node 22·24) · spec-watch.yml(매주 명세 업데이트 PR) ·
                      release.yml(v* 태그 → 테스트 → npm publish, OIDC)
  .github/dependabot.yml, .github/CODEOWNERS, .github/rulesets/*.json(main·v* 태그 — MyStock과 같은 규칙)
  eslint.config.mjs   MyStock 규칙 중 라이브러리에 해당하는 것만(await 누락·Promise 조건)
  .gitleaks.toml      MyStock 것 이어받음
  LICENSE             MIT, Copyright (c) 2026 ChangWoo Lee (MyStock README·build.copyright와 같은 표기)
  README.md           한국어 본문 + 맨 위 짧은 영어 소개. 설치·configureBrokers 예시(가짜 값)·지원 증권사와 검증 상태(키움·LS·DB 실키 미확인,
                      NH·KIS 해외 실데이터 미검증)·Rate limit·토큰 주의(토스 1개·KIS 하루 제한·NH 알림)·면책(투자 조언 아님, 비공식)
  CHANGELOG.md
  CLAUDE.md + AGENTS.md(심볼릭 링크) + notes/   — 사용자 전역 규칙(새 코드 프로젝트는 CLAUDE.md 계층 + AGENTS.md 심링크)
```

- 소스·테스트 **코드**는 옮기기만 한다 — 경로·import만 바뀐다(`backend/brokers/` 접두가 빠짐).
- **주석은 정리하고 옮긴다**(사용자 결정 2026-12-08). 앱을 가리키는 문장(약 54곳 — `backend/src/…`·`brokerSetup`·`live-check`·`dividendSync/`·
  "MyStock" 등)은 라이브러리 기준("쓰는 쪽(앱)이 …", "`configureBrokers`로 넣어 준 저장소가 …")으로 바꾸고, 내부 사정(2026-11-26 계좌번호 유출
  경위 등 사고 이력)은 뺀다. **"왜 이렇게 했나"**(토스 토큰 1개·KIS 발급 제한·시간 초과·페이지 상한 등 증권사 지식)는 남긴다.
  주석만 바꾸고 코드 동작은 바꾸지 않는다 — 정리 전후 테스트 개수·결과가 같아야 한다.
- 지금 `backend/brokers/CLAUDE.md`와 `backend/notes/`의 증권사 노트(`증권사-어댑터.md`·`KB증권.md`·`키움-NH-LS-DB.md`·`검증-명세감시-테스트.md`) 중
  **증권사 API 지식**은 새 저장소 `CLAUDE.md`·`notes/`로, **앱 쪽(라우트·동기화·저장소)** 은 MyStock에 남긴다.
- 외부 기여: MIT라 CLA 없이 받는다(들어오는 라이선스 = 나가는 라이선스). PR 템플릿·CONTRIBUTING은 짧게.

### 2. 공개 API (0.1.0)

지금의 두 입구를 그대로 낸다: **`@ultracat/korea-broker-api`**(= `src/index.ts`) 와 **`@ultracat/korea-broker-api/util`**(= `src/util/index.ts`).
`exports`가 그 밖의 깊은 경로를 막는다 — 지금 린트로 강제하던 경계를 Node가 강제하게 된다.
테스트 전용 export(`resetBrokersConfigForTest`·`setNhMaxPagesForTest`)는 MyStock 앱 테스트(`brokerStorage.test.ts`·`nhDividendSync.test.ts`)가 쓰므로
남기고, README에 "테스트 전용, semver 보장 밖"으로 적는다. 0.x 동안은 minor가 호환 깨짐을 뜻한다.

### 3. 실서버 점검(`check:*`)과 응답 모양 기록은 MyStock에 남는다

`scripts/*-live-check.cjs`는 **앱의 자격증명(Electron safeStorage)·토큰 저장소를 그대로 쓰고**, 앱 모듈(`tossMonthlyClose`·`upcomingDividends`·
`secretJsonStore`)도 함께 점검한다. 라이브러리 저장소로 옮기면 별도 토큰을 새로 발급해야 하고, 그러면 토스 앱 토큰이 끊기고 KIS 하루 발급 제한·NH
보안 알림에 걸린다 → **MyStock에 남긴다**.
- 라이브러리 내부 파일(`kis/kisClient.js`·`responseShape.js` 등)은 `exports` 때문에 패키지 이름으로는 못 가져온다. 점검 스크립트는 지금처럼
  "경계 밖 개발 도구" 예외로 **패키지 설치 폴더의 절대 경로로 require**한다(`path.dirname(require.resolve('@ultracat/korea-broker-api'))` 기준 `dist/…`).
  `scriptDistPaths.test.ts`(다시 씀, 아래)가 그 경로들이 설치된 패키지에 실제 있는지 검사한다.
- `--record`(응답 모양 기록 — 필드 이름·값 형태만, 값 없음)는 결과를 **라이브러리 저장소 로컬 클론의 `spec/snapshots/<증권사>-live.json`** 에 쓴다.
  위치는 환경변수 `KOREA_BROKER_API_DIR`(**기본값 없음** — MyStock은 worktree 등 여러 곳에 있을 수 있어 상대 경로가 틀린다), 없으면 기록을
  거부하고 안내. 이후 라이브러리 저장소에서 `spec:types` → 커밋·PR.
- 점검은 **설치된 패키지의 `dist`** 를 본다. 아직 배포 전인 라이브러리 변경을 실서버로 확인하려면 `npm link` 상태에서 돌린다(7번 개발 절차와 같음).
- `nh-live-check.cjs`처럼 `path.join(DIST, 'brokers/src/…')`를 직접 쓰는 곳도 `ctx.require`와 같은 해석 함수 하나로 모은다.
- `backend/test/scriptDistPaths.test.ts`는 지금 소스(`backend/brokers/src/x.ts`) 기준 검사라 그대로 못 쓴다 → **설치된 패키지 `dist/` 기준으로 다시 쓴다**.

### 4. 공식 명세 감시는 라이브러리 저장소로

`spec:check/update/types`, `kis:verify/catalog/types`와 생성 타입(`*Spec.gen.ts`, `liveFields.gen.ts`), CI의 "생성물이 스냅샷과 같은지"
(`git diff --exit-code`) 검사, 매주 `spec-watch.yml`은 전부 새 저장소로 간다(자격증명 불필요한 공개 명세만 받는다). MyStock의 `spec-watch.yml`과
`ci.yml`의 명세 단계, 루트 `package.json`의 `spec:*`·`kis:verify|catalog|types` 스크립트는 지운다(`kis:record`·`check:*`는 3번대로 남김).

### 5. 공개 전 점검 (첫 push·첫 publish 전에 반드시, 결과를 사용자에게 보고)

1. `gitleaks detect`(작업 트리 전체, `.gitleaks.toml`) — 키·토큰 모양.
2. 개인 정보 정규식 검사 — 10자리 이상 숫자열·계좌번호 모양(`\d{3}-\d{2}-\d{6}` 등)·이메일·전화번호를 `src/ test/ spec/ README` 전체에서 찾아
   **한 줄씩 사람이 판정**(공식 문서 예시값·가짜 값인지). 대상 특히 `test/fixtures/*`, `spec/snapshots/*-live.json`(값이 정말 없는지), 테스트 안의 예시값.
3. `npm run build` 후 `dist/`에 주석이 없는지(`removeComments`), `npm pack --dry-run`으로 올라갈 파일 목록이 `dist/**`·`package.json`·`README`·`LICENSE`·`CHANGELOG`뿐인지.
4. 주석 정리 확인 — `MyStock`·`backend/src`·`brokerSetup`·`live-check`·`dividendSync`·`유출` 같은 앱·사고 이력 낱말이 `src/ test/`에 남지 않았는지 검색.
5. 소유자 이메일 등 개인 정보가 `package.json`(`author`)에 들어가지 않게 — `author`는 `ultracat`(이름만)으로, 이메일 넣지 않음.

### 6. 저장소 만들기·첫 배포 — 소유자 확인을 받는 단계

되돌릴 수 없는 공개 행위라 **각각 실행 직전에 사용자에게 확인**한다.
1. 로컬 `~/work/korea-broker-api`(MyStock 메인 체크아웃 `~/work/MyStock-API` 옆)에 새 저장소(`git init`, 첫 커밋 작성자 소유자) — 5번 점검 통과 후.
2. `gh repo create ultracat/korea-broker-api --public` + push + 보호 규칙(rulesets)·비밀값 스캔 push 차단·Dependabot·비공개 취약점 신고 설정.
3. 첫 배포 `0.1.0`: **사용자가 직접** `npm login` → `npm publish --access public`(2FA 코드 입력, provenance 없음 — trusted publisher는 패키지가
   npm에 있어야 등록할 수 있어서 첫 버전만 로컬). Claude는 명령과 확인할 것만 안내.
4. npmjs.com 패키지 설정에서 trusted publisher 등록(저장소 `ultracat/korea-broker-api`, 워크플로 `release.yml`) — 사용자가 브라우저에서.
   이후 배포는 `npm version <patch|minor>` → 태그 push → `release.yml`(테스트 통과 시 `npm publish --provenance`). 정식 2FA 승인이 필요한 staged 방식이
   기본이 되면 그 단계도 문서화.

### 7. MyStock 전환 (별도 브랜치 → PR)

- 의존성: `backend/package.json`·`electron/package.json`·**루트 `package.json`**에 `"@ultracat/korea-broker-api": "^0.1.0"`.
- import 교체: `../brokers/src`·`../../brokers/src` → `@ultracat/korea-broker-api`, `…/brokers/src/util` → `@ultracat/korea-broker-api/util`,
  `electron/src/redact.ts`의 `@mystock/backend/dist/brokers/src/util` → `@ultracat/korea-broker-api/util`.
- 지움: `backend/brokers/` 전체, `backend/tsconfig.json` `include`의 `brokers/src`, `backend/tsconfig.test.json`의 `brokers/src`·`brokers/test`(와 그 때문에 둔 설정이면 같이), `backend/package.json` `build`의 `tsc -p brokers/tsconfig.json`,
  `test`의 `brokers/test/*.test.ts`, `eslint.config.mjs`의 `files`에 든 `backend/brokers/src/**`·brokers 테스트 블록·brokers 경계 블록(→ 대신 `@ultracat/korea-broker-api/*` 깊은 경로 금지 규칙 하나 — `exports`가
  막지만 오류 메시지를 친절하게), `scripts/spec-watch.cjs`·`kis-verify.cjs`·`lib/kis-catalog.cjs`, `spec-watch.yml`, `ci.yml` 명세 단계.
- 남김·고침: `scripts/lib/live-check.cjs`·`*-live-check.cjs`의 `requireDist('brokers/src/…')` → 3번의 설치 폴더 기준 경로, `--record` 출력 위치,
  `scriptDistPaths.test.ts`(3번대로 다시 씀), `electron/test/redact.test.ts`(dist 경로 전제).
- **개발 중 라이브러리를 같이 고칠 때**: `npm link`(라이브러리 저장소에서 `npm link`, MyStock에서 `npm link @ultracat/korea-broker-api`) +
  라이브러리 쪽 `tsc -w`. `npm run dev`의 자동 재시작은 MyStock `backend/src`만 본다(라이브러리 변경은 다시 띄워야 반영) — 문서에 적는다.
  **커밋·패키징 전엔 링크를 풀고 `npm install`**(심볼릭 링크가 `package-lock.json`·패키징본에 들어가지 않게).
- 검증: `npm run build`·`lint`·`typecheck:test`·`npm test` + **`npm run package:mac`으로 만든 앱을 띄워** 보유·배당·시세 화면이 지금과 같은지,
  토큰 재발급이 일어나지 않는지(토스 재로그인 없음) 확인. Electron 메이저·Node 맞춤 규칙은 그대로.
- 문서: 루트 `CLAUDE.md`(어디를 읽나 표·브로커 확장 포인트 → "라이브러리 저장소에서"), `backend/CLAUDE.md`, 노트 정리, `README.md`
  (아키텍처·라이선스 절: 증권사 연동은 MIT 라이브러리 `@ultracat/korea-broker-api`), `CHANGELOG.md`. 사용자 매뉴얼은 동작이 안 바뀌므로 그대로.

### 8. 진행 순서

1. 라이브러리 저장소 로컬 구성(1·2·4번) — 빌드·테스트가 MyStock과 같은 개수로 통과.
2. 공개 전 점검(5번) → 결과 보고.
3. 저장소 공개·첫 배포·trusted publisher(6번) — 각 단계 사용자 확인.
4. MyStock 전환 PR(7번) — npm에 실제로 배포된 `0.1.0`을 받아서. 머지 후 다음 앱 릴리스에 포함.

## 빌더에게 맡기는 것

- 새 저장소 `CLAUDE.md`·`notes/` 문장과 나누는 경계(증권사 지식 vs 앱), README 세부 구성.
- ESLint 규칙을 어디까지 가져갈지(목적: await 누락·Promise 조건 — 스타일 규칙 아님).
- `release.yml` 세부(태그 형식 `v*`, 테스트 재실행 여부), Dependabot 그룹 설정.
- 공개 전 점검 정규식의 정확한 모양(목적: 계좌번호·금액·이메일·전화번호 놓치지 않기, 오탐은 사람이 판정).

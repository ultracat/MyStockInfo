# 증권사 연동 라이브러리 npm 공개 배포 — 설계 (2026-12-08)

## 의도와 이유

MyStock의 증권사 연동 코드(`backend/brokers/` — 토스·KIS·NH·키움·LS·DB·KB Open API 클라이언트·어댑터)를 **MIT 라이선스의 공개 npm
패키지 `@ultracat/korea-broker-api`** 로 내고, **ultracat 계정의 새 공개 GitHub 저장소**에서도 관리한다. 다른 앱·CLI·스크립트(남의 것 포함)가
한국 증권사 Open API를 쓸 수 있게 하는 것이 목적이다.

**두 저장소는 각각 독립적으로 유지하고, 라이브러리 소스는 항상 같게 둔다**(사용자 결정 2026-12-08). MyStock은 라이브러리의 **테스트 애플리케이션**
(실제 키로 점검하는 곳)이고, 라이브러리 저장소는 외부 기여·npm 배포의 자리다. 변경은 어느 쪽에서든 생길 수 있고 서로 받아들인다 —
MyStock에서 고친 것은 라이브러리에 PR로, 라이브러리에 들어온 것은 MyStock이 받아 실전 점검한다(win-win).

2026-11-30 "경계 정리"(`docs/superpowers/specs/2026-11-30-brokers-boundary-design.md`)로 위치·의존 방향·주입(`configureBrokers`)은 이미
패키지 모양이고, 2026-12-08 PR #45(`dfb40db`)로 Express 의존도 뺐다.

## 사용자가 정한 것 (2026-12-08)

- **양방향 동기화**: MyStock `backend/brokers/` = 라이브러리 저장소 루트, 내용은 항상 같다. 한쪽 변경은 다른 쪽에 PR로 옮긴다.
- **MyStock 빌드는 항상 소스에서**, 대신 **릴리스 관문**: MyStock 릴리스는 `backend/brokers`가 라이브러리 `main`과 같고, 그 버전이 npm에 배포돼 있으며,
  소스 빌드 `dist`가 npm 배포본 `dist`와 바이트 단위로 같을 때만 나간다(6번). ("릴리스만 npm 레지스트리 버전 사용" 안 대신 — 테스트한 코드와
  출시 코드가 갈리고 의존성 구성이 두 벌이 되는 문제를 피하면서 같은 보장을 얻는다.)
- **실서버 점검은 양쪽에** — 점검 본체는 라이브러리(공유 트리)에 두고 자격증명·저장소를 밖에서 받는다(5번).
- **패키지 이름** `@ultracat/korea-broker-api`(npm 계정 `ultracat`의 scope, 이름 비어 있음 확인). 저장소 `ultracat/korea-broker-api`(공개).
- **라이선스 MIT**(라이브러리만). MyStock 앱은 AGPL-3.0 + 상업 이중 그대로, 루트 `LICENSE` 원문도 그대로. `backend/brokers/`에는 라이브러리의
  MIT `LICENSE`가 같이 들어간다(폴더 단위 라이선스). 저작권: 저장소 커밋은 전부 소유자 본인(외부 기여 코드 없음, 봇 커밋만) — 소유자가 재허락할 수 있다.
- **주석은 정리하고 옮긴다** — 라이브러리 기준 문장으로, 사고 이력 등 내부 사정은 뺀다(MyStock 사본도 같은 정리본이 된다).
- **명세 사본은 저장소에 두되 MIT 대상에서 뺀다**(1번 "명세 사본의 권리").
- **토큰 암호화 저장소를 0.1.0에 넣는다**(9번).

## 목표

1. 새 공개 저장소에서 라이브러리가 독립적으로 빌드·테스트·CI·명세 감시·실서버 점검을 돈다.
2. `@ultracat/korea-broker-api@0.1.0`을 npm에 공개 배포한다. 이후 배포는 GitHub Actions + **trusted publishing(OIDC, provenance)**.
3. MyStock이 같은 소스를 **workspace 패키지로, 패키지 이름·공개 입구로** 쓴다 — 외부 사용자와 같은 모양으로 쓰므로 `exports`·타입이 실제로 검증된다.
   **사용자에게 보이는 동작 변화 없음**, 개발(`npm run dev`)·패키징본 둘 다 정상.
4. 양방향 동기화 절차, "두 쪽이 같은가" 확인, 릴리스 관문이 있다.
5. 두 저장소의 문서(README·CLAUDE.md·notes·CHANGELOG)를 새 구조에 맞춘다.

## 비목표

- (예외 하나) 9번 암호화 저장소 말고는 새 기능·API 재설계(인스턴스 기반 `new TossClient(creds)` 식)·버그 수정 없음 — 모듈 함수 + `configureBrokers` 그대로 0.x로 낸다.
- ESM/CJS 이중 빌드 — CommonJS + `.d.ts` 하나. 브라우저 지원.
- 예전 git 이력 공개 — 라이브러리 저장소는 **이력 없이 새로 시작**하고, MyStock은 `subtree add --squash`로 이어 붙여 예전 이력이 넘어가지 않게 한다.
- 배당 DB 쓰기·계좌 별칭·CSV 전용 증권사 같은 앱 쪽 코드(`backend/src/dividendSync/` 등)를 라이브러리로 옮기기.

## 안티 목표 (기술적으로 동작해도 실패)

- **실데이터·주석이 npm·공개 저장소에 올라간다** — npm은 72시간 뒤 삭제 불가·같은 버전 번호 재사용 불가, 공개 저장소 이력도 사실상 영구.
  **되돌릴 수 없으므로 공개 전 점검이 이 일의 핵심이다.** 동기화로 MyStock 커밋이 라이브러리로 갈 때 **커밋 메시지도 공개된다**.
- **사용자가 업데이트 뒤 재로그인·토큰 재발급을 겪는다** — MyStock의 토큰 저장소(Electron safeStorage, `<브로커>-token.json`)와 형식은 그대로.
  토스는 계정당 토큰 1개, KIS는 하루 발급 제한, NH는 재발급마다 보안 알림.
- **패키징본에서만 깨진다** — workspace 패키지(심볼릭 링크)가 `app.asar`에 빠지거나 링크째 들어가는 경우.
- **두 쪽 소스가 조용히 갈라진 채 앱이 출시된다** — 릴리스 관문이 막아야 한다.
- 장기 토큰을 저장소 비밀값에 넣어 배포한다(2027-01 무렵 npm이 2FA 우회 토큰의 직접 배포를 막는다 — 처음부터 OIDC).

## 제약

- 빌드는 `tsc` 하나(번들러 없음), `module: Node16` → CommonJS 출력. `removeComments: true` 유지(npm 산출물·설치 파일에 주석 없음).
  **같은 소스·같은 TypeScript 버전이면 같은 `dist`가 나와야 한다**(릴리스 관문의 바이트 비교 전제) — 지금 MyStock은 `~6.0.3`(패치 자동 상승)이라
  양쪽 TypeScript를 **같은 버전으로 정확히 고정**한다(`6.0.x` 정확한 값). 올릴 땐 양쪽 같이(동기화로).
- **공유 트리 안의 경로는 전부 패키지 루트 기준**(`spec/snapshots/…`, `src/…`) — 지금 생성 파일 8개 머리말과 스크립트에 `backend/brokers/…`가
  박혀 있어 라이브러리 저장소에선 틀린다. 생성기 출력·주석·스크립트 경로를 루트 기준으로 바꾼다. 명령 이름(`spec:*`·`kis:*`·`check:*`)은 양쪽이 같고,
  MyStock 루트 스크립트는 `--workspace backend/brokers`로 넘긴다.
- 런타임 의존성 0개(Node 내장 `fetch`·`node:crypto`만). `@types/node`는 devDependency, tsconfig `"types": ["node"]` 명시(PR #45).
- Node 지원 범위: `engines.node ">=22"`(Node 20은 2026-04 EOL). 라이브러리 CI는 22·24. MyStock은 Electron 번들 Node(24).
- MyStock 쪽 제약 그대로: 백엔드는 Electron 메인 프로세스 안, 커밋 작성자는 소유자만(Claude 공동작성자 트레일러 없음), 공개 텍스트에 실데이터 금지.
- 라이브러리는 **모듈 단위 전역 설정**(`configureBrokers`, 다시 부르면 마지막 값) — 한 프로세스에 패키지 사본이 둘 생기면 설정이 갈린다. MyStock에선 workspace 하나.

## 접근 (고려한 것과 선택)

| 안 | 내용 | 득실 |
|---|---|---|
| A. 새 저장소가 원본, MyStock은 npm 버전 사용 | MyStock에서 brokers를 지우고 레지스트리 버전에 의존 | 원본 하나. 하지만 MyStock에서 바로 고쳐 실키로 점검하기 어렵고(릴리스→버전 올림), 테스트 앱 역할이 약하다 |
| B. MyStock이 원본, 라이브러리는 단방향 미러 | `subtree split`으로 밀어내기만 | 앱 흐름 그대로. 라이브러리 쪽 외부 기여가 MyStock으로 돌아오지 않는다 |
| **C. 양방향 동기화 — 두 저장소 독립, 소스는 같게 (선택)** | `backend/brokers/` ⇄ 라이브러리 루트를 `git subtree push/pull`로 PR 주고받기 + 릴리스 관문 | 양쪽에서 고치고 서로 받아들인다. MyStock이 실키 테스트 앱. 대신 동기화 절차·관문이 필요하고, MyStock 안에 MIT 폴더가 생긴다 |

사용자가 처음엔 A를 골랐다가 **C로 바꿨다**. 동기화 수단은 `git subtree`(빌더 판단 — 3번). C 안에서 "dev는 소스, 릴리스는 npm 레지스트리 버전"도
검토했으나 위 이유로 **릴리스 관문**을 골랐다(사용자 결정).

## 결정된 내용

### 1. 라이브러리 저장소 구성 (= MyStock `backend/brokers/`)

```
korea-broker-api/                    (MyStock에서는 backend/brokers/)
  package.json        name @ultracat/korea-broker-api, version 0.1.0, license MIT, type 없음(CJS), engines node >=22,
                      main dist/index.js, types dist/index.d.ts,
                      exports { ".": {"@ultracat/source": src/index.ts, types, default}, "./util": {"@ultracat/source": …, types, default},
                                "./package.json": "./package.json" }  — `@ultracat/source` 조건은 4번(MyStock 테스트가 소스를 직접 보게)
                      files ["dist"], repository.url https://github.com/ultracat/korea-broker-api, homepage/bugs,
                      author "ultracat"(이메일 없음), publishConfig { access: public }
                      (provenance는 넣지 않는다 — 로컬 첫 배포가 실패한다. release.yml이 `--provenance`를 붙인다)
  tsconfig.json       emit(outDir dist, rootDir src, declaration, removeComments, types [node], strict)
                      ※ 지금 `backend/brokers/`엔 package.json이 없고 tsconfig는 경계 검사 전용(noEmit) — 둘 다 **새로 만드는 작업**이다(옮기기 아님)
  tsconfig.test.json  테스트 타입 검사(noEmit)
  src/  test/  spec/  ← 지금 그대로(코드는 옮기기만, 주석은 정리)
  scripts/            ← spec-watch.cjs, kis-verify.cjs, lib/kis-catalog.cjs (MyStock 루트 scripts/에서 옮겨 옴), live-check/ (5번)
  .github/workflows/  ci.yml(build·lint·typecheck:test·test·npm audit·gitleaks, Node 22·24) · spec-watch.yml(매주 명세 업데이트 PR) ·
                      release.yml(v* 태그 → 테스트 → npm publish --provenance → 레지스트리에 보일 때까지 확인; id-token: write, npm CLI 최신으로)
                      ※ MyStock 안에선 하위 폴더의 .github라 GitHub이 실행하지 않는다(무해).
  .github/dependabot.yml, CODEOWNERS, rulesets/*.json(main·v* 태그 — MyStock과 같은 규칙)
  eslint.config.mjs   MyStock 규칙 중 라이브러리에 해당하는 것(await 누락·Promise 조건)
  .gitleaks.toml      MyStock 것을 이어받되 허용 목록은 **라이브러리 값만**(토스·키움 명세 예시 2개) — 앱 테스트용 3개는 옮기지 않는다
  .gitignore          dist/, node_modules/, live-check 자격증명 파일·토큰 폴더
  package-lock.json   라이브러리 CI용. MyStock 안에선 workspace 안쪽 lock이라 npm이 무시한다(무해, 동기화로 같이 다님)
  LICENSE             MIT, Copyright (c) 2026 ChangWoo Lee (MyStock README·build.copyright와 같은 표기)
  NOTICE              MIT 대상이 아닌 제3자 자료 목록
  README.md           한국어 본문 + 맨 위 짧은 영어 소개. 설치·configureBrokers·암호화 저장소 예시(가짜 값)·지원 증권사와 검증 상태
                      (키움·LS·DB 실키 미확인, NH·KIS 해외 실데이터 미검증)·Rate limit·토큰 주의·실서버 점검 방법·면책(투자 조언 아님, 비공식)
  CHANGELOG.md  CONTRIBUTING.md(짧게 — 실키 점검 결과 기여 환영)
  CLAUDE.md + AGENTS.md(심볼릭 링크) + notes/   — 사용자 전역 규칙(새 코드 프로젝트는 CLAUDE.md 계층 + AGENTS.md 심링크)
```

- **주석 정리**: 앱을 가리키는 문장(낱말 검색으로 `src`·`test`에 28줄 + "앱"이 들어간 문장은 따로 판정 — 숫자는 7번 점검 스크립트 결과가 기준)은 라이브러리 기준("쓰는 쪽이 …",
  "`configureBrokers`로 넣어 준 저장소가 …")으로 바꾸고, 내부 사정(2026-11-26 계좌번호 유출 경위 등)은 뺀다. **"왜 이렇게 했나"**(토스 토큰 1개·KIS 발급
  제한·시간 초과·페이지 상한 등 증권사 지식)는 남긴다. 주석만 바꾸고 동작은 그대로 — 정리 전후 테스트 개수·결과가 같아야 한다.
  ⚠ 생성 파일 8개(`*Spec.gen.ts` 7개 + `liveFields.gen.ts` — 6개에 "MyStock이 쓰는 엔드포인트", 8개 모두 `backend/brokers/…` 경로)는 손으로 못 고친다(CI가 생성물 diff 검사) → **생성기 문구를 고치고 다시 생성**.
  `spec/watch.json`·`snapshots/toss.json`·`nh.json`의 제목 "(MyStock 사용분)"도.
- **문서 나누기**: 지금 `backend/brokers/CLAUDE.md`와 `backend/notes/`의 증권사 노트(`증권사-어댑터.md`·`KB증권.md`·`키움-NH-LS-DB.md`·`검증-명세감시-테스트.md`)
  중 **증권사 API 지식**은 라이브러리 `CLAUDE.md`·`notes/`로(공유 트리), **앱 쪽(라우트·동기화·저장소·앱 실서버 점검)** 은 MyStock `backend/CLAUDE.md`·`backend/notes/`에.
- **명세 사본의 권리**: `spec/snapshots/*`(토스·NH OpenAPI 발췌 등), `spec/kis-catalog.json`(한국투자증권 `koreainvestment/open-trading-api` 예제 발췌 —
  그 저장소엔 라이선스가 없다), `test/fixtures/*-spec-examples.json`(공식 문서 예시값)은 **각 증권사 자료라 MIT 대상이 아니다**. 저장소에는 두되
  (CI 명세 비교에 필요) `spec/README.md`·`NOTICE`·README 라이선스 절에 출처·권리를 적는다. npm 패키지(`files: ["dist"]`)에는 실리지 않는다.
  공개 전 각 증권사 Open API 이용약관의 재배포 조항을 소유자가 한 번 본다(법률 판단은 소유자).
- 외부 기여: MIT라 CLA 없이 받는다(들어오는 라이선스 = 나가는 라이선스). MyStock 쪽으로 들어온 외부 코드도 라이브러리 폴더 안이면 MIT.

### 2. 공개 API (0.1.0)

지금의 두 입구를 그대로 낸다: **`@ultracat/korea-broker-api`**(= `src/index.ts`) 와 **`@ultracat/korea-broker-api/util`**(= `src/util/index.ts`),
+ 9번 저장소 함수. `exports`가 그 밖의 깊은 경로를 막는다(지금 린트로 강제하던 경계를 Node가 강제).
테스트 전용 export(`resetBrokersConfigForTest`·`setNhMaxPagesForTest`)는 MyStock 앱 테스트(`brokerStorage.test.ts`·`nhDividendSync.test.ts`)가 쓰므로
남기고 README에 "테스트 전용, semver 보장 밖". 0.x 동안은 minor가 호환 깨짐을 뜻한다.
실서버 점검 본체(5번)는 개발 도구라 `exports`에 넣지 않는다 — 저장소 안 `scripts/live-check/`에서 상대 경로로 쓴다(npm 패키지엔 안 실림).

### 3. 양방향 동기화 (`git subtree`)

**처음 한 번(연결)**
1. 정리본으로 라이브러리 저장소를 **이력 없이** 만든다(첫 커밋 작성자 소유자).
2. MyStock에서 한 PR로: `git rm -r backend/brokers` → `git subtree add --prefix=backend/brokers <라이브러리 URL> main --squash`.
   squash라 MyStock엔 커밋 하나로 붙고, 라이브러리엔 MyStock 예전 이력이 넘어가지 않는다. 이 PR이 4·7번 전환도 한다.

**MyStock → 라이브러리**(MyStock에서 brokers를 고쳤을 때)
- MyStock PR 머지 후 `npm run brokers:push`(= `git subtree push --prefix=backend/brokers <라이브러리> sync/mystock-<날짜>`) → 라이브러리에 PR →
  라이브러리 CI 통과 후 머지.
- ⚠ **이 커밋 메시지들이 공개 라이브러리 저장소로 간다.** brokers를 건드리는 MyStock 커밋은 메시지에도 실데이터·앱 내부 사정을 쓰지 않는다.
  가능하면 brokers 변경과 앱 변경을 **다른 커밋**으로 나눈다(앱 파일은 split에서 빠지지만 메시지는 남는다). push 전에 `git log`로 한 번 본다.

**라이브러리 → MyStock**(외부 PR·명세 감시 PR이 라이브러리에 머지됐을 때)
- MyStock에서 `npm run brokers:pull`(= `git subtree pull --prefix=backend/brokers <라이브러리> main --squash`) → PR → MyStock CI + 필요하면 `check:*` → 머지.

**같은가 확인**
- `npm run brokers:sync-status` — 라이브러리 `main`을 가져와 `backend/brokers` 트리와 비교(`git diff`), 같음/MyStock이 앞섬/라이브러리가 앞섬/갈라짐을 알린다.
  원격 URL·접두는 스크립트 한 곳.
- (빌더 판단으로 추가 가능) MyStock CI에서 주 1회 차이를 이슈로 알리는 워크플로.
- 명세 감시(`spec-watch.yml`)는 **라이브러리에서만** 돈다(양쪽에서 돌면 생성 파일이 충돌). MyStock의 `spec-watch.yml`은 지우고 pull로 받는다.
  MyStock CI의 "생성물이 스냅샷과 같은지" 검사는 남겨도 된다(같은 소스).

### 4. MyStock이 라이브러리를 쓰는 방식 — workspace 패키지(항상 소스 빌드)

- 루트 `package.json` `workspaces`에 `backend/brokers` 추가. `backend/package.json`·`electron/package.json` 의존성 `"@ultracat/korea-broker-api": "*"`.
  (런타임 의존성은 루트에도 — 기존 규칙)
- import 교체: `../brokers/src`·`../../brokers/src` → `@ultracat/korea-broker-api`, `…/brokers/src/util` → `@ultracat/korea-broker-api/util`,
  `electron/src/redact.ts`의 `@mystock/backend/dist/brokers/src/util` → `@ultracat/korea-broker-api/util`.
- **소스를 보는 쪽과 dist를 보는 쪽**: import를 패키지 이름으로 바꾸면 기본 해석은 `dist`다 — 그대로면 MyStock 테스트·타입 검사가 **오래된 dist**를
  조용히 검사하고, 클론 직후 `npm test`는 빌드 전이라 깨진다. 그래서 개발 전용 export 조건 **`@ultracat/source`**(→ `src/*.ts`)를 둔다:
  MyStock `test`(tsx — Node `--conditions=@ultracat/source`)·`typecheck:test`(tsconfig `customConditions`)는 **소스**를, 실행(dev Electron)·패키징본은 **dist**를 본다.
  조건 이름에 scope를 붙여 외부 사용자가 우연히 켤 일이 없게 하고, npm 패키지엔 `src`가 없으니 그 조건은 배포본에선 쓰이지 않는다(README에 한 줄).
- 빌드: brokers가 자기 `dist/`로 먼저 빌드되고(`backend/brokers/dist`), backend `tsconfig.json`의 `include`에서 `brokers/src`를 빼고 `rootDir`도 정리한다
  (지금 `rootDir "."`는 `brokers/src`를 같이 담으려던 것 — `dist/src/…` 출력 경로가 바뀌면 `main`·`requireDist`·`paths.ts`의 `standaloneDataDir()`도 함께 확인).
  `build:backend`가 brokers → backend 순서. `tsconfig.test.json`·`test` 스크립트·ESLint `files`/경계 블록도 새 구조로
  (경계 블록은 "`@ultracat/korea-broker-api/*` 깊은 경로 금지" 하나로 — `exports`가 막지만 오류 메시지를 친절하게).
- **`npm run dev` 자동 재빌드**(`scripts/dev-electron.cjs`)가 brokers 변경도 잡아야 한다 — brokers `tsc -w`도 함께 돌리거나 프로젝트 참조(`tsc -b -w`).
  지금처럼 "오류 0건일 때만 다시 띄움" 유지.
- **패키징**(electron-builder `build.files`): `!node_modules/@ultracat/**`(심볼릭 링크 제외) + 복사 매핑
  `{ from: "backend/brokers", to: "node_modules/@ultracat/korea-broker-api", filter: ["package.json", "dist/**/*", "!dist/**/*.d.ts", "!dist/**/*.map"] }`
  — `@mystock/backend`와 같은 방식. **패키징본에서만 깨지는 곳**이라 반드시 `package:mac`으로 띄워 확인.
- 루트 `package.json`의 `spec:*`·`kis:verify|catalog|types`는 `backend/brokers/scripts/`를 가리키게(MyStock에서 돌려도 되지만 정본 갱신은 라이브러리 감시가 한다).

### 5. 실서버 점검 — 양쪽에 (본체는 공유 트리)

지금 `scripts/*-live-check.cjs` + `scripts/lib/live-check.cjs`는 앱 자격증명(Electron safeStorage)을 쓰고, 일부는 앱 모듈(`tossMonthlyClose`·
`upcomingDividends`·`secretJsonStore`)까지 본다. 이를 둘로 나눈다:
- **라이브러리 점검 본체** `scripts/live-check/`(공유 트리 — MyStock에도 같은 파일): 증권사별 점검(필드·합계·응답 모양 기록 `--record`)과 결과 기록·요약.
  자격증명·저장소는 **`BrokerDeps`로 밖에서 받는다**. 출력 원칙 그대로(계좌번호·금액·종목 출력 금지, 필드 이름·건수·비율만).
  - **라이브러리에서 실행**: `npm run check:<증권사>` — 자격증명은 환경변수 또는 gitignore된 로컬 파일(`live-check.credentials.json`, 형식은 README에 가짜 값으로),
    토큰은 9번 `createEncryptedFileStore`(키는 환경변수) — Electron 불필요. 외부 기여자가 자기 키로 돌려 결과(값 없는 응답 모양)를 PR로 낼 수 있다.
  - **MyStock에서 실행**: 기존 `npm run check:<증권사>`가 Electron으로 앱 자격증명·토큰 저장소(`ensureBrokersConfigured`)를 넣어 **같은 본체**를 돌린다
    → 앱 토큰을 그대로 써서 재발급 없음. 앱 모듈까지 보는 점검(월말 종가·다가오는 배당 등)은 MyStock `scripts/`에만 남긴다.
- `--record` 결과는 공유 트리 `spec/snapshots/*-live.json` — 어느 쪽에서 기록했든 PR → 동기화(3번)로 다른 쪽에.
- 내부 모듈 접근: 점검 본체는 같은 저장소의 `dist/`를 상대 경로로 require한다(`exports` 밖 — 개발 도구 예외). MyStock `scriptDistPaths.test.ts`는 새 경로
  (`backend/brokers/dist/…`)로 갱신하고, 라이브러리에도 같은 검사를 둔다. `nh-live-check.cjs`처럼 직접 `path.join(DIST, …)` 하던 곳도 하나의 해석 함수로.
- ⚠ **토큰 충돌 안내**(README·도구): 같은 계정을 라이브러리 점검과 MyStock에서 번갈아 쓰면 토큰이 갈린다 — 토스는 계정당 1개라 서로 끊고, KIS는 하루 발급
  제한, NH는 재발급마다 보안 알림. 라이브러리 점검은 **MyStock과 다른 앱키**를 권장(KIS 등은 여러 키 발급 가능), 토스 점검은 시작 전에
  "이 계정의 다른 연결이 끊긴다" 확인을 받는다(지금 MyStock `check:toss`가 앱이 떠 있으면 시작하지 않는 것과 같은 취지).

### 6. MyStock 릴리스 관문

`npm run release:tag` 앞에 `brokers:release-check`를 넣어, 하나라도 실패하면 릴리스를 멈춘다:
1. `brokers:sync-status`가 **같음** — `backend/brokers`가 라이브러리 `main`과 같다(앞섬·갈라짐이면 먼저 push/pull 후 PR).
2. `backend/brokers/package.json`의 version이 **npm에 배포돼 있다** — `npm view @ultracat/korea-broker-api@<version> version`, 안 보이면 잠깐씩 다시 확인
   (배포 직후 레지스트리 캐시로 몇 분 늦을 수 있다 — 고정 대기 대신 보일 때까지 확인, 상한 시간 후 실패).
3. **소스 빌드 `dist` = npm 배포본 `dist`(바이트 단위)** — `npm pack @ultracat/korea-broker-api@<version>`으로 받은 tarball의 `dist/`와 비교(`.d.ts` 포함).
   다르면 "배포본과 다른 코드로 빌드됨" 오류. 전제: 같은 TypeScript 버전(제약 참고) — 버전 차이로 실패하면 맞춘 뒤 다시.
- 라이브러리 버전을 올리지 않은 MyStock 변경(앱 쪽만)은 관문에 영향 없음 — brokers가 마지막 배포본과 같으면 통과.
- 관문은 로컬 `release:tag`와 `release:build`(GitHub Actions) 둘 다에서 돈다(Actions 쪽이 최종 방어선).

### 7. 공개 전 점검 (첫 push·첫 publish 전에 반드시, 결과를 사용자에게 보고)

1. `gitleaks detect`(작업 트리 전체, `.gitleaks.toml`) — 키·토큰 모양.
2. 개인 정보 정규식 — 10자리 이상 숫자열·계좌번호 모양(`\d{3}-\d{2}-\d{6}` 등)·이메일·전화번호를 `src/ test/ spec/ scripts/ README` 전체에서 찾아
   **한 줄씩 사람이 판정**(공식 문서 예시값·가짜 값인지). 특히 `test/fixtures/*`, `spec/snapshots/*-live.json`(값이 정말 없는지), 테스트 예시값.
3. 주석 정리 확인 — `MyStock`·`backend/src`·`backend/brokers`·`brokerSetup`·`live-check`(앱 쪽 경로)·`dividendSync`·`유출` 같은 낱말이 `src/ test/ spec/ scripts/`에
   남지 않았는지(스크립트로 — 이 결과가 정리 대상 개수의 기준), "앱"이 든 문장은 한 줄씩 판정.
4. `npm run build` 후 `dist/`에 주석이 없는지, `npm pack --dry-run` 목록이 `dist/**`·`package.json`·`README`·`LICENSE`·`NOTICE`·`CHANGELOG`뿐인지.
5. `package.json`에 소유자 이메일 없음(`author: "ultracat"`), `.gitignore`에 점검 자격증명 파일·토큰 폴더.
6. 동기화로 공개될 MyStock 커밋 메시지(3번)는 `brokers:push` 전에 `git log`로 본다 — 처음 연결 땐 squash라 해당 없음.

### 8. 저장소 만들기·첫 배포 — 소유자 확인을 받는 단계

되돌릴 수 없는 공개 행위라 **각각 실행 직전에 사용자에게 확인**한다.
1. 로컬 `~/work/korea-broker-api`(MyStock 메인 체크아웃 `~/work/MyStock-API` 옆)에 저장소 구성 — 7번 점검 통과 후 첫 커밋.
2. `gh repo create ultracat/korea-broker-api --public` + push + 보호 규칙(rulesets)·비밀값 스캔 push 차단·Dependabot·비공개 취약점 신고 설정.
3. 첫 배포 `0.1.0`: **사용자가 직접** `npm login` → `npm publish --access public`(2FA 코드 입력, provenance 없음 — trusted publisher는 패키지가
   npm에 있어야 등록할 수 있어서 첫 버전만 로컬). Claude는 명령과 확인할 것만 안내. 배포 후 `npm view …@0.1.0 version`으로 보이는지 확인.
4. npmjs.com 패키지 설정에서 trusted publisher 등록(저장소 `ultracat/korea-broker-api`, 워크플로 `release.yml`) — 사용자가 브라우저에서.
   이후 배포는 라이브러리 저장소에서 `npm version <patch|minor>` → 태그 push → `release.yml`. staged(사람 승인) 방식이 기본이 되면 그것도 문서화.
5. 버전은 **라이브러리 저장소가 정한다**(`package.json` version). MyStock은 pull로 같은 값을 받는다 — MyStock에서 version을 따로 올리지 않는다.

### 9. 암호화 저장소 (0.1.0 새 기능)

라이브러리는 토큰을 직접 저장하지 않고 `configureBrokers`에 받은 `secretStore`에 맡긴다(그대로). 다른 사용자가 "알아서 암호화"를 하지 않아도
되게, **바로 쓸 수 있는 저장소를 함께 준다**:
- `createEncryptedFileStore({ dir, key })` — `BrokerDeps.secretStore(fileName)` 자리에 그대로 넣는 함수를 돌려준다(`AsyncKeyValueStore`: async `read`/`write`,
  동기 `remove`). Node 내장 `node:crypto` **AES-256-GCM**(파일마다 무작위 IV, 인증 태그 검증, 형식 버전 필드), 파일 0600·폴더 0700, 원자적 쓰기(임시 파일 → rename).
  `key`는 32바이트 `Buffer` 또는 base64 문자열. **키가 없거나 형식이 틀리면 오류**(평문으로 조용히 떨어지지 않음). 복호화 실패(키 바뀜·손상)는
  "토큰 없음"으로 처리해 재발급하게 하고 경고 로그(값은 안 찍음).
- `createPlainFileStore({ dir })` — 테스트·개발용 평문. 이름과 README에 평문임을 드러낸다. `cacheStore`용 파일 구현도 같이(캐시는 비밀 아님).
- 런타임 의존성 0개 유지. OS 키체인(네이티브 애드온)은 넣지 않는다 — 필요하면 나중에 별도 패키지.
- README: 키는 환경변수·비밀 관리 서비스에 두고 **토큰 파일 옆에 두지 말 것**, `configureBrokers`는 프로세스 전역(다시 부르면 마지막 값 — 한 프로세스에서
  계정 둘을 동시에 못 쓴다), 토스는 계정당 토큰 1개라 같은 계정을 다른 프로그램(예: MyStock)과 동시에 쓰면 서로 끊는다, KIS 하루 발급 제한·NH 재발급 알림.
- **MyStock은 이 저장소로 바꾸지 않는다** — Electron safeStorage 저장소와 토큰 파일 형식 그대로(안티 목표: 재발급 유발).
- 테스트: 왕복, 다른 키로 읽기 → 없음 처리, 변조된 파일 → 인증 실패, 키 누락 오류, 권한 비트, `remove`.

### 10. MyStock 쪽 정리 (3번 연결 PR에 함께)

- **brokers 패키지 빌드 설정 새로 만들기**(`package.json`·emit tsconfig·`@ultracat/source` 조건), 4번 전환, 5번 점검 분리, 6번 관문, `spec-watch.yml` 삭제, `ci.yml`의 명세 단계 경로 갱신, 루트 `scripts/spec-watch.cjs`·`kis-verify.cjs`·`lib/kis-catalog.cjs` →
  `backend/brokers/scripts/`로, `brokers:sync-status|push|pull|release-check` 스크립트.
- `electron/test/redact.test.ts`(dist 경로 전제), `backend/test/scriptDistPaths.test.ts` 갱신.
- 검증: `npm run build`·`lint`·`typecheck:test`·`npm test` + **`npm run package:mac`으로 만든 앱을 띄워** 보유·배당·시세 화면이 지금과 같은지,
  토큰 재발급이 없는지(토스 재로그인 없음) 확인. `npm run dev` 자동 재빌드가 brokers 변경에도 도는지. `check:<증권사>` 하나(KIS 등)가 새 본체로 도는지.
- 문서: 루트 `CLAUDE.md`(어디를 읽나 표에 `backend/brokers/`는 "라이브러리 — 양방향 동기화" 표시, 브로커 확장 포인트에 "고친 뒤 `brokers:push`",
  릴리스 절차에 관문), `backend/CLAUDE.md`·노트(앱 쪽만), `electron/notes/릴리스.md`(관문), `README.md`(아키텍처·라이선스 절: `backend/brokers/`는
  MIT 라이브러리 `@ultracat/korea-broker-api`, 나머지는 AGPL), `CHANGELOG.md`. 사용자 매뉴얼은 동작이 안 바뀌므로 그대로.

### 11. 진행 순서

1. 라이브러리 저장소 로컬 구성(1·2·5·9번, 주석 정리 포함) — 옮긴 테스트가 MyStock과 같은 개수로 통과 + 9번 새 테스트.
2. 공개 전 점검(7번) → 결과 보고.
3. 저장소 공개 → 첫 배포 → trusted publisher(8번) — 각 단계 사용자 확인.
4. MyStock 연결·전환 PR(3번 "처음 한 번" + 4·5·6·10번) — 패키징본까지 확인 후 머지. 다음 앱 릴리스는 관문을 거친다.
5. 동기화 한 바퀴 시험: MyStock에서 작은 문서 변경 → `brokers:push` → 라이브러리 PR, 라이브러리에서 작은 변경 → `brokers:pull` → MyStock PR.

(1~4 사이에 MyStock `backend/brokers/`를 고쳐야 하면 그 변경을 라이브러리 작업본에도 같이 넣는다 — 4번 PR에서
`git diff <정리 시작 커밋> -- backend/brokers`로 빠진 게 없는지 확인.)

## 후속 작업 (이번 범위 밖, 사용자 결정 2026-12-08)

- **MyStock 토큰 저장소를 라이브러리 암호화 저장소로 전환** — 0.1.0 공개·MyStock 연결 이후 별도 릴리스로. AES 키는 Electron safeStorage로 봉투 암호화해
  키 파일 하나에 두고(키링 없는 Linux 저장 거부 규칙 그대로), 토큰은 `createEncryptedFileStore`로. **업데이트 후 첫 실행에 예전 형식 토큰을 읽어 같은 값을
  새 형식으로 다시 쓴다**(재발급·재로그인 없음). 예전 버전으로 되돌리면 토큰 재발급이 생긴다는 점을 릴리스 노트에. 새 키 파일은 백업 제외 목록에,
  `brokerStorage.test.ts`는 마이그레이션 테스트(예전→새 형식, 값 유지)로.

## 빌더에게 맡기는 것

- 라이브러리 `CLAUDE.md`·`notes/` 문장과 나누는 경계(증권사 지식 vs 앱), README 세부 구성.
- ESLint 규칙을 어디까지 가져갈지(목적: await 누락·Promise 조건 — 스타일 규칙 아님).
- `release.yml` 세부, Dependabot 그룹, `brokers:*` 스크립트 모양과 주간 차이 알림 워크플로 여부.
- dev 자동 재빌드를 두 `tsc -w`로 할지 프로젝트 참조로 할지.
- 점검 본체와 앱 전용 점검을 나누는 정확한 선(원칙: 앱 모듈을 require하면 MyStock 쪽), 라이브러리 점검 자격증명 파일 형식.
- `@ultracat/source` 조건을 tsx·TypeScript에 넣는 정확한 방법(목적: MyStock 테스트·타입 검사는 소스, 실행·패키징은 dist).
- 공개 전 점검 정규식의 정확한 모양(목적: 계좌번호·금액·이메일·전화번호 놓치지 않기, 오탐은 사람이 판정).

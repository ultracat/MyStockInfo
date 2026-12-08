# @ultracat/korea-broker-api 분리·공개 배포 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** MyStock `backend/brokers/`를 MIT 공개 npm 패키지 `@ultracat/korea-broker-api`로 만들고, 새 공개 저장소와 양방향 동기화하며, MyStock 릴리스는 관문을 거치게 한다.

**Architecture:** 모든 변환(패키지 빌드 설정·주석 정리·경로 중립화·암호화 저장소·점검 본체 분리)은 **MyStock 브랜치의 `backend/brokers/` 안에서** 하고 MyStock 테스트로 검증한다. 그 트리를 이력 없이 새 저장소로 내보낸 뒤, MyStock 쪽은 `git subtree add --squash`로 다시 연결한다. MyStock은 workspace 패키지로 쓰되 테스트는 `@ultracat/source` 조건으로 소스를, 실행·패키징은 `dist`를 본다.

**Tech Stack:** TypeScript 6.0(정확히 고정) · tsc(CommonJS, Node16) · tsx `--test`(node:test) · npm workspaces · electron-builder · git subtree · GitHub Actions(OIDC trusted publishing)

**Spec:** `docs/superpowers/specs/2026-12-08-korea-broker-api-package-design.md`

**실행 방식(사용자 지정 2026-12-08):** 작은 하위 작업은 **OpenCode `developer` 에이전트**에게 맡기고(`opencode run --agent developer --title "<작업>" "<프롬프트>"`, 로컬 모델), Claude가 diff·테스트로 **반드시 리뷰**한다. 틀리면 고칠 점을 적어 다시 시키고, **2번 시켜도 틀리면 Claude가 직접** 한다. 각 작업의 `위임:` 줄이 대상이다. 프롬프트엔 완료 조건·검증 명령·금지 사항(`backend/data/` 읽기 금지, 실데이터·실계좌·실금액 금지, 커밋하지 말 것 — 커밋은 Claude가 리뷰 후)을 넣는다. 시도 횟수는 작업 끝에 사용자에게 보고.

## Global Constraints

- 패키지 `@ultracat/korea-broker-api`, version `0.1.0`, license `MIT`, `type` 없음(CommonJS), `engines.node ">=22"`, 런타임 의존성 0개.
- `exports`: `"."`·`"./util"` 각각 `{ "@ultracat/source": "./src/….ts", "types": "./dist/….d.ts", "default": "./dist/….js" }` + `"./package.json"`. `files: ["dist"]`. `author: "ultracat"`(이메일 없음). `publishConfig: { "access": "public" }`(provenance는 넣지 않음). `repository.url`은 정확히 `https://github.com/ultracat/korea-broker-api`.
- TypeScript는 양쪽 모두 **같은 6.0.x 정확한 버전**(지금 lock의 값)으로 고정. `removeComments: true`, `"types": ["node"]`.
- 공유 트리(`backend/brokers/` = 라이브러리 루트) 안의 경로는 전부 **패키지 루트 기준**(`spec/…`, `src/…`). `backend/brokers/…` 문자열 금지.
- MyStock 토큰 저장소·파일 이름·형식(`<브로커>-token.json`, safeStorage 봉투)은 바꾸지 않는다.
- 커밋 작성자 `ultracat`만, Claude 공동작성자 트레일러 없음. 실데이터(계좌번호·금액·보유 종목)를 코드·주석·커밋 메시지에 쓰지 않는다.
- 공개 행위(저장소 공개, push, npm publish, npm·GitHub 설정 변경)는 **실행 직전 사용자 확인**. `npm publish`는 사용자가 직접.

## Review Focus

1. **패키징본에서 라이브러리 누락** — dev에선 되는데 `app.asar`에 `node_modules/@ultracat/korea-broker-api`가 없거나 심볼릭 링크째 들어감 → Task 2에서 `package:mac` 산출물의 asar 목록 검사.
2. **오래된 dist를 검사하는 테스트** — brokers 소스를 고쳤는데 MyStock 테스트가 예전 dist를 봄 → Task 2에서 "소스만 고치고 빌드 안 한 상태로 테스트가 새 동작을 본다" 검사.
3. **동기화 후 소스 갈라짐을 놓침** — 한쪽에만 있는 수정 → Task 9 `brokers:sync-status`가 갈라짐을 판정하는 테스트.
4. **암호화 저장소가 조용히 평문/옛 토큰을 돌려줌** — 키 없음·키 바뀜·변조 → Task 5 테스트.
5. **공개물에 실데이터·앱 내부 사정** — Task 11 점검 스크립트 + 사람 판정.

---

### Task 1: brokers 패키지 빌드 설정 (package.json·emit tsconfig·workspace)

**위임:** Claude(구조 결정이 많아 직접).

**Files:**
- Create: `backend/brokers/package.json`, `backend/brokers/tsconfig.build.json`(emit), `backend/brokers/tsconfig.json`은 테스트 포함 noEmit 검사용으로 유지·조정
- Modify: 루트 `package.json`(`workspaces`에 `backend/brokers`, typescript 정확 고정, `build.files` 매핑), `backend/package.json`(의존성 `"@ultracat/korea-broker-api": "*"`, `build`: brokers 먼저), `electron/package.json`(의존성), `backend/tsconfig.json`(`include`에서 `brokers/src` 제거, `rootDir` 정리)
- Test: `backend/test/brokersPackage.test.ts`

**Interfaces:**
- Produces: `npm run build --workspace backend/brokers` → `backend/brokers/dist/index.js`·`dist/util/index.js`·`.d.ts`. 패키지 이름 해석 `require('@ultracat/korea-broker-api')`.

- [ ] **Step 1: 실패하는 테스트** — `brokersPackage.test.ts`(해석 검사는 **조건 없는 자식 프로세스** `node -p "require.resolve(…)"`로 — Task 2부터 테스트 프로세스엔 `@ultracat/source` 조건이 켜진다): ① `require.resolve('@ultracat/korea-broker-api')`가 `backend/brokers/dist/index.js`로 끝남 ② `require.resolve('@ultracat/korea-broker-api/util')`가 `dist/util/index.js` ③ `@ultracat/korea-broker-api/src/config` 같은 깊은 경로는 `ERR_PACKAGE_PATH_NOT_EXPORTED` ④ `dist/index.js` 본문에 `//`·`/*` 주석 없음 ⑤ `package.json`의 `license === 'MIT'`, `author === 'ultracat'`, `dependencies` 없음.
- [ ] **Step 2:** `npm run test --workspace backend -- --test-name-pattern brokersPackage` → FAIL(패키지 없음).
- [ ] **Step 3:** package.json(Global Constraints 값 그대로)·`tsconfig.build.json`(outDir `dist`, rootDir `src`, declaration, removeComments, types node) 작성, workspace 등록, `npm install`, backend `build` 스크립트를 `npm run build --workspace backend/brokers && tsc -p tsconfig.json`로. `backend/tsconfig.json`에서 `brokers/src` 제외 후 출력 경로가 `dist/src/…`에서 바뀌면 `backend/package.json` `main`·`paths.ts` `standaloneDataDir()`·`scripts/lib/live-check.cjs` `DIST`를 같이 맞춘다(바뀌지 않게 `rootDir "."` 유지가 간단하면 유지).
- [ ] **Step 4:** 루트 `build.files`에 `"!node_modules/@ultracat/**"` + `{ "from": "backend/brokers", "to": "node_modules/@ultracat/korea-broker-api", "filter": ["package.json", "dist/**/*", "!dist/**/*.d.ts", "!dist/**/*.map"] }`.
- [ ] **Step 5:** `npm run build && npm test` → 전부 PASS(이 시점엔 앱 import는 아직 상대 경로).
- [ ] **Step 6:** 커밋 `build(brokers): @ultracat/korea-broker-api workspace 패키지 빌드 설정`.

### Task 2: MyStock이 패키지 이름으로 쓰기 + 소스 조건 + 패키징 검증

**위임:** import 문자열 교체(Step 3)만 OpenCode `developer` — "`backend/src`·`backend/test`·`electron/src`에서 `(../)+brokers/src/util` → `@ultracat/korea-broker-api/util`, `(../)+brokers/src` → `@ultracat/korea-broker-api`, `@mystock/backend/dist/brokers/src/util` → `@ultracat/korea-broker-api/util`로 바꾸고 `npm run typecheck:test`가 통과할 것. 다른 줄은 건드리지 말 것". 나머지는 Claude.

**Files:**
- Modify: `backend/src/**`·`backend/test/**`·`electron/src/redact.ts`의 import, `backend/package.json`·루트 `package.json`의 `test`·`test:electron`(tsx에 `--conditions=@ultracat/source`), `backend/tsconfig.test.json`·`electron/tsconfig.test.json`(`customConditions: ["@ultracat/source"]`), `eslint.config.mjs`(brokers 경계 블록 → `@ultracat/korea-broker-api/*` 깊은 경로 금지 하나, `files`·brokers 테스트 블록 경로), `scripts/dev-electron.cjs`(brokers `tsc -w -p tsconfig.build.json`도 띄우고 둘 다 오류 0건일 때만 재시작), `backend/test/scriptDistPaths.test.ts`·`scripts/lib/live-check.cjs`(`requireDist('brokers/src/…')` → `backend/brokers/dist/…`), `electron/test/redact.test.ts`
- Test: `backend/test/brokersSourceCondition.test.ts`

**Interfaces:**
- Consumes: Task 1의 패키지.
- Produces: 앱·테스트 import는 패키지 이름뿐. live-check의 내부 모듈 해석 함수 `resolveBrokersDist(rel: string): string`(`scripts/lib/live-check.cjs`).

- [ ] **Step 1: 실패하는 테스트** — `brokersSourceCondition.test.ts`: `require.resolve('@ultracat/korea-broker-api')`가 테스트 실행(tsx + 조건) 중엔 `backend/brokers/src/index.ts`로 끝난다.
- [ ] **Step 2:** 실행 → FAIL(dist로 해석).
- [ ] **Step 3:** import 교체(OpenCode), 조건·`customConditions`·ESLint·dev-electron·live-check 경로 반영.
- [ ] **Step 4:** `npm run build && npm run lint && npm run typecheck:test && npm test` → PASS, 테스트 개수가 Task 1 직후와 같다(backend·brokers·frontend·electron 각각 수를 기록해 비교).
- [ ] **Step 5: 패키징 검증** — `npm run package:mac` 후 `npx @electron/asar list release/mac-arm64/MyStock.app/Contents/Resources/app.asar | grep 'node_modules/@ultracat/korea-broker-api/dist/index.js'` → 한 줄. 같은 목록에 `korea-broker-api/src/` 없음. 앱을 띄워 보유·배당·시세 화면이 열리고 토스 재로그인 요구가 없는지 사용자와 확인.
- [ ] **Step 6:** `npm run dev`에서 `backend/brokers/src`의 주석 한 줄을 바꿔 Electron이 다시 뜨는지 확인 후 되돌림.
- [ ] **Step 7:** 커밋 `refactor: 앱이 증권사 모듈을 패키지 이름으로 쓴다(테스트는 소스 조건)`.

### Task 3: 경로 중립화 + 명세 스크립트를 공유 트리로

**위임:** 스크립트 이동·경로 상수 수정은 OpenCode `developer` — "scripts/spec-watch.cjs·scripts/kis-verify.cjs·scripts/lib/kis-catalog.cjs를 backend/brokers/scripts/로 git mv하고, 그 안의 경로 계산을 패키지 루트(`path.join(__dirname, '..')`) 기준으로 바꾸고, 생성 파일 머리말 문구에서 `backend/brokers/`를 빼고 'MyStock이 쓰는'을 '이 패키지가 쓰는'으로. 완료 조건: `npm run spec:types && npm run kis:types` 후 `git diff --stat backend/brokers/src`에 *.gen.ts 머리말 줄만 바뀜". 리뷰 후 Claude가 워크플로·루트 스크립트.

**Files:**
- Move: `scripts/spec-watch.cjs`·`scripts/kis-verify.cjs`·`scripts/lib/kis-catalog.cjs` → `backend/brokers/scripts/`
- Modify: `backend/brokers/package.json` scripts(`spec:check|update|types`, `kis:verify|catalog|types`), 루트 `package.json`(같은 이름이 `npm run <x> --workspace backend/brokers`로 위임), `.github/workflows/ci.yml`(생성물 diff 검사 경로 그대로 확인), `.github/workflows/spec-watch.yml`(이 단계에선 새 경로로 — 삭제는 Task 13), `spec/watch.json`·`spec/snapshots/toss.json`·`nh.json`의 "(MyStock 사용분)" → "(이 패키지가 쓰는 부분)" — 스냅샷 제목은 생성기가 쓰면 생성기에서
- Test: `backend/brokers/test/pathNeutral.test.ts`

- [ ] **Step 1: 실패하는 테스트** — `pathNeutral.test.ts`: `src/`·`scripts/`·`spec/` 아래 모든 텍스트 파일에 문자열 `backend/brokers`가 0건.
- [ ] **Step 2:** 실행 → FAIL(8개 생성 파일 등).
- [ ] **Step 3:** 이동·경로 수정(OpenCode) → 리뷰 → 생성물 재생성.
- [ ] **Step 4:** `npm run spec:check && npm run kis:verify && npm test` → PASS. `git diff backend/brokers/src/**/*.gen.ts`가 머리말 줄만.
- [ ] **Step 5:** 커밋 `refactor(brokers): 공유 트리 경로를 패키지 루트 기준으로, 명세 스크립트를 패키지 안으로`.

### Task 4: 주석 정리 (라이브러리 기준 문장)

**위임:** OpenCode `developer`, **증권사 폴더 하나씩**(toss → kis → nh → kiwoom → ls·db·xingFamily → kb → 공통 src 파일 → test) — 프롬프트: "이 폴더의 주석에서 앱을 가리키는 표현(MyStock, backend/src/…, brokerSetup, live-check, dividendSync, 앱 라우트, 화면)을 라이브러리 기준('쓰는 쪽이', 'configureBrokers로 넣어 준 저장소가')으로 바꾸고, 사고 이력(유출 경위·날짜별 사고)은 빼라. 증권사 동작의 이유(토큰 1개, 발급 제한, 시간 초과, 페이지 상한, 필드 의미)는 남겨라. **코드·문자열·테스트 이름은 바꾸지 말 것.** 완료 조건: `git diff`가 주석 줄만, `npm test` 통과." Claude는 폴더마다 diff를 읽어 리뷰(코드 줄 변경 0, 증권사 지식 삭제 없음).

**Files:**
- Modify: `backend/brokers/src/**/*.ts`, `backend/brokers/test/**/*.ts`(주석만), 앱 쪽 설명이 빠지는 만큼 `backend/notes/*.md`에 옮겨 적기(Claude)
- Test: `backend/brokers/test/publicText.test.ts`

- [ ] **Step 1: 실패하는 테스트** — `publicText.test.ts`: `src/`·`test/`(이 테스트 파일 제외)에 정규식 `/MyStock|backend\/src|brokerSetup|live-check\.cjs|dividendSync|유출/` 0건.
- [ ] **Step 2:** 실행 → FAIL(28줄 안팎 — 시작 개수 기록).
- [ ] **Step 3:** 폴더별 OpenCode 위임 → 리뷰(`git diff --word-diff`로 코드 변경 0 확인) → 다음 폴더.
- [ ] **Step 4:** "앱"이 들어간 주석 줄을 `grep -rn "앱" src test`로 뽑아 Claude가 한 줄씩 판정·수정.
- [ ] **Step 5:** `npm test` 개수·결과가 Task 3 직후와 같다. `publicText.test.ts` PASS.
- [ ] **Step 6:** 커밋 `docs(brokers): 주석을 라이브러리 기준으로 정리`.

### Task 5: 암호화 저장소 (`createEncryptedFileStore`·`createPlainFileStore`)

**위임:** Claude(보안 코드 — 직접). 테스트 파일 뼈대만 OpenCode에 맡길 수 있음.

**Files:**
- Create: `backend/brokers/src/stores/encryptedFileStore.ts`, `backend/brokers/src/stores/plainFileStore.ts`, `backend/brokers/src/stores/index.ts`
- Modify: `backend/brokers/src/index.ts`(내보내기)
- Test: `backend/brokers/test/fileStores.test.ts`

**Interfaces:**
- Produces:
  - `createEncryptedFileStore(opts: { dir: string; key: Buffer | string }): <T extends object>(fileName: string) => AsyncKeyValueStore<T>`
  - `createPlainFileStore(opts: { dir: string }): { secretStore<T extends object>(fileName: string): AsyncKeyValueStore<T>; cacheStore<T>(fileName: string, initial: T): KeyValueStore<T> }`
  - 파일 형식(암호화): JSON `{ "v": 1, "alg": "aes-256-gcm", "iv": <base64 12바이트>, "tag": <base64>, "data": <base64> }`

- [ ] **Step 1: 실패하는 테스트** — `fileStores.test.ts`(임시 폴더):
  - 왕복: `write({ token: 'fake-token' })` → `read()` 같은 값.
  - 파일 본문에 `fake-token` 문자열이 없다(평문 아님), `v === 1`.
  - 다른 키로 만든 저장소의 `read()` → `null`(던지지 않음), 경고 로그 1회(로그에 값 없음).
  - 파일의 `data` 한 글자 변조 → `read()` `null`.
  - `key` 누락·빈 문자열·31바이트 → 생성 시 `TypeError`(메시지에 "32바이트").
  - 파일 모드 `0o600`, 폴더 `0o700`(POSIX만, Windows는 건너뜀).
  - `remove()` 후 `read()` → `null`, 없는 파일 `remove()`는 던지지 않음.
  - 쓰기 도중 임시 파일이 남지 않음(쓰기 후 폴더에 `*.tmp` 없음).
  - `createPlainFileStore`: 왕복, 파일이 평문 JSON, `cacheStore` 손상 파일 → `initial` 반환.
- [ ] **Step 2:** 실행 → FAIL.
- [ ] **Step 3:** 구현 — `node:crypto` `randomBytes(12)`·`createCipheriv('aes-256-gcm')`, 쓰기는 `<file>.<pid>.tmp` → `rename`, `mkdir(dir, { recursive: true, mode: 0o700 })`.
- [ ] **Step 4:** PASS + `npm test` 전체.
- [ ] **Step 5:** 커밋 `feat(brokers): 토큰 암호화 파일 저장소(AES-256-GCM)와 평문 저장소`.

### Task 6: 실서버 점검 본체를 공유 트리로

**위임:** Claude가 본체 인터페이스와 첫 증권사(KIS)를 옮기고, 나머지 증권사(toss·nh·kiwoom·ls·db·kb)의 이동은 하나씩 OpenCode `developer` — "scripts/<b>-live-check.cjs의 증권사 전용 점검을 backend/brokers/scripts/live-check/<b>.cjs로 옮겨 KIS와 같은 모양(`module.exports = async function run(ctx)`)으로. 앱 모듈(src/…)을 require하는 부분은 옮기지 말고 원래 파일에 남겨라. 출력에 계좌번호·금액·종목 금지 규칙 유지". 실서버 실행 검증은 **사용자 확인 후** Claude가.

**Files:**
- Create: `backend/brokers/scripts/live-check/core.cjs`(기록·요약·필드 검사·응답 모양 기록 — 지금 `scripts/lib/live-check.cjs`의 비앱 부분), `backend/brokers/scripts/live-check/<broker>.cjs`, `backend/brokers/scripts/live-check/cli.cjs`(라이브러리 실행: 자격증명 환경변수 `KBA_<BROKER>_<FIELD>` 또는 `live-check.credentials.json`, 토큰은 `createEncryptedFileStore({ dir: '.live-check/tokens', key: process.env.KBA_TOKEN_KEY })`, 토스는 시작 전 "이 계정의 다른 연결이 끊긴다" y/N 확인)
- Modify: `scripts/lib/live-check.cjs`(Electron 준비 + `ensureBrokersConfigured` 후 `core.cjs` 호출), `scripts/*-live-check.cjs`(앱 전용 점검만 남기고 본체 호출), `backend/brokers/package.json` scripts `check:<broker>`, `.gitignore`(공유 트리 안: `live-check.credentials.json`, `.live-check/`)
- Test: `backend/brokers/test/liveCheckCore.test.ts`(가짜 fetch로 core가 `--record` 시 `spec/snapshots/<b>-live.json`에 값 없이 필드 모양만 쓰는지)

**Interfaces:**
- Produces: `core.cjs` — `runLiveCheck(broker: string, opts: { deps: BrokerDeps; record: boolean; out?: string }): Promise<{ pass: number; warn: number; fail: number }>`; 증권사 모듈 `module.exports = async function run(ctx)`(ctx는 지금과 같은 필드).

- [ ] **Step 1: 실패하는 테스트** — `liveCheckCore.test.ts`: 가짜 KIS 응답으로 `runLiveCheck('kis', { deps: 메모리, record: true, out: 임시 })` → 결과 `fail === 0`, 기록 파일에 응답의 숫자 값(가짜 `'12345678'`)이 없고 필드 이름은 있다.
- [ ] **Step 2:** FAIL → **Step 3:** core·KIS 구현 → PASS.
- [ ] **Step 4:** 나머지 증권사 OpenCode 위임(하나씩 리뷰, 각자 `node --check` 통과).
- [ ] **Step 5:** 사용자 확인 후 `npm run check:kis`(MyStock, 앱 토큰 — 재발급 없음) 실행, 결과 PASS/WARN 요약만 보고.
- [ ] **Step 6:** 커밋 `refactor: 실서버 점검 본체를 증권사 패키지로(앱 전용 점검은 MyStock)`.

### Task 7: 라이브러리 저장소 파일들 (공유 트리 안)

**위임:** OpenCode `developer`로 파일 하나씩(초안) → Claude 리뷰: `LICENSE`(MIT 원문, `Copyright (c) 2026 ChangWoo Lee`), `NOTICE`, `spec/README.md`, `CONTRIBUTING.md`, `CHANGELOG.md`(`## 0.1.0`), `.gitignore`, `.github/dependabot.yml`·`CODEOWNERS`·`rulesets/*.json`(MyStock 것 복사 후 저장소 이름만). README·CLAUDE.md·notes 나누기·워크플로는 Claude.

**Files:**
- Create(`backend/brokers/` 아래): `LICENSE`, `NOTICE`, `README.md`, `CHANGELOG.md`, `CONTRIBUTING.md`, `.gitignore`, `.gitleaks.toml`(허용 목록: 토스·키움 명세 예시 2개만), `eslint.config.mjs`(await 누락·Promise 조건 규칙만), `CLAUDE.md`(기존 `backend/brokers/CLAUDE.md`를 라이브러리 기준으로 다시 씀) + `AGENTS.md` → `CLAUDE.md` 심볼릭 링크, `notes/*.md`(증권사 지식 — `backend/notes/` 4개에서 옮김), `spec/README.md`, `.github/workflows/ci.yml`·`spec-watch.yml`·`release.yml`, `.github/dependabot.yml`, `.github/CODEOWNERS`, `.github/rulesets/main.json`·`tags.json`
- Modify: `backend/brokers/package.json`(devDependencies: typescript 정확 고정·tsx·eslint·typescript-eslint·@types/node·openapi-typescript — MyStock 루트와 같은 버전, scripts `build`·`lint`·`typecheck:test`·`test`·`check:*`·`audit:public`)
- Test: `backend/brokers/test/repoFiles.test.ts`

- [ ] **Step 1: 실패하는 테스트** — `repoFiles.test.ts`: 위 파일이 모두 있다, `AGENTS.md`가 `CLAUDE.md`를 가리키는 심볼릭 링크, `LICENSE` 첫 줄 `MIT License`, `NOTICE`에 `spec/snapshots`·`spec/kis-catalog.json`·`test/fixtures` 언급, `release.yml`에 `id-token: write`와 `--provenance`, README에 "테스트 전용"·"토큰 파일 옆에 두지"·`@ultracat/source` 문장.
- [ ] **Step 2:** FAIL → **Step 3:** 파일 작성(위임분 리뷰) → **Step 4:** PASS + `git ls-files -s backend/brokers/AGENTS.md`가 `120000`.
- [ ] **Step 5:** `release.yml`: `v*` 태그 → `npm ci` → build·test → `npm install -g npm@latest` → `npm publish --provenance --access public` → `npm view @ultracat/korea-broker-api@${version} version`이 보일 때까지 30초 간격 최대 10분.
- [ ] **Step 6:** 커밋 `chore(brokers): 라이브러리 저장소 파일(MIT·NOTICE·README·CI·release)`.

### Task 8: 공개 전 점검 스크립트

**위임:** OpenCode `developer` 초안 → Claude 리뷰.

**Files:**
- Create: `backend/brokers/scripts/audit-public.cjs`(`npm run audit:public`)
- Test: `backend/brokers/test/auditPublic.test.ts`

**Interfaces:**
- Produces: `audit-public.cjs` 종료 코드 0 = 자동 검사 통과, 출력 = 사람 판정이 필요한 줄 목록(파일:줄:내용 앞 80자).

- [ ] **Step 1: 실패하는 테스트** — 임시 폴더에 ① `123-45-678901` ② 10자리 숫자 ③ `a@b.com` ④ `010-1234-5678` ⑤ "MyStock" 주석을 넣은 파일 → 스크립트가 5줄 모두 "판정 필요"로 출력. 깨끗한 폴더 → 출력 0줄.
- [ ] **Step 2:** FAIL → **Step 3:** 구현 — 검사: 정규식 4종(계좌번호 모양·10자리 이상 숫자·이메일·전화번호), 앱·사고 낱말, `gitleaks detect --no-git -c .gitleaks.toml`(설치돼 있으면), `npm pack --dry-run --json` 파일 목록이 `dist/**`·`package.json`·`README.md`·`LICENSE`·`NOTICE`·`CHANGELOG.md`뿐, `dist/**/*.js`에 주석 없음, `package.json`에 `@` 이메일 없음.
- [ ] **Step 4:** PASS → **Step 5:** 실제 트리에 실행 → "판정 필요" 줄을 Claude가 한 줄씩 판정한 표를 **사용자에게 보고**(값 자체는 보고에 쓰지 않고 위치·종류만). 수정할 것은 고친다.
- [ ] **Step 6:** 커밋 `chore(brokers): 공개 전 점검 스크립트`.

### Task 9: 동기화 스크립트·릴리스 관문

**위임:** Claude(판정 로직), 테스트 데이터 준비만 OpenCode 가능.

**Files:**
- Create: `scripts/brokers-sync.cjs`(`brokers:sync-status|push|pull|release-check`), `scripts/lib/brokersSync.cjs`(순수 판정 함수)
- Modify: 루트 `package.json` scripts, `scripts/release.cjs`(`tag` 명령 첫머리에 `release-check` 호출), `.github/workflows/release.yml`(MyStock — 빌드 잡 전에 `npm run brokers:release-check`)
- Test: `backend/test/brokersSync.test.ts`

**Interfaces:**
- Produces:
  - `syncState(local: string, remote: string, base: string | null): 'same' | 'local-ahead' | 'remote-ahead' | 'diverged'`(트리 해시 비교 — 같은 트리면 `'same'`)
  - `compareDist(localDir: string, tarballDir: string): { same: boolean; diffs: string[] }`(상대 경로 목록, `.js`·`.d.ts` 바이트 비교)
  - 상수 `BROKERS_PREFIX = 'backend/brokers'`, `BROKERS_REMOTE = 'https://github.com/ultracat/korea-broker-api.git'`

- [ ] **Step 1: 실패하는 테스트** — `syncState`: 같은 트리 → `same`; 로컬만 바뀜 → `local-ahead`; 원격만 → `remote-ahead`; 둘 다 → `diverged`. `compareDist`: 같은 두 폴더 → `same`, 한 파일 1바이트 다름 → `diffs`에 그 경로, 한쪽에만 있는 파일 → `diffs`.
- [ ] **Step 2:** FAIL → **Step 3:** 구현. `release-check`: ① `syncState === 'same'` ② `npm view @ultracat/korea-broker-api@<version> version` 30초 간격 최대 10분 ③ `npm pack <name>@<version>` 풀어서 `compareDist`, 다르면 양쪽 TypeScript 버전을 함께 출력. 하나라도 실패면 종료 코드 1 + 무엇을 할지(push/pull/배포/TS 맞춤) 안내.
- [ ] **Step 4:** PASS. (`push`·`pull`은 `git subtree` 감쌈 — 실제 실행은 Task 14 이후.)
- [ ] **Step 5:** 커밋 `feat: 증권사 패키지 동기화 상태·릴리스 관문`.

### Task 10: MyStock 문서 갱신

**위임:** OpenCode `developer`로 문서별 초안(루트 `CLAUDE.md`·`README.md` 라이선스/아키텍처 절·`CHANGELOG.md`·`electron/notes/릴리스.md`·`backend/CLAUDE.md`) → Claude 리뷰(사실 대조, 120줄 한도 등 기존 규칙).

**Files:**
- Modify: 루트 `CLAUDE.md`(어디를 읽나 표, 브로커 확장 포인트 → "고친 뒤 `brokers:push`", 릴리스 관문), `README.md`(`backend/brokers/`는 MIT `@ultracat/korea-broker-api`, 나머지 AGPL), `backend/CLAUDE.md`·`backend/notes/*`(앱 쪽만), `electron/notes/릴리스.md`, `CHANGELOG.md`(다음 버전 절), 기존 `backend/brokers/CLAUDE.md`는 Task 7에서 라이브러리 기준으로 바뀜
- Test: 없음(문서) — `npm run lint`·`npm test` 통과 유지, 링크 깨짐 없음(`grep -o '](\S*\.md)'` 대상 파일 존재)

- [ ] **Step 1:** 초안(OpenCode) → **Step 2:** 리뷰·수정 → **Step 3:** 링크 확인 → **Step 4:** 커밋 `docs: 증권사 패키지 분리·동기화·릴리스 관문 반영`.
- [ ] **Step 5:** 이 브랜치를 PR로 → CI 통과 → 사용자 확인 후 머지(관리자 우회). 이 시점 MyStock은 동작 변화 없이 새 구조.

### Task 11: 라이브러리 저장소 내보내기(로컬)

**위임:** Claude.

- [ ] **Step 1:** 기준 커밋 기록: `git rev-parse HEAD`(main, Task 10 머지 후) → 계획 파일 끝 "기록"에 적는다.
- [ ] **Step 2:** `git archive HEAD backend/brokers | tar -x --strip-components=2 -C ~/work/korea-broker-api`(새 폴더), `cd ~/work/korea-broker-api && git init -b main`.
- [ ] **Step 3:** `npm install`(라이브러리 자체 lock 생성) → `npm run build && npm run lint && npm run typecheck:test && npm test` → PASS, brokers 테스트 개수가 MyStock 쪽과 같다. `npm run audit:public` → 자동 검사 통과.
- [ ] **Step 4:** `package-lock.json`을 MyStock `backend/brokers/`에도 복사해 두 트리를 같게(다음 PR에 포함).
- [ ] **Step 5:** 첫 커밋(작성자 ultracat) `chore: @ultracat/korea-broker-api 0.1.0`. **아직 push하지 않음.**

### Task 12: 저장소 공개 (사용자 확인)

- [ ] **Step 1:** 사용자에게 확인: "`ultracat/korea-broker-api` 공개 저장소를 만들고 push합니다. 되돌리기 어렵습니다(Task 8 점검 결과 첨부)."
- [ ] **Step 2:** `gh repo create ultracat/korea-broker-api --public --source ~/work/korea-broker-api --push`.
- [ ] **Step 3:** 설정: rulesets(`gh api -X POST repos/ultracat/korea-broker-api/rulesets --input .github/rulesets/main.json`, tags 동일), 비밀값 스캔·push 차단, Dependabot 경보·보안 업데이트, 비공개 취약점 신고, Actions 기본 토큰 읽기 전용.
- [ ] **Step 4:** 저장소 CI 첫 실행 통과 확인(`gh run watch`).

### Task 13: 첫 배포·trusted publisher (사용자가 직접)

- [ ] **Step 1:** 사용자 안내: `cd ~/work/korea-broker-api && npm login && npm publish --access public`(2FA 코드). 앞서 `npm pack --dry-run` 목록을 다시 보여 준다.
- [ ] **Step 2:** `npm view @ultracat/korea-broker-api@0.1.0 version` → `0.1.0`(보일 때까지 다시).
- [ ] **Step 3:** 사용자가 npmjs.com 패키지 설정 → Trusted Publisher: GitHub Actions, `ultracat/korea-broker-api`, `release.yml`. (Claude는 브라우저로 화면 위치만 안내, 설정 변경은 사용자)
- [ ] **Step 4:** MyStock `npm run brokers:release-check`의 ②·③을 수동으로 한 번 실행해 0.1.0과 `dist`가 같은지 확인(①은 Task 14 후).

### Task 14: MyStock ↔ 라이브러리 subtree 연결 PR

**위임:** Claude.

- [ ] **Step 1:** MyStock 새 브랜치에서 `git diff <Task 11 기준 커밋> -- backend/brokers`가 비었는지(그 사이 바뀐 게 있으면 라이브러리에 먼저 PR).
- [ ] **Step 2:** `git rm -r -q backend/brokers && git commit -m "chore: backend/brokers를 subtree로 바꾸기 위해 제거"` → `git subtree add --prefix=backend/brokers https://github.com/ultracat/korea-broker-api.git main --squash`.
- [ ] **Step 3:** `git diff <Step 2 이전 커밋>^ -- backend/brokers` → 내용 차이 없음(lock 파일 포함). `npm run build && npm test`·`npm run brokers:sync-status` → `same`.
- [ ] **Step 4:** MyStock의 `.github/workflows/spec-watch.yml` 삭제(라이브러리에서만 돈다), `ci.yml` 생성물 diff 검사는 유지. 커밋.
- [ ] **Step 5:** PR → CI → `npm run package:mac`으로 띄워 확인 → 사용자 확인 후 머지.

### Task 15: 동기화 한 바퀴 시험

- [ ] **Step 1:** MyStock에서 `backend/brokers/README.md` 한 줄 수정 PR 머지 → `npm run brokers:push` → 라이브러리 PR 생성(`gh pr create -R ultracat/korea-broker-api`) → CI → 머지. 공개될 커밋 메시지를 push 전에 `git log`로 확인.
- [ ] **Step 2:** 라이브러리에서 `CHANGELOG.md` 한 줄 수정 PR 머지 → MyStock `npm run brokers:pull` → PR → 머지.
- [ ] **Step 3:** `npm run brokers:sync-status` → `same`. 결과를 사용자에게 보고.

## 기록

- Task 11 기준 커밋: MyStock `ebe147d`(작업 브랜치 — main 머지 전, 머지가 backend/brokers를 바꾸면 다시 내보냄) → 라이브러리 첫 커밋 `1f158ae`,
  두 트리 해시 같음(`9ef5f77`). 내보낸 뒤 고친 것: 단독 `npm install` ERESOLVE → `overrides`(a350a0f), 라이브러리 lock을 MyStock에도(ebe147d).
- OpenCode 위임 결과(작업별 시도 횟수·Claude가 넘겨받은 작업): (실행 때 기록)

# electron

Electron 메인 프로세스. `@mystock/backend`를 직접 `import`해서 같은 프로세스 안에서
Express 서버를 구동하고(별도 프로세스 아님), 렌더러 창을 띄운다.

**상세·경과는 `notes/`에 있다 — 고칠 주제의 노트를 먼저 읽는다.** 이 파일은 폴더의 파일을 읽을 때마다
자동으로 실리므로 요약·함정만 둔다 — 새 상세·실측 기록은 해당 노트에 쓴다.

| 주제 | 문서 | 언제 읽나 |
|---|---|---|
| 메인 프로세스(`main.ts`) | [notes/메인-프로세스.md](notes/메인-프로세스.md) | `setName`·포트·단일 인스턴스·창 생성·`webPreferences`·외부 링크·메뉴를 고칠 때 |
| 플랫폼별 배포용 빌드 | [notes/배포-빌드.md](notes/배포-빌드.md) | `package.json` `"build"`·`afterPack.cjs`·Mac/Linux/Windows 패키징·용량·서명을 건드릴 때 |
| GitHub Actions 릴리스 | [notes/릴리스.md](notes/릴리스.md) | `release.yml`·`release:tag`/`release:build`·출처 증명·버전 올리기 |
| 앱 아이콘 | [notes/앱-아이콘.md](notes/앱-아이콘.md) | 로고·`generate:icons`·런타임 아이콘을 바꿀 때 |
| OS 알림·PDF, 로그, 화면 줌 | [notes/로그-알림-줌.md](notes/로그-알림-줌.md) | 알림·PDF 저장, `logging.ts`/`redact.ts`, 크래시 처리, 줌 메뉴·핀치 |
| 보안 하드닝 | [notes/보안-하드닝.md](notes/보안-하드닝.md) | CSP·fuses·원격 디버깅·환경 변수·hardened runtime·Dependabot을 건드릴 때, 렌더러에 외부 자원을 들일 때 |

## 핵심 파일

- `src/index.cjs` — **dev 전용** 진입점(`tsx/cjs` 등록 → `main.ts` require). `package.json`의 `"main"`(`dist/main.js`, 아래 "개발/빌드")과 별개.
- `src/main.ts` — 실제 로직. 맨 위 `app.setName` → `setupFileLogging()` → 실행 차단 판단(`blockedLaunchReason()`·`UNSAFE_NODE_ENV`)
  → 단일 인스턴스 락 → `whenReady()`의 `startApp()`(`findFreeBackendPort()` → `startServer()` → `createWindow()`). 상세 [notes/메인-프로세스.md](notes/메인-프로세스.md).
- `src/logging.ts`·`src/redact.ts`(테스트 `test/redact.test.ts`) — 로그 파일·가림. [notes/로그-알림-줌.md](notes/로그-알림-줌.md).
- `assets/icon.png` — 런타임 아이콘(생성물). 패키징 설정은 루트 `package.json`의 `"build"`, 훅은 루트 `scripts/afterPack.cjs`,
  맥 권한은 `build/entitlements.mac.plist`, dev 진입은 `scripts/dev.cjs`·`scripts/dev-electron.cjs`.

### 포트는 고정이 아니다

(2026-11-09) 백엔드는 `findFreeBackendPort()`가 4317부터 20개 중 빈 포트를 골라 렌더러 URL 해시(`#token=…&port=…`)로 넘기고,
dev Vite는 `scripts/dev.cjs`가 5173부터 골라 `MYSTOCK_VITE_PORT`로 Vite·Electron 둘 다에 넘긴다. dev origin은 `extraOrigins`로 CORS에 추가.
⚠ Vite에 `strictPort: false`만 주면 Electron은 여전히 5173(남의 앱)을 연다. ⚠ 빈 포트 판단은 127.0.0.1과 **::1 둘 다**.
전문은 [notes/메인-프로세스.md](notes/메인-프로세스.md).

## ⚠ 여러 작업에서 걸리는 함정

- **`app.setName('@mystock/electron')`이 파일 맨 위 제일 먼저** — 없으면 실행 방식에 따라 `userData`가 `"Electron"`으로 바뀌어
  보유 종목·배당 기록이 통째로 안 보이는 회귀가 실제로 났다. 기존 폴더명 그대로라 마이그레이션 불필요. 로그 폴더도 이 이름을 따른다.
- **앱은 한 번에 하나** — `requestSingleInstanceLock()` 실패한 두 번째 인스턴스는 백엔드·창 없이 종료. 창이 파괴됐으면 `isDestroyed()`로 확인 후 새로 연다.
- **`startServer()`가 반환한 서버의 `'error'`(EADDRINUSE 등)를 반드시 처리** — 안 하면 API가 이유 없이 실패하거나 메인 프로세스 오류 팝업.
- **창은 `show: false` + `ready-to-show`에서 `show()`** — 흰 화면 방지. 로드 자체가 실패하면 창이 영영 안 보일 수 있다(타임아웃 없음).
- **CSP는 패키징 빌드에만 들어간다** — 위반은 dev에선 안 보인다. 렌더러에 외부 자원을 들이면 `frontend/vite.config.ts`의 `CSP`를 고치고 **패키징해서** 확인.
- **패키징본은 `--remote-debugging-*`가 붙으면 즉시 `app.exit(1)`** → 패키징본은 CDP로 검증 못 한다(dev에서 `vite build` 결과를 `loadFile`로).
  ⚠ CDP `Runtime.evaluate`로 `eval`을 시험할 땐 `allowUnsafeEvalBlockedByCSP: false`.
- **배포물에 주석을 싣지 않는다**(2026-11-26, `removeComments`) — 주석의 "예:" 값이 실데이터였고 app.asar로 배포됐다. 예시는 가짜 값만.
- **Mac 메뉴의 View 줌 항목은 빼 둔 것**이고 `did-finish-load`마다 `setZoomFactor(1)` — 페이지 줌과 CSS 배율이 **곱해진다**(페이지 줌은 origin별로 디스크에 기억됨).
- **렌더러에서 `new Notification` 금지** — `denyAllPermissions()`가 거절한다. 알림·PDF는 백엔드가 `require('electron')`으로(별도 IPC 없음).
- **로그 가림의 숫자열 규칙은 백엔드 `maskDigitRuns` 한 곳에서만 고친다** — `redact.test.ts` 전에 backend 빌드 필요.
- **빌드에 넣는 비밀값은 없다** — v1.0.0~v1.2.2가 Secrets 미등록으로 템플릿 빌드였는데 `::warning::`만 남아 몰랐다. 다시 넣게 되면 run 로그 경고까지 확인.
- **태그 push로는 빌드가 돌지 않는다**(2026-11-09) — `npm run release:build`로 따로. 수동 실행은 **그 ref의** 워크플로 파일로 돈다.
- **Apple Silicon에선 Windows·Linux 크로스 빌드 불가**(`rcedit`·`mksquashfs`가 x86_64) — CI 러너에서 빌드한다.
- **`afterPack.cjs` 순서: fuse 적용 → 로케일 삭제 → ad-hoc 재서명** — 거꾸로 하면 서명이 깨져 다른 맥에서 "손상된 앱".
- **맥 entitlements의 `disable-library-validation`은 빼지 않는다** — ad-hoc엔 Team ID가 없어 Electron Framework 로드 실패(실측).
  `allow-dyld-environment-variables`를 넣지 않는 것이 dylib 주입 차단이다.
- **Linux: Ubuntu 23.10+ userns 제한 때문에 `deb`가 필요**(2026-11-30) — `--no-sandbox` 자동 부착은 하지 않는다. 소스 실행은 `scripts/setup-linux-sandbox.sh`.
- **Linux 독·Alt+Tab 아이콘은 app_id ↔ `.desktop`** — `desktopName`과 `linux.syncDesktopName: true` 둘 중 하나만 있으면 어긋난다(톱니바퀴).

## 건드리지 말 것

- `webPreferences`의 `contextIsolation: true`·`nodeIntegration: false`·`sandbox: true` — 완화하지 않는다.
- 백엔드를 별도 자식 프로세스로 스폰하는 방식으로 바꾸지 않는다(아래 "자격증명 암호화와의 관계").
- fuse **`EnableCookieEncryption`은 켜지 않는다**(ad-hoc 앱에서 렌더러 fetch가 키체인 허용 창까지 멈춤, 실측). **`GrantFileProtocolExtraPrivileges`는 켜 둔다**(화면이 `file://`).
- 루트 `package.json`의 `express`/`cors` **의도적 중복 선언** — 빼면 패키징본에서 `node_modules`가 통째로 빠진다.
- `.gitignore`에 `build/`를 넣지 않는다 — 아이콘이 커밋에서 조용히 빠진다.
- 아이콘 생성물(`build/icon.*`·`build/icons/`·`assets/icon.png`·`frontend/public/icon.svg`)은 직접 안 고친다 — 원본은 `build/icon.svg`.
- 광고·외부 위젯을 넣는다면 이 창의 CSP를 넓히지 말고 별도 `WebContentsView`에.
- 패키징 뒤 `app.asar`를 손으로 고치지 않는다 — asar 무결성 검사로 안 뜬다(Mac·Windows, 의도).

## 함께 고쳐야 하는 곳

- **Electron 메이저를 올리면**: `.nvmrc`·`@types/node`(`ELECTRON_RUN_AS_NODE=1 npx electron -p process.versions.node`), 최소 macOS(README·매뉴얼 설치 표),
  safeStorage 동기 API를 다시 들이지 않았는지(46에서 제거).
- **버전 올리기**: `version.json`(단일 원천) + `package-lock.json` + `CHANGELOG.md` 맨 위 절 + 매뉴얼 "vX.Y.Z 기준" + `doc/images/10-about.png` — [notes/릴리스.md](notes/릴리스.md).
- **렌더러 외부 자원**: `frontend/vite.config.ts`의 `CSP`. **로고**: `build/icon.svg` → `npm run generate:icons`.
- **런타임 아이콘**: `main.ts`의 `APP_ICON_PATH` + 루트 `build.files`의 `electron/assets/**/*`.
- **워크플로에 외부 액션 추가**: 커밋 해시로 고정(`@<sha> # vX.Y.Z`) — `dependabot.yml`이 갱신.

## 개발/빌드

- dev 진입은 `src/index.cjs`(tsx, dev 전용), 패키징본·`electron .`은 `"main"`의 `dist/main.js`(`tsc`가 emit) — 둘을 일부러 분리했다.
- 루트 `npm run dev`의 자동 재빌드·재시작은 `scripts/dev-electron.cjs`(루트 CLAUDE.md). `electron` 워크스페이스 단독 실행·실서버 점검은 `npm run build:backend` 먼저.
  전문(재시작 중 변경 처리 `pendingReason` 등)은 [notes/메인-프로세스.md](notes/메인-프로세스.md) "개발/빌드".

## 배포·릴리스·보안 요점

- 패키징: `electron-builder`, 설정은 루트 `package.json` `"build"`, `asar: true`·`npmRebuild: false`(네이티브 모듈 없음), 세 OS 모두 서명/공증 없음.
  Mac은 macOS 13+(Electron 45), `mac.identity: null` + `afterPack.cjs` ad-hoc 재서명 → [notes/배포-빌드.md](notes/배포-빌드.md).
- 릴리스: `release.yml`의 plan → package → release(태그 ref일 때만 **초안**) → [notes/릴리스.md](notes/릴리스.md).
- 아이콘은 빌드 때(electron-builder)와 런타임(`APP_ICON_PATH`) 두 군데서 정한다 → [notes/앱-아이콘.md](notes/앱-아이콘.md).
- 보안 하드닝(격리·CSP·fuses·원격 디버깅 차단·환경 변수 차단·hardened runtime). Windows·Linux엔 주입 차단 장치가 없다 → [notes/보안-하드닝.md](notes/보안-하드닝.md).

## 자격증명 암호화와의 관계

백엔드가 이 프로세스 밖(순수 Node)에서 돌면 `credentials.ts`의 safeStorage를 못 써 자격증명이 암호화되지 않는다 — 이 폴더의 존재 이유(루트 CLAUDE.md).
safeStorage는 **비동기 API만**(Electron 45에서 동기 API 사용 중단 예고, 46에서 제거 — [backend/notes/기반-진입점.md](../backend/notes/기반-진입점.md) `secureStorage.ts`). Electron을 올릴 때 동기 API를 다시 들이지 않았는지 확인.

## 알려진 제약

- 세 플랫폼 모두 코드 서명/공증 없음. Windows NSIS 인스톨러(`MyStock Setup *.exe`)는 설치 마법사 플로우까지는 검증하지 않았다([notes/배포-빌드.md](notes/배포-빌드.md)).
- dev 자동 재시작은 루트 `npm run dev`에서만.

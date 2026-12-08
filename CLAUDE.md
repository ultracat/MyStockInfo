# MyStock

> **🔎 기존 앱의 동작이 어떻게 구현되었는지 1차로 확인할 때는 qmd 검색을 이 저장소의 색인을 먼저 사용합니다** (2026-12-03 사용자 지시)
> — MCP `qmd-mystock`(CLI `qmd --index mystock …`). 컬렉션 `mystock-code`(backend·frontend·electron·scripts 소스) · `mystock-docs`(CLAUDE.md·`*/notes/`·README·매뉴얼·CHANGELOG).
> 설정은 `~/.config/qmd/mystock.yml`(저장소 밖, PC마다 따로). 커밋·pull·push 때 로컬 git hook(`.git/hooks/qmd-reindex.sh`, 커밋 안 됨)이
> 백그라운드로 update → embed → cleanup(로그 `~/.cache/qmd/mystock-hook.log`). 커밋 전 작업 중인 변경은 `qmd --index mystock update && qmd --index mystock embed`.

여러 증권사 Open API를 연동해 보유 종목, 매입가, 손익, 비중, 배당금을 한 화면에서 보는 Electron 데스크톱 앱.
API 연동: **토스증권**, **한국투자증권(KIS, 국내 + 미국)**, **NH투자증권(나무, 모의투자 포함)**, **키움·LS·DB증권(셋 다 실키 미확인)**.
**KB증권**은 중간 형태 — 앱키가 계좌 하나에 고정돼(계좌 목록 API 없음) CSV 전용 저장소를 API로 채우는 자동 동기화만 한다
([backend/notes/KB증권.md](backend/notes/KB증권.md)). 새 증권사: API 연동은 아래 "브로커 확장 포인트", CSV 전용은
`backend/src/knownBrokers.ts`에 `hasApiIntegration: false` 한 줄.

## 어디를 읽나

npm workspaces 모노레포. 폴더별 `CLAUDE.md`는 **지도 + 여러 작업에 걸치는 함정**만 두고, 상세·경과는 같은 폴더 `notes/*.md`에
있다 — 고칠 파일이 속한 주제의 노트를 먼저 읽는다(노트 목록 표는 각 폴더 CLAUDE.md 맨 위).
**새로 알게 된 상세·경과·실측은 해당 `notes/`에 쓰고**, 폴더 CLAUDE.md엔 여러 작업에 걸치는 함정만 한두 줄로 더한다(2026-12-03 분할 — 폴더 문서가 다시 1,000줄대로 불지 않게). 같은 말을 루트와 폴더에 두 번 쓰지 않는다(루트는 항상 함께 실린다).

| 폴더 | 문서 | 담긴 것 |
|---|---|---|
| `backend/` | [backend/CLAUDE.md](backend/CLAUDE.md) | Express 서버 — 자격증명 암호화 저장, 로컬 저장소(보유·매매·배당 등), 라우트, 환율·Sheets·백업·검증 |
| `backend/brokers/` | [backend/brokers/CLAUDE.md](backend/brokers/CLAUDE.md) | 증권사 API 연동 = 공개 npm 패키지 `@ultracat/korea-broker-api`(MIT, 저장소 `ultracat/korea-broker-api`와 subtree 동기화 — 아래 "브로커 확장 포인트") |
| `frontend/` | [frontend/CLAUDE.md](frontend/CLAUDE.md) | React + Vite 렌더러 UI, 화면 줌, 공용 부품 |
| `electron/` | [electron/CLAUDE.md](electron/CLAUDE.md) | 메인 프로세스 — backend를 같은 프로세스에서 구동, 배포 빌드·릴리스·보안 하드닝 |
| `doc/` | `doc/user-manual.md` | 사용자 매뉴얼 + 스크린샷(`images/`). 버전별 변경은 루트 `CHANGELOG.md` |

- 같은 폴더의 `AGENTS.md`는 `CLAUDE.md`를 가리키는 심볼릭 링크다(다른 에이전트도 같은 지침을 읽게) — **`CLAUDE.md`만 고친다.**
- 빌드 산출물·의존성·로컬 사용자 데이터는 `.claudeignore`에 있다 — 읽거나 검색하지 않는다(특히 `backend/data/`는 실데이터).
- **사용자가 보는 동작을 바꾸면 `doc/user-manual.md`와 `README.md`도 같은 커밋에서 고친다**(둘 다 공개 사용자 문서).
  매뉴얼 스크린샷은 **금액·종목·계좌·이메일을 찍기 전에 DOM 텍스트를 가짜 문자로 바꾸고 블러를 겹친 뒤, OCR로 실데이터가 안 읽히는지
  확인**해서 넣는다(사용자 데이터 사본으로 따로 띄운 인스턴스에서, `--user-data-dir` + `--remote-debugging-port`, 토스 토큰이 계정당
  1개라 메인 앱은 닫고). 원본 캡처는 저장소에 두지 않는다. 관심종목 상세처럼 종목 하나를 크게 보여 주는 화면은 사본의 관심종목·매매내역을
  **사용자가 보유하지 않은 공개 종목과 가짜 계좌**로 바꿔 찍어도 된다(2026-11-19 — 보유 종목 목록과 대조해 고르고, 그래도 OCR 확인).

## 왜 백엔드가 Electron 메인 프로세스 안에서 도는가

API 키 암호화(`Electron safeStorage`, OS 키체인 기반)가 Electron 메인 프로세스에서만 동작한다. `electron/src/main.ts`가
`@mystock/backend`를 직접 `import`해서 같은 프로세스 안에서 `startServer()`를 호출한다 — 별도 서버 프로세스로 "개선"하지 않는다.

## 개발 워크플로

```bash
npm install
npm run build:backend   # electron이 dist/src/index.js를 require하므로 최초 1회 필요
npm run dev              # frontend(Vite) + electron을 동시에 실행
```

- **`npm run dev` 중엔 `backend/src/**`·`electron/src/**`를 고치면 저절로 다시 빌드하고 Electron을 다시 띄운다**(`scripts/dev-electron.cjs` —
  `tsc -w`가 오류 0건일 때마다, 오류가 있으면 지금 앱을 둔다. 다시 뜰 때마다 토스 토큰을 새로 받는다). `frontend/src/**`는 Vite HMR.
  dev 밖에서 백엔드를 쓰는 것(실서버 점검 `check:*` 등)은 여전히 `npm run build:backend`.
- 백엔드는 `127.0.0.1`에서만 리슨. 포트는 4317 기본, 사용 중이면 빈 포트로 옮긴다(dev Vite 5173도) — `electron/notes/메인-프로세스.md` "포트는 고정이 아니다".
- `npm run build`(backend → frontend → electron)로 전체 빌드 검증.
- `npm test`(백엔드 + 프론트 순수 함수 + Electron 로그 가림), `npm run lint`(ESLint — 스타일이 아니라 `await` 누락·Promise 조건·React 훅
  규칙·프론트의 `toISOString().slice` 금지만, `eslint.config.mjs`), `npm run typecheck:test`(테스트까지 타입 검사 — `tsx --test`는 타입을 안 본다).
  **푸시·PR마다 `.github/workflows/ci.yml`이 build → lint → typecheck:test → test → `npm audit --omit=dev`**(+ 이력 전체 gitleaks).
  CI의 Node는 **`.nvmrc`(24 — Electron 번들 Node와 같은 메이저)** 하나로 정한다. Electron 메이저를 올리면 `.nvmrc`·`@types/node`도 같이.
- **증권사 공식 명세 감시**: `spec:check`/`spec:update`/`spec:types`(쓰는 API 목록 `backend/brokers/spec/watch.json`, 생성 타입 `*Spec.gen.ts`는
  손으로 안 고침), KIS는 `kis:verify`/`kis:record`, 실서버 점검 `-- --record`. 매주 업데이트 PR은 **라이브러리 저장소의 `spec-watch.yml`**이 열고
  MyStock은 `brokers:pull`로 받는다(양쪽에서 돌면 생성 파일이 충돌).
  명세 감시·자동 테스트 전부 [backend/notes/검증-명세감시-테스트.md](backend/notes/검증-명세감시-테스트.md).
- **앱 아이콘 원본은 `build/icon.svg` 하나** — 고친 뒤 `npm run generate:icons`, 생성물은 직접 안 고침([electron/notes/앱-아이콘.md](electron/notes/앱-아이콘.md)).
- **화면 줌은 CSS `transform: scale`(돋보기 줌)** — 페이지 줌이 아니다. 사이드바는 배율 밖, 확대하면 리플로우 없이 스크롤. 배율의 단일 원천은
  `frontend/src/useZoom.ts` — [frontend/notes/화면-줌.md](frontend/notes/화면-줌.md)·[electron/notes/로그-알림-줌.md](electron/notes/로그-알림-줌.md).
- **릴리스는 GitHub Actions**(Apple Silicon에선 Windows·Linux 크로스 빌드 불가): `version.json`만 올리고 `npm run release:tag` →
  `release:build`(세 OS 빌드 + **초안** 릴리스, 노트는 `CHANGELOG.md`). 로컬 산출물은 `npm run package:mac|linux|win`. 코드 서명 없음 →
  Gatekeeper·SmartScreen 경고 — [electron/notes/릴리스.md](electron/notes/릴리스.md)·[electron/notes/배포-빌드.md](electron/notes/배포-빌드.md).

## 브로커 확장 포인트

1. `backend/brokers/src/<broker>/`에 어댑터 구현(`BrokerAdapter` 인터페이스, `backend/brokers/src/types.ts`)
2. `backend/brokers/src/registry.ts`에 등록
3. `backend/brokers/src/credentialFields.ts`에 자격증명 필드 선언 → 설정 화면 폼이 자동 렌더링(프론트엔드 수정 불필요)

라우트/프론트엔드는 `BrokerAdapter`만 의존하므로 그대로 재사용된다. **`backend/brokers/`는 공개 패키지 `@ultracat/korea-broker-api`(MIT)**이고
앱은 패키지 이름(`@ultracat/korea-broker-api`·`/util`)으로만 가져온다(workspace — 항상 소스 빌드). 주입(`configureBrokers`)·절차는 `backend/brokers/CLAUDE.md`.
- ⚠ **그 폴더는 공개 저장소와 같은 내용이다** — 앱 이야기를 쓰지 않고(테스트가 막음), brokers를 건드린 커밋은 **메시지까지 공개**되니 실데이터·앱 내부
  사정을 쓰지 않는다. 앱 변경과 다른 커밋으로 나눈다. 머지 후 `npm run brokers:push`(→ 라이브러리 PR), 라이브러리 쪽 변경은 `brokers:pull`,
  상태는 `brokers:sync-status`. **`release:tag` 전 관문**(`brokers:release-check`): 라이브러리 main과 같은 소스·그 버전이 npm에 있음·소스 빌드 dist = 배포본.

## 알아둘 것

- **각 증권사 API는 실제 공식 문서/레포를 확인하고 반영한다** — 필드명·엔드포인트·에러 처리를 추측하지 않는다
  (토스: developers.tossinvest.com/docs, KIS: github.com/koreainvestment/open-trading-api).
- **API 자격증명은 절대 커밋하지 않는다. 빌드에 넣는 비밀값은 없다** — 외부 서비스 키(Google OAuth 클라이언트, 수출입은행 환율)는 사용자가
  설정에서 입력한다([backend/notes/환율.md](backend/notes/환율.md)·[backend/notes/Google-Sheets.md](backend/notes/Google-Sheets.md)).
  실제 저장 위치는 Electron userData(`app.getPath('userData')`), `backend/data/`는 Electron 밖 단독 실행(dev/테스트)용 폴백 — `.gitignore` 제외.
- **커밋 작성자는 저장소 소유자 한 사람**(`ultracat <ultracat.lcw@gmail.com>`) — Claude 공동작성자 트레일러를 넣지 않는다. 외부 변경은
  fork → PR(`.github/CODEOWNERS`가 리뷰어 지정). **저장소는 공개(public)다**(2026-11-09 전환). 적용된 설정:
  - `main`/`v*` 태그 보호 규칙(rulesets, 정의 `.github/rulesets/*.json`) — `main`은 PR·리뷰 필수, 강제 push·삭제 금지, 태그는 생성·수정·삭제
    금지. **관리자 역할은 항상 우회**라 소유자는 `main`에 직접 push·태그 가능. JSON을 고치면 GitHub 쪽도
    `gh api -X PUT repos/ultracat/MyStockInfo/rulesets/<id> --input <json>`으로 같이 갱신한다(파일만 고치면 반영 안 됨).
  - 외부 기여자 PR은 Actions 실행 전 소유자 승인, 비밀값 스캔 + push 차단, 비공개 취약점 신고, Actions 기본 토큰 읽기 전용(릴리스 잡만 `contents: write`).
- **라이선스는 AGPL-3.0 + 상업 라이선스(이중)** — `LICENSE`(GNU 원문 그대로, 고치지 않는다), `package.json` `"AGPL-3.0-only"`, README "라이선스".
  외부 PR은 `CLA.md` 동의(PR 템플릿 체크박스)가 있어야 반영(상업 재허락 권리). 새 의존성은 AGPL-3.0 호환 라이선스만.
- **실제 계좌번호·금액·보유 종목·실데이터 건수 같은 개인 데이터를 코드·주석·문서·예시값·테스트에 쓰지 않는다** — 예시는 `123-45-678901`
  처럼 가짜로. ⚠ 2026-11-26 주석의 "예:" 값이 실제 토스 계좌번호였고 **설치 파일에까지 배포됐다** → 이력 전체를 다시 써서 지우고 빌드에서
  주석을 뺐다(`removeComments`). gitleaks(CI `secrets` 잡, `.gitleaks.toml`)는 키·토큰 모양만 보니 개인 정보는 사람이 막는다.
- 배당금은 **토스·한국투자·NH·키움·LS·DB증권은 API가 원천** — 배당금 화면 진입 시 그 계좌 배당 기록을 API 내용으로 통째로 교체
  (직접 수정·가져오기 불가, **KIS·LS 달러 배당만 예외로 수동**), 다른 증권사는 직접 입력. `amount`는 **세후**, `tax`는 원천징수 세금(세전 = 합)
  — [backend/notes/배당.md](backend/notes/배당.md).
- 계좌와 무관한 **API 부가 기능**(장 상태·매수 유의사항·지수·섹터, 다가오는 배당, KIS 공식 실현손익, 종목 정보·ETF 구성, 토스·NH·키움 투자원금)과
  **KIS 해외주식·NH(실데이터 미검증, 모의투자 합계 제외)·키움(실키 미확인)**은 `backend/CLAUDE.md` 노트 목록에서 해당 노트.
- **사용자 계획·목표 값(월 배당 목표·ISA/연금 납입과 한도·목표 비중·알림·목표가·은퇴 시뮬레이션·적립식)은 `planner.json` 하나**, OS 알림과
  보고서 PDF는 백엔드가 메인 프로세스에서 — [backend/notes/계획-알림-앱정보.md](backend/notes/계획-알림-앱정보.md). 세법 한도 기본값은 2025년 확정치.
- **화면 공용 부품**(2026-11-18 UX 정리): `Hint`·`ActionMenu`·`SectionNav`·`SortButton`·`StockCell`·`AccountCell`·`useContainerWidth`, 금액 칸
  안 `cell-sub` — 새 화면·카드도 이걸 쓴다. [frontend/notes/화면-UX-정리.md](frontend/notes/화면-UX-정리.md).
- **보안 하드닝**(CSP·fuses·원격 디버깅 차단) — 렌더러에 외부 자원을 들이면 **패키징본에서만** 깨진다([electron/notes/보안-하드닝.md](electron/notes/보안-하드닝.md)).
- 브로커별 상세(인증·Rate Limit·제약)는 `README.md`와 `backend/notes/`. 연동 점검은 `npm test`(가짜 서버) + `npm run check:<broker>`(실서버).

## 하지 않기로 한 것

- **삼성증권·미래에셋증권 어댑터는 만들지 않는다** — CSV로만 관리(확정된 결정).
- 개발자 키를 빌드에 내장하지 않는다(위 "자격증명"). `LICENSE` 원문은 고치지 않는다.

## 다음 단계 (미구현)

- **키움·LS·DB 실키 연동 확인**(키를 받으면 `check:kiwoom`/`check:ls`/`check:db -- --record` 먼저), KIS 해외·NH 실데이터 검증(`check:kis`/`check:nh`), KIS 모의투자
- 배포용 빌드 코드 서명/공증(Mac Apple Developer ID, Windows 코드 서명 인증서 — 현재는 서명 없이 배포)

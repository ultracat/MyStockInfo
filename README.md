<p align="center">
  <img src="build/wordmark.png" alt="MyStock" width="420">
</p>

<p align="center">한국어 | <a href="README.en.md">English</a></p>

# MyStock

여러 증권사에 흩어진 계좌의 보유 종목, 매입가, 손익, 비중, 배당금을 한 화면에서 보는 데스크톱 앱입니다
(macOS · Windows · Linux). 휴대폰에서 보는 [모바일 앱(Android·iOS)](#모바일-앱-androidios)도 있습니다. 서버 없이 모든 데이터를 내 기기에만 저장합니다.

| 증권사 | 연동 방식 |
|---|---|
| **토스증권** | Open API — 계좌·보유 종목·매매내역 실시간 조회, **배당 자동 동기화** |
| **한국투자증권(KIS)** | Open API — 국내·미국 주식 보유 종목·매매내역 실시간 조회, **국내 배당 자동 동기화** |
| **NH투자증권(나무)** | Open API — 여러 계좌(모의투자 포함) 국내·미국 주식 보유 종목·매매내역 실시간 조회, **배당 자동 동기화** (실데이터 검증 전) |
| **키움증권** | REST API — 앱키에 묶인 계좌 하나의 국내·미국 주식 보유 종목·매매내역 실시간 조회, **배당 자동 동기화** (⚠ **실제 키로 연동 확인 전**) |
| **LS증권** | REST API — 앱키에 묶인 계좌 하나의 국내·미국 주식 보유 종목·매매내역 실시간 조회, 국내 배당 자동 동기화(달러 배당은 직접 입력) (⚠ **실제 키로 연동 확인 전**) |
| **DB증권** | REST API — 앱키에 묶인 계좌 하나의 국내·미국 주식 보유 종목·매매내역 실시간 조회, 국내·미국 배당 자동 동기화 (⚠ **실제 키로 연동 확인 전**) |
| **KB증권** | Open API로 연동한 계좌 하나만 보유 종목·매매내역 자동 동기화, 나머지 계좌와 배당은 CSV·직접 입력 |
| **삼성증권 · 미래에셋증권** | API 연동 없음 — CSV로 보유 종목·매매내역 관리, 배당은 직접 입력 |

## 모바일 앱 (Android·iOS)

PC 앱의 자산 현황을 휴대폰에서 보는 **조회 전용** 앱입니다(미리보기).

| 대시보드 | 대시보드(맨 아래) | 보유 | 배당 |
|---|---|---|---|
| <img src="docs/images/16-mobile-dashboard.png" width="200" alt="모바일 대시보드 — 보유 주식 평가금액, 손익, 상위 종목"> | <img src="docs/images/16-mobile-dashboard-c.png" width="200" alt="모바일 대시보드 — 월별 배당과 순자산 흐름"> | <img src="docs/images/16-mobile-holdings.png" width="200" alt="모바일 보유 — 증권사별 종목과 손익"> | <img src="docs/images/16-mobile-dividends.png" width="200" alt="모바일 배당 — 연도별 합계와 월별 그래프"> |

<sub>앱에 들어 있는 예시 데이터로 찍은 화면입니다(실제 계좌가 아님).</sub>

- **대시보드·보유·배당** — 총 평가금액과 손익, 오늘 손익, 종목·증권사 비중, 연도별 받은 배당과 앞으로 12개월 예상 배당을 봅니다. 보유 탭에서 PC가 내보낸 매매내역과 관심종목도 봅니다. 편집·CSV 가져오기와 그 밖의 화면은 PC 앱에서 합니다.
- **데이터 연결** — 증권사 API 키를 휴대폰에 넣거나, PC 앱의 데이터를 암호로 잠근 파일 또는 Google 시트로 가져옵니다. 연결 전에 **예시 데이터로 둘러보기**도 됩니다.
- **서버 없음** — 키는 휴대폰의 보안 저장소(Android Keystore · iOS 키체인)에만 두고, 기기 백업에서도 뺍니다. 앱 잠금(지문·얼굴·기기 암호)과 금액 가리기가 있습니다.

| | 받을 파일 | 설치 |
|---|---|---|
| **Android** 8.0 이상 | `mystock-<버전>.apk` | 휴대폰에서 받아 열고, "출처를 알 수 없는 앱"을 허용하면 바로 설치됩니다 |
| **iPhone·iPad** iOS 16 이상 | `mystock-<버전>-ios-unsigned.ipa` | App Store 앱이 아니라서 **내 Apple ID로 서명해** 설치합니다(AltStore·Sideloadly 등). 무료 Apple ID는 **7일마다** 다시 서명해야 합니다 |

[GitHub Releases](https://github.com/ultracat/MyStockInfo/releases)에서 **`mobile-v`로 시작하는 릴리스**(Pre-release 표시)를 찾으세요 — "Latest"는 PC 앱입니다.
설치 순서와 사용법은 [매뉴얼의 "모바일 앱"](docs/user-manual.md#16-모바일-앱-androidios-미리보기), 버전별 변경은 [모바일 변경 내역](mobile/CHANGELOG.md)을 보세요.
토스증권은 IP를 등록한 와이파이에서만 조회됩니다. [개인정보 처리방침](PRIVACY.md) · Google Play 서비스 라이브러리를 위한 [AGPL-3.0 추가 허가](LICENSE-EXCEPTION.md)

## 다운로드와 사용법

- **설치 파일**: [GitHub Releases](https://github.com/ultracat/MyStockInfo/releases)에서 OS에 맞는 파일을 받습니다.
  - macOS(Apple 칩, macOS 13 이상) `.dmg`, Windows `.exe`(64비트), Linux `.deb`(Ubuntu·Debian 계열, Ubuntu 23.10 이후는 이것) · `.AppImage`(x86_64)
  - 릴리스마다 `SHA256SUMS.txt`가 함께 올라갑니다 — 받은 파일이 진짜인지 확인하는 방법은
    [매뉴얼의 "받은 파일 확인하기"](docs/user-manual.md#받은-파일-확인하기-선택)를 보세요.
    v1.6.2부터는 릴리스 파일마다 GitHub 빌드 출처 증명도 붙어 있어 `gh attestation verify <파일> --repo ultracat/MyStockInfo`로 확인할 수 있습니다.
- **사용자 매뉴얼**: [`docs/user-manual.md`](docs/user-manual.md) — 화면별 사용법, API 키 발급 안내(증권사·Google·한국수출입은행), 백업/복원, 문제 해결.
- **변경 내역**: [`CHANGELOG.md`](CHANGELOG.md) — 버전별 새 기능과 수정(최신 v1.11.1). 새 버전으로 바꿔 설치해도 데이터와 API 키는 그대로 남습니다
  ([매뉴얼의 "새 버전으로 업데이트"](docs/user-manual.md#새-버전으로-업데이트)).
- **모바일 앱(Android·iOS, 미리보기)**: 위 [모바일 앱](#모바일-앱-androidios)을 보세요.
- ⚠ 설치 파일은 **OS별 코드 서명 인증서로 서명되어 있지 않아** 처음 실행할 때 macOS·Windows가 막습니다.
  OS별 허용 방법(macOS 15부터는 우클릭 → 열기가 통하지 않음)은
  [매뉴얼의 "부록. 서명하지 않은 앱 처음 실행하기"](docs/user-manual.md#부록-서명하지-않은-앱-처음-실행하기)를 보세요.

## 주요 기능

- **대시보드** — 모든 증권사·계좌를 합친 매입/평가금액, 손익(배당 제외·포함), 오늘 손익(전일 대비 — 전일 종가를 주지 않는 증권사는 토스·한국투자증권 시세로), 보유·섹터 비중, 월별 배당, 월별 수익률(코스피·코스닥 비교), 순자산 추이, 예수금·직접 입력 자산·대출까지 더한 총자산,
  달러 자산 손익의 주가·환율 효과, ETF 구성까지 펼친 실질 보유 비중.
- **보유 종목** — 증권사·계좌별 손익·비중, 배당 포함 손익, 입금 기준 투자원금과 연환산 수익률(XIRR, 토스·NH·키움), 매수 유의사항·장 상태.
- **종목별 수익** — 여러 계좌의 같은 종목을 합쳐 투자금·평가금·누적배당·총 수익률을 한 줄로.
- **배당금** — 월별·증권사별 배당과 수익률(세후 기준), API 증권사는 자동 동기화, 다가오는 배당·앞으로 12개월 예상과 월 배당 목표(한국투자증권 키 필요),
  배당 달력(캘린더 파일로 저장 가능), 종목별 배당수익률(YOC), 보유 종목의 해마다 주당 배당 증감(배당 성장).
- **매매내역 · 실현손익** — 월별 매수/매도, 이동평균법 실현손익과 해외주식 양도세 참고용 추정치와 신고 자료 CSV(결제일 환율, 선입선출·이동평균), 판 종목의 판 가격과 지금 주가 비교, 증권사 공식 실현손익과 대조, 연말 절세 도우미, ISA 비과세·납입 한도(이월 포함)와 연금 세액공제 한도 관리, 고배당기업 배당 분리과세 비교, 적립식 계획 추적.
- **분석** — 지수(코스피·코스닥·S&P500·나스닥100) 대비 성과, 다 판 종목까지 넣은 시간가중 수익률, 종목별 수익 기여도(가격·환율·배당), 변동성·최대 낙폭·베타·상관계수, 내가 정한 기준과 견주는 포트폴리오 점검, 통화·자산군·계좌 유형 분산, 수수료·세금 비용, 은퇴·목표 자산 시뮬레이션.
- **리밸런싱 · 보고서** — 종목별 목표 비중(현재 비중으로 채워 시작, 현금 목표 선택)과 맞추는 데 필요한 매수·매도(추가 투자금 배분), 월간·연간 보고서 PDF 저장.
- **관심종목 · 종목 링크** — 현재가·등락률·목표가 알림, 종목 상세(일봉 차트와 이동평균·거래량·내 매매 표시, 기간 수익률·52주 범위, 지수·다른 관심종목과 수익률 비교,
  배당 이력과 다음 배당, "지금 산다면" 계산, 메모), 국내 종목 투자지표(PER·PBR 등)·재무·투자의견·ETF 구성과 미국 종목 PER·시가총액(한국투자증권 키 필요).
- **설정** — API 키(OS 키체인 암호화), 환율 인증키, 계좌 별칭·세금 유형, 백업/복원(하루 한 번 자동 백업 포함), Google Sheets 연동(실험적 — 설정에서 자동 내보내기를 켜면 데이터가 바뀔 때 별도의 "MyStock (휴대폰용)" 시트를 덮어쓰고, 그 시트 ID를 휴대폰 앱에 붙여 넣습니다. 직접 고쳐서 불러오는 "MyStock" 시트는 건드리지 않습니다).
- **AI 연결** — Claude Desktop·Claude Code에서 내 포트폴리오를 물어볼 수 있습니다(이 PC 안의 읽기 전용 MCP 서버). 처음에는 꺼져 있고, 켜도 기본은 금액을 빼고 비중만 5% 구간으로 보냅니다. ⚠ AI가 읽은 내용은 그 AI를 만든 회사로 전송됩니다.
- **알림** — 배당 입금, 관심종목 목표가, 보유 종목 새 매수 유의사항, 배당 마지막 매수일, 주당 배당 변화, 내 종목의 중요한 공시(OpenDART 인증키 필요), 금요일 주간 요약(컴퓨터 알림 센터, 앱이 켜져 있을 때 — 창을 닫아도 트레이에 남아 확인하고, 토스증권 연결이 다른 기기에 끊기면 한 번 알려 줍니다. 로그인할 때 자동 실행도 고를 수 있습니다).
- **편의** — 빠른 종목 검색(⌘K), 금액 가리기(⌘⇧H — 금액·수량을 •••••로, 비중·수익률은 그대로, 가리는 동안 OS 알림에서도 금액을 뺌), 보유 종목·종목별 수익 표 열 정렬, 화면 유지, 확대/축소, 긴 화면 바로가기·한 줄 설명(자세히), 새 버전 알림, 화면별 오류 격리, 로그 파일(개인정보 가림).

화면별 자세한 사용법은 [사용자 매뉴얼](docs/user-manual.md)을 보세요.

## 증권사별로 알아둘 점

키 발급과 등록 방법은 [매뉴얼 부록](docs/user-manual.md#부록-api-키-발급-안내)에 있습니다.

| 증권사 | 알아둘 점 |
|---|---|
| **토스증권** | WTS의 Open API 설정에 **허용 IP 등록** 필요. 접속 토큰이 계정당 하나라 다른 곳에서 받으면 앱의 토큰이 무효화됩니다 — 앱은 서로 밀어내지 않게 바로 다시 받지 않고 "다른 기기에서 사용 중" 배너·알림을 띄우며, **다시 연결**을 누르거나 앱 창을 다시 클릭하면 다시 받습니다. |
| **한국투자증권** | 계좌 목록 API가 없어 **계좌번호·상품코드를 직접 입력**. 실전투자만, 해외는 미국만. 미국 주식 배당은 직접 기록. |
| **NH투자증권** | 계좌번호 입력 불필요, 모의투자 계좌도 보임(합계에는 제외). 토큰을 받을 때마다 NH가 보안 알림을 보냅니다. ⚠ 실데이터 검증 전 |
| **키움증권** | 앱키가 계좌 하나에 묶임, **허용 IP 등록** 필요. ⚠ 실제 키로 연동 확인 전 — 키를 등록하면 `npm run check:kiwoom`부터. |
| **LS증권** | xingAPI 사용등록 후 OPEN API 신청, 앱키가 계좌 하나에 묶임. ⚠ 실제 키로 연동 확인 전 — `npm run check:ls`부터. |
| **DB증권** | 계좌마다 앱키(최대 3계좌, 1년마다 재발급), 계좌번호는 직접 입력. ⚠ 실제 키로 연동 확인 전 — `npm run check:db`부터. |
| **KB증권** | API로 연동한 계좌 하나만 자동 동기화. IRP·연금저축·예전 종합계좌와 배당은 CSV·직접 입력. |
| **삼성 · 미래에셋** | API 없음 — CSV(또는 Google Sheets)로 관리, 배당은 직접 입력. |

- API로 받는 배당(토스·한국투자·NH·키움·LS·DB)은 직접 고칠 수 없습니다(한국투자증권·LS증권 달러 배당만 예외).
- 환율을 못 받으면 달러 금액을 억지로 합치지 않고 "환율 미적용"으로 표시합니다.
- **보안**: 키·토큰은 OS 키체인으로 암호화해 내 컴퓨터에만 저장하고, 앱에 미리 넣은 키는 없습니다. 앱 화면은 외부 코드를 받지 않으며(CSP),
  설치본은 실행 파일 변조·원격 디버깅을 막아 둡니다. 자세한 내용은 [매뉴얼 15장](docs/user-manual.md#15-편의-기능과-문제-해결).

---

## 개발자용

```
backend/    Express 서버 — 증권사 API 호출, 자격증명 암호화 저장, 로컬 저장소
  brokers/  증권사 Open API 연동 — 공개 npm 패키지 @ultracat/korea-broker-api(MIT, git subtree로 동기화)
frontend/   React + Vite 화면 (pages/ 화면, pages/<화면>/ 카드·훅, calc/ 계산 + test/)
electron/   Electron 메인 프로세스 — backend를 같은 프로세스에서 구동
mobile/     모바일 앱(Capacitor, Android·iOS) — 화면 조각과 backend 코어를 앱 안에 넣어 서버 없이 구동
docs/       사용자 매뉴얼과 스크린샷
```

- 백엔드가 Electron 메인 프로세스 안에서 도는 이유: API 키 암호화(`safeStorage`)가 메인 프로세스에서만 동작해서입니다.
  백엔드는 `127.0.0.1`에서만, 실행마다 다른 API 토큰으로만 받습니다.
- **새 증권사 추가**: `BrokerAdapter`(`backend/brokers/src/types.ts`) 구현 → `registry.ts` 등록 → `credentialFields.ts`에 키 필드 선언. 증권사 코드는 앱 코드를 import하지 않는 독립 폴더 — 절차·경계 규칙은 `backend/brokers/CLAUDE.md`.
  CSV로만 지원하려면 `knownBrokers.ts`에 `hasApiIntegration: false` 한 줄.
  증권사 코드를 고친 커밋은 머지 후 `npm run brokers:push`로 라이브러리 저장소에도 보냅니다(커밋 메시지도 공개되니 실데이터를 쓰지 마세요). 라이브러리 쪽 변경은 `npm run brokers:pull`.
- 설계 이유·함정·증권사 API 세부(TR 코드 등)는 각 폴더의 `CLAUDE.md`(= `AGENTS.md`, 지도와 함정)와 같은 폴더 `notes/`(상세)에 있습니다.

### 실행·검사

Node는 `.nvmrc`의 버전(24 — 앱에 들어 있는 Electron의 Node와 같은 메이저)을 씁니다.

```bash
npm install
npm run build:backend   # 최초 1회(electron이 backend/dist를 씀)
npm run dev              # frontend(Vite) + electron
npm test                 # 자동 테스트(백엔드·화면·Electron — 가짜 서버, 키 불필요)
npm run lint
npm run typecheck:test   # 테스트 파일까지 타입 검사(CI가 build → lint → typecheck:test → test → npm audit 순서로 돈다)
npm run check:toss       # 실서버 점검(조회만, 저장된 키 사용) — check:kis / check:nh / check:kb / check:kiwoom / check:ls / check:db
                         # `-- --record`를 붙이면 실제 응답의 모양(필드 이름만, 값 없음)을 기록
npm run spec:check       # 증권사 공식 명세가 바뀌었는지(쓰는 엔드포인트의 필드 구조만 비교)
npm run kis:verify       # 한국투자증권: 공식 예제·실제 응답 기록·코드 대조(kis:record로 응답 모양 기록 — 값은 남기지 않음)
```

- 더블클릭 실행: macOS `start-mac.command`, Windows `start-windows.bat`, Linux `./start.sh`.
  Ubuntu 23.10 이후는 처음 한 번 Electron 샌드박스용 AppArmor 설정(`scripts/setup-linux-sandbox.sh`, sudo)을 묻습니다.
  Linux에선 독·Alt+Tab에 로고가 보이게 사용자 폴더에 아이콘도 깝니다(`scripts/setup-linux-desktop.sh`, sudo 불필요).
- `npm run dev` 중엔 백엔드를 고치면 저절로 다시 빌드하고 Electron을 다시 띄우고, 프론트엔드는 바로 반영됩니다.
- push·PR마다 GitHub Actions가 빌드 → 린트 → 테스트를 돌립니다. 증권사 공식 명세(토스·NH·키움·KB·LS·DB·한국투자증권 예제)는 라이브러리 저장소가
  매주 점검해 바뀌었으면 갱신 PR을 열고, MyStock은 `npm run brokers:pull`로 받습니다.
- `check:toss`는 앱의 토큰을 끊으므로 **앱을 닫고** 실행하세요. 점검 결과에 계좌번호·금액은 나오지 않습니다.
- 데이터는 설치본과 dev가 같은 폴더를 씁니다: macOS `~/Library/Application Support/@mystock/electron/data/`,
  Windows `%APPDATA%\@mystock\electron\data\`, Linux `~/.config/@mystock/electron/data/`.

### 빌드·릴리스

- 로컬 빌드: `npm run package:mac` / `package:linux` / `package:win` → `release/`. Apple Silicon 맥에선 Windows·Linux를 못 만들어 정식 배포는 GitHub Actions로 합니다.
- 릴리스: `version.json` 버전 올리기 + `CHANGELOG.md` 새 절 → main push → `npm run release:tag` → `npm run release:build`(초안 릴리스) →
  확인 후 `gh release edit vX.Y.Z --draft=false --latest`. 자세한 절차는 `electron/notes/릴리스.md`. `release:tag` 전에 증권사 패키지 관문(`brokers:release-check`)이 돌아, `backend/brokers`가 라이브러리 main·npm 배포본과 다르면 멈춥니다.
- 모바일 릴리스: 버전 세 곳(`mobile/package.json`·`build.gradle`·Xcode 프로젝트)을 맞추고 `mobile-v<버전>` 태그를 올리면 APK·AAB와 서명 없는 IPA가 초안 릴리스로 올라옵니다. 절차는 `mobile/notes/모바일-골격.md`의 "출시용 빌드".
- 빌드에 넣는 비밀값은 없습니다(외부 서비스 키는 사용자가 설정에서 입력). 유일한 개발자 키는 비밀이 아닌 iOS용 공개 OAuth 클라이언트 ID입니다.
- 로고 원본은 `build/icon.svg` 하나 — `npm run generate:icons`로 OS별 아이콘을 만듭니다.
  (흰 **M**은 My Stock이자 오르내리는 주가 선, 초록 점은 정보를 뜻하는 **i**.)

### 다음 단계 (미구현)

- 키움·LS·DB 실키 연동 확인, NH·KIS 해외 실데이터 검증, KIS 모의투자
- 코드 서명/공증, Intel Mac용 설치 파일

## 개인정보

개발자가 운영하는 서버가 없고, 키와 기록은 내 기기 안에만 저장됩니다 — [개인정보 처리방침](PRIVACY.md).

## 라이선스

MyStock은 **이중 라이선스**로 배포됩니다.

- **AGPL-3.0 (오픈소스)** — [`LICENSE`](LICENSE) 조건을 지키면 누구나 사용·수정·배포할 수 있습니다.
  수정한 버전을 배포하거나 **네트워크 서비스로 다른 사람이 쓰게 하면, 그 전체 소스를 같은 AGPL-3.0으로 공개**해야 합니다.
- **상업 라이선스** — 소스를 공개하지 않고 제품·서비스에 포함하는 등 AGPL-3.0 조건을 따를 수 없는 상업적 이용은
  저작권자의 허락(별도 상업 라이선스)이 필요합니다. 이메일 [ultracat.lcw@gmail.com](mailto:ultracat.lcw@gmail.com)으로 문의해 주세요.

기여는 fork → Pull Request로 받으며, 기여 코드도 두 라이선스로 배포할 수 있도록
[기여자 라이선스 동의서(CLA)](CLA.md)에 동의해 주셔야 합니다 — [CONTRIBUTING.md](CONTRIBUTING.md) 참고.

Android 앱이 쓰는 Google Play 서비스 라이브러리와 결합해 배포할 수 있도록 AGPL-3.0 제7조의 [추가 허가](LICENSE-EXCEPTION.md)를 둡니다.

단, `backend/brokers/`(증권사 연동 라이브러리 [@ultracat/korea-broker-api](https://github.com/ultracat/korea-broker-api))는 **MIT 라이선스**입니다([backend/brokers/LICENSE](backend/brokers/LICENSE)). 그 폴더의 증권사 공식 명세 사본은 MIT 대상이 아니며 권리는 각 증권사에 있습니다([NOTICE](backend/brokers/NOTICE)). 이 폴더에 대한 기여는 라이브러리 저장소로 보내 주세요.

Copyright © 2026 ChangWoo Lee

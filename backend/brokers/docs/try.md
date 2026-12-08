# 내 키로 먼저 시험해 보기

앱에 붙이기 전에 **이 저장소의 소스만 가지고** 내 증권사 API 키가 이 라이브러리로 동작하는지 확인하는 방법입니다.
키를 넣으면 계좌 목록과 잔고 요약을 조회해 보여 줍니다. 조회 API만 부르고 **주문은 하지 않습니다**.

> 이 체험 도구는 저장소 안의 개발 도구입니다. npm 패키지(`@ultracat/korea-broker-api`)에는 들어 있지 않습니다.

## 1. 준비

- Node.js 22 이상, git
- 증권사 Open API 포털에서 받은 앱키·시크릿(증권사마다 이름이 다릅니다 — 아래 표). 대부분 포털에서 **API 사용 신청**까지 마쳐야 호출이 됩니다.
- 가능하면 **다른 프로그램에서 쓰지 않는 앱키**를 쓰세요(아래 "토큰 주의").

## 2. 받기

```bash
git clone https://github.com/ultracat/korea-broker-api.git
cd korea-broker-api
npm ci
```

빌드는 필요 없습니다 — 체험 도구는 `src`의 TypeScript를 바로 실행합니다.

## 3. 실행

```bash
npm run try -- kis
```

빠진 키를 하나씩 물어봅니다. 시크릿은 화면에 찍히지 않고, 붙여 넣어도 됩니다.
키를 매번 입력하기 싫으면 환경변수로 줄 수 있습니다(이름은 `KBA_<증권사>_<필드>`).

```bash
export KBA_KIS_APPKEY=...
export KBA_KIS_APPSECRET=...
export KBA_KIS_ACCOUNTNUMBER=12345678      # 가짜 값 — 계좌번호 앞 8자리
export KBA_KIS_ACCOUNTPRODUCTCODE=01
npm run try -- kis
```

| 증권사 | 명령 | 필요한 값(환경변수) |
|---|---|---|
| 토스증권 | `npm run try -- toss` | `KBA_TOSS_CLIENTID`, `KBA_TOSS_CLIENTSECRET` |
| 한국투자증권 | `npm run try -- kis` | `KBA_KIS_APPKEY`, `KBA_KIS_APPSECRET`, `KBA_KIS_ACCOUNTNUMBER`(8자리), `KBA_KIS_ACCOUNTPRODUCTCODE`(2자리) |
| NH투자증권(나무) | `npm run try -- nh` | `KBA_NH_APPKEY`, `KBA_NH_APPSECRET` |
| 키움증권 | `npm run try -- kiwoom` | `KBA_KIWOOM_APPKEY`, `KBA_KIWOOM_APPSECRET` |
| LS증권 | `npm run try -- ls` | `KBA_LS_APPKEY`, `KBA_LS_APPSECRET` |
| DB증권 | `npm run try -- db` | `KBA_DB_APPKEY`, `KBA_DB_APPSECRET`, `KBA_DB_ACCOUNTNUMBER` |
| KB증권 | `npm run try -- kb` | `KBA_KB_APPKEY`, `KBA_KB_APPSECRET`, `KBA_KB_ACCOUNTID`(표시용 계좌번호) |

필드 정의의 원천은 `src/credentialFields.ts`(`CREDENTIAL_FIELDS`)입니다 — 앱에서 입력 폼을 만들 때도 이것을 쓰면 됩니다.

### 출력 예시

```
ℹ 한국투자증권은 접근 토큰을 하루 1회만 새로 받을 수 있습니다 — 받은 토큰은 저장해 두고 다시 씁니다.
✔ 한국투자증권 연결 성공 — 계좌 1개
  [1] ********-01
      보유 종목 3개 · 평가금액 ••• · 예수금 •••
  (계좌번호·금액·종목은 가렸습니다 — 보려면 --show)

토큰은 ~/.korea-broker-api/tokens에 암호화해 두었습니다 — 다시 실행해도 새로 받지 않습니다. 지우려면: npm run try -- forget
```

계좌번호·금액·수량·종목은 **기본으로 가립니다**(화면 공유·스크린샷·이슈 첨부 대비). 직접 확인할 때만 `--show`를 붙이세요.

### 옵션

| 옵션 | 뜻 |
|---|---|
| `--show` | 계좌번호·금액·수량·종목(앞의 5개)을 가리지 않고 보여 준다 |
| `--yes` | 토스증권 확인 질문을 건너뛴다(터미널이 아닌 곳에서 실행할 때 필요) |
| `--dir <폴더>` | 토큰을 저장할 폴더(기본 `~/.korea-broker-api`, 환경변수 `KBA_HOME`) |
| `forget` | `npm run try -- forget` — 저장한 토큰·암호화 키를 지운다 |

## 4. 토큰 주의

증권사마다 토큰 발급 규칙이 까다롭습니다. 그래서 체험 도구는 받은 토큰을 `~/.korea-broker-api/tokens`에 **암호화해 저장하고 다시 씁니다**
(암호화 키는 같은 폴더의 `token.key`, 0600 — 환경변수 `KBA_TOKEN_KEY`로 직접 줄 수도 있습니다).

- **토스증권: 계정당 유효 토큰이 하나**입니다. 체험 도구가 토큰을 받으면 같은 계정의 다른 연결(다른 프로그램)이 끊깁니다 — 그래서 시작 전에 확인을 받습니다.
- **한국투자증권: 토큰 발급이 하루 1회**입니다(`EGW00133`). 체험한 날 같은 앱키로 내 앱에서 토큰을 새로 받으려 하면 실패할 수 있습니다 —
  다른 앱키를 쓰거나, 다음 날 시도하세요.
- **NH투자증권: 토큰을 새로 받을 때마다 계좌주에게 보안 알림**이 갑니다.
- **키움증권**: 포털에 등록한 IP에서만 토큰이 발급됩니다.

## 5. 잘 안 될 때

| 증상 | 확인할 것 |
|---|---|
| `HTTP 401`·`403` | 앱키·시크릿 오타, 포털의 API 사용 신청·승인, 실전/모의 키 구분 |
| `EGW00133`(한국투자증권) | 오늘 이미 토큰을 받았습니다 — 저장된 토큰을 지우지 말고(`forget` 금지) 다시 실행하거나 내일 |
| 계좌가 0개 | 이 키에 연결된 계좌, 계좌번호·상품코드 |
| 시간 초과 | 네트워크·방화벽, 증권사 점검 시간 |

오류 메시지의 긴 숫자열(계좌번호 등)은 가려서 보여 줍니다. 이슈에 붙일 때도 `--show` 없이 실행한 출력을 붙여 주세요.

## 6. 다음 단계

- 앱에 붙이는 법: [usage.md](usage.md)
- 키움·LS·DB증권은 아직 **실제 키로 확인되지 않았습니다** — 체험 결과(성공이든 실패든)를 [이슈](https://github.com/ultracat/korea-broker-api/issues)로 알려 주시면 큰 도움이 됩니다.
  더 자세한 점검은 저장소의 실서버 점검 `npm run check:<증권사>`(README "실서버 점검")를 쓰세요.

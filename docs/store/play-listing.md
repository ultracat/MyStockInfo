# Google Play 등록 정보 (MyStock Android)

한국어 | [English](play-listing.en.md)

Play 콘솔에 넣을 문구와 양식 답변, 출시 전에 소유자가 할 일을 모은 문서입니다. **아직 Play에 올리지 않았습니다** — 이 문서는 준비물입니다.
앱 동작의 근거: [모바일 노트](../../mobile/notes/모바일-골격.md) · [개인정보 처리방침](../../PRIVACY.md) · [AGPL-3.0 추가 허가](../../LICENSE-EXCEPTION.md).
정책·양식 문구는 바뀔 수 있으니 제출할 때 Play 콘솔 도움말로 다시 확인합니다(법률 자문 아님).

## 앱 기본 정보

| 항목 | 값 |
|---|---|
| 앱 이름 | MyStock |
| 패키지 이름 | `io.github.ultracat.mystock` |
| 버전 | `mobile/package.json` `version` = `android/app/build.gradle` `versionName`(0.4.0), `versionCode` 4 — 올릴 때마다 `versionCode`를 올린다 |
| 앱/게임 | 앱 |
| 카테고리 | 금융 |
| 유료/무료 | 무료, 광고 없음, 인앱 구매 없음 |
| 최소 Android | 8.0(API 26), target API 37 |
| 개인정보 처리방침 URL | `https://github.com/ultracat/MyStockInfo/blob/main/PRIVACY.md` (영어: `PRIVACY.en.md`) |
| 연락처 | 개발자 이메일(소유자 계정 정보), 웹사이트는 저장소 주소 |

## 짧은 설명 (80자 이내)

```
여러 증권사의 보유 종목·손익·배당을 한 화면에서. 조회 전용, 키는 휴대폰 안에만.
```

## 자세한 설명 (4,000자 이내)

```
MyStock은 여러 증권사에 흩어진 내 계좌를 한 화면에서 보는 조회 전용 앱입니다.

■ 되는 것
• 대시보드 — 모든 증권사를 합친 총 평가금액·평가손익·올해 받은 배당·증권사 비중·순자산 흐름
• 보유 — 증권사·계좌별 보유 종목, 평가액과 손익(원화·달러)
• 배당 — 연도별 받은 배당과 다가오는 배당
• 지원 증권사 — 토스증권, 한국투자증권, NH투자증권, 키움증권, LS증권, DB증권, KB증권(각 증권사의 공식 Open API 키가 필요합니다)

■ 내 키와 데이터는 휴대폰 안에만
• 개발자가 운영하는 서버가 없습니다. 앱은 내 증권사의 공식 API에 직접 연결합니다.
• API 키는 Android Keystore로 암호화한 저장소에 두고, 기기 백업·기기 이전에서도 뺍니다.
• 분석·광고·오류 보고 도구가 없습니다. 주문·이체 기능이 없습니다.

■ PC 앱과 함께 쓰기(선택)
MyStock 데스크톱 앱(macOS·Windows·Linux)이 Google Sheets로 내보낸 시트를 연결하면, 휴대폰이 그 시트를 읽기만 해서
CSV로 관리하는 계좌·배당·계좌 별칭을 PC와 맞춥니다. 휴대폰에서 조회가 안 되는 증권사는 "PC 기준" 값으로 보여 줍니다.

■ 알아둘 것
• 토스증권 Open API는 허용 IP를 등록한 네트워크에서만 조회됩니다. 모바일 데이터에서는 막히므로 등록한 와이파이에서 쓰세요.
• 투자 조언을 하지 않습니다. 표시 값은 증권사 응답 기준이며 참고용입니다.
• MyStock은 개인이 만든 오픈소스 앱(AGPL-3.0)이며 각 증권사와 관계가 없습니다.

소스·사용자 매뉴얼: https://github.com/ultracat/MyStockInfo
```

## 데이터 보안 양식 답변

근거: 앱에 개발자 서버가 없고(`mobile/CLAUDE.md` "Keys and data never leave the device"), 네트워크 연결은 사용자가 고른 곳으로 **기기에서 직접** 간다.
다만 계좌번호·API 키는 기기에서 증권사 서버로 나가므로, Play의 "수집"(앱이 기기 밖으로 데이터를 전송) 정의에 맞춰 **보수적인 답을 기본**으로 둔다.

| 연결하는 곳 | 보내는 것 | 언제 |
|---|---|---|
| 사용자가 키를 넣은 증권사의 공식 Open API | API 키·토큰, 조회할 계좌번호·종목 | 그 증권사 화면을 볼 때 |
| Google(Play 서비스 권한 창, Sheets API) | 권한 요청, 시트 읽기 요청(`spreadsheets.readonly`) | 휴대폰 설정에서 시트를 연결·읽을 때 |
| 한국수출입은행·GitHub | **휴대폰은 연결하지 않음**(데스크톱만 — 환율 인증키·새 버전 확인) | — |

| 질문 | 답(기본 — 보수적) |
|---|---|
| 필수 사용자 데이터 유형을 수집하거나 공유하나요? | **예** — 계좌 식별 정보(계좌번호)와 증권사 API 키가 기기에서 증권사로 전송된다 |
| 데이터 유형 | "금융 정보 > 기타 금융 정보"(계좌번호·증권사 API 키) |
| 수집 | 예 — 단 **개발자는 받지 않는다**(사용자가 고른 증권사 서버로 기기에서 직접, 개발자 서버 없음) |
| 일시적으로 처리 | 예 — 앱은 응답을 화면에 보일 뿐 기기 밖 어디에도 모아 두지 않는다 |
| 필수/선택 | 선택 — 사용자가 그 증권사 키를 넣을 때만 |
| 목적 | 앱 기능 |
| 공유 | 아니요 — 제3자에게 넘기지 않는다(증권사·Google 연결은 사용자가 그 서비스에 직접 요청하는 것) |
| 전송 중 암호화 | **예** — 모든 연결이 HTTPS(`usesCleartextTraffic="false"`) |
| 데이터 삭제 요청 방법 | 앱 삭제로 기기 안의 키·기록이 모두 지워짐. 설정에서 증권사 키만 지울 수도 있음. 계정 개념이 없어 계정 삭제 URL 해당 없음 |
| 기기 안 저장 | 키: Android Keystore로 암호화한 보안 저장소 / 기록: 앱 전용 폴더 / Google 접근 토큰: 메모리만 / 백업·기기 이전 제외 |
| 독립 보안 검토(MASA) | 받지 않음 |

**다른 답(참고)** — 제출할 때 데이터 보안 도움말의 예외(사용자가 시작한 전송, 일시적 처리 등)를 다시 읽어 증권사로 가는 전송이 "수집"에 들지 않는다고
판단되면 "수집 없음·공유 없음"으로 답할 수 있다. 확신이 없으면 위 기본 답을 쓴다(덜 밝혀서 정책 위반이 되는 쪽보다 낫다). 법률 자문 아님.

## 콘텐츠 등급 (IARC 설문) 메모

- 유형: 참조·뉴스·교육이 아닌 **유틸리티/기타 앱**(금융 조회).
- 폭력·성적 내용·욕설·약물·도박(실제 돈 걸기 없음)·공포: 모두 **없음**.
- 사용자 간 소통·사용자 생성 콘텐츠 공유·위치 공유: **없음**. 디지털 상품 구매: **없음**.
- 예상 결과: 전체이용가 수준. 대상 연령은 **18세 이상**(증권 계좌·API 키가 필요한 앱) — 아동 대상 아님, 광고 없음 선언.
- **금융 기능 선언**: 주식 포트폴리오 **조회**만(매매·송금·대출·암호화폐 없음). 개인 개발자 계정의 금융 앱 요건은 제출 때 확인.
- **앱 접근 권한(심사용)**: 실제 데이터는 증권사 키가 있어야 나오지만, **키·로그인 없이 모든 화면을 볼 수 있다** — 첫 실행 안내(또는 설정 → 둘러보기)의
  **예시 데이터로 둘러보기**를 누르면 가짜 포트폴리오로 대시보드·보유·배당이 채워진다(네트워크·저장 없음, 화면 위 "예시 데이터" 띠). 심사 안내에 이 순서를 적는다.
  심사용 키를 따로 줄지(실계좌 키를 주지 않는다 — NH 모의투자 키 같은 가짜 자산 키만 검토)는 소유자가 정한다.

## 권한

`mobile/android/app/src/main/AndroidManifest.xml`이 선언하는 권한은 **`android.permission.INTERNET`과 `android.permission.USE_BIOMETRIC` 둘**이다(2026-12-24 확인).
`USE_BIOMETRIC`은 앱 잠금(설정에서 켰을 때)의 기기 인증 창을 띄우는 데 쓰는 일반 권한이다 — 설치할 때 묻지 않고, 지문·얼굴 정보는 앱에 오지 않는다(성공·실패만).
스토어 스크린숏을 찍을 때는 설정 → 화면 보호의 "화면 캡처·최근 앱 미리보기 막기"를 꺼야 한다(기본 켜짐 — 켜져 있으면 캡처가 검게 나온다).
Capacitor 플러그인(`@capacitor/app`·`@capacitor/filesystem`·`capacitor-secure-storage-plugin`)의 매니페스트에는 권한 선언이 없다.
AndroidX가 자동으로 넣는 앱 내부용 `io.github.ultracat.mystock.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`(서명 수준, 사용자에게 묻지 않음)이 합쳐진 매니페스트에
보일 수 있다. 출시 APK에서 최종 목록을 `aapt dump permissions mystock-<버전>.apk`(또는 Play 콘솔 "앱 번들 탐색기")로 한 번 확인한다.

## 소유자가 할 일 (체크리스트)

- [ ] **Play 개발자 계정**(개인) 만들기·신원 확인. 개인 계정의 출시 전 비공개 테스트 요건(테스터 수·기간)은 콘솔 안내대로.
- [ ] **업로드 키 만들기**(로컬, 저장소 밖에 보관·백업):
      `npm run mobile:release-key` — 암호를 물어보고 `~/MyStock-release-key/mystock-release.p12`를 만든 뒤 아래 비밀값 4개까지 등록하고 SHA-1을 보여 준다(Java 불필요).
      GitHub APK도 이 키로 서명된다 — 잃으면 이미 설치한 사람에게 업데이트를 줄 수 없으니 키 파일과 암호를 꼭 백업한다.
- [ ] **GitHub 비밀값 4개**(저장소 Settings → Secrets and variables → Actions) — 이름은 `.github/workflows/mobile-release.yml`과 정확히 같게(위 명령이 등록한다 — 손으로 할 때만):
  - `MYSTOCK_RELEASE_KEYSTORE_BASE64` — keystore 파일의 base64(`base64 -i mystock-release.p12 | pbcopy`)
  - `MYSTOCK_RELEASE_STORE_PASSWORD`
  - `MYSTOCK_RELEASE_KEY_ALIAS`
  - `MYSTOCK_RELEASE_KEY_PASSWORD`
- [ ] **버전 맞추기**: 태그 `mobile-v<버전>` = `mobile/package.json` `version` = `build.gradle` `versionName` = Xcode `MARKETING_VERSION`(워크플로가 다르면 실패시킨다). 두 번째 출시부터 `versionCode`도 올린다.
- [ ] **태그 올리기** `git tag mobile-v0.4.0 && git push origin mobile-v0.4.0` → Actions "Mobile Release"가 서명 빌드 후 `mobile-v0.4.0` **초안 릴리스**를
      만든다(사전 릴리스·latest 아님, `mystock-0.4.0.apk`·`.aab`·`mystock-0.4.0-ios-unsigned.ipa`·`SHA256SUMS.txt` 첨부, 노트는 `mobile/CHANGELOG.md`의 "## 모바일 0.4.0" 절 — 절이 없으면 실패).
      AAB·APK는 실행 결과물(30일)에도 있다.
- [ ] **초안 확인 후 공개**: 릴리스 페이지에서 노트·첨부를 확인하고 `gh release edit mobile-v0.4.0 --draft=false --latest=false`
      (또는 웹에서 **Pre-release는 켠 채**, "Set as the latest release"는 끈 채 Publish). 모바일 릴리스가 latest가 되면 옛 데스크톱 설치본(1.7.0 이하)은
      `releases/latest`를 읽어 새 버전 알림이 멈춘다 — 새 데스크톱 버전부터는 목록에서 `vX.Y.Z`만 고른다.
- [ ] **Play 콘솔에 AAB 업로드**(내부 테스트 트랙부터, 손으로). Play 앱 서명은 기본(Google 관리 앱 서명 키) 그대로.
- [ ] **Google Cloud OAuth — Android 클라이언트 추가**(시트 연결용, 클라이언트 비밀 없음, 빌드에 넣는 값 없음). 패키지 `io.github.ultracat.mystock` +:
  - Play 콘솔 → 앱 무결성 → 앱 서명의 **앱 서명 키 SHA-1** → Play에서 받은 앱용 클라이언트
  - **업로드 키 SHA-1**(키를 만들 때 보여 준 값. 다시 보기: `openssl pkcs12 -in mystock-release.p12 -nokeys | openssl x509 -noout -fingerprint -sha1`) → GitHub APK용 클라이언트(GitHub APK는 업로드 키로 서명돼 SHA-1이 다르다)
  - 지금 쓰는 디버그 키 클라이언트는 개발용으로 그대로 둔다.
- [ ] **OAuth 동의 화면** — `spreadsheets.readonly`는 **민감 범위**:
  - 테스트 모드: 테스트 사용자(최대 100명)만, 동의 7일 만료(매뉴얼의 "7일마다 Google 다시 연결").
  - 프로덕션 + 검증: 홈페이지 도메인 소유 확인, 같은 도메인의 개인정보 처리방침, 동의 흐름 시연 영상(비공개 YouTube), 범위 사유서. 검증 전 프로덕션은 "확인되지 않은 앱" 경고 + 평생 100명 상한.
  - 검증이 늦어지면 설계 결정대로 **Sheets 없이 먼저 출시**하는 것도 가능(API 계좌만).
- [ ] **스토어 등록정보**: 위 짧은·자세한 설명, 아이콘 512×512(`build/icon.svg`에서), 그래픽 이미지 1024×500, 휴대폰 스크린숏 2장 이상 —
      **실제 금액·종목·계좌가 보이지 않게**(가짜 값으로 바꾸고 OCR로 확인, 루트 CLAUDE.md 스크린숏 규칙). 앱의 **예시 데이터로 둘러보기**로 찍으면 전부 가짜 값이다
      (화면 위 "예시 데이터" 띠가 같이 찍힌다 — 띠 없이 찍으려면 개발용 데모 `?demo=nokey`).
- [ ] 데이터 보안 양식·콘텐츠 등급·대상 연령·광고 없음·금융 기능 선언·앱 접근 권한을 위 답변으로 제출.
- [ ] 출시 판단(내부 테스트 → 비공개 테스트 → 프로덕션)은 소유자가 한다. Play 업로드는 자동화하지 않는다.

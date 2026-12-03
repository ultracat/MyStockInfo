# MyStock에 기여하기

기여해 주셔서 감사합니다. 이 저장소에는 소유자(`@ultracat`)만 직접 쓸 수 있고, 다른 분들의 변경은
**fork → Pull Request**로만 받습니다. 모든 PR은 소유자가 검토한 뒤 반영합니다.

## 순서

1. 이 저장소를 fork하고, fork한 저장소에서 브랜치를 만들어 작업합니다.
2. 개발 환경과 구조는 [README](README.md)와 각 폴더의 `CLAUDE.md`와 `notes/`(설계 이유·주의할 점)를 참고하세요.
3. 보내기 전에 확인합니다.

   ```bash
   npm run build            # backend → frontend → electron 전체 빌드
   npm run lint             # await 누락·Promise 조건·React 훅 규칙
   npm run typecheck:test   # 테스트 파일까지 타입 검사
   npm test                 # 자동 테스트(백엔드·화면·Electron)
   ```
   Node는 `.nvmrc`의 버전(24)을 씁니다. PR마다 CI가 같은 검사를 돌립니다.
4. `main` 브랜치로 Pull Request를 엽니다. PR 본문의 **CLA 동의 항목**에 체크해 주세요.

## 기여자 라이선스 동의서 (CLA)

MyStock은 AGPL-3.0과 상업 라이선스의 이중 라이선스로 배포됩니다. 기여해 주신 코드도 두 라이선스로 배포할 수 있도록
[CLA.md](CLA.md)에 동의해 주셔야 PR을 반영할 수 있습니다. 저작권은 기여자에게 그대로 남습니다.

## 주의할 것

- **실제 계좌번호, 금액, 보유 종목, API 키 같은 개인 정보를 코드·문서·예시값·스크린샷에 넣지 마세요.**
  예시는 `123-45-678901`처럼 가짜 값을 씁니다.
- 증권사 API는 공식 문서를 확인하고 반영합니다. 필드명이나 동작을 추측하지 않습니다.
- 다른 사람의 코드나 자료를 가져왔다면 출처와 라이선스를 PR에 밝혀 주세요. AGPL-3.0과 함께 쓸 수 없는 라이선스는 받을 수 없습니다.

## 보안 문제

보안 취약점은 공개 Issue로 올리지 말고, 저장소의 **Security → Report a vulnerability**(비공개 신고)로 알려 주세요.

# 변경 기록

한국어 | [English](CHANGELOG.en.md)

이 패키지는 [Semantic Versioning](https://semver.org/lang/ko/)을 따릅니다. 0.x 동안은 minor 버전이 호환 깨짐을 뜻할 수 있습니다.

## 0.1.0 — 2026-12-08

첫 공개 배포.

- 토스증권·한국투자증권(국내·미국)·NH투자증권·키움증권·LS증권·DB증권·KB증권 Open API 클라이언트와 공통 어댑터(`BrokerAdapter`)·`configureBrokers` 주입
- 두 입구 `@ultracat/korea-broker-api`·`@ultracat/korea-broker-api/util`
- 토큰 저장소 `createEncryptedFileStore`(AES-256-GCM)·`createPlainFileStore`(평문, 테스트·개발용)
- 실서버 점검 도구 `npm run check:<증권사>`(저장소 안 개발 도구, npm 패키지에는 없음)
- 저장소 개발 도구(npm 패키지에는 없음): `npm run try -- <증권사>`(내 키로 체험, `docs/try.md`), `npm run verify`, `npm run smoke:pack`
- 문서: `docs/usage.md`(개발자 사용법)·`docs/try.md`(저장소의 `npm run try` 또는 npm 패키지 설치 후 스크립트 하나로 내 키 시험)
- 타입 선언(`.d.ts`)에 JSDoc 설명 포함 — 편집기에서 함수·필드 설명을 볼 수 있다(영어가 먼저, 한국어 원문이 아래; JS 출력에는 주석 없음)
- 사용 안내(`docs/usage.md`)에 공개 이름 전체를 증권사별로 정리한 공개 API 목록
- `/util`에 `kstMonthsAgo(n, now?)` — 한국 날짜 기준 n달 전의 `YYYY-MM`
- 증권사 함수 이름에는 증권사 이름이 붙어 있어(예: `tossDisplayName`·`fetchKisDomesticPrice`) 네임스페이스 없이 가져와도 겹치지 않는다. 날짜 도우미는 `/util`에 있다
- 자격증명이 없으면 `BrokerCredentialsMissingError`(`broker`·`label`·`fields`) — 사용자에게 보여 줄 안내 문구는 이 값으로 직접 만들 수 있다
- 잘린 목록을 정상 결과처럼 돌려주지 않는다: 연속조회가 페이지 상한에 닿거나(토스·한국투자·NH·키움·LS·DB) 같은 커서가 되돌아오면(토스·한국투자) 오류를 던진다.
  한국투자 국내 잔고도 연속조회로 끝까지 받는다
- KB증권 매매내역에 다음 페이지가 있으면 `KbHasMorePagesError`(`from`·`to`)를 던진다 — 기간을 나눠 다시 부르면 된다. KB 응답에 결과(`dataBody`)가 없으면 빈 목록 대신 오류
- 해외 잔고 조회만 실패하면 `getPortfolio`가 국내만 담고 `failedMarkets: ['US']`를 붙인다(한국투자·NH·키움·LS·DB)
- 토큰 파일 저장이 실패해도 호출은 실패하지 않는다 — 경고 로그를 남기고 그 실행 동안은 메모리 토큰을 쓴다(다시 발급하지 않음)
- 보안 정책 `SECURITY.md`(저장소, 비공개 취약점 신고)
- 런타임 의존성 0개, Node 22 이상

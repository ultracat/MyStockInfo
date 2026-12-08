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
- 타입 선언(`.d.ts`)에 JSDoc 설명 포함 — 편집기에서 함수·필드 설명을 볼 수 있다(JS 출력에는 주석 없음)
- `/util`에 `kstMonthsAgo(n, now?)` — 한국 날짜 기준 n달 전의 `YYYY-MM`
- 공개 이름 규칙: 증권사 함수·도우미는 증권사 이름을 단다(예: `tossDisplayName`·`tossHeldShareClass`·`tossMonthlyCloseList`), 공용 날짜 도우미는 `/util`에 둔다
- 자격증명이 없으면 `BrokerCredentialsMissingError`(`broker`·`label`·`fields`) — 문구는 쓰는 쪽 화면을 가정하지 않으니 사용자 안내는 이 값으로 만든다
- 런타임 의존성 0개, Node 22 이상

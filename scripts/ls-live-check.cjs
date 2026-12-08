/* eslint-disable */
// LS증권 Open API 실서버 점검 — `npm run check:ls` (2026-11-17 추가, ⚠ 실키로 한 번도 돌려 보지 않았다 — 키를 받으면 이것부터)
//
// 점검 본체는 증권사 패키지(backend/brokers/scripts/live-check/ls.cjs — 라이브러리와 같은 파일)다. 여기서는 앱 자격증명·토큰 저장소로
// 그 본체를 돌린다(앱과 같은 ls-token.json을 재사용한다 — 토큰 재발급 없음). 계좌번호·금액·종목은 출력하지 않는다.
const { runBrokerCheck } = require('./lib/live-check.cjs');

runBrokerCheck('ls');
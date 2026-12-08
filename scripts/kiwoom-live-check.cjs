/* eslint-disable */
// 키움증권 REST API 실서버 점검 — `npm run check:kiwoom` (`-- --record`)
//
// 점검 본체는 증권사 패키지(backend/brokers/scripts/live-check/kiwoom.cjs — 라이브러리와 같은 파일)다. 여기서는 앱 자격증명·토큰 저장소로
// 그 본체를 돌린다(앱과 같은 kiwoom-token.json을 재사용한다 — 앱이 켜져 있어도 된다). 계좌번호·금액·종목은 출력하지 않는다.
const { runBrokerCheck } = require('./lib/live-check.cjs');

runBrokerCheck('kiwoom');

/* eslint-disable */
// 한국투자증권 Open API 실서버 점검 — `npm run check:kis` (`npm run kis:record` = `-- --record`)
//
// 점검 본체는 증권사 패키지(backend/brokers/scripts/live-check/kis.cjs — 라이브러리와 같은 파일)다. 여기서는 앱 자격증명·토큰 저장소로
// 그 본체를 돌리고(앱과 같은 kis-token.json — 1분에 1회 발급 제한·잦은 재발급 자제라 재발급 없이, 앱이 켜져 있어도 된다),
// 앱 모듈까지 보는 점검만 덧붙인다. 계좌번호·금액·종목은 출력하지 않는다.
const { runBrokerCheck } = require('./lib/live-check.cjs');

runBrokerCheck('kis', {
  extra: async (ctx) => {
    // 예탁원 배당일정의 지급일은 YYYY/MM/DD로 온다(2026-11-10 실측) — 앱(다가오는 배당)이 못 읽으면 예상 지급일이 비게 된다.
    const sched = ctx.kisDividendSchedule;
    if (!sched) return;
    const { parseKsdDate } = ctx.appRequire('src/upcomingDividends.js');
    const pays = sched.map((r) => r.divi_pay_dt).filter((d) => d && d.trim());
    const bad = pays.filter((d) => !parseKsdDate(d));
    ctx.log(bad.length ? 'FAIL' : pays.length ? 'PASS' : 'SKIP', '배당일정 지급일 형식(앱)', bad.length ? `읽지 못한 형식 ${bad.length}건` : `${pays.length}건 모두 읽음`);
  },
});

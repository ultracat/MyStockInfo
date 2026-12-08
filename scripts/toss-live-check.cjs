/* eslint-disable */
// 토스증권 Open API 실서버 점검 — `npm run check:toss` (`-- --record`로 응답 모양 기록)
//
// 점검 본체는 증권사 패키지(backend/brokers/scripts/live-check/toss.cjs — 라이브러리와 같은 파일)다. 여기서는 앱 자격증명으로
// 그 본체를 돌리고 앱 모듈까지 보는 점검만 덧붙인다. 계좌번호·금액·종목은 출력하지 않는다.
// ⚠ 토스는 **클라이언트당 유효 토큰이 하나**다 — 이 점검이 토큰을 새로 받으면 켜져 있는 앱의 토큰이 무효가 된다.
//   그래서 MyStock 앱이 떠 있으면 시작하지 않는다(앱을 닫고 돌리거나, 감수하려면 `-- --force`).
const { runBrokerCheck, isAppRunning } = require('./lib/live-check.cjs');

if (isAppRunning() && !process.argv.includes('--force')) {
  console.error(
    'MyStock 앱이 실행 중입니다. 토스증권은 토큰이 하나뿐이라 점검이 새 토큰을 받으면 앱의 토큰이 끊깁니다.\n' +
      '앱을 닫고 다시 실행하세요(그래도 진행하려면: npm run check:toss -- --force).'
  );
  process.exit(2);
}

runBrokerCheck('toss', {
  extra: async (ctx) => {
    // 기록 모드일 때만 — 일봉(월말 종가) 조회는 앱 모듈이라 여기서 덧붙인다.
    if (!ctx.RECORD) return;
    await ctx.check.step('일봉 /api/v1/candles', () =>
      ctx.appRequire('src/tossMonthlyClose.js').fetchTossMonthlyClosePrices('005930', 3, { forceRefresh: true })
    );
  },
});
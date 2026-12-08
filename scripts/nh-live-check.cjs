/* eslint-disable */
// NH투자증권(나무) Open API 실서버 점검 — `npm run check:nh`
//
// 점검 본체는 증권사 패키지(backend/brokers/scripts/live-check/nh.cjs — 라이브러리와 같은 파일)다. 여기서는 앱 자격증명·토큰 저장소로
// 그 본체를 돌리고(앱과 같은 nh-token.json — 유효한 토큰이 있으면 재사용하고, NH는 발급마다 보안 알림을 보내므로 새로 받지는 않는다,
// 앱이 켜져 있어도 된다), 앱 모듈까지 보는 점검만 덧붙인다. 계좌번호·금액·종목은 출력하지 않는다.
const { runBrokerCheck } = require('./lib/live-check.cjs');

runBrokerCheck('nh', {
  extra: async (ctx) => {
    // 8-1) 입금 기준 원금(보유 종목 화면 카드) — 화면이 받는 요약을 그대로 만든다(src/cashFlows/nh.js — 앱 모듈).
    const accounts = ctx.nhAccounts;
    if (!accounts) return; // 계좌 목록까지 못 온 점검이면 요약도 없다
    const { getNhCashFlows } = ctx.appRequire('src/cashFlows/nh.js');
    for (const [i, acct] of accounts.entries()) {
      if (acct.paper) continue; // 모의투자는 입금 기준 원금 대상이 아니다
      const label = `계좌#${i + 1}(${acct.accountType})`;
      try {
        const flows = await getNhCashFlows({ forceRefresh: true });
        const mine = flows.find((f) => f.accountSeq === acct.id);
        if (!mine) ctx.log('FAIL', `${label} 입금 기준 원금 요약`, '이 계좌 요약이 없음');
        else if (!mine.firstDate) ctx.log('SKIP', `${label} 입금 기준 원금 요약`, '원금으로 셀 입출금 0건');
        else ctx.log('PASS', `${label} 입금 기준 원금 요약`, `연도 ${mine.byYear.length}개, 타사 입고 ${mine.transferIn}건`);
      } catch (e) {
        ctx.log('FAIL', `${label} 입금 기준 원금 요약`, e.message);
      }
    }
  },
});
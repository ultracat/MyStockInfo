/* eslint-disable */
// DB증권 Open API 실서버 점검 — **조회 TR만**(CSPAQ03420·CDPCQ00100·CAZCQ00400·CDPCQ04700·CAZCQ00200·CAZCQ01600)을 불러,
// 응답 모양과 이 패키지의 해석(dbAdapter·dbDividendSync)이 맞는지 본다. 주문 TR은 부르지 않는다.
// 계좌번호·금액·종목은 출력하지 않는다(건수·필드 이름·적요만). --record면 응답 모양(값 없음)을 db-live.json에 남긴다.
// ⚠ 아직 실서버로 한 번도 돌려 본 적이 없다 — DB 키를 받으면 이것부터. 토큰 발급은 1분에 1건 — 같은 토큰 저장소를 쓰는 쪽의 토큰을 재사용한다.
// 확인할 가정(dbClient·dbDividendSync의 ⚠): 토큰 응답 필드명(access_token/token), 국내 잔고 평균단가(매입금액 ÷ 수량),
// 해외 매매 방향 코드(2 매수·1 매도), 국내 배당 세후(정산금액), 해외 배당 두 줄(입금·세출금) 짝짓기.
async function run(ctx) {
  const { log, check, tally, todayKst, daysAgo } = ctx;
  const db = ctx.require('db/dbClient');
  const { dbAdapter } = ctx.require('db/dbAdapter');
  const { classifyDbOverseasDividends } = ctx.require('db/dbDividendSync');
  ctx.startRecording('db');
  if (!db.isDbConfigured()) return log('FAIL', '자격증명', 'DB증권 자격증명이 없습니다 — 쓰는 쪽 설정에 저장하거나, 단독 실행은 KBA_DB_* 환경변수');
  log('PASS', '자격증명', '저장돼 있음');
  const bal = await check.step('국내 잔고 CSPAQ03420', () => db.fetchDbDomesticBalance({ forceRefresh: true }));
  if (bal) {
    check.fields('잔고 합계(Out)', bal.summary, ['TotBuyAmt', 'TotEvalAmt', 'TotEvalPnlAmt']);
    check.rows('보유 종목(Out1)', bal.items, ['BalQty0', 'PchsAmt', 'NowPrc', 'EvalAmt', 'EvalPnlAmt'], ['IsuNo', 'IsuNm']);
    const avg = bal.items.filter((r) => Number(r.BalQty0) > 0 && Math.abs(Number(r.ExecPrc) - Number(r.PchsAmt) / Number(r.BalQty0)) < 1);
    if (bal.items.length) log(avg.length === bal.items.length ? 'PASS' : 'WARN', '평균단가 = 매입금액 ÷ 수량(ExecPrc와 비교)', `${avg.length}/${bal.items.length}건`);
  }
  const dep = await check.step('국내 예수금 CDPCQ00100', () => db.fetchDbDeposit({ forceRefresh: true }));
  if (dep !== undefined) check.fields('예수금(Out1)', dep, ['DpsBalAmt']);
  const ov = await check.step('해외 잔고 CAZCQ00400', () => db.fetchDbOverseasBalance({ forceRefresh: true }));
  if (ov) {
    log('INFO', '해외 통화', tally(ov.currencies, (c) => c.CrcyCode || '-') || '0건');
    check.rows('해외 보유(Out2)', ov.items, ['AstkExecBaseQty', 'AstkAvrPchsPrc', 'AstkNowPrc', 'AstkBuyAmt', 'AstkEvalAmt'], ['SymCode', 'CrcyCode']);
  }
  const id = await db.getDbAccountId();
  const p = await check.step('어댑터 getPortfolio', () => dbAdapter.getPortfolio(id, { forceRefresh: true }));
  if (p) log('INFO', '보유 구성', tally(p.positions, (x) => `${x.market}/${x.currency}`) || '0건');
  const krTrades = await check.step('국내 매매 CDPCQ04700 QryTp 3(최근 1년)', () => db.fetchDbLedger(daysAgo(365), todayKst(), '3', { forceRefresh: true }));
  if (krTrades) log(krTrades.length ? 'INFO' : 'SKIP', '국내 매매 적요', krTrades.length ? tally(krTrades, (r) => r.SmryNm || '-') : '0건');
  const ovTrades = await check.step('해외 매매 CAZCQ00200(최근 1년)', () => db.fetchDbOverseasTrades(daysAgo(365), todayKst(), { forceRefresh: true }));
  if (ovTrades) log(ovTrades.length ? 'INFO' : 'SKIP', '해외 매매 방향', ovTrades.length ? tally(ovTrades, (r) => `${r.AstkBnsTpCode}/${r.BnsTpNm}`) : '0건');
  const krFlows = await check.step('국내 입출금 CDPCQ04700 QryTp 1(최근 1년)', () => db.fetchDbLedger(daysAgo(365), todayKst(), '1', { forceRefresh: true }));
  if (krFlows) {
    const divs = krFlows.filter((r) => /배당|분배/.test(r.SmryNm || ''));
    const ok = divs.filter((r) => Math.abs(Number(r.AdjstAmt || 0) - (Number(r.MnyDvdAmt || r.TrdAmt || 0) - Number(r.TaxSumAmt || 0))) < 1);
    log(divs.length ? (ok.length === divs.length ? 'PASS' : 'WARN') : 'SKIP', '국내 배당 세후(정산금액 = 배당금 − 세금)', divs.length ? `${ok.length}/${divs.length}건` : '배당 줄 0건');
  }
  const ovFlows = await check.step('해외 입출금 CAZCQ01600(최근 1년)', () => db.fetchDbOverseasLedger(daysAgo(365), todayKst(), { forceRefresh: true }));
  if (ovFlows) {
    log(ovFlows.length ? 'INFO' : 'SKIP', '해외 입출금 적요', ovFlows.length ? tally(ovFlows, (r) => r.SmryNm || '-') : '0건');
    log('INFO', '해외 배당 해석(입금 − 세출금)', `${classifyDbOverseasDividends(ovFlows).length}건`);
  }
}
run.title = 'DB증권 Open API 실서버 점검 (조회 TR만, 개인 데이터 미출력)';
module.exports = run;

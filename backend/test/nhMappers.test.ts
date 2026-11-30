import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nhDomesticSymbol, nhNum } from '../brokers/src';
// eslint-disable-next-line no-restricted-imports -- 증권사 내부 테스트, Task 5에서 brokers/test로 이동
import { mapNhDomesticPosition, mapNhDomesticTrades, mapNhOverseasPosition, mapNhOverseasTrades, nhTradeSide, classifyNhDomesticDividends, classifyNhOverseasDividends } from '../brokers/src/nh/nhMappers';
// eslint-disable-next-line no-restricted-imports -- 증권사 내부 테스트, Task 5에서 brokers/test로 이동
import { hasNextPage, rowsOf } from '../brokers/src/nh/nhClient';

// 가짜 응답은 www.nhplug.com/openapi-docs 명세(2026-11-06)의 필드명 그대로다 — 값은 지어낸 것.

test('NH 숫자: number·문자열(쉼표·앞자리 0·공백)·빈 값을 모두 읽는다', () => {
  assert.equal(nhNum(1234.5), 1234.5);
  assert.equal(nhNum('0001,234.50'), 1234.5);
  assert.equal(nhNum(' -12 '), -12);
  assert.equal(nhNum(''), 0);
  assert.equal(nhNum(null), 0);
  assert.equal(nhDomesticSymbol('A005930'), '005930');
  assert.equal(nhDomesticSymbol('0080G0'), '0080G0');
});

test('NH 국내 잔고: 매입금액 = 평가금액 − 평가손익, 수익률은 소수 비율', () => {
  const p = mapNhDomesticPosition({
    iem_cd: '005930', iem_nm: '가짜전자', itg_bnc_qty: 10, phs_pr: 50000, now_pr: 60000,
    eal_amt: 600000, eal_pls_amt: 100000, pft_rt: 20,
  });
  assert.equal(p.purchaseAmount, 500000);
  assert.equal(p.profitLossRate, 0.2);
  assert.equal(p.currency, 'KRW');
});

test('NH 해외 잔고: 외화 필드로 USD 보유를 만든다', () => {
  const p = mapNhOverseasPosition({
    iem_cd: 'aapl', iem_nm: '가짜', cns_bse_bnc_qty: 3, fc_avg_phs_pr: 100, fc_sec_end_pr: 120,
    fc_abk_amt: 300, fc_eal_amt: 360, fc_eal_pls_amt: 60, eal_pft_rt: 20,
  });
  assert.deepEqual([p.symbol, p.currency, p.purchaseAmount, p.marketValue, p.profitLossRate], ['AAPL', 'USD', 300, 360, 0.2]);
});

test('NH 적요로 매수/매도 판별 — 둘 다 없거나 둘 다 있으면 버린다', () => {
  assert.equal(nhTradeSide('장내매수'), 'BUY');
  assert.equal(nhTradeSide('코스닥매도'), 'SELL');
  assert.equal(nhTradeSide('대체입고'), null);
  assert.equal(nhTradeSide('매수매도정정'), null);
});

test('NH 국내 매매: 같은 날·종목·방향은 순번으로 id를 나누고, 외화·수량 0·매매 아님은 뺀다', () => {
  const base = { trd_dt: '20260105', iem_cd: 'A005930', iem_nm: '가짜전자', cur_cd: 'KRW', trd_uit_pr: 100, trd_amt: 1000 };
  const t = mapNhDomesticTrades([
    { ...base, sps_cd_krl_anm: '장내매수', trd_qty: 10, trd_orn_fee: 15, tax_sum: 0 },
    { ...base, sps_cd_krl_anm: '장내매수', trd_qty: 5 },
    { ...base, sps_cd_krl_anm: '장내매도', trd_qty: 5, tax_sum: 30 },
    { ...base, sps_cd_krl_anm: '대체입고', trd_qty: 5 },
    { ...base, sps_cd_krl_anm: '해외매수', trd_qty: 1, cur_cd: 'USD' },
    { ...base, sps_cd_krl_anm: '장내매수', trd_qty: 0 },
  ]);
  assert.deepEqual(t.map((x) => x.id), ['nh-2026-01-05-005930-BUY-1', 'nh-2026-01-05-005930-BUY-2', 'nh-2026-01-05-005930-SELL-1']);
  assert.equal(t[0].commission, 15);
  assert.equal(t[0].tax, null);
  assert.equal(t[2].tax, 30);
});

test('NH 해외 매매: 거래일련번호로 id, 달러가 아닌 통화는 뺀다', () => {
  const t = mapNhOverseasTrades(
    [
      { trd_dt: '20260105', trd_sno: 3, iem_cd: 'AAPL', trd_qty: 2, trd_uit_pr: 150, fc_trd_amt: 300, cur_cd_nm: 'USD' },
      { trd_dt: '20260105', trd_sno: 4, iem_cd: '7203', trd_qty: 100, trd_uit_pr: 2000, fc_trd_amt: 200000, cur_cd_nm: '일본엔' },
    ],
    'BUY'
  );
  assert.equal(t.length, 1);
  assert.deepEqual([t[0].id, t[0].currency, t[0].amount], ['nh-ovrs-20260105-3', 'USD', 300]);
});

test('NH 연속조회 판정: 헤더 cts_flag, 플래그 없으면 응답코드, cts 없으면 끝', () => {
  assert.equal(hasNextPage({ cts: 'K1', ctsFlag: 'Y' }), true);
  assert.equal(hasNextPage({ cts: 'K1', ctsFlag: 'N' }), false);
  assert.equal(hasNextPage({ cts: null, ctsFlag: 'Y' }), false);
  assert.equal(hasNextPage({ cts: 'K1', ctsFlag: null, rspCd: '00165' }), true);
  assert.equal(hasNextPage({ cts: 'K1', ctsFlag: null, rspCd: '00000' }), false);
});

test('NH 응답 블록: 객체·배열·없음 모두 배열로', () => {
  assert.deepEqual(rowsOf({ Output_0: { a: 1 } }, 'Output_0'), [{ a: 1 }]);
  assert.deepEqual(rowsOf({ Output_1: [{ a: 1 }, null] }, 'Output_1'), [{ a: 1 }]);
  assert.deepEqual(rowsOf({}, 'Output_1'), []);
});

test('NH 국내 배당: 배당·분배 적요만, 취소·출금·종목 없는 줄·외화는 뺀다', () => {
  const base = { trd_dt: '20260415', iem_cd: 'A005930', iem_nm: '가짜전자', cur_cd: 'KRW', trd_amt: 8460, tax_sum: 1540 };
  const c = classifyNhDomesticDividends([
    { ...base, sps_cd_krl_anm: '배당금입금' },
    { ...base, iem_cd: '069500', sps_cd_krl_anm: 'ETF분배금입금' },
    { ...base, sps_cd_krl_anm: '배당금입금취소' },
    { ...base, sps_cd_krl_anm: '이체입금' },
    { ...base, iem_cd: '', sps_cd_krl_anm: '배당금입금' },
    { ...base, cur_cd: 'USD', sps_cd_krl_anm: '배당금입금' },
  ]);
  assert.deepEqual(
    c.map((x) => [x.symbol, x.kind, x.amount, x.tax, x.paidDate]),
    [
      ['005930', 'dividend', 8460, 1540, '2026-04-15'],
      ['069500', 'etfDistribution', 8460, 1540, '2026-04-15'],
    ]
  );
});

test('NH 해외 배당: 입금 중 배당 적요, 달러만, 외화 금액·세금', () => {
  const c = classifyNhOverseasDividends([
    { trd_dt: '20260512', iem_cd: 'aapl', sps_cd_nm: '해외배당금입금', cur_cd_nm: 'USD', fc_trd_amt: 2.55, fc_tax_sum: 0.45 },
    { trd_dt: '20260512', iem_cd: 'AAPL', sps_cd_nm: '외화입금', cur_cd_nm: 'USD', fc_trd_amt: 100 },
    { trd_dt: '20260512', iem_cd: '0700', sps_cd_nm: '해외배당금입금', cur_cd_nm: '홍콩달러', fc_trd_amt: 10 },
    { trd_dt: '20260513', iem_cd: 'MSFT', sps_cd_nm: '해외배당금입금', cur_cd_nm: '미국달러', fc_trd_amt: 1 },
  ]);
  assert.deepEqual(c.map((x) => [x.symbol, x.currency, x.amount, x.tax]), [['AAPL', 'USD', 2.55, 0.45], ['MSFT', 'USD', 1, 0]]);
});

test('NH 입금 기준 원금: 유형·적요의 입금/출금만, 배당·이자·세금·취소는 원금이 아니다, 입고는 건수만', async () => {
  const { summarizeNhCashFlows, nhFlowDirection } = await import('../brokers/src/nh/nhCashFlows');
  assert.equal(nhFlowDirection({ act_trd_tp_nm: '입금', sps_cd_krl_anm: '이체입금' }), 'in');
  assert.equal(nhFlowDirection({ act_trd_tp_nm: '출금', sps_cd_krl_anm: '이체출금' }), 'out');
  assert.equal(nhFlowDirection({ act_trd_tp_nm: '입금', sps_cd_krl_anm: '배당금입금' }), null);
  assert.equal(nhFlowDirection({ act_trd_tp_nm: '입금', sps_cd_krl_anm: '예탁금이용료' }), null);
  assert.equal(nhFlowDirection({ act_trd_tp_nm: '', sps_cd_krl_anm: '대체입금' }), 'in');
  const s = summarizeNhCashFlows(
    [
      { trd_dt: '20250310', trd_amt: 1000000, act_trd_tp_nm: '입금', sps_cd_krl_anm: '이체입금' },
      { trd_dt: '20260105', trd_amt: 300000, act_trd_tp_nm: '출금', sps_cd_krl_anm: '이체출금' },
      { trd_dt: '20260415', trd_amt: 8460, act_trd_tp_nm: '입금', sps_cd_krl_anm: '배당금입금' },
      { trd_dt: '20260416', trd_amt: 500000, act_trd_tp_nm: '입금', sps_cd_krl_anm: '이체입금취소' },
    ],
    [
      { iem_cd: '005930', sps_cd_krl_anm: '타사대체입고' },
      { iem_cd: '', sps_cd_krl_anm: '입고' },
    ]
  );
  assert.deepEqual([s.depositKrw, s.withdrawalKrw, s.netPrincipalKrw, s.firstDate, s.transferIn], [1000000, 300000, 700000, '2025-03-10', 1]);
  assert.deepEqual(s.byYear.map((y) => [y.year, y.depositKrw, y.withdrawalKrw]), [['2025', 1000000, 0], ['2026', 0, 300000]]);
});

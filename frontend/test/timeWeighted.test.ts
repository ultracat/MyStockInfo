import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, benchmarkFor, buildTwrUnits, computeTwr, twrMonths, twrNeeds, type HoldingGaps, type RatesByDate, type TwrPeriod } from '../src/calc/timeWeighted';
import type { FlatHolding, MonthlyCloses } from '../src/calc/overview';
import type { DividendRecord, StoredTrade } from '../src/types';

// 시간가중 수익률 — 종목·계좌·금액은 전부 지어낸 것.
const near = (a: number | null | undefined, b: number, eps = 1e-9) => assert.ok(typeof a === 'number' && Math.abs(a - b) < eps, `${a} ≈ ${b}`);
const TODAY = '2026-06-30';
const NO_GAPS: HoldingGaps = { failedBrokers: [], failedAccounts: [], partialAccounts: [] };
let seq = 0;
const trade = (side: 'BUY' | 'SELL', executedAt: string, quantity: number, price: number, p: Partial<StoredTrade> = {}): StoredTrade => ({
  id: `t${++seq}`, broker: 'toss', accountId: '1', symbol: 'A', name: '가짜A', side, quantity, price, amount: quantity * price, currency: 'KRW', commission: 0, tax: 0, executedAt, ...p,
});
const hold = (quantity: number, lastPrice: number, p: Partial<FlatHolding> = {}): FlatHolding => ({
  broker: 'toss', accountId: '1', symbol: 'A', name: '가짜A', currency: 'KRW', quantity, lastPrice, purchaseAmount: 0, ...p,
});
const div = (paidDate: string, amount: number, p: Partial<DividendRecord> = {}): DividendRecord => ({
  id: `d${++seq}`, broker: 'toss', accountId: '1', symbol: 'A', name: '가짜A', currency: 'KRW', amount, paidDate, memo: null, tax: null, ...p,
});
const series = (from: string, prices: number[], currency = 'KRW') => prices.map((closePrice, i) => ({ month: addMonths(from, i), closePrice, currency }));

function run(o: {
  holdings?: FlatHolding[];
  trades?: StoredTrade[];
  dividends?: DividendRecord[];
  closes?: MonthlyCloses;
  rates?: RatesByDate;
  gaps?: Partial<HoldingGaps>;
  period?: TwrPeriod;
  today?: string;
  includeDividends?: boolean;
}) {
  const today = o.today ?? TODAY;
  const toKrw = (a: number, c: string | null) => (c === 'USD' ? a * 1000 : a);
  const built = buildTwrUnits(o.holdings ?? [], o.trades ?? [], o.dividends ?? [], [], { ...NO_GAPS, ...o.gaps }, toKrw);
  const months = twrMonths(built.units, o.period ?? 'all', today);
  return { built, months, result: computeTwr(built, months, today, o.closes ?? {}, o.rates ?? {}, toKrw, o.includeDividends) };
}

test('사서 그대로 들고 있으면 가격 수익률과 같다', () => {
  const { result } = run({ trades: [trade('BUY', '2026-04-01', 10, 100)], holdings: [hold(10, 121)], closes: { A: series('2026-04', [100, 110, 121]) } });
  assert.deepEqual(result.months.map((m) => m.month), ['2026-04', '2026-05', '2026-06']);
  near(result.months[1].r, 0.1);
  near(result.cumulative, 0.21);
  assert.equal(result.annualised, null); // 1년 미만
  assert.deepEqual([result.from, result.to, result.days], ['2026-04-01', '2026-06-30', 91]);
  near(result.heldCoverage, 1);
});

test('월 중간에 돈을 넣어도 수익률이 부풀지 않는다(매매일로 가중)', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-04-01', 10, 100), trade('BUY', '2026-05-16', 10, 100)],
    holdings: [hold(20, 110)],
    closes: { A: series('2026-04', [100, 110, 110]) },
  });
  // 5월: 월초 1000, 16일(그날 포함 16일간) 1000 추가, 월말 2200 → 200 ÷ (1000 + 1000 × 16/31)
  near(result.months[1].r, 200 / (1000 + (1000 * 16) / 31));
  near(result.months[2].r, 0);
});

test('월말에 처음 사도, 월초에 다 팔아도 투자한 날만 센다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-04-30', 10, 100), trade('SELL', '2026-05-01', 10, 102)],
    closes: { A: series('2026-04', [101, 500]) },
  });
  near(result.months[0].r, 0.01);
  near(result.months[1].r, 1020 / 1010 - 1);
  near(result.cumulative, 0.02);
  assert.deepEqual([result.includedCount, result.closedCount], [1, 1]);
  assert.equal(result.to, '2026-05-31'); // 다 판 뒤의 빈 달은 기간에서 뺀다
});

test('다 판 종목이 결과에 들어간다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-04-01', 10, 100), trade('BUY', '2026-04-01', 10, 100, { symbol: 'B' }), trade('SELL', '2026-05-31', 10, 50, { symbol: 'B' })],
    holdings: [hold(10, 100)],
    closes: { A: series('2026-04', [100, 100, 100]), B: series('2026-04', [100, 50]) },
  });
  near(result.cumulative, -0.25);
  assert.equal(result.closedCount, 1);
});

test('다 팔았다가 다시 사면 가운데 빈 달은 0%로 잇고 알린다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-02-01', 10, 100), trade('SELL', '2026-03-31', 10, 120), trade('BUY', '2026-05-01', 5, 200)],
    holdings: [hold(5, 220)],
    closes: { A: series('2026-02', [110, 120, 150, 210, 220]) },
  });
  assert.deepEqual(result.emptyMonths, ['2026-04']);
  near(result.cumulative, 1.2 * 1.1 - 1);
});

test('크게 오른 종목을 대부분 팔아도 분모가 음수가 되지 않는다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-05-01', 10, 100), trade('SELL', '2026-06-15', 9, 150)],
    holdings: [hold(1, 150)],
    closes: { A: series('2026-05', [100, 150]) },
  });
  near(result.months[1].r, 500 / ((1000 * 15 + 100 * 15) / 30));
  assert.equal(result.months[1].largeFlow, true);
  assert.deepEqual(result.largeFlowMonths, ['2026-06']);
});

test('수수료·세금은 수익에서 빠지고, 기록이 없는 거래는 센다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-05-01', 10, 100, { commission: 10, tax: null }), trade('SELL', '2026-06-30', 10, 100, { commission: null, tax: null })],
    closes: { A: series('2026-05', [100, 100]) },
  });
  near(result.months[0].r, -10 / 1010);
  assert.equal(result.unknownFeeTrades, 1);
});

test('액면분할: 수량이 어긋난 종목은 이유와 함께 빠지고 가짜 손실이 생기지 않는다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-04-01', 10, 1000), trade('BUY', '2026-04-01', 10, 100, { symbol: 'B' })],
    holdings: [hold(50, 200), hold(10, 110, { symbol: 'B' })],
    closes: { A: series('2026-04', [1000, 200, 200]), B: series('2026-04', [100, 100, 110]) },
  });
  assert.deepEqual(result.excluded.map((e) => [e.unit.symbol, e.reason, e.unit.computedQty, e.unit.heldQty]), [['A', 'quantity', 10, 50]]);
  near(result.cumulative, 0.1);
  near(result.heldCoverage, 1100 / 11100);
  near(result.tradeCoverage, 1000 / 11000);
});

test('액면분할 뒤 다 팔면 산 것보다 많이 판 것으로 드러난다', () => {
  const { result } = run({ trades: [trade('BUY', '2026-04-01', 10, 1000), trade('SELL', '2026-06-01', 50, 200)] });
  assert.deepEqual(result.excluded.map((e) => e.reason), ['oversold']);
  assert.deepEqual([result.cumulative, result.months.length], [null, 0]);
});

test('분할로 늘어난 주식이 단가 0 매수로 적혀 있으면 그대로 계산한다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-04-01', 10, 1000), trade('BUY', '2026-05-10', 40, 0)],
    holdings: [hold(50, 220)],
    closes: { A: series('2026-04', [1000, 200, 220]) },
  });
  near(result.cumulative, 0.1);
});

test('다 판 뒤에 분할돼 종가가 매매가와 동떨어지면 뺀다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-04-01', 10, 1000), trade('SELL', '2026-05-20', 10, 1000)],
    closes: { A: series('2026-04', [200, 200]) },
  });
  assert.deepEqual(result.excluded.map((e) => e.reason), ['price-mismatch']);
});

test('입고(보유가 더 많음)·매매내역 없음·보유 조회 실패는 각각 이유를 단다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-04-01', 5, 100), trade('BUY', '2026-04-01', 5, 100, { broker: 'kis', symbol: 'C' }), trade('BUY', '2026-04-01', 5, 100, { accountId: '2', symbol: 'D' })],
    holdings: [hold(8, 100), hold(3, 100, { symbol: 'B' })],
    gaps: { failedBrokers: ['kis'], failedAccounts: [{ broker: 'toss', accountId: '2' }] },
  });
  assert.deepEqual(Object.fromEntries(result.excluded.map((e) => [e.unit.symbol, e.reason])), { A: 'quantity', B: 'no-trades', C: 'holdings-unknown', D: 'holdings-unknown' });
  assert.equal(result.excluded.find((e) => e.unit.symbol === 'C')!.unit.heldQty, null);
  assert.equal(result.heldCoverage, null);
});

test('종가가 한 달이라도 없으면 그 종목을 기간 전체에서 뺀다(평가와 매매 모두)', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-04-01', 10, 100), trade('BUY', '2026-04-01', 10, 100, { symbol: 'B' })],
    holdings: [hold(10, 200), hold(10, 110, { symbol: 'B' })],
    closes: { A: [{ month: '2026-04', closePrice: 100, currency: 'KRW' }], B: series('2026-04', [100, 100, 110]) },
  });
  assert.deepEqual(result.excluded.map((e) => [e.unit.symbol, e.reason, e.months]), [['A', 'price', ['2026-05']]]);
  near(result.cumulative, 0.1);
  assert.equal(result.months[0].buyKrw, 1000);
});

test('이번 달 봉이 아직 없으면 보유의 현재가를 쓴다', () => {
  const { result } = run({ trades: [trade('BUY', '2026-05-01', 10, 100)], holdings: [hold(10, 120)], closes: { A: series('2026-05', [110]) } });
  near(result.cumulative, 0.2);
});

const usd = { currency: 'USD', symbol: 'U' };
test('달러 종목: 월말·매매일 환율로 바꿔 환율 변동까지 원화 수익률에 든다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-05-01', 10, 100, usd)],
    holdings: [hold(10, 110, usd)],
    closes: { U: series('2026-05', [100, 110], 'USD') },
    rates: { '2026-05-01': 1000, '2026-05-31': 1100, '2026-06-30': 1200 },
  });
  near(result.months[0].r, 0.1);
  near(result.cumulative, 1.1 * 1.2 - 1);
});

test('달러 환율이 하나도 없으면 달러 종목을 빼고, 일부만 없으면 그 달을 비우고 잇지 않는다', () => {
  const base = {
    trades: [trade('BUY', '2026-04-01', 10, 100, usd), trade('BUY', '2026-04-01', 10, 100)],
    holdings: [hold(10, 100, usd), hold(10, 120)],
    closes: { U: series('2026-04', [100, 100, 100], 'USD'), A: series('2026-04', [100, 110, 120]) },
  };
  const none = run(base).result;
  assert.deepEqual(none.excluded.map((e) => [e.unit.symbol, e.reason]), [['U', 'fx']]);
  near(none.cumulative, 0.2);

  const some = run({ ...base, rates: { '2026-04-01': 1000, '2026-04-30': 1000, '2026-06-30': 1000 } }).result;
  assert.deepEqual(some.blankMonths, ['2026-05', '2026-06']);
  assert.deepEqual([some.cumulative, some.annualised, some.months[1].r, some.months[1].endKrw], [null, null, null, null]);
});

test('배당은 수익에 들어가고(끌 수 있음), 다 판 뒤 들어온 배당은 다른 보유가 있는 달이면 든다', () => {
  const o = {
    trades: [trade('BUY', '2026-04-01', 10, 100), trade('BUY', '2026-04-01', 10, 100, { symbol: 'B' }), trade('SELL', '2026-04-30', 10, 100, { symbol: 'B' })],
    holdings: [hold(10, 100)],
    closes: { A: series('2026-04', [100, 100, 100]) },
    dividends: [div('2026-05-10', 50), div('2026-06-10', 20, { symbol: 'B' }), div('2026-06-10', 99, { symbol: 'Z' })],
  };
  const on = run(o).result;
  near(on.cumulative, 1.05 * 1.02 - 1);
  assert.equal(on.skippedDividends, 1); // Z는 매매내역에 없다
  near(run({ ...o, includeDividends: false }).result.cumulative, 0);
});

test('들고 있던 종목이 없는 달에 들어온 배당은 빼고 센다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-04-01', 10, 100), trade('SELL', '2026-04-30', 10, 100)],
    dividends: [div('2026-05-10', 50)],
  });
  near(result.cumulative, 0);
  assert.equal(result.skippedDividends, 1);
});

test('빠진 종목의 배당은 넣지 않는다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-05-01', 10, 100), trade('BUY', '2026-05-01', 10, 100, { symbol: 'B' })],
    holdings: [hold(99, 100), hold(10, 100, { symbol: 'B' })],
    closes: { B: series('2026-05', [100, 100]) },
    dividends: [div('2026-06-10', 50)],
  });
  near(result.cumulative, 0);
});

test('기간: 월초에 이미 들고 있으면 직전 월말 평가에서 시작하고, 1년 이상이면 연환산한다', () => {
  const o = { trades: [trade('BUY', '2023-01-02', 10, 100)], holdings: [hold(10, 200)], closes: { A: [...series('2023-01', Array(41).fill(100)), ...series('2026-06', [200])] } };
  const ytd = run({ ...o, period: 'ytd' }).result;
  assert.deepEqual([ytd.from, ytd.months.length], ['2026-01-01', 6]);
  assert.equal(ytd.months[0].startKrw, 1000);
  assert.equal(run({ ...o, period: '12m' }).result.months.length, 12);
  const y3 = run({ ...o, period: '3y' }).result;
  assert.deepEqual([y3.from, y3.months.length], ['2023-07-01', 36]);
  near(y3.annualised, 2 ** (365 / 1096) - 1);
  assert.equal(run(o).result.from, '2023-01-02');
});

test('필요한 자료만 고른다 — 월말에 들고 있던 종목과 기간 안의 날짜', () => {
  const { built, months } = run({
    period: 'ytd',
    trades: [
      trade('BUY', '2024-01-02', 1, 100), trade('SELL', '2024-02-02', 1, 100), // 기간 전에 끝남
      trade('BUY', '2026-05-06', 1, 100, { symbol: 'D' }), trade('SELL', '2026-05-07', 1, 100, { symbol: 'D' }), // 월말을 안 넘김
      trade('BUY', '2026-05-06', 1, 100, usd),
      trade('BUY', '2026-05-06', 1, 100, { symbol: 'X' }), // 보유와 안 맞아 이미 빠짐
    ],
    holdings: [hold(1, 100, usd)],
    dividends: [div('2026-06-11', 1, { symbol: 'U', currency: 'USD' })],
  });
  const n = twrNeeds(built.units, months, TODAY)!;
  assert.deepEqual(n.symbols, ['U']);
  assert.equal(n.fromMonth, '2025-12');
  assert.deepEqual(n.fxDates.filter((d) => !['31', '30', '28'].includes(d.slice(8))), ['2026-05-06', '2026-06-11']);
});

test('같은 날 사고판 것은 매수 먼저로 보고, 소수 수량 오차는 봐준다', () => {
  const { result } = run({
    trades: [trade('SELL', '2026-06-10', 0.3, 110), trade('BUY', '2026-06-10', 0.1, 100), trade('BUY', '2026-06-10', 0.2, 100)],
  });
  assert.equal(result.excluded.length, 0);
  near(result.cumulative, 0.1);
});

test('지수: 달을 맞추고, 종가가 없는 달이 있으면 누적은 null. 달러 지수는 환율로 바꾼다', () => {
  const list = [{ month: '2026-04', close: 100 }, { month: '2026-05', close: 110 }, { month: '2026-06', close: 121 }];
  near(benchmarkFor(list, ['2026-05', '2026-06']).cumulative, 0.21);
  assert.deepEqual(benchmarkFor(list, ['2026-04', '2026-05']).monthly[0], null);
  assert.equal(benchmarkFor(list, ['2026-04', '2026-05']).cumulative, null);
  near(benchmarkFor(list, ['2026-06'], (m) => (m === '2026-05' ? 1000 : 2000)).cumulative, 1.2);
  assert.equal(benchmarkFor(list, ['2026-06'], () => null).cumulative, null);
});

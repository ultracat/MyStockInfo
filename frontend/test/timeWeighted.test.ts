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

test('월 중간에 돈을 넣어도 가격이 오른 만큼만 나온다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-04-01', 10, 100), trade('BUY', '2026-05-16', 10, 100)],
    holdings: [hold(20, 110)],
    closes: { A: series('2026-04', [100, 110, 110]) },
  });
  near(result.months[1].r, 0.1); // 16일까지 100 그대로, 그 뒤 110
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

test('크게 오른 종목을 대부분 팔아도 가격이 오른 만큼만 나온다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-05-01', 10, 100), trade('SELL', '2026-06-15', 9, 150)],
    holdings: [hold(1, 150)],
    closes: { A: series('2026-05', [100, 150]) },
  });
  near(result.months[1].r, 0.5);
  assert.deepEqual(result.largeFlowMonths, []); // 그날 가격을 아는 종목뿐이라 추정이 끼지 않는다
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

test('배당은 수익에 들어가고(끌 수 있음), 다 판 뒤 들어온 배당은 마지막으로 판 날의 수익이 된다', () => {
  const o = {
    trades: [trade('BUY', '2026-04-01', 10, 100), trade('BUY', '2026-04-01', 10, 100, { symbol: 'B' }), trade('SELL', '2026-04-30', 10, 100, { symbol: 'B' })],
    holdings: [hold(10, 100)],
    closes: { A: series('2026-04', [100, 100, 100]) },
    dividends: [div('2026-05-10', 50), div('2026-06-10', 20, { symbol: 'B' }), div('2026-06-10', 99, { symbol: 'Z' })],
  };
  const on = run(o).result;
  near(on.cumulative, 1.01 * 1.05 - 1); // B 배당 20은 4월 30일(2000 보유), A 배당 50은 5월(1000 보유)
  near(on.months[0].dividendKrw, 20);
  assert.equal(on.skippedDividends, 1); // Z는 매매내역에 없다
  near(run({ ...o, includeDividends: false }).result.cumulative, 0);
});

test('모두 판 뒤에 들어온 배당도 판 날의 수익이 된다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-04-01', 10, 100), trade('SELL', '2026-04-30', 10, 100)],
    dividends: [div('2026-05-10', 50)],
  });
  near(result.cumulative, 0.05);
  assert.deepEqual([result.skippedDividends, result.to], [0, '2026-04-30']);
});

test('기간 전에 판 종목의 배당은 어느 기간이든 넣지 않고 센다', () => {
  const o = {
    trades: [trade('BUY', '2025-01-02', 10, 100), trade('SELL', '2025-12-30', 10, 100), trade('BUY', '2025-01-02', 10, 100, { symbol: 'B' })],
    holdings: [hold(10, 100, { symbol: 'B' })],
    closes: { A: series('2025-01', Array(11).fill(100)), B: series('2025-01', Array(18).fill(100)) },
    dividends: [div('2026-04-15', 50)],
  };
  const all = run(o).result;
  near(all.months.find((m) => m.month === '2025-12')!.r, 0.025);
  near(all.months.find((m) => m.month === '2026-04')!.r, 0);
  assert.equal(all.skippedDividends, 0);
  for (const period of ['ytd', '12m'] as const) {
    const r = run({ ...o, period }).result;
    // 12개월은 2025-07부터라 판 날이 들어 있다
    assert.equal(r.skippedDividends, period === 'ytd' ? 1 : 0, period);
    near(r.cumulative, period === 'ytd' ? 0 : 0.025);
  }
});

test('거의 다 판 뒤에 들어온 배당은 남은 보유로 나누지 않는다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-04-01', 100, 100), trade('SELL', '2026-05-10', 99, 100)],
    holdings: [hold(1, 100)],
    closes: { A: series('2026-04', [100, 100, 100]) },
    dividends: [div('2026-06-10', 200)],
  });
  near(result.cumulative, 0.02);
});

// ---- 큰돈이 오간 달(독립 검토에서 틀렸던 것들) ----
const crash = (day: string, price: number, end = price) =>
  run({
    trades: [trade('BUY', '2026-05-01', 95, 10000), trade('BUY', '2026-05-01', 5, 10000, { symbol: 'B' }), trade('SELL', `2026-06-${day}`, 95, price)],
    holdings: [hold(5, 10000, { symbol: 'B' })],
    closes: { A: series('2026-05', [10000, end]), B: series('2026-05', [10000, 10000]) },
  }).result;

test('비중 95% 종목을 월초에 팔고 5%만 남겨도 그 종목이 움직인 만큼만', () => {
  near(crash('03', 9000).months[1].r, -0.095);
  near(crash('05', 7700).months[1].r, -0.2185);
  near(crash('03', 11000).months[1].r, 0.095);
  assert.deepEqual(crash('05', 7700).largeFlowMonths, ['2026-06']); // 남은 B의 5일 가격은 추정
});

test('판 돈으로 같은 달·같은 날 다른 종목을 사도 앞선 손익이 묽어지지 않는다', () => {
  const rotate = (sellDay: string, buyDay: string, price: number) =>
    run({
      trades: [trade('BUY', '2026-05-01', 100, 10000), trade('SELL', `2026-06-${sellDay}`, 100, price), trade('BUY', `2026-06-${buyDay}`, price / 100, 10000, { symbol: 'B' })],
      holdings: [hold(price / 100, 11000, { symbol: 'B' })],
      closes: { A: series('2026-05', [10000]), B: series('2026-05', [10000, 11000]) },
    }).result.months[1].r;
  near(rotate('15', '15', 5000), 0.5 * 1.1 - 1);
  near(rotate('15', '15', 15000), 1.5 * 1.1 - 1);
  near(rotate('01', '01', 11000), 1.1 * 1.1 - 1);
  near(rotate('10', '20', 8000), 0.8 * 1.1 - 1); // 사이에 들고 있는 것이 없는 날은 0%
});

test('월초에 오른 값으로 많이 사도 그 전에 오른 몫이 묽어지지 않는다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-05-01', 10, 100), trade('BUY', '2026-06-01', 1000, 110)],
    holdings: [hold(1010, 110)],
    closes: { A: series('2026-05', [100, 110]) },
  });
  near(result.months[1].r, 0.1);
});

test('상장 첫날 급등: 산 날 일부를 비싸게 팔고 나머지를 들고 있다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-05-04', 10, 10000), trade('SELL', '2026-05-04', 5, 30000)],
    holdings: [hold(5, 30000)],
    closes: { A: series('2026-05', [30000, 30000]) },
  });
  near(result.cumulative, 2);
  assert.equal(result.excluded.length, 0);
});

test('실제로 크게 움직인 종목은 빼지 않고 알린다', () => {
  const held = run({ trades: [trade('BUY', '2026-05-04', 10, 10000)], holdings: [hold(10, 30000)], closes: { A: series('2026-05', [30000, 30000]) } }).result;
  near(held.cumulative, 2);
  assert.deepEqual([held.excluded.length, held.bigMoves.map((u) => u.symbol)], [0, ['A']]);
  const closed = run({ trades: [trade('BUY', '2026-04-06', 10, 10000), trade('SELL', '2026-05-12', 10, 29000)], closes: { A: series('2026-04', [30000, 28000]) } }).result;
  near(closed.cumulative, 1.9);
  assert.deepEqual([closed.excluded.length, closed.bigMoves.length], [0, 1]);
});

test('말일에 매매가 있으면 하루 끝은 종가로 평가한다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-05-31', 10, 100)],
    holdings: [hold(10, 120)],
    closes: { A: series('2026-05', [110, 120]) },
  });
  near(result.months[0].r, 0.1);
  near(result.cumulative, 0.2);
});

test('공짜로 받은 주식(전에 없던 종목의 단가 0 매수)은 수익이 아니라 들어온 돈이다', () => {
  const { result } = run({ trades: [trade('BUY', '2026-05-10', 1, 0)], holdings: [hold(1, 110)], closes: { A: series('2026-05', [100, 110]) } });
  near(result.months[0].r, 0);
  near(result.cumulative, 0.1);
});

test('분할이 낀 달에도 앞뒤 매매가 맞물린다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-04-01', 10, 1000), trade('SELL', '2026-05-05', 5, 1100), trade('BUY', '2026-05-10', 20, 0), trade('BUY', '2026-05-20', 100, 220)],
    holdings: [hold(125, 220)],
    closes: { A: series('2026-04', [1000, 220, 220]) },
  });
  near(result.cumulative, 0.1);
});

test('불변식: 무작위 매매 — 수익률은 -100%보다 크고, 하루 안의 순서와 무관하며, 가격이 그대로면 0%', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  for (let round = 0; round < 60; round++) {
    const flat = round % 3 === 0;
    const trades: StoredTrade[] = [];
    const closes: MonthlyCloses = {};
    const holdings: FlatHolding[] = [];
    for (const symbol of ['A', 'B', 'C']) {
      let price = 100;
      let q = 0;
      closes[symbol] = [];
      for (const month of ['2026-03', '2026-04', '2026-05', '2026-06']) {
        for (let k = 1; k <= 6; k++) {
          const day = `${month}-${String(k * 4 + (k > 3 ? 3 : 0)).padStart(2, '0')}`;
          for (let n = 0; n < 2; n++) {
            if (!flat) price = Math.max(1, price * (0.6 + rnd() * 0.85));
            if (rnd() < 0.4) {
              const buy = Math.ceil(rnd() * 1000);
              trades.push(trade('BUY', day, buy, price, { symbol }));
              q += buy;
            } else if (q > 0) {
              const sell = rnd() < 0.5 ? q : Math.ceil(q * rnd());
              trades.push(trade('SELL', day, sell, price, { symbol }));
              q -= sell;
            }
          }
        }
        closes[symbol].push({ month, closePrice: price, currency: 'KRW' });
      }
      if (q > 0) holdings.push(hold(q, price, { symbol }));
    }
    const a = run({ trades, holdings, closes }).result;
    const b = run({ trades: [...trades].reverse(), holdings, closes }).result;
    assert.ok(a.months.length > 0 && a.months.every((m) => m.r !== null && m.r > -1), `${round}`);
    a.months.forEach((m, i) => near(m.r, b.months[i].r!, 1e-6));
    if (flat) near(a.cumulative, 0);
  }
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
  assert.deepEqual(n.closeMonths, { U: ['2026-05'] }); // 이번 달은 보유의 현재가로 대신할 수 있어 뺀다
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

// ---- 배당을 넣는 날, 단가 0 매수, 말일 매매(재검토에서 틀렸던 것들) ----
const flat = (from: string, n: number, price = 100) => series(from, Array<number>(n).fill(price));

test('여러 번에 나눠 판 뒤의 배당은 그 배당을 낼 만큼 들고 있던 가장 가까운 날에 넣는다', () => {
  const sells = [trade('BUY', '2026-01-02', 100, 100), trade('SELL', '2026-01-10', 98, 100), trade('SELL', '2026-03-10', 1, 100)];
  const o = { trades: sells, holdings: [hold(1, 100)], closes: { A: flat('2026-01', 6) }, dividends: [div('2026-04-10', 200)] };
  const left = run(o).result;
  near(left.cumulative, 0.02);
  near(left.months[0].r, 0.02);
  near(run({ ...o, trades: [...sells, trade('SELL', '2026-03-20', 1, 100)], holdings: [] }).result.cumulative, 0.02);
});

test('10% 넘는 특별배당: 들고 있으면 받은 날, 다 팔았으면 가장 많이 들고 있던 날', () => {
  const o = { trades: [trade('BUY', '2025-01-02', 1000, 100), trade('SELL', '2025-12-10', 1, 100)], holdings: [hold(999, 100)], closes: { A: flat('2025-01', 18) }, dividends: [div('2026-04-10', 999 * 12)] };
  for (const period of ['all', 'ytd'] as const) {
    const { result } = run({ ...o, period });
    near(result.months.find((m) => m.month === '2026-04')!.r, 0.12);
    near(result.cumulative, 0.12);
    assert.equal(result.skippedDividends, 0);
  }
  const sold = run({ trades: [trade('BUY', '2026-01-02', 100, 100), trade('SELL', '2026-02-10', 90, 100), trade('SELL', '2026-03-10', 10, 100)], closes: { A: flat('2026-01', 6) }, dividends: [div('2026-04-10', 2000)] }).result;
  near(sold.months.find((m) => m.month === '2026-02')!.r, 0.2);
  near(sold.cumulative, 0.2);
});

test('기간 전에 거의 다 판 주식의 배당은 남은 보유로 나누지 않고 센다. 180일 넘게 지난 것도 센다', () => {
  const o = { trades: [trade('BUY', '2025-01-02', 100, 100), trade('SELL', '2025-12-10', 99, 100)], holdings: [hold(1, 100)], closes: { A: flat('2025-01', 18) }, dividends: [div('2026-04-10', 200)] };
  const ytd = run({ ...o, period: 'ytd' }).result;
  near(ytd.cumulative, 0);
  assert.equal(ytd.skippedDividends, 1);
  near(run(o).result.months.find((m) => m.month === '2025-12')!.r, 0.02);
  const old = run({ trades: [trade('BUY', '2025-01-02', 10, 100), trade('SELL', '2025-02-10', 10, 100)], closes: { A: flat('2025-01', 1) }, dividends: [div('2026-04-10', 20)] }).result;
  near(old.cumulative, 0);
  assert.equal(old.skippedDividends, 1);
});

test('큰돈을 넣은 날의 배당이 새로 들어온 돈으로 묽어지지 않는다', () => {
  const { result } = run({ trades: [trade('BUY', '2026-05-01', 100, 100), trade('BUY', '2026-06-10', 1000, 100)], holdings: [hold(1100, 100)], closes: { A: flat('2026-05', 2) }, dividends: [div('2026-06-10', 200)] });
  near(result.cumulative, 0.02);
});

test('갖고 있던 종목에 단가 0으로 들어온 주식: 가격이 그대로면 들어온 돈으로 세고 알린다', () => {
  const o = { trades: [trade('BUY', '2026-05-01', 100, 100), trade('BUY', '2026-06-10', 100, 0)], closes: { A: flat('2026-05', 2) } };
  const moved = run({ ...o, holdings: [hold(200, 100)] }).result;
  near(moved.cumulative, 0);
  near(moved.months[1].buyKrw, 10000);
  assert.deepEqual(moved.freeShares.map((u) => u.symbol), ['A']);
  // 환율을 받지 못해 금액이 0이어도 안내는 남는다
  const USD = { symbol: 'U', currency: 'USD' };
  const noFx = run({
    trades: [trade('BUY', '2026-04-01', 10, 10, USD), trade('BUY', '2026-05-10', 10, 0, USD)],
    holdings: [hold(20, 10, USD)],
    closes: { U: series('2026-04', [10, 10, 10]).map((c) => ({ ...c, currency: 'USD' })) },
    rates: { '2026-03-31': 1000 },
  }).result;
  assert.deepEqual([noFx.freeShares.map((u) => u.symbol), noFx.excluded.length], [['U'], 0]);
  const split = run({ ...o, holdings: [hold(200, 55)], closes: { A: series('2026-05', [100, 55]) } }).result;
  near(split.cumulative, 0.1); // 2:1 분할 뒤 10% 오름
  assert.deepEqual(split.freeShares, []);
  // 두 번에 나눠 적힌 5:1 분할(10 → 20 → 50주)도 사이에 아는 가격이 없으면 묶어서 본다
  const twice = run({ trades: [trade('BUY', '2026-05-01', 10, 1000), trade('BUY', '2026-06-10', 10, 0), trade('BUY', '2026-06-11', 30, 0)], holdings: [hold(50, 200)], closes: { A: series('2026-05', [1000, 200]) } }).result;
  near(twice.cumulative, 0);
  assert.deepEqual(twice.freeShares, []);
});

test('분할 증거는 매매 두 건 이상에서 나와야 한다', () => {
  const { result } = run({
    trades: [trade('BUY', '2025-10-01', 10, 100), trade('BUY', '2025-10-01', 1, 100, { symbol: 'B' }), trade('SELL', '2026-01-15', 10, 200)],
    holdings: [hold(1, 100, { symbol: 'B' })],
    closes: { A: flat('2025-10', 4), B: flat('2025-10', 9) },
    period: 'ytd',
  });
  assert.equal(result.excluded.length, 0);
  near(result.cumulative, 1000 / 1100);
});

test('말일에 일부를 팔면 판 주식은 그 뒤 종가까지의 등락을 겪지 않는다', () => {
  const o = { holdings: [hold(50, 100)], closes: { A: flat('2026-05', 2) } };
  near(run({ ...o, trades: [trade('BUY', '2026-05-01', 100, 100), trade('SELL', '2026-06-30', 50, 90)] }).result.cumulative, 0);
  // 거의 다 팔아도 수수료는 판 금액 전체에 대한 비용이다
  near(run({ holdings: [hold(1, 100)], closes: o.closes, trades: [trade('BUY', '2026-05-01', 100, 100), trade('SELL', '2026-06-30', 99, 100, { commission: 30 })] }).result.cumulative, -0.003);
});

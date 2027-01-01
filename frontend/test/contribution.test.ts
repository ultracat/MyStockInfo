import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { computeContribution, roundedPoints, topContributions, type Contribution } from '../src/calc/contribution';
import { addMonths, buildTwrUnits, computeTwr, twrMonths, type HoldingGaps, type RatesByDate, type TwrPeriod } from '../src/calc/timeWeighted';
import type { FlatHolding, MonthlyCloses } from '../src/calc/overview';
import { setHideAmounts } from '../src/format';
import type { DividendRecord, StoredTrade } from '../src/types';

// 수익 기여도 — 종목·계좌·금액은 전부 지어낸 것. 화면 모듈은 api.ts가 window를 읽어 가짜를 먼저 둔다.
(globalThis as unknown as { window: unknown }).window = { location: { hash: '#token=t&port=1' } };
afterEach(() => setHideAmounts(false));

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
const USD = { symbol: 'U', name: '가짜U', currency: 'USD' };

interface Input {
  holdings?: FlatHolding[];
  trades?: StoredTrade[];
  dividends?: DividendRecord[];
  closes?: MonthlyCloses;
  rates?: RatesByDate;
  gaps?: Partial<HoldingGaps>;
  period?: TwrPeriod;
}
function run(o: Input) {
  const toKrw = (a: number, c: string | null) => (c === 'USD' ? a * 1000 : a);
  const built = buildTwrUnits(o.holdings ?? [], o.trades ?? [], o.dividends ?? [], [], { ...NO_GAPS, ...o.gaps }, toKrw);
  const months = twrMonths(built.units, o.period ?? 'ytd', TODAY);
  return { result: computeContribution(built, months, TODAY, o.closes ?? {}, o.rates ?? {}), twr: computeTwr(built, months, TODAY, o.closes ?? {}, o.rates ?? {}, toKrw) };
}
/** 행의 합 = 합계, 금액끼리의 관계가 원 단위까지 맞는다. */
function assertSums({ rows, total }: Contribution) {
  for (const k of ['startKrw', 'endKrw', 'buyKrw', 'sellKrw', 'dividendKrw', 'priceKrw', 'fxKrw', 'profitKrw'] as const) assert.equal(rows.reduce((s, r) => s + r[k], 0), total[k], k);
  for (const a of [...rows, total]) {
    assert.equal(a.profitKrw, a.endKrw - a.startKrw - a.buyKrw + a.sellKrw + a.dividendKrw);
    assert.equal(a.profitKrw, a.priceKrw + a.fxKrw + a.dividendKrw);
  }
  if (total.points !== null) assert.equal(rows.reduce((s, r) => s + Math.round(r.points! * 1e4), 0), Math.round(total.points * 1e4));
}

test('기간 처음에 들고 있던 종목, 기간에 산 종목, 다 판 종목을 큰 순서로', () => {
  const { result } = run({
    trades: [
      trade('BUY', '2025-11-03', 10, 100),
      trade('BUY', '2026-02-10', 10, 100, { symbol: 'B', name: '가짜B', commission: 5 }),
      trade('SELL', '2026-04-10', 10, 90, { symbol: 'B', name: '가짜B', commission: 5, tax: 10 }),
    ],
    holdings: [hold(10, 150)],
    dividends: [div('2026-05-15', 30)],
    closes: { A: series('2025-11', [105, 110, 110, 120, 120, 130, 140, 150]), B: series('2026-02', [95, 92]) },
  });
  assert.deepEqual(result.rows.map((r) => [r.symbol, r.startKrw, r.endKrw, r.buyKrw, r.sellKrw, r.dividendKrw, r.profitKrw, r.closed]), [
    ['A', 1100, 1500, 0, 0, 30, 430, false],
    ['B', 0, 0, 1005, 885, 0, -120, true],
  ]);
  assert.equal(result.total.profitKrw, 310);
  assertSums(result);
});

test('달러 종목: 가격과 환율로 나눈다 — 들고 있으면 기간 끝 환율', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-05-04', 10, 10, USD)],
    holdings: [hold(10, 12, USD)],
    closes: { U: series('2026-05', [11, 12], 'USD') },
    rates: { '2026-04-30': 1000, '2026-05-04': 1000, '2026-05-31': 1050, '2026-06-30': 1100 },
    period: 'all',
  });
  const [r] = result.rows;
  assert.deepEqual([r.priceKrw, r.fxKrw, r.profitKrw], [20 * 1100, 100 * 100, 120 * 1100 - 100 * 1000]);
  assertSums(result);
});

test('다 판 달러 종목에는 판 뒤의 환율 변동이 섞이지 않는다', () => {
  const rates: RatesByDate = { '2026-04-30': 1000, '2026-05-04': 1000, '2026-05-20': 1000, '2026-05-31': 1500, '2026-06-30': 2000 };
  const other = { trades: [trade('BUY', '2026-05-04', 1, 100)], holdings: [hold(1, 100)] };
  const { result } = run({
    trades: [...other.trades, trade('BUY', '2026-05-04', 10, 10, USD), trade('SELL', '2026-05-20', 10, 13, USD)],
    holdings: other.holdings,
    closes: { A: series('2026-05', [100, 100]) },
    rates,
    period: 'all',
  });
  const r = result.rows.find((x) => x.symbol === 'U')!;
  assert.deepEqual([r.priceKrw, r.fxKrw], [30000, 0]);
});

test('같은 종목은 계좌를 합쳐 한 줄로, 빠진 계좌가 있으면 표시하고 이유를 남긴다', () => {
  const { result } = run({
    trades: [trade('BUY', '2026-05-04', 10, 100), trade('BUY', '2026-05-04', 5, 100, { accountId: '2' }), trade('BUY', '2026-05-04', 5, 100, { accountId: '3' })],
    holdings: [hold(10, 110), hold(5, 110, { accountId: '2' }), hold(25, 110, { accountId: '3' })],
    closes: { A: series('2026-05', [105, 110]) },
    period: 'all',
  });
  assert.deepEqual(result.rows.map((r) => [r.symbol, r.profitKrw, r.partial]), [['A', 150, true]]);
  assert.deepEqual(result.excluded.map((e) => [e.unit.accountId, e.reason]), [['3', 'quantity']]);
});

test('모르는 것은 짐작하지 않고 뺀다 — 종가 없음, 환율 없음, 환율 일부 없음, 보유 모름', () => {
  const base = { trades: [trade('BUY', '2026-05-04', 10, 100), trade('BUY', '2026-05-06', 10, 10, USD)], holdings: [hold(10, 110), hold(10, 12, USD)] };
  const closes = { A: series('2026-05', [105, 110]), U: series('2026-05', [11, 12], 'USD') };
  const all = { '2026-04-30': 1000, '2026-05-06': 1000, '2026-05-31': 1000, '2026-06-30': 1000 };
  const reasons = (o: Input) => {
    const { result } = run({ ...base, closes, rates: all, period: 'all', ...o });
    assertSums(result);
    return [result.rows.map((r) => r.symbol).sort(), result.excluded.map((e) => [e.unit.symbol, e.reason])];
  };
  assert.deepEqual(reasons({}), [['A', 'U'], []]);
  assert.deepEqual(reasons({ closes: { U: closes.U } }), [['U'], [['A', 'price']]]);
  assert.deepEqual(reasons({ rates: {} }), [['A'], [['U', 'fx']]]);
  assert.deepEqual(reasons({ rates: { ...all, '2026-05-06': null } }), [['A'], [['U', 'fx-gap']]]);
  assert.deepEqual(reasons({ gaps: { failedBrokers: ['toss'] } })[0], []);
});

test('단가 0 매수: 분할이면 수익에 영향이 없고, 입고면 그날 시세만큼 산 것으로 센다', () => {
  const split = run({
    trades: [trade('BUY', '2026-04-01', 10, 1000), trade('BUY', '2026-05-10', 40, 0)],
    holdings: [hold(50, 220)],
    closes: { A: series('2026-04', [1000, 200, 220]) },
    period: 'all',
  }).result;
  assert.deepEqual([split.total.profitKrw, split.total.buyKrw, split.freeShares.length], [1000, 10000, 0]);
  const gift = run({
    trades: [trade('BUY', '2026-04-01', 10, 10, USD), trade('BUY', '2026-05-10', 10, 0, USD)],
    holdings: [hold(20, 10, USD)],
    closes: { U: series('2026-04', [10, 10, 10], 'USD') },
    rates: { '2026-03-31': 1000, '2026-04-01': 1000, '2026-04-30': 1000, '2026-05-10': 1000, '2026-05-31': 1000, '2026-06-30': 1200 },
    period: 'all',
  }).result;
  assert.deepEqual([gift.total.profitKrw, gift.total.priceKrw, gift.total.fxKrw, gift.freeShares.length], [40000, 0, 40000, 1]);
});

test('기여도의 분모는 들고 있던 날들의 평균 — 산 돈을 판 돈으로 댔으면 두 번 세지 않는다', () => {
  const { result } = run({
    trades: [
      trade('BUY', '2026-05-01', 10, 100),
      trade('SELL', '2026-06-01', 10, 100),
      trade('BUY', '2026-06-01', 10, 100, { symbol: 'B', name: '가짜B' }),
    ],
    holdings: [hold(10, 100, { symbol: 'B', name: '가짜B' })],
    closes: { A: series('2026-05', [100, 100]), B: series('2026-06', [100]) },
    period: 'all',
  });
  assert.ok(Math.abs(result.averageKrw! - 1000) < 1e-6);
  assert.equal(result.unevenBase, false);
});

test('합계 기여도가 ±100%를 넘으면 비율이 크게 보일 수 있다고 알린다', () => {
  // 하루 평균은 1000~1500원 — 큰돈이 들어온 날은 없지만 번 돈이 평균보다 많다
  const at = (last: number) =>
    run({ trades: [trade('BUY', '2026-05-01', 10, 100)], holdings: [hold(10, last)], closes: { A: series('2026-05', [100, last]) }, period: 'all' }).result;
  const big = at(400);
  assert.ok(big.total.points! > 1);
  assert.equal(big.unevenBase, true);
  const small = at(110);
  assert.ok(small.total.points! < 1);
  assert.equal(small.unevenBase, false);
});

test('반올림한 기여도의 합은 합계와 같다', () => {
  assert.deepEqual(roundedPoints([0.00333, 0.00333, 0.00334], 0.01).reduce((a, b) => a + Math.round(b * 1e4), 0), 100);
  assert.deepEqual(roundedPoints([], 0), []);
  assert.deepEqual(roundedPoints([-0.01234, 0.02], 0.00766), [-0.0123, 0.02]);
});

test('나머지를 한 줄로 접어도 합이 그대로다', () => {
  const trades = Array.from({ length: 15 }, (_, i) => trade('BUY', '2026-05-04', 10, 100, { symbol: `S${i}`, name: `가짜${i}` }));
  const holdings = trades.map((t, i) => hold(10, 90 + i * 2, { symbol: t.symbol, name: `가짜${i}` }));
  const closes = Object.fromEntries(holdings.map((h) => [h.symbol, series('2026-05', [100, h.lastPrice])]));
  const { rows, total } = run({ trades, holdings, closes, period: 'all' }).result;
  const { shown, rest, restCount } = topContributions(rows, 10);
  assert.deepEqual([shown.length, restCount], [10, 5]);
  assert.equal(shown.reduce((s, r) => s + r.profitKrw, 0) + rest!.profitKrw, total.profitKrw);
  assert.equal(topContributions(rows.slice(0, 11), 10).rest, null); // 한 종목만 접지 않는다
});

// ---- 따로 짠 작은 계산기와 무작위 비교 --------------------------------------------------------------------------------------------

test('무작위 매매: 날마다 장부를 적는 다른 계산과 같고, 시간가중 수익률의 달별 금액과도 맞는다', () => {
  let s = 7;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const DAY = 86_400_000;
  const days = Array.from({ length: 334 }, (_, i) => new Date(Date.parse('2025-08-01T00:00:00Z') + i * DAY).toISOString().slice(0, 10)); // 2026-06-30까지
  assert.equal(days[days.length - 1], TODAY);
  let compared = 0;
  for (let round = 0; round < 150; round++) {
    const rates: Record<string, number> = {};
    let r = 1300;
    for (const d of days) rates[d] = r *= 1 + (rnd() - 0.5) * 0.01;
    const trades: StoredTrade[] = [];
    const dividends: DividendRecord[] = [];
    const holdings: FlatHolding[] = [];
    const closes: MonthlyCloses = {};
    const period: TwrPeriod = round % 3 === 0 ? 'all' : 'ytd';
    const books: Array<{ key: string; usd: boolean; log: Array<{ date: string; qty: number; cash: number }>; close: Record<string, number>; divs: Array<{ date: string; amount: number }> }> = [];
    for (let k = 0; k < 4; k++) {
      const usd = k % 2 === 1;
      const id = { symbol: `S${k}`, name: `가짜${k}`, currency: usd ? ('USD' as const) : ('KRW' as const), accountId: k === 3 ? '2' : '1' };
      const close: Record<string, number> = {};
      let p = usd ? 50 : 20000;
      let qty = 0;
      const log: (typeof books)[number]['log'] = [];
      const divs: (typeof books)[number]['divs'] = [];
      for (const date of days) {
        p *= 1 + (rnd() - 0.5) * 0.03;
        close[date] = p;
        // 하루에 여러 번, 같은 날 사고팔기, 다 팔고 다시 사기까지
        for (let n = 0; n < 2 && rnd() < 0.06; n++) {
          const sell = qty > 0 && rnd() < 0.5;
          const q = sell ? (rnd() < 0.4 ? qty : Math.ceil(qty * rnd())) : 1 + Math.floor(rnd() * 20);
          const t = trade(sell ? 'SELL' : 'BUY', date, q, p, { ...id, commission: q * p * 0.001, tax: sell ? q * p * 0.002 : null });
          trades.push(t);
          qty += sell ? -q : q;
          log.push({ date, qty: sell ? -q : q, cash: sell ? t.amount - t.commission! - t.tax! : -(t.amount + t.commission!) });
        }
        if (qty > 0 && rnd() < 0.01) {
          dividends.push(div(date, qty * p * 0.01, id));
          divs.push({ date, amount: qty * p * 0.01 });
        }
      }
      if (qty > 0) holdings.push(hold(qty, p, id));
      closes[id.symbol] = days.filter((d, i) => !days[i + 1] || days[i + 1].slice(0, 7) !== d.slice(0, 7)).map((d) => ({ month: d.slice(0, 7), closePrice: close[d], currency: id.currency }));
      books.push({ key: `${id.currency}|${id.symbol}`, usd, log, close, divs });
    }
    if (!trades.length) continue;
    const { result, twr } = run({ trades, holdings, dividends, closes, rates: { ...rates, '2025-07-31': 1300 }, period });
    assert.deepEqual(result.excluded, []);
    assertSums(result);

    const startDay = period === 'all' ? '2025-07-31' : '2025-12-31';
    let sum = 0;
    for (const b of books) {
      const fx = (d: string) => (b.usd ? rates[d] : 1);
      // 처음 평가액으로 샀다고 치고 시작해, 날마다 현금과 수량을 적는다
      let qty = b.log.filter((l) => l.date <= startDay).reduce((a, l) => a + l.qty, 0);
      const flows: Array<{ date: string; cash: number }> = qty ? [{ date: startDay, cash: -qty * b.close[startDay] }] : [];
      let krw = flows.reduce((a, f) => a + f.cash * fx(f.date), 0);
      let fxPart = 0;
      const settle = (ref: number) => {
        // 환율 몫 = 나간 달러 × (끝 환율 − 그날 환율)
        for (const f of flows.splice(0)) fxPart += -f.cash * (ref - fx(f.date));
      };
      let any = qty > 0;
      for (const date of days.filter((d) => d > startDay)) {
        const today = b.log.filter((l) => l.date === date);
        for (const l of today) {
          any = true;
          krw += l.cash * fx(date);
          flows.push({ date, cash: l.cash });
          qty += l.qty;
        }
        if (today.length && qty === 0) settle(fx(date));
        for (const d of b.divs) if (d.date === date) krw += d.amount * fx(date);
      }
      settle(fx(TODAY));
      krw += qty * b.close[TODAY] * fx(TODAY);
      const row = result.rows.find((x) => x.key === b.key);
      assert.equal(!!row, any, b.key);
      if (!row) continue;
      assert.ok(Math.abs(row.profitKrw - krw) <= 3, `${b.key} ${row.profitKrw} ≈ ${krw}`);
      assert.ok(Math.abs(row.fxKrw - fxPart) <= 1, `${b.key} 환율 ${row.fxKrw} ≈ ${fxPart}`);
      sum += krw;
      compared++;
    }
    assert.ok(Math.abs(result.total.profitKrw - sum) <= 3 * books.length);
    const m = twr.months;
    if (m.length) {
      const flow = m.reduce((a, x) => a - x.buyKrw! + x.sellKrw! + x.dividendKrw!, 0);
      assert.ok(Math.abs(result.total.profitKrw - (m[m.length - 1].endKrw! - m[0].startKrw! + flow)) <= 3 * books.length);
    }
  }
  assert.ok(compared > 400, String(compared));
});

// ---- 화면 -------------------------------------------------------------------------------------------------------------------

test('카드: 합계·기여도·제외 안내를 보이고, 금액을 가리면 비율만 남는다', async () => {
  const { ContributionView } = await import('../src/pages/analysis/ContributionCard');
  const { result } = run({
    trades: [trade('BUY', '2026-05-04', 10, 98765), trade('BUY', '2026-05-04', 5, 100, { symbol: 'B', name: '가짜B' })],
    holdings: [hold(10, 123456), hold(7, 110, { symbol: 'B', name: '가짜B' })],
    closes: { A: series('2026-05', [100000, 123456]) },
    period: 'all',
  });
  const render = () => renderToStaticMarkup(createElement(ContributionView, { result, from: '2026-04-30', to: TODAY, accountLabels: [] }));
  const html = render();
  assert.match(html, /\+246,910원/);
  assert.match(html, /%p/);
  assert.match(html, /계산에서 뺀 종목 1개/);
  assert.match(html, /뺀 종목 1개의 수익은 합계에 없습니다/);
  assert.doesNotMatch(html, /NaN|undefined/);
  setHideAmounts(true);
  const hidden = render();
  assert.doesNotMatch(hidden, /246,910|987,650|1,234,560/);
  assert.match(hidden, /\d%p/);
});

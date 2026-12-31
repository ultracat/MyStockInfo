import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dividendGrowthRows, expectedByStock, portfolioDividendGrowth, stockDividendGrowth } from '../src/calc/dividendGrowth';
import type { DividendRecord, StockDividendHistory, UpcomingDividend } from '../src/types';

// 종목·금액은 모두 지어낸 것.
const TODAY = '2026-08-20';
const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
const QUARTERS = ['03-31', '06-30', '09-30', '12-31'];
/** 해마다 분기 배당 — 숫자 하나면 네 번 같은 금액. */
const quarterly = (byYear: Record<number, number | Array<number | null>>) =>
  Object.entries(byYear).flatMap(([y, v]) => (Array.isArray(v) ? v : [v, v, v, v]).map((perShare, i) => ({ recordDate: `${y}-${QUARTERS[i]}`, perShare })));
const annual = (byYear: Record<number, number | null>) => Object.entries(byYear).map(([y, perShare]) => ({ recordDate: `${y}-12-31`, perShare }));
const stock = (events: StockDividendHistory['events'], over: Partial<StockDividendHistory> = {}): StockDividendHistory => ({
  symbol: '000010', name: '가짜전자', currency: 'KRW', events, splits: [], fetchedOn: TODAY, from: '2020-01-01', ...over,
});
const grow = (events: StockDividendHistory['events'], over: Partial<StockDividendHistory> = {}, today = TODAY) => stockDividendGrowth(stock(events, over), today);

test('끝난 해끼리만 비교하고 올해는 따로 준다 — 전년 대비, 3년·5년 연평균, 줄지 않은 해', () => {
  const g = grow(quarterly({ 2020: 100, 2021: 100, 2022: 110, 2023: 110, 2024: 120, 2025: 132, 2026: [140, 140] }));
  assert.deepEqual(g.years.map((y) => [y.year, y.total]), [[2020, 400], [2021, 400], [2022, 440], [2023, 440], [2024, 480], [2025, 528]]);
  assert.equal(g.baseYear, 2025);
  near(g.yoy.rate, 0.1);
  near(g.avg5, Math.pow(1.32, 1 / 5) - 1);
  near(g.avg3, Math.pow(1.2, 1 / 3) - 1);
  assert.deepEqual(g.noCut, { years: 5, atLeast: true });
  assert.equal(g.lower, false);
  assert.deepEqual([g.current.year, g.current.total, g.current.count], [2026, 280, 2]);
});

test('줄어든 해: 앞 해보다 적음, 줄지 않은 해는 0부터', () => {
  const g = grow(quarterly({ 2022: 100, 2023: 100, 2024: 110, 2025: 99 }));
  near(g.yoy.rate, -0.1);
  assert.equal(g.lower, true);
  assert.deepEqual(g.noCut, { years: 0, atLeast: false });
  assert.deepEqual(grow(quarterly({ 2022: 110, 2023: 100, 2024: 110, 2025: 110 })).noCut, { years: 2, atLeast: false });
});

test('같은 소수 금액이 이어지면 부동소수 오차로 줄었다고 하지 않는다', () => {
  const g = grow(quarterly({ 2024: [0.1, 0.2, 0.3, 0.1], 2025: [0.3, 0.2, 0.1, 0.1].sort() }), { currency: 'USD' });
  assert.equal(g.lower, false);
});

test('지급이 연말연시로 밀려 3번·5번이 된 해는 비교하지 않는다', () => {
  const slipped = [...quarterly({ 2022: 100, 2023: 100 }), ...quarterly({ 2024: [100, 100, 100] }), { recordDate: '2025-01-02', perShare: 100 }, ...quarterly({ 2025: 100 })];
  const g = grow(slipped);
  assert.deepEqual(g.years.map((y) => [y.year, y.count, y.change?.issue]), [[2022, 4, undefined], [2023, 4, null], [2024, 3, 'count'], [2025, 5, 'count']]);
  assert.deepEqual([g.yoy, g.lower, g.noCut, g.avgLongest], [{ rate: null, issue: 'count' }, false, null, null]);
});

test('주기가 바뀐 해(분기 → 매달)도 비교하지 않는다', () => {
  const monthly = Array.from({ length: 12 }, (_, i) => ({ recordDate: `2025-${String(i + 1).padStart(2, '0')}-15`, perShare: 34 }));
  assert.equal(grow([...quarterly({ 2024: 100 }), ...monthly]).yoy.issue, 'count');
});

test('분할: 표시된 분할은 그 사이 해를, 표시가 없어도 회당 금액이 1.5배 넘게 바뀐 해를 비교하지 않는다', () => {
  // 해 중간의 2:1 분할 — 합계(300/400, 200/300)만 보면 두 해 이어 줄어든 것처럼 보인다
  const events = quarterly({ 2023: 100, 2024: [100, 100, 50, 50], 2025: 50 });
  assert.deepEqual(grow(events).years.map((y) => y.change?.issue), [undefined, 'jump', 'jump']);
  assert.equal(grow(events).lower, false);
  // 5:4 분할은 금액만으로 알 수 없지만 표시가 있으면 가린다
  const small = quarterly({ 2023: 100, 2024: [100, 100, 80, 80], 2025: 80 });
  assert.deepEqual(grow(small, { splits: ['2024-08-01'] }).years.map((y) => y.change?.issue), [undefined, 'split', 'split']);
  // 비교하는 두 해보다 앞선 분할은 상관없다
  assert.equal(grow(quarterly({ 2024: 100, 2025: 100 }), { splits: ['2023-08-01'] }).yoy.issue, null);
});

test('특별배당: 표시된 것과, 한 해에만 한 번 크게 준 것은 비교하지 않는다. 해마다 기말만 많은 종목은 비교한다', () => {
  assert.equal(grow([...quarterly({ 2024: 100, 2025: 100 }), { recordDate: '2024-05-10', perShare: 300, special: true }]).yoy.issue, 'special');
  assert.equal(grow(quarterly({ 2024: [100, 100, 100, 500], 2025: 100 })).yoy.issue, 'special');
  near(grow(quarterly({ 2024: [100, 100, 100, 500], 2025: [100, 100, 100, 580] })).yoy.rate, 0.1);
});

test('지난해 금액이 미정이면 다 정해진 앞 해를 기준으로 보이고, 전체 평균에서는 뺀다', () => {
  const g = grow(annual({ 2023: 1000, 2024: 1100, 2025: null }), {}, '2026-03-02');
  assert.equal(g.baseYear, 2024);
  near(g.yoy.rate, 0.1);
  const p = portfolioDividendGrowth([g], new Map([['KRW:000010', 1000]]), [], TODAY);
  assert.deepEqual([p.rate, p.included, p.excluded], [null, 0, [{ reason: 'lastYearPending', names: ['가짜전자'] }]]);
});

test('기록이 없는 해는 0원으로 치지 않는다, 같은 기준일에 금액이 둘이면 모름', () => {
  const gap = grow(annual({ 2022: 1000, 2024: 1000 }));
  assert.deepEqual(gap.years.map((y) => [y.year, y.total, y.change?.issue]), [[2022, 1000, undefined], [2023, null, 'none'], [2024, 1000, 'none'], [2025, null, 'none']]);
  assert.deepEqual([gap.lower, gap.noCut], [false, null]);
  assert.equal(grow([{ recordDate: '2024-12-31', perShare: 100 }, { recordDate: '2025-12-31', perShare: 100, conflict: true }]).yoy.issue, 'conflict');
});

test('새로 상장한 종목: 끝난 해가 하나뿐이거나 없으면 비교하지 않는다. 앞으로의 기준일은 세지 않는다', () => {
  assert.equal(grow(annual({ 2025: 500 })).yoy.issue, 'short');
  const fresh = grow([...quarterly({ 2026: [10, null] }), { recordDate: '2026-09-30', perShare: 10 }]);
  assert.deepEqual([fresh.baseYear, fresh.years, fresh.yoy.issue], [null, [], 'short']);
  assert.deepEqual([fresh.current.count, fresh.current.pending, fresh.current.knownSum, fresh.current.total], [1, 1, 10, null]);
});

test('매달 분배: 한두 달 출렁여도 비교하고, 수준이 크게 바뀌면 비교하지 않는다', () => {
  const months = (y: number, f: (i: number) => number) => Array.from({ length: 12 }, (_, i) => ({ recordDate: `${y}-${String(i + 1).padStart(2, '0')}-15`, perShare: f(i) }));
  near(grow([...months(2024, () => 50), ...months(2025, (i) => (i === 4 ? 85 : 50))]).yoy.rate, 635 / 600 - 1);
  assert.equal(grow([...months(2024, () => 50), ...months(2025, (i) => (i < 6 ? 50 : 10))]).yoy.issue, 'jump');
});

const item = (over: Partial<UpcomingDividend>): UpcomingDividend =>
  ({ status: 'estimated', broker: 'samsung', accountId: 'a', symbol: '000010', name: '가짜전자', currency: 'KRW', payDate: '2026-11-20', recordDate: null, quantity: 1, perShare: 1, grossAmount: 1000, tax: null, source: 'ksd-schedule', ...over });

test('전체 증감률: 예상 배당(원)으로 가중하고, 환율이 없거나 예상이 없는 종목은 이유와 함께 뺀다', () => {
  const kr = grow(quarterly({ 2024: 100, 2025: 110 }));
  const us = grow(quarterly({ 2024: 1, 2025: 0.9 }), { symbol: 'FAKE', name: '가짜달러', currency: 'USD' });
  const none = grow(quarterly({ 2024: 100, 2025: 100 }), { symbol: '000030', name: '가짜무예상' });
  const items = [item({}), item({ accountId: 'b', grossAmount: 2000 }), item({ symbol: 'FAKE', currency: 'USD', grossAmount: 1 })];
  const p = portfolioDividendGrowth([kr, us, none], expectedByStock(items, () => 1000, TODAY), [{ name: '가짜펀드', reason: 'failed' }], TODAY);
  near(p.rate, 4000 / (3000 / 1.1 + 1000 / 0.9) - 1);
  assert.deepEqual([p.year, p.included, p.excluded], [2025, 2, [{ reason: 'noExpected', names: ['가짜무예상'] }, { reason: 'failed', names: ['가짜펀드'] }]]);
  const noFx = portfolioDividendGrowth([kr, us], expectedByStock(items, () => null, TODAY), [], TODAY);
  near(noFx.rate, 0.1);
  assert.deepEqual(noFx.excluded, [{ reason: 'noFx', names: ['가짜달러'] }]);
});

test('종목 나누기: 배당을 받았는데 이력이 없는 종목만 이유를 적고, 배당이 없는 종목은 수만 센다', () => {
  const rec = (symbol: string, paidDate: string) => ({ id: symbol, broker: 'samsung', accountId: null, symbol, name: symbol, currency: 'KRW', amount: 1, paidDate, memo: null, tax: null }) as DividendRecord;
  const ref = (symbol: string) => ({ symbol, name: symbol, currency: 'KRW' as const });
  const r = dividendGrowthRows(
    {
      available: true,
      stocks: [stock(annual({ 2025: 1 })), stock([], ref('000020')), stock([], ref('000030'))],
      failed: [ref('000040')],
      unsupported: [ref('KRF1'), ref('KRF2')],
    },
    [rec('000020', '2026-04-20'), rec('000030', '2024-04-20'), rec('KRF1', '2026-05-01')],
    TODAY
  );
  assert.deepEqual(r.rows.map((x) => x.symbol), ['000010']);
  assert.deepEqual(r.others, [{ name: '000020', reason: 'noSource' }, { name: '000040', reason: 'failed' }, { name: 'KRF1', reason: 'unsupported' }]);
  assert.equal(r.nonPayers, 2);
});

const at = (recordDate: string, perShare: number | null) => ({ recordDate, perShare });

test('횟수가 같아도 기준일이 다른 때로 옮겨졌으면 비교하지 않는다', () => {
  // 결산 기준일이 이듬해 2월로 넘어가고 3분기 배당이 생긴 해 — 합계만 보면 9% 줄었다
  const final = grow([at('2024-06-30', 500), at('2024-12-31', 600), at('2025-06-30', 500), at('2025-09-30', 500)]);
  assert.deepEqual([final.yoy, final.lower, final.noCut], [{ rate: null, issue: 'moved' }, false, null]);
  assert.equal(grow([at('2024-12-31', 500), at('2025-06-30', 400)]).yoy.issue, 'moved');
  // 한 달쯤 움직인 것과 윤년은 같은 차례
  assert.equal(grow([at('2024-03-31', 100), at('2024-12-31', 100), at('2025-04-20', 100), at('2025-12-30', 100)]).yoy.issue, null);
});

test('기말이 중간의 2배 안팎인 종목은 비교한다, 모양이 정말 바뀐 해만 특별배당 가능성', () => {
  const semi = (y: number, a: number, b: number) => [at(`${y}-06-30`, a), at(`${y}-12-31`, b)];
  near(grow([...semi(2024, 1000, 2100), ...semi(2025, 1100, 2100)]).yoy.rate, 3200 / 3100 - 1);
  assert.equal(grow([...semi(2024, 1000, 1000), ...semi(2025, 1000, 2100)]).yoy.issue, 'special');
  // 기말에 특별배당을 더 얹은 해
  assert.equal(grow([...semi(2024, 1000, 2100), ...semi(2025, 1000, 5000)]).yoy.issue, 'special');
});

test('가운데 한 번만 고르지 않은 지급은 급변이 아니다, 해의 끝이나 시작까지 이어지면 급변', () => {
  near(grow(quarterly({ 2024: [100, 100, 100, 100], 2025: [100, 160, 100, 100] })).yoy.rate, 0.15);
  assert.equal(grow(quarterly({ 2024: 100, 2025: [100, 100, 50, 50] })).yoy.issue, 'jump');
  assert.equal(grow(quarterly({ 2024: [100, 100, 50, 50], 2025: 50 })).yoy.issue, 'jump');
  // 해 중간의 2:1 분할 뒤 마지막 지급이 늘어도 분할 모양으로 본다
  assert.equal(grow(quarterly({ 2024: 100, 2025: [100, 100, 50, 70] })).yoy.issue, 'jump');
  assert.equal(grow(quarterly({ 2024: 100, 2025: 60 })).yoy.issue, 'jump');
});

test('기말배당이 원래 많은 종목의 중간에 낀 특별배당 — 그해의 증가도, 이듬해의 감소도 숫자로 내지 않는다', () => {
  const usual = [100, 100, 100, 200];
  assert.equal(grow(quarterly({ 2024: usual, 2025: [100, 300, 100, 200] })).yoy.issue, 'special');
  assert.equal(grow(quarterly({ 2024: [100, 300, 100, 200], 2025: usual })).yoy.issue, 'special');
});

test('매주 분배: 52번과 53번인 해는 한 번 평균 × 52로 비교한다, 51번 아래로 비면 비교하지 않는다', () => {
  const weeks = (y: number, n: number, per: number) => Array.from({ length: n }, (_, i) => at(new Date(Date.UTC(y, 0, 1 + i * 7)).toISOString().slice(0, 10), per));
  const g = grow([...weeks(2022, 52, 10), ...weeks(2023, 53, 10), ...weeks(2024, 52, 10), ...weeks(2025, 52, 11)]);
  assert.deepEqual(g.years.map((y) => [y.count, y.change?.issue, y.change?.issue === null && y.change.perPayment]), [[52, undefined, false], [53, null, true], [52, null, true], [52, null, undefined]]);
  near(g.years[1].change!.rate, 0);
  near(g.years[2].change!.rate, 0);
  near(g.avg3, Math.pow(1.1, 1 / 3) - 1);
  assert.deepEqual(g.noCut, { years: 3, atLeast: true });
  assert.equal(grow([...weeks(2024, 52, 10), ...weeks(2025, 40, 10)]).yoy.issue, 'count');
});

test('기준일이 200일 넘게 지났는데 금액이 없으면 미정이 아니라 모름 — 앞 해를 지난해처럼 보이지 않는다', () => {
  const events = annual({ 2023: 1100, 2024: 1200, 2025: null });
  assert.equal(grow(events, {}, '2026-07-19').baseYear, 2024); // 200일째
  const g = grow(events, {}, '2026-07-20');
  assert.deepEqual([g.baseYear, g.yoy, g.noCut, g.avgLongest], [2025, { rate: null, issue: 'unknown' }, null, null]);
});

test('전체 증감률: 지금 수량의 배당 합계 변화와 같다(예상 배당으로 그냥 평균하면 부호가 바뀌는 경우)', () => {
  const up = grow(quarterly({ 2024: 100 / 1.45, 2025: 100 }));
  const down = grow(quarterly({ 2024: 100 / 0.7, 2025: 100 }), { symbol: '000020' });
  const p = portfolioDividendGrowth([up, down], new Map([['KRW:000010', 400], ['KRW:000020', 400]]), [], TODAY);
  near(p.rate, 800 / (400 / 1.45 + 400 / 0.7) - 1);
  assert.ok(p.rate! < 0);
});

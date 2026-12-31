import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseLimit, portfolioCheck, type CheckInput, type CheckId, type CheckSectors } from '../src/calc/portfolioCheck';
import type { FlatHolding } from '../src/calc/overview';
import type { CashSummary } from '../src/calc/totalAssets';
import type { CheckLimits } from '../src/types';

// 포트폴리오 점검 — 종목·금액은 전부 지어낸 것. 화면 모듈은 api.ts가 window를 읽어 가짜를 먼저 둔다.
(globalThis as unknown as { window: unknown }).window = { location: { hash: '#token=t&port=1' } };

const LIMITS: CheckLimits = { top1: 20, top3: 50, top5: 70, sector: 40, currency: 80, broker: 80, cash: 5, lookThrough: 25, warning: 0, unclassified: 20 };
const hold = (symbol: string, value: number, p: Partial<FlatHolding> = {}): FlatHolding => ({
  broker: 'toss', accountId: '1', symbol, name: `가짜${symbol}`, currency: 'KRW', quantity: 10, lastPrice: value / 10, purchaseAmount: 0, marketValue: value, ...p,
});
const cash = (p: Partial<CashSummary> = {}): CashSummary => ({ krw: 100, usd: null, krwUnknown: [], usdUnknown: [], unsupported: [], staleKrw: {}, staleUsd: {}, ...p });
const sectorsOf = (weights: CheckSectors['weights'], p: Partial<CheckSectors> = {}): CheckSectors => ({ weights, sources: {}, stockComponents: ['X', 'Y', 'Z', 'W', 'P', 'Q', 'R'], etfPending: false, problem: null, oldDate: null, kisKey: true, ...p });
const NOT_LOADED = { kind: 'not-loaded' } as const;
const loaded = (etfs: Record<string, Array<[string, number]>>, failed: string[] = []) =>
  ({ kind: 'loaded', etfs: Object.fromEntries(Object.entries(etfs).map(([k, v]) => [k, v.map(([symbol, weight]) => ({ symbol, name: `가짜${symbol}`, weight }))])), failed }) as const;
const stock = (...symbols: string[]) => Object.fromEntries(symbols.map((s) => [s, 'stock']));
const one = (sector: string | null) => [{ sector, weight: 1 }];
const input = (p: Partial<CheckInput> = {}): CheckInput => ({
  holdings: [hold('A', 300), hold('A', 20, { accountId: '2' }), hold('B', 280, { broker: 'kis' }), hold('C', 200), hold('D', 150), hold('U', 0.05, { currency: 'USD', marketValue: 0.05 })],
  holdingGaps: { failedBrokers: [], failedAccounts: [], partialAccounts: [] },
  toKrw: (a, c) => (c === 'USD' ? a * 1000 : a),
  limits: LIMITS,
  sectors: sectorsOf({ A: one('IT'), B: one('IT'), C: one('금융'), D: [{ sector: '금융', weight: 0.5 }, { sector: null, weight: 0.5 }], U: one('금융') }),
  cash: cash(),
  fxRate: 1000,
  etfs: NOT_LOADED,
  warnings: { bySymbol: {}, checked: 5, problem: null },
  ...p,
});
const run = (p: Partial<CheckInput> = {}) => {
  const rows = portfolioCheck(input(p));
  return (id: CheckId) => rows.find((r) => r.id === id)!;
};

test('비중을 재서 기준과 견주고, 사실만 적는다', () => {
  const row = run();
  assert.deepEqual([row('top1').pct, row('top1').state], [32, 'check']); // 두 계좌의 A를 합친다
  assert.equal(row('top1').text, '한 종목(가짜A)이 32.0%입니다. 정한 기준은 20%입니다.');
  assert.deepEqual([row('top3').pct, row('top3').state], [80, 'check']);
  assert.deepEqual([row('top5').pct, row('top5').state], [100, 'check']);
  assert.deepEqual([row('sector').pct, row('sector').state], [60, 'check']);
  assert.deepEqual([row('currency').pct, row('currency').state], [95, 'check']);
  assert.deepEqual([row('broker').pct, row('broker').state], [72, 'pass']);
  assert.deepEqual([row('warning').pct, row('warning').state], [0, 'pass']);
  assert.deepEqual([row('unclassified').pct, row('unclassified').state], [7.5, 'pass']);
  for (const id of Object.keys(LIMITS) as CheckId[]) assert.doesNotMatch(row(id).text, /사세요|파세요|줄이|늘리|권장|위험/);
});

test('예수금은 주식과 더한 금액 중 비중이고, 기준보다 작으면 확인', () => {
  assert.deepEqual([run()('cash').pct, run()('cash').state], [9.1, 'pass']);
  assert.deepEqual([run({ cash: cash({ krw: 10 }) })('cash').state], ['check']);
  assert.match(run({ cash: cash({ krw: 10 }) })('cash').text, /정한 기준은 5% 이상입니다/);
  for (const c of [cash({ krw: null }), cash({ unsupported: ['samsung'] }), cash({ krwUnknown: ['kis'] }), cash({ usdUnknown: ['toss'] })]) assert.equal(run({ cash: c })('cash').state, 'unknown');
  assert.equal(run({ cash: cash({ usd: 1 }), fxRate: null })('cash').state, 'unknown');
  assert.match(run({ cash: cash({ staleKrw: { toss: '2026-06-01T00:00:00Z' } }) })('cash').text, /마지막으로 받은 값/);
});

test('전체 평가금액을 모르면 모든 비중이 "확인할 수 없음"이다', () => {
  const all = (p: Partial<CheckInput>) => new Set(portfolioCheck(input(p)).map((r) => r.state));
  assert.deepEqual([...all({ holdingGaps: { failedBrokers: ['kis'], failedAccounts: [], partialAccounts: [] } })], ['unknown']);
  assert.deepEqual([...all({ holdingGaps: { failedBrokers: [], failedAccounts: [], partialAccounts: [{ broker: 'kis', accountId: '1' }] } })], ['unknown']);
  assert.deepEqual([...all({ toKrw: (a, c) => (c === 'USD' ? null : a) })], ['unknown']);
  assert.deepEqual([...all({ holdings: [hold('A', 100), hold('Z', 0)] })], ['unknown']);
  assert.deepEqual([...all({ holdings: [] })], ['unknown']);
});

test('섹터를 모르는 몫을 더하면 넘을 수 있으면 통과가 아니다', () => {
  const holdings = [hold('A', 350), hold('B', 300), hold('C', 350)];
  const weights = { A: one('IT'), B: one('금융'), C: one(null) };
  const row = run({ holdings, sectors: sectorsOf(weights) });
  assert.deepEqual([row('sector').pct, row('sector').state, row('sector').atLeast], [35, 'unknown', true]);
  assert.deepEqual([row('unclassified').pct, row('unclassified').state], [35, 'check']);
  // 이미 넘었으면 모르는 몫이 있어도 확인, 더해도 안 넘으면 통과
  assert.equal(run({ holdings, sectors: sectorsOf(weights), limits: { ...LIMITS, sector: 30 } })('sector').state, 'check');
  assert.equal(run({ holdings, sectors: sectorsOf(weights), limits: { ...LIMITS, sector: 70 } })('sector').state, 'pass');
  assert.equal(run({ sectors: sectorsOf(null, { problem: 'loading' }) })('sector').state, 'unknown');
  // 까닭은 실제 원인대로
  const why = (problem: CheckSectors['problem']) => run({ sectors: sectorsOf({}, { problem }) });
  assert.match(why('no-key')('sector').text, /토스증권 키가 필요/);
  assert.match(why('failed')('sector').text, /받지 못했습니다/);
  assert.doesNotMatch(why('failed')('sector').text, /키/);
  for (const p of ['no-key', 'failed', 'loading'] as const) assert.equal(why(p)('unclassified').state, 'unknown');
  // 앞서 받은 표가 남아 있어도 문제가 있으면 쓰지 않는다. 예전 표면 날짜를 적는다
  assert.equal(run({ holdings, sectors: sectorsOf(weights, { problem: 'failed' }), limits: { ...LIMITS, sector: 100 } })('sector').state, 'unknown');
  assert.match(run({ holdings, sectors: sectorsOf(weights, { oldDate: '2026-12-30' }) })('sector').text, /2026-12-30에 만든 표/);
  // ETF 분류표를 만드는 중이면 모르는 몫이 줄어들 수 있다
  assert.equal(run({ holdings, sectors: sectorsOf(weights, { etfPending: true }) })('unclassified').state, 'unknown');
});

test('매수 유의사항: 확인하지 못한 종목이 있으면 통과가 아니고, 하나라도 있으면 확인', () => {
  const w = [{ type: 'X', label: '가짜경고', startDate: null, endDate: null }];
  assert.equal(run({ warnings: null })('warning').state, 'unknown');
  assert.equal(run({ warnings: { bySymbol: {}, checked: 0, problem: null } })('warning').state, 'unknown');
  assert.equal(run({ warnings: { bySymbol: {}, checked: 4, problem: null } })('warning').state, 'unknown');
  const some = run({ warnings: { bySymbol: { D: w }, checked: 4, problem: null } })('warning');
  assert.deepEqual([some.state, some.pct, some.atLeast], ['check', 15, true]);
  assert.equal(run({ warnings: { bySymbol: { D: w }, checked: 4, problem: null }, limits: { ...LIMITS, warning: 50 } })('warning').state, 'unknown');
  // 아주 작은 비중도 0%로 보이지 않는다
  const tiny = run({ holdings: [hold('A', 1_000_000), hold('B', 1)], warnings: { bySymbol: { B: w }, checked: 2, problem: null } })('warning');
  assert.deepEqual([tiny.pct, tiny.state], [0.1, 'check']);
});

test('매수 유의사항: 까닭은 실제 원인대로, 확인한 수를 모르면 통과가 아니다', () => {
  const text = (problem: 'no-key' | 'failed') => run({ warnings: { bySymbol: {}, checked: 0, problem } })('warning').text;
  assert.match(text('no-key'), /토스증권 키가 필요/);
  assert.match(text('failed'), /받지 못했습니다/);
  assert.doesNotMatch(text('failed'), /키/);
  assert.equal(run({ warnings: { bySymbol: {}, problem: null } as never })('warning').state, 'unknown');
});

test('섹터: 여러 섹터에 속한 종목을 어떻게 세느냐로 결과가 달라지면 통과도 확인도 아니다', () => {
  const holdings = [hold('A', 300), hold('B', 400), hold('C', 300)];
  const half = (sector: string) => ({ sector, weight: 0.5, min: 0, max: 1 });
  const weights = { A: one('IT'), B: [half('IT'), half('금융')], C: one('소재') };
  const at = (sector: number) => run({ holdings, sectors: sectorsOf(weights), limits: { ...LIMITS, sector } })('sector');
  // 어림은 IT 50%, 실제로는 30~70% 사이
  assert.deepEqual([at(40).pct, at(40).state], [50, 'unknown']);
  assert.match(at(40).text, /똑같이 나눴습니다.*30\.0%~70\.0%/);
  assert.equal(at(60).state, 'unknown');
  assert.equal(at(70).state, 'pass');
  assert.equal(at(29).state, 'check');
  // 섹터를 모르는 몫도 위쪽에 더한다
  const more = run({ holdings, sectors: sectorsOf({ ...weights, C: one(null) }), limits: { ...LIMITS, sector: 99 } })('sector');
  assert.deepEqual([more.state, /30\.0%~100\.0%/.test(more.text)], ['unknown', true]);
});

test('ETF 속까지: 미국 ETF·받지 못한 국내 ETF·상위 30개 밖이 있으면 통과가 아니다', () => {
  // 미국 ETF 셋에 같은 종목이 들어 있을 수 있다
  const us = [hold('CHIP', 24, { currency: 'USD' }), hold('USE1', 24, { currency: 'USD' }), hold('USE2', 24, { currency: 'USD' }), hold('111111', 10), hold('222222', 18)];
  const usRow = run({ holdings: us, toKrw: (a) => a, etfs: loaded({ '111111': [['X', 100]] }), sectors: sectorsOf({}, { sources: stock('CHIP', '222222') }) })('lookThrough');
  assert.deepEqual([usRow.pct, usRow.state, usRow.atLeast], [24, 'unknown', true]);
  assert.match(usRow.text, /모르는 몫 48\.0%.*가짜USE1, 가짜USE2/);
  // 국내 ETF 하나를 받지 못했다
  const kr = [hold('000001', 24), hold('333333', 24), hold('111111', 24), hold('222222', 28)];
  const krRow = run({ holdings: kr, etfs: loaded({ '111111': [['Y', 100]], '222222': [['Z', 50], ['W', 50]] }, ['333333']), sectors: sectorsOf({}, { sources: stock('000001') }) })('lookThrough');
  assert.deepEqual([krRow.pct, krRow.state], [24, 'unknown']);
  assert.match(krRow.text, /받지 못한 종목이 있습니다: 가짜333333/);
  // 상위 30개 밖
  const tail = run({ holdings: [hold('000001', 24), hold('111111', 76)], etfs: loaded({ '111111': [['Y', 5]] }), sectors: sectorsOf({}, { sources: stock('000001') }) })('lookThrough');
  assert.deepEqual([tail.pct, tail.state], [24, 'unknown']);
  assert.match(tail.text, /상위 30개 밖/);
  // 모르는 몫을 다 더해도 기준 안이면 통과
  assert.equal(run({ holdings: [hold('000001', 20), hold('000002', 20), hold('111111', 60)], limits: { ...LIMITS, lookThrough: 30 }, etfs: loaded({ '111111': [['P', 33], ['Q', 33], ['R', 32]] }), sectors: sectorsOf({}, { sources: stock('000001', '000002') }) })('lookThrough').state, 'pass');
});

test('ETF 속까지: 주식으로 확인되지 않은 구성 종목이 있으면 통과가 아니다', () => {
  // ETF 속 ETF 넷에 같은 종목이 들어 있을 수 있다
  const inner = run({ holdings: [hold('000001', 20), hold('111111', 80)], etfs: loaded({ '111111': [['222220', 25], ['222221', 25], ['222222', 25], ['222223', 25]] }), sectors: sectorsOf({}, { sources: stock('000001') }) })('lookThrough');
  assert.deepEqual([inner.pct, inner.state, inner.atLeast], [20, 'unknown', true]);
  assert.match(inner.text, /모르는 몫 80\.0%.*주식인지 확인하지 못한 ETF 구성 종목\(가짜222220/);
  // 직접 가진 해외 주식이 ETF에는 다른 코드로 적혀 있다
  const codes = Array.from({ length: 9 }, (_, k) => `K${k}`);
  const foreign = run({
    holdings: [hold('CHIP', 20, { currency: 'USD' }), hold('111111', 80)],
    toKrw: (a) => a,
    etfs: loaded({ '111111': [['US0000CHIP', 10], ...codes.map((c): [string, number] => [c, 10])] }),
    sectors: sectorsOf({}, { sources: stock('CHIP'), stockComponents: codes }),
  })('lookThrough');
  assert.deepEqual([foreign.pct, foreign.state], [20, 'unknown']);
  assert.match(foreign.text, /모르는 몫 8\.0%/);
});

test('ETF 속까지: 아는 몫만으로 넘으면 확인, 펼치지 못한 ETF 자체를 한 종목으로 세지 않는다', () => {
  const sectors = sectorsOf({}, { sources: stock('A', 'B', 'D', 'U') });
  const row = run({ etfs: loaded({ C: [['A', 50]] }), sectors })('lookThrough');
  assert.deepEqual([row.pct, row.state], [42, 'check']);
  assert.match(row.text, /ETF 1개를 펼치면 한 종목\(가짜A\)이 42\.0%/);
  const big = run({ holdings: [hold('A', 10), hold('USE', 90, { currency: 'USD' })], toKrw: (a) => a, sectors })('lookThrough');
  assert.deepEqual([big.pct, big.state], [10, 'unknown']);
});

test('ETF 속까지: 까닭은 실제 원인대로 — ETF가 없으면 펼치라고 하지 않는다', () => {
  const domestic = [hold('000001', 50), hold('111111', 50)];
  const row = (p: Partial<CheckSectors>, etfs: CheckInput['etfs'] = NOT_LOADED, holdings = domestic) => run({ holdings, toKrw: (a) => a, etfs, sectors: sectorsOf({}, { sources: stock('000001'), ...p }) })('lookThrough');
  assert.match(row({}).text, /카드를 펼치면/);
  assert.match(row({ kisKey: false }).text, /한국투자증권 키가 필요/);
  assert.doesNotMatch(row({ kisKey: false }).text, /펼치면/);
  assert.match(row({}, { kind: 'failed' }).text, /구성 종목을 받지 못했습니다/);
  assert.match(row({ problem: 'no-key', sources: {} }).text, /토스증권 키가 필요/);
  assert.equal(row({ problem: 'loading', sources: {} }).state, 'unknown');
  // 모두 주식이면 그대로 잰다
  const stocks = row({ sources: stock('000001', '111111'), kisKey: false });
  assert.deepEqual([stocks.pct, stocks.state], [50, 'check']);
  assert.doesNotMatch(stocks.text, /펼치|키/);
  // 미국 ETF만 있으면 국내 카드를 펼칠 까닭이 없다
  assert.doesNotMatch(row({}, NOT_LOADED, [hold('000001', 50), hold('USE', 50, { currency: 'USD' })]).text, /카드를 펼치면/);
});

test('숫자가 아닌 기준은 통과가 아니다', () => {
  for (const bad of ['x', '20', NaN, undefined]) assert.equal(run({ limits: { ...LIMITS, broker: bad } as never })('broker').state, 'unknown', String(bad));
});

test('기준을 비우면 값만 보이고, 화면에 보이는 숫자로 견준다', () => {
  assert.equal(run({ limits: { ...LIMITS, top1: null } })('top1').state, 'none');
  assert.equal(run({ holdings: [hold('A', 20.04), hold('B', 79.96)], limits: { ...LIMITS, top1: 80 } })('top1').state, 'pass');
  assert.deepEqual(['', ' 12.34% ', '0', '100', '-1', '101', '가'].map(parseLimit), [null, 12.3, 0, 100, undefined, undefined, undefined]);
});

test('카드: 상태는 글자로만 — 손익 색을 쓰지 않고, "확인할 수 없음"을 통과로 세지 않는다', async () => {
  const { PortfolioCheckView } = await import('../src/pages/analysis/PortfolioCheckCard');
  const rows = portfolioCheck(input({ warnings: null }));
  const html = renderToStaticMarkup(createElement(PortfolioCheckView, { rows, limits: LIMITS, onSave: async () => {} }));
  assert.match(html, /통과 3개 · 확인 5개 · 확인할 수 없음 2개/);
  assert.match(html, /정한 기준은 20%입니다/);
  assert.doesNotMatch(html, /text-good|text-critical|--good|--critical|NaN|undefined/);
});

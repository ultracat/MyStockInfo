import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseLimit, portfolioCheck, type CheckInput, type CheckId } from '../src/calc/portfolioCheck';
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
const one = (sector: string | null) => [{ sector, weight: 1 }];
const input = (p: Partial<CheckInput> = {}): CheckInput => ({
  holdings: [hold('A', 300), hold('A', 20, { accountId: '2' }), hold('B', 280, { broker: 'kis' }), hold('C', 200), hold('D', 150), hold('U', 0.05, { currency: 'USD', marketValue: 0.05 })],
  holdingGaps: { failedBrokers: [], failedAccounts: [], partialAccounts: [] },
  toKrw: (a, c) => (c === 'USD' ? a * 1000 : a),
  limits: LIMITS,
  sectors: { weights: { A: one('IT'), B: one('IT'), C: one('금융'), D: [{ sector: '금융', weight: 0.5 }, { sector: null, weight: 0.5 }], U: one('금융') }, available: true },
  cash: cash(),
  fxRate: 1000,
  etfs: null,
  warnings: { bySymbol: {}, checked: 5 },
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
  const row = run({ holdings, sectors: { weights, available: true } });
  assert.deepEqual([row('sector').pct, row('sector').state, row('sector').atLeast], [35, 'unknown', true]);
  assert.deepEqual([row('unclassified').pct, row('unclassified').state], [35, 'check']);
  // 이미 넘었으면 모르는 몫이 있어도 확인, 더해도 안 넘으면 통과
  assert.equal(run({ holdings, sectors: { weights, available: true }, limits: { ...LIMITS, sector: 30 } })('sector').state, 'check');
  assert.equal(run({ holdings, sectors: { weights, available: true }, limits: { ...LIMITS, sector: 70 } })('sector').state, 'pass');
  assert.equal(run({ sectors: null })('sector').state, 'unknown');
  assert.match(run({ sectors: { weights: {}, available: false } })('sector').text, /토스증권 키/);
  assert.equal(run({ sectors: { weights: {}, available: false } })('unclassified').state, 'unknown');
});

test('매수 유의사항: 확인하지 못한 종목이 있으면 통과가 아니고, 하나라도 있으면 확인', () => {
  const w = [{ type: 'X' }];
  assert.equal(run({ warnings: null })('warning').state, 'unknown');
  assert.equal(run({ warnings: { bySymbol: {}, checked: 0 } })('warning').state, 'unknown');
  assert.equal(run({ warnings: { bySymbol: {}, checked: 4 } })('warning').state, 'unknown');
  const some = run({ warnings: { bySymbol: { D: w }, checked: 4 } })('warning');
  assert.deepEqual([some.state, some.pct, some.atLeast], ['check', 15, true]);
  assert.equal(run({ warnings: { bySymbol: { D: w }, checked: 4 }, limits: { ...LIMITS, warning: 50 } })('warning').state, 'unknown');
  // 아주 작은 비중도 0%로 보이지 않는다
  const tiny = run({ holdings: [hold('A', 1_000_000), hold('B', 1)], warnings: { bySymbol: { B: w }, checked: 2 } })('warning');
  assert.deepEqual([tiny.pct, tiny.state], [0.1, 'check']);
});

test('ETF 속까지: 받아 둔 구성 종목이 있을 때만 계산한다', () => {
  assert.equal(run()('lookThrough').state, 'unknown');
  assert.equal(run({ etfs: {} })('lookThrough').state, 'unknown');
  const row = run({ etfs: { C: [{ symbol: 'A', name: '가짜A', weight: 50 }] } })('lookThrough');
  assert.deepEqual([row.pct, row.state], [42, 'check']);
  assert.match(row.text, /ETF 1개를 펼치면 한 종목\(가짜A\)이 42\.0%/);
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

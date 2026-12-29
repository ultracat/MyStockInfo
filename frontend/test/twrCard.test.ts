import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { setHideAmounts } from '../src/format';
import type { TwrExcluded, TwrResult, TwrUnit } from '../src/calc/timeWeighted';

// 시간가중 수익률 카드 — 빈 달·빠진 종목 안내와 금액 가리기. 값은 지어낸 것. api.ts가 불러올 때 window를 읽어 가짜를 먼저 둔다.
(globalThis as unknown as { window: unknown }).window = { location: { hash: '#token=t&port=1' } };
const load = () => import('../src/pages/analysis/TwrCard');
const loadChart = () => import('../src/pages/analysis/TwrChart');
afterEach(() => setHideAmounts(false));

const unit = { key: 'k', broker: 'toss', accountId: '1', symbol: 'A', name: '가짜A', currency: 'KRW', trades: [], dividends: [], computedQty: 98765, heldQty: 43210, lastPrice: 1, heldValueKrw: 987654, reason: 'quantity' } as TwrUnit;
const result: TwrResult = {
  months: [
    { month: '2026-05', status: 'ok', r: 0.1, startKrw: 0, endKrw: 987654, buyKrw: 987654, sellKrw: 0, dividendKrw: 0, largeFlow: false },
    { month: '2026-06', status: 'blank', r: null, startKrw: null, endKrw: null, buyKrw: null, sellKrw: null, dividendKrw: null, largeFlow: false },
  ],
  from: '2026-05-01', to: '2026-06-30', days: 61, cumulative: null, annualised: null, blankMonths: ['2026-06'], emptyMonths: [], largeFlowMonths: [],
  includedCount: 2, closedCount: 1, excluded: [{ unit, reason: 'quantity' }], heldCoverage: 0.9999, tradeCoverage: null, unknownFeeTrades: 3, skippedDividends: 0,
};

test('계산 못 한 달이 있으면 누적을 비우고 이유·빠진 종목 수·반영 비율을 보인다', async () => {
  const { TwrResultView } = await load();
  const html = renderToStaticMarkup(createElement(TwrResultView, { result, benches: [{ label: '코스피', monthly: [0.01, null], cumulative: null }], accountLabels: [] }));
  assert.match(html, /환율이 없어 계산하지 못한 달.*2026-06/);
  assert.match(html, /계산에서 뺀 종목 1개/);
  assert.match(html, /지금 평가금액의 99\.9%/); // 100%로 올려 쓰지 않는다
  assert.match(html, /기간 매매금액의.*알 수 없음/);
  assert.match(html, /비용 없이 계산/);
  assert.doesNotMatch(html, /NaN|undefined/);
});

test('빠진 이유의 수량은 금액 가리기를 따른다', async () => {
  const { excludeReasonText } = await load();
  const e: TwrExcluded = { unit, reason: 'quantity' };
  assert.match(excludeReasonText(e), /98,765주.*43,210주/);
  setHideAmounts(true);
  assert.doesNotMatch(excludeReasonText(e), /98,?765|43,?210/);
});

test('누적 선은 값이 없는 달에서 끊는다', async () => {
  const { cumulativePoints } = await loadChart();
  const pts = cumulativePoints([0.1, null, 0.5]);
  assert.equal(pts.length, 2);
  assert.ok(Math.abs(pts[1] - 0.1) < 1e-12);
});

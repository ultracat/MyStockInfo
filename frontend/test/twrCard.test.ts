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
  from: '2026-05-01', to: '2026-06-30', days: 61, cumulative: null, annualised: null, blankMonths: ['2026-06'], emptyMonths: [], largeFlowMonths: [], bigMoves: [], freeShares: [],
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

test('계산할 종목이 없으면 빠진 이유에 맞는 할 일을 알려 준다', async () => {
  const { emptyText, excludeReasonText } = await load();
  const none = (reason: TwrExcluded['reason']) => ({ ...result, months: [], excluded: [{ unit, reason, months: ['2026-05'] }] });
  assert.match(emptyText(none('price'), false), /토스증권 키/);
  assert.doesNotMatch(emptyText(none('price'), false), /예전 연도/);
  assert.match(emptyText(none('price'), true), /종가를 받지 못했습니다/);
  assert.match(emptyText(none('fx'), true), /수출입은행/);
  assert.match(emptyText(none('quantity'), true), /예전 연도/);
  assert.match(excludeReasonText(none('price').excluded[0], false), /토스증권 키/);
  assert.match(excludeReasonText(none('price').excluded[0], true), /2026-05/);
});

test('첫 달 자료가 없는 지수는 범례에 넣지 않고 타일에 이유를 적는다', async () => {
  const { TwrResultView } = await load();
  const html = renderToStaticMarkup(createElement(TwrResultView, { result, benches: [{ label: '코스피', monthly: [null, 0.01], cumulative: null, missing: '최근 5년까지만 비교' }], accountLabels: [] }));
  assert.match(html, /최근 5년까지만 비교/);
  assert.equal(html.split('코스피').length - 1, 1); // 타일에만
});

test('몇 달만 온 종가는 "다시 받기"로 다시 묻고, 다 온 것은 다시 묻지 않는다', async () => {
  const { forgetMissing, loadTwrData } = await import('../src/pages/analysis/useTwrData');
  const { addMonths, monthsBetween } = await import('../src/calc/timeWeighted');
  const { localToday } = await import('../src/format');
  const last = addMonths(localToday().slice(0, 7), -1);
  const from = addMonths(last, -2);
  const full = monthsBetween(from, last).map((month) => ({ month, closePrice: 100, currency: 'KRW' }));
  const asked: string[] = [];
  let partial = true;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => {
    const url = new URL(String(input));
    let body: unknown = {};
    if (url.pathname.endsWith('/accounts')) body = [{ id: 'toss', displayName: '', configured: true }];
    if (url.pathname.endsWith('/monthly-close-prices')) {
      const symbols = url.searchParams.get('symbols')!.split(',');
      asked.push(...symbols);
      body = Object.fromEntries(symbols.map((s) => [s, s === 'PART' && partial ? full.slice(0, 1) : full]));
    }
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  try {
    const months = full.map((c) => c.month);
    const needs = { symbols: ['FULL', 'PART'], closeMonths: { FULL: months, PART: months }, fromMonth: from, fxDates: [] };
    const go = () => loadTwrData(needs, 3, () => true, () => {});
    const first = await go();
    assert.equal(first.closes.PART.length, 1);
    assert.equal(first.tossConfigured, true);
    assert.deepEqual(asked.splice(0).sort(), ['FULL', 'PART', 'SPY']);
    await go();
    assert.deepEqual(asked.splice(0), []); // 10분 안에는 저절로 다시 묻지 않는다
    partial = false;
    forgetMissing(needs);
    assert.equal((await go()).closes.PART.length, 3);
    assert.deepEqual(asked.splice(0), ['PART']);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('누적 선은 값이 없는 달에서 끊는다', async () => {
  const { cumulativePoints } = await loadChart();
  const pts = cumulativePoints([0.1, null, 0.5]);
  assert.equal(pts.length, 2);
  assert.ok(Math.abs(pts[1] - 0.1) < 1e-12);
});

test('단가 0으로 들어온 주식을 돈으로 센 종목은 이름을 적는다', async () => {
  const { TwrResultView } = await load();
  const html = renderToStaticMarkup(createElement(TwrResultView, { result: { ...result, freeShares: [unit] }, benches: [], accountLabels: [] }));
  assert.match(html, /단가 0으로 들어온 주식.*가짜A/);
});

test('차트 말풍선은 가장 넓을 때(200px)도 차트 밖으로 나가지 않는다', async () => {
  const { tooltipSide } = await loadChart();
  for (const width of [260, 420, 980])
    for (let cx = 52; cx <= width; cx += 7) {
      const { left, transform } = tooltipSide(cx, width);
      const start = transform === 'none' ? left : left - 200;
      assert.ok(start >= 0 && start + 200 <= width, `${width}px에서 ${cx}`);
    }
});

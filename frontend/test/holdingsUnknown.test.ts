import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AllHoldings, HoldingLine } from '../src/allHoldings';
import { portfolioTotalKrw } from '../src/calc/watchDetail';
import { AMOUNT_MASK, setHideAmounts } from '../src/format';
import { useMaskedInput } from '../src/hideAmounts';

// 증권사 조회 실패를 0원으로 보이지 않는지 — 보고서·종목별 수익·관심종목이 쓰는 판단. 값은 지어낸 것. api.ts가 window를 읽어 가짜를 먼저 둔다.
(globalThis as unknown as { window: unknown }).window = { location: { hash: '#token=t&port=1' } };
const holdings = () => import('../src/allHoldings');
const section = () => import('../src/pages/report/ReportHoldingsSection');
afterEach(() => setHideAmounts(false));

const line = (over: Partial<HoldingLine> = {}) =>
  ({ broker: 'toss', accountId: '1', symbol: '111110', name: '가짜', currency: 'KRW', quantity: 2, lastPrice: 100, purchaseAmount: 150, marketValue: 200, ...over }) as HoldingLine;
const all = (over: Partial<AllHoldings> = {}) =>
  ({ lines: [], fxRate: 1000, failedBrokers: [], failedAccounts: [], partialAccounts: [], failedReasons: {}, holdingsUnknown: false, ...over }) as unknown as AllHoldings;
const NO_GAPS = { failedBrokers: [], failedAccounts: [], partialAccounts: [] };
const at = new Date(2026, 11, 30, 9, 0);

test('decideShown — 받았으면 바꾸고, 일부만 빠졌으면 안내한다', async () => {
  const { decideShown } = await holdings();
  assert.deepEqual(decideShown(all({ lines: [line()] }), null), { state: 'new', message: null });
  const partial = decideShown(all({ lines: [line()], failedBrokers: ['kis'] }), { brokers: ['toss', 'kis'], gaps: NO_GAPS, at });
  assert.equal(partial.state, 'new');
  assert.match(partial.message!, /한국투자증권.*합계에서 빠졌습니다/);
});

test('decideShown — 모두 실패하면 앞서 받은 보유를 두고, 없으면 모름', async () => {
  const { decideShown } = await holdings();
  const failed = all({ failedBrokers: ['toss', 'kis'], holdingsUnknown: true });
  const unknown = decideShown(failed, null);
  assert.equal(unknown.state, 'unknown');
  assert.match(unknown.message!, /불러오지 못했습니다/);
  assert.equal(decideShown(failed, { brokers: ['toss', 'kis'], gaps: NO_GAPS, at }).state, 'kept');
  // 앞서 받을 때부터 없던 증권사는 계속 "빠졌습니다"
  const kept = decideShown(failed, { brokers: ['toss'], gaps: { ...NO_GAPS, failedBrokers: ['kis'] }, at });
  assert.match(kept.message!, /토스증권.*앞서 받은 보유[^\n]*\n.*한국투자증권.*합계에서 빠졌습니다/);
  // 실패한 증권사가 아닌 보유가 섞여 있으면(그 사이 없어진 증권사) 남기지 않는다
  assert.equal(decideShown(failed, { brokers: ['toss', 'nh'], gaps: NO_GAPS, at }).state, 'unknown');
});

test('보고서 보유 — 모르면 오류만, 일부 실패·환율 없음 안내는 PDF에도 찍힌다', async () => {
  const { ReportHoldingsSection } = await section();
  const render = (lines: HoldingLine[] | null, error: string | null, fxRate: number | null = 1000) =>
    renderToStaticMarkup(createElement(ReportHoldingsSection, { lines, fxRate, error, onRetry: () => {} }));
  const unknown = render(null, '못 받음');
  assert.match(unknown, /못 받음/);
  assert.doesNotMatch(unknown, /0원|불러오는 중|<table/);
  assert.match(render(null, null), /불러오는 중/);
  const partial = render([line()], '일부 빠짐');
  assert.match(partial, /<p class="text-critical">일부 빠짐/); // no-print가 아니다
  assert.match(partial, /200원/);
  assert.match(render([line(), line({ symbol: 'FAKE', currency: 'USD' })], null, null), /달러 보유가 합계에서 빠졌습니다/);
  assert.doesNotMatch(render([line()], null), /text-critical">/);
});

test('만약 지금 산다면 — 보유를 모르면 전체 평가금액은 null', () => {
  assert.equal(portfolioTotalKrw(null), null);
  assert.equal(portfolioTotalKrw(all({ holdingsUnknown: true })), null);
  assert.equal(portfolioTotalKrw(all()), 0);
  assert.equal(portfolioTotalKrw(all({ lines: [line(), line({ currency: 'USD', marketValue: 3 })] })), 3200);
  assert.equal(portfolioTotalKrw(all({ lines: [line({ currency: 'USD' })], fxRate: null })), null);
});

test('금액 입력칸 — 가리는 중에는 저장된 금액 대신 가림 글자, 빈칸은 그대로', () => {
  const Probe = ({ text }: { text: string }) => createElement('input', { ...useMaskedInput(text), readOnly: true });
  const html = (text: string) => renderToStaticMarkup(createElement(Probe, { text }));
  assert.match(html('987654'), /987654/);
  setHideAmounts(true);
  assert.doesNotMatch(html('987654'), /987654/);
  assert.ok(html('987654').includes(AMOUNT_MASK));
  assert.match(html(''), /value=""/);
});

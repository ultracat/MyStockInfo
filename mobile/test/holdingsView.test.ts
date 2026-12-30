import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_ACCOUNTS } from '@frontend/calc/portfolio';
import type { BrokerSummary, PortfolioOverview } from '@frontend/types';
import { brokerOptions, brokerToSelect, emptyReason, holdingCard, keyedBrokers, rowsMatchSelection, sheetBrokerIds, staleRefreshLines, summaryLine, type HoldingCardInput } from '../src/view/holdings';

// 모바일 보유 화면 계산 — 종목·금액은 가짜 값.

function row(over: Partial<HoldingCardInput>): HoldingCardInput {
  return {
    symbol: '000001',
    name: '가짜전자',
    currency: 'KRW',
    quantity: 10,
    marketValue: 120_000,
    profitLossAmount: 20_000,
    profitLossRate: 0.2,
    ...over,
  };
}

function portfolio(over: Partial<PortfolioOverview>): PortfolioOverview {
  return {
    broker: 'toss',
    accountId: '1',
    totalPurchaseAmountKrw: 100_000,
    totalPurchaseAmountUsd: null,
    totalMarketValueKrw: 120_000,
    totalMarketValueUsd: null,
    totalProfitLossKrw: 20_000,
    totalProfitLossUsd: null,
    profitLossRate: 0.2,
    cashBalanceKrw: null,
    cashBalanceUsd: null,
    positions: [],
    ...over,
  };
}

test('holdingCard: 원화 종목 — 수량·평가액·손익·손익률, 이익이면 good', () => {
  const c = holdingCard(row({}), 1400);
  assert.equal(c.symbol, '000001');
  assert.equal(c.name, '가짜전자');
  assert.equal(c.quantityText, '10주');
  assert.equal(c.valueText, '120,000원');
  assert.equal(c.amountText, '120,000원');
  assert.equal(c.approxKrwText, null);
  assert.equal(c.plText, '+20,000원');
  assert.equal(c.plRateText, '+20.00%');
  assert.equal(c.tone, 'good');
});

test('holdingCard: 달러 종목 — 달러 그대로 + 환율이 있으면 원화 환산을 곁들인다, 손실이면 critical', () => {
  const r = row({ symbol: 'FAKE', name: 'Fake Corp', currency: 'USD', quantity: 1.5, marketValue: 100, profitLossAmount: -12.5, profitLossRate: -0.111 });
  const c = holdingCard(r, 1400);
  assert.equal(c.quantityText, '1.5주');
  assert.equal(c.valueText, '$100.00 (≈140,000원)');
  assert.equal(c.amountText, '$100.00');
  assert.equal(c.approxKrwText, '≈140,000원');
  assert.equal(holdingCard(r, null).approxKrwText, null);
  assert.equal(c.plText, '-$12.50');
  assert.equal(c.plRateText, '-11.10%');
  assert.equal(c.tone, 'critical');
  // 환율이 없으면 달러만
  assert.equal(holdingCard(r, null).valueText, '$100.00');
});

test('holdingCard: 손익 0이면 flat', () => {
  const c = holdingCard(row({ profitLossAmount: 0, profitLossRate: 0 }), null);
  assert.equal(c.tone, 'flat');
  assert.equal(c.plText, '+0원');
});

test('summaryLine: 원화만 — 증권사가 준 손익률을 그대로', () => {
  const s = summaryLine(portfolio({}), null);
  assert.deepEqual(s, { valueText: '120,000원', plText: '+20,000원', rateText: '+20.00%', tone: 'good', fxMissing: false });
});

test('summaryLine: 달러가 섞이면 환율로 원화 합계, 손익률도 환산 합계로', () => {
  const p = portfolio({
    totalPurchaseAmountUsd: 100,
    totalMarketValueUsd: 90,
    totalProfitLossUsd: -10,
  });
  // 평가 120,000 + 90×1000 = 210,000 · 손익 20,000 − 10,000 = 10,000 · 매수 100,000 + 100,000 = 200,000 → +5.00%
  assert.deepEqual(summaryLine(p, 1000), { valueText: '210,000원', plText: '+10,000원', rateText: '+5.00%', tone: 'good', fxMissing: false });
});

test('summaryLine: 매입가 0인 달러 주식(무상·이벤트)도 합계에 넣는다', () => {
  const p = portfolio({ totalPurchaseAmountUsd: 0, totalMarketValueUsd: 150, totalProfitLossUsd: 150 });
  assert.equal(summaryLine(p, 1000).valueText, '270,000원');
  assert.equal(summaryLine(p, null).fxMissing, true);
});

test('summaryLine: 달러가 섞였는데 환율이 없으면 합계를 내지 않고 값 칸은 "-"(안내는 화면의 "환율 미적용" 한 줄 — fxMissing)', () => {
  const p = portfolio({ totalPurchaseAmountUsd: 100, totalMarketValueUsd: 90, totalProfitLossUsd: -10 });
  assert.deepEqual(summaryLine(p, null), { valueText: '-', plText: '-', rateText: '-', tone: 'flat', fxMissing: true });
});

test('keyedBrokers: 키가 있는 API 증권사 + KB 키가 있으면 KB (CSV 전용 삼성·미래에셋은 늘 configured라 뺀다)', () => {
  const list: BrokerSummary[] = [
    { id: 'toss', displayName: '토스증권', configured: true },
    { id: 'kis', displayName: '한국투자증권', configured: false },
    { id: 'kb', displayName: 'KB증권', configured: true },
    { id: 'samsung', displayName: '삼성증권', configured: true },
  ];
  assert.deepEqual(keyedBrokers(list, false), ['toss']);
  assert.deepEqual(keyedBrokers(list, true), ['toss', 'kb']);
});

test('keyedBrokers: KB 키가 있어도 목록에 KB가 없으면 넣지 않고, KB 아닌 CSV 전용 증권사는 늘 뺀다', () => {
  const noKb: BrokerSummary[] = [
    { id: 'toss', displayName: '토스증권', configured: true },
    { id: 'samsung', displayName: '삼성증권', configured: true },
    { id: 'mirae', displayName: '미래에셋증권', configured: true },
  ];
  assert.deepEqual(keyedBrokers(noKb, true), ['toss']);
  assert.deepEqual(keyedBrokers([{ id: 'mirae', displayName: '미래에셋증권', configured: true }], true), []);
});

test('sheetBrokerIds + keyedBrokers: 키 없는 API 증권사는 PC 행이 있을 때만, CSV 전용은 로컬 행이 있을 때만 더한다', () => {
  const list: BrokerSummary[] = [
    { id: 'toss', displayName: '토스증권', configured: false },
    { id: 'kis', displayName: '한국투자증권', configured: false },
    { id: 'nh', displayName: 'NH투자증권', configured: true },
    { id: 'kb', displayName: 'KB증권', configured: true },
    { id: 'samsung', displayName: '삼성증권', configured: true },
    { id: 'mirae', displayName: '미래에셋증권', configured: true },
  ];
  const sheet = sheetBrokerIds(list, ['kb', 'samsung', 'nh'], (b) => b === 'toss' || b === 'nh');
  assert.deepEqual(sheet, ['toss', 'kb', 'samsung'], '키 있는 NH는 시트 몫이 아니고, 로컬 행 없는 미래에셋·PC 행 없는 KIS는 빠진다');
  assert.deepEqual(keyedBrokers(list, false, sheet), ['toss', 'nh', 'kb', 'samsung']);
  assert.deepEqual(keyedBrokers(list, true, []), ['nh', 'kb'], '시트가 없으면 예전과 같다');
});

test('emptyReason: 다섯 경우', () => {
  // 키가 하나도 없다
  assert.equal(emptyReason([], false, null, 0), 'noKeys');
  // 아직 증권사 목록을 받는 중
  assert.equal(emptyReason([], true, null, 0), 'loading');
  assert.equal(emptyReason(['toss'], true, null, 0), 'loading');
  // 조회 실패(키가 없을 때 목록 자체를 못 받은 것도 오류로)
  assert.equal(emptyReason(['toss'], false, '서버 오류', 0), 'error');
  assert.equal(emptyReason([], false, '서버 오류', 0), 'error');
  // 받았는데 종목이 없다
  assert.equal(emptyReason(['toss'], false, null, 0), 'noHoldings');
  // 보여 줄 종목이 있으면 빈 상태 아님(1분 자동 새로고침 중이어도)
  assert.equal(emptyReason(['toss'], true, null, 3), null);
  assert.equal(emptyReason(['toss'], false, null, 3), null);
  // 키가 없어도 기록이 있으면 그것을 보인다(배당 화면 — Sheets로 받은 기록)
  assert.equal(emptyReason([], false, null, 3), null);
});

test('보유 화면 증권사 고르기: 바깥(useKeyedBrokers)의 목록 그대로 — 키 없는 토스·CSV 전용도 시트 행이 있으면 고를 수 있고 선택이 되돌아가지 않는다', () => {
  const list: BrokerSummary[] = [
    { id: 'toss', displayName: '토스증권', configured: false },
    { id: 'nh', displayName: 'NH투자증권', configured: true },
    { id: 'kb', displayName: 'KB증권', configured: true },
    { id: 'samsung', displayName: '삼성증권', configured: true },
  ];
  const keyed = keyedBrokers(list, false, sheetBrokerIds(list, ['samsung'], (b) => b === 'toss'));
  assert.deepEqual(brokerOptions(list, keyed).map((b) => b.id), ['toss', 'nh', 'samsung']);
  // 훅은 처음에 configured인 첫 증권사(nh)를 고른다 — 목록 안이면 그대로, 사용자가 고른 키 없는 토스도 그대로
  assert.equal(brokerToSelect(keyed, 'nh'), null);
  assert.equal(brokerToSelect(keyed, 'toss'), null);
  assert.equal(brokerToSelect(keyed, 'samsung'), null);
  // 목록 밖(KB 키 없음·행 없음)이나 아직 안 골랐으면 첫 증권사로
  assert.equal(brokerToSelect(keyed, 'kb'), 'toss');
  assert.equal(brokerToSelect(keyed, null), 'toss');
  assert.equal(brokerToSelect([], 'kb'), null);
});

test('staleRefreshLines: 실시간 행을 보던 중 새로고침 실패 — 짧은 안내·원문은 detail·마지막 조회 시각', () => {
  const at = new Date(2026, 11, 22, 15, 5).getTime();
  const raw = '토스증권 API 호출 실패: /api/v1/holdings [상세] {"error":{"requestId":"fake-0000","code":"ip-not-allowed"}}';
  const fetchedFor = { broker: 'toss' as const, accountId: '1' };
  const base = { broker: 'toss' as const, accountId: '1', fetchedFor, error: raw, rows: 3, isApiBroker: true, fallback: false, lastFetchedAt: at };
  const s = staleRefreshLines(base);
  assert.ok(s);
  assert.match(s.message, /허용 IP/); // 허용 IP 막힘이면 기존 IP 안내 문구 그대로
  assert.doesNotMatch(s.message, /requestId/);
  assert.equal(s.detail, raw);
  assert.equal(s.fetchedText, '마지막 실시간 조회 · 12월 22일 오후 3:05');

  // IP가 아닌 실패는 일반 한 줄
  assert.equal(staleRefreshLines({ ...base, error: '네트워크 오류' })?.message, '새로고침하지 못해 마지막으로 받은 값을 보여 줍니다.');
});

test('staleRefreshLines: 오류 없음·행 없음·CSV 전용·PC 기준 대체 중·받은 적 없음·증권사 없음이면 null', () => {
  const base = {
    broker: 'toss' as const,
    accountId: '1',
    fetchedFor: { broker: 'toss' as const, accountId: '1' },
    error: '네트워크 오류',
    rows: 3,
    isApiBroker: true,
    fallback: false,
    lastFetchedAt: 1,
  };
  assert.equal(staleRefreshLines({ ...base, error: null }), null);
  assert.equal(staleRefreshLines({ ...base, rows: 0 }), null);
  assert.equal(staleRefreshLines({ ...base, isApiBroker: false }), null);
  assert.equal(staleRefreshLines({ ...base, fallback: true }), null);
  assert.equal(staleRefreshLines({ ...base, lastFetchedAt: null }), null);
  assert.equal(staleRefreshLines({ ...base, broker: null }), null);
  // 계좌 1에서 받은 값인데 계좌 2를 골랐다(계좌를 바꿨는데 새 계좌 조회가 실패) — 1의 시각을 2의 것으로 보이지 않는다
  assert.equal(staleRefreshLines({ ...base, accountId: '2' }), null);
  assert.equal(staleRefreshLines({ ...base, broker: 'kis', isApiBroker: true }), null);
  assert.equal(staleRefreshLines({ ...base, fetchedFor: null }), null);
});

test('rowsMatchSelection: 받은 증권사·계좌가 지금 선택과 같을 때만(받은 적 없으면 true)', () => {
  const f = { broker: 'toss' as const, accountId: '1' };
  assert.equal(rowsMatchSelection(f, 'toss', '1'), true);
  assert.equal(rowsMatchSelection(f, 'toss', '2'), false);
  assert.equal(rowsMatchSelection(f, 'kis', '1'), false);
  assert.equal(rowsMatchSelection({ broker: 'toss', accountId: ALL_ACCOUNTS }, 'toss', ALL_ACCOUNTS), true);
  assert.equal(rowsMatchSelection(f, 'toss', ALL_ACCOUNTS), false);
  assert.equal(rowsMatchSelection(null, 'toss', '1'), true);
});

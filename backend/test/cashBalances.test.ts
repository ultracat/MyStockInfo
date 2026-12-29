import { resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { clearCashBalances, listCashBalances, pruneCashBalances, recordCashBalance } from '../src/db/cashBalances';
import { listSnapshots, upsertSnapshot } from '../src/db/portfolioSnapshots';
import { CASH_TARGET_SYMBOL, getPlanner, PlannerValidationError, updatePlanner } from '../src/db/planner';

// 총자산 재료 — 예수금의 마지막 값(db/cashBalances.ts), 스냅숏의 선택 필드, planner의 직접 입력 자산·현금 목표. 값은 지어낸 것.
beforeEach(() => resetDataDir());

const ACC = '123-45-678901';
const T1 = new Date('2026-12-01T01:00:00.000Z');
const T2 = new Date('2026-12-02T01:00:00.000Z');
const cash = (krw: number | null, usd: number | null, failedMarkets?: string[]) => ({ cashBalanceKrw: krw, cashBalanceUsd: usd, failedMarkets });

test('예수금: 못 받은 통화는 앞의 값과 그 시각을 그대로 둔다', () => {
  recordCashBalance('toss', ACC, cash(1000, 5), T1);
  recordCashBalance('toss', ACC, cash(2000, null), T2);
  assert.deepEqual(listCashBalances(), [
    { broker: 'toss', accountId: ACC, krw: { amount: 2000, fetchedAt: T2.toISOString() }, usd: { amount: 5, fetchedAt: T1.toISOString() } },
  ]);
});

test('예수금: 해외 잔고를 받았는데 달러 줄이 없으면 달러 값을 지우고, 해외 조회가 실패했으면 둔다', () => {
  recordCashBalance('kis', ACC, cash(1000, 5), T1);
  recordCashBalance('kis', ACC, cash(1000, null, ['US']), T2);
  assert.equal(listCashBalances()[0].usd?.amount, 5);
  recordCashBalance('kis', ACC, cash(1000, null), T2);
  assert.equal(listCashBalances()[0].usd, null);
});

test('예수금: 하나도 못 받았으면 행을 만들지 않고, 0원은 아는 값으로 남긴다', () => {
  recordCashBalance('toss', ACC, cash(null, null), T1);
  assert.deepEqual(listCashBalances(), []);
  recordCashBalance('toss', ACC, cash(0, null), T1);
  assert.equal(listCashBalances()[0].krw?.amount, 0);
});

test('예수금: 목록에서 사라진 계좌만 지우고(빈 목록은 무시), 키를 바꾼 증권사는 통째로 지운다', () => {
  recordCashBalance('toss', '1', cash(1, null), T1);
  recordCashBalance('toss', '2', cash(2, null), T1);
  recordCashBalance('nh', ACC, cash(3, null), T1);
  pruneCashBalances('toss', []);
  assert.equal(listCashBalances().length, 3);
  pruneCashBalances('toss', ['2']);
  assert.deepEqual(listCashBalances().map((r) => r.accountId).sort(), [ACC, '2'].sort());
  clearCashBalances('toss');
  assert.deepEqual(listCashBalances().map((r) => r.broker), ['nh']);
});

const snap = (market: number) => ({ date: '2026-12-01', totalMarketValueKrw: market, totalPurchaseAmountKrw: 1, totalProfitLossKrw: 0 });

test('스냅숏: 총자산을 모르면 주식이 그대로일 때만 같은 날 앞서 남긴 값을 두고, null이면 지우고, 다른 날에는 옮기지 않는다', () => {
  upsertSnapshot({ ...snap(10), totalAssetsKrw: 100 });
  upsertSnapshot(snap(10));
  assert.deepEqual(listSnapshots(), [{ ...snap(10), totalAssetsKrw: 100 }]);
  upsertSnapshot(snap(11));
  assert.deepEqual(listSnapshots(), [snap(11)], '주식이 달라졌으면 아침 총자산을 섞지 않는다');
  upsertSnapshot({ ...snap(11), totalAssetsKrw: 101 });
  upsertSnapshot({ ...snap(12), date: '2026-12-02' });
  assert.equal('totalAssetsKrw' in listSnapshots()[1], false);
  upsertSnapshot({ ...snap(13), totalAssetsKrw: null });
  assert.deepEqual(listSnapshots()[0], snap(13));
});

const asset = (over: Record<string, unknown> = {}) => ({ id: 'a1', name: '정기예금', kind: 'DEPOSIT', amountKrw: 1000, updatedOn: '2026-12-01', ...over });

test('planner: 직접 입력 자산을 저장하고 잘못된 값은 거절한다', () => {
  assert.deepEqual(getPlanner().manualAssets, []);
  updatePlanner({ manualAssets: [asset({ name: ' 정기예금 ', extra: 1 }), asset({ id: 'a2', kind: 'LOAN', amountKrw: 0 })] });
  const saved = [asset(), asset({ id: 'a2', kind: 'LOAN', amountKrw: 0 })];
  assert.deepEqual(getPlanner().manualAssets, saved);
  const bad = [
    [asset(), asset()],
    [asset({ id: '../x' })],
    [asset({ name: ' ' })],
    [asset({ name: '가'.repeat(51) })],
    [asset({ kind: 'GOLD' })],
    [asset({ amountKrw: -1 })],
    [asset({ amountKrw: 1e14 })],
    [asset({ amountKrw: '1000' })],
    [asset({ updatedOn: '2026-02-30' })],
    [null],
    Array.from({ length: 101 }, (_, i) => asset({ id: `x${i}` })),
    'x',
  ];
  for (const manualAssets of bad) assert.throws(() => updatePlanner({ manualAssets }), PlannerValidationError, JSON.stringify(manualAssets).slice(0, 80));
  assert.deepEqual(getPlanner().manualAssets, saved);
});

test('planner: 현금 목표는 종목 CASH와 따로 저장된다', () => {
  updatePlanner({ targets: [{ symbol: CASH_TARGET_SYMBOL, name: '현금', weight: 10 }, { symbol: 'CASH', name: 'CASH', weight: 20 }] });
  assert.deepEqual(getPlanner().targets.map((t) => t.symbol), ['@CASH', 'CASH']);
  assert.throws(() => updatePlanner({ targets: [{ symbol: '@OTHER', weight: 10 }] }), PlannerValidationError);
  assert.throws(() => updatePlanner({ watchTargets: [{ symbol: CASH_TARGET_SYMBOL, above: 1, below: null }] }), PlannerValidationError);
});

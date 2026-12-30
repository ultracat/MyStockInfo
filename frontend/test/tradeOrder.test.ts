import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tradesInOrder } from '../src/calc/tradeOrder';
import { computeRealizedSales } from '../src/calc/realizedGains';
import { monthlyAmountRows } from '../src/calc/overview';
import { usdCostBasis } from '../src/calc/insights';
import { investedAsOf } from '../src/calc/dividends';
import type { StoredTrade } from '../src/types';

// 같은 날 매매의 순서 — 증권사가 최근 것부터 주면 산 것보다 판 것이 먼저 저장돼 있다. 값은 지어낸 것.
let seq = 0;
const t = (side: 'BUY' | 'SELL', executedAt: string, quantity: number, price: number, p: Partial<StoredTrade> = {}) =>
  ({ id: `t${++seq}`, broker: 'kis', accountId: '1', symbol: 'A', name: '가짜', side, quantity, price, amount: quantity * price, currency: 'KRW', commission: 0, tax: 0, executedAt, ...p }) as StoredTrade;
const short = (rows: StoredTrade[]) => rows.map((x) => `${x.side[0]}${x.symbol}${x.quantity}`).join(' ');

test('가진 것보다 많이 팔 때만 그날의 같은 종목 매수를 먼저 센다', () => {
  assert.equal(short(tradesInOrder([t('SELL', '2026-01-05', 10, 110), t('BUY', '2026-01-05', 10, 100)])), 'BA10 SA10');
  assert.equal(short(tradesInOrder([t('BUY', '2026-01-05', 10, 100), t('SELL', '2026-01-05', 10, 110), t('BUY', '2026-01-02', 10, 90)])), 'BA10 BA10 SA10');
  // 다 팔고 그날 다시 산 것은 저장된 순서 그대로
  assert.equal(short(tradesInOrder([t('BUY', '2026-01-02', 10, 90), t('SELL', '2026-01-05', 10, 110), t('BUY', '2026-01-05', 7, 100)])), 'BA10 SA10 BA7');
  // 다른 종목·다른 날의 매수는 당기지 않는다. 소수 오차는 모자란 것이 아니다
  assert.equal(short(tradesInOrder([t('SELL', '2026-01-05', 1, 1), t('BUY', '2026-01-05', 2, 1, { symbol: 'B' }), t('BUY', '2026-01-06', 3, 1)])), 'SA1 BB2 BA3');
  assert.equal(short(tradesInOrder([t('BUY', '2026-01-02', 0.1, 1), t('BUY', '2026-01-02', 0.2, 1), t('SELL', '2026-01-05', 0.3000000001, 1), t('BUY', '2026-01-05', 5, 1)])), 'BA0.1 BA0.2 SA0.3000000001 BA5');
});

test('실현손익: 최근 것부터 저장된 당일 매매의 손익이 남고, 뒤의 매도가 틀어지지 않는다', () => {
  const day = [t('SELL', '2026-01-05', 10, 110), t('BUY', '2026-01-05', 10, 100)];
  const later = [t('BUY', '2026-02-02', 10, 200), t('SELL', '2026-03-02', 10, 210)];
  assert.deepEqual(computeRealizedSales([...later, ...day], () => 1).sales.map((s) => s.gainKrw), [100, 100]);
  const rebuy = computeRealizedSales([t('BUY', '2026-01-02', 10, 100), t('SELL', '2026-01-05', 10, 150), t('BUY', '2026-01-05', 10, 160), t('SELL', '2026-02-02', 10, 170)], () => 1).sales;
  assert.deepEqual(rebuy.map((s) => [s.costKrw, s.gainKrw]), [[1600, 100], [1000, 500]]);
});

test('수량을 다시 세는 다른 계산도 없는 주식을 남기지 않는다', () => {
  const usd = { currency: 'USD' };
  const trades = [t('SELL', '2026-01-05', 10, 110, usd), t('BUY', '2026-01-05', 10, 100, usd), t('BUY', '2026-01-06', 4, 50, usd)];
  const b = usdCostBasis(trades, () => 1000).get('A')!;
  assert.deepEqual([b.qty, b.costUsd, b.costKrw], [4, 200, 200_000]);
  assert.deepEqual(investedAsOf(new Map([['A', { quantity: 20, avgCost: 50, currency: 'USD' }]]) as never, trades, '2026-12-31'), { krw: 0, usd: 200 });
  const rows = monthlyAmountRows([{ broker: 'kis', accountId: '1', symbol: 'A', name: '가짜', currency: 'USD', quantity: 4, lastPrice: 50, purchaseAmount: 200, marketValue: 200 }] as never, trades, {}, (a) => a, new Date('2026-01-20T00:00:00'));
  assert.equal(rows[0].investedKrw, 200);
});

test('다른 계좌·증권사의 보유나 매수가 이 계좌의 매도를 채우지 않는다', () => {
  const b = { accountId: '2' };
  // 계좌 1의 매도(산 기록이 빠짐)를 계좌 2가 그날 산 것으로 채우지 않는다
  const missing = [t('SELL', '2026-01-05', 5, 200), t('BUY', '2026-01-05', 5, 190, b)];
  assert.equal(short(tradesInOrder(missing)), 'SA5 BA5');
  assert.deepEqual(computeRealizedSales(missing, () => 1).sales, []);
  // 계좌 1이 가지고 있어도 계좌 2의 당일 매매는 매수가 먼저다
  assert.equal(short(tradesInOrder([t('BUY', '2026-01-02', 10, 90), t('SELL', '2026-01-05', 7, 110, b), t('BUY', '2026-01-05', 7, 100, b)])), 'BA10 BA7 SA7');
  assert.equal(short(tradesInOrder([t('SELL', '2026-01-05', 5, 1), t('BUY', '2026-01-05', 5, 1, { broker: 'toss' })])), 'SA5 BA5');
});

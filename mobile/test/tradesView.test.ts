import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { StoredTrade } from '@frontend/types';
import {
  droppedTradesText,
  filterTrades,
  limitMonths,
  monthTitle,
  monthTotalLines,
  NO_TRADE_FILTER,
  tradeAccounts,
  tradeBrokers,
  tradeCard,
  tradeMonths,
} from '../src/view/trades';

// 모바일 매매내역 계산 — 계좌·종목·금액은 가짜 값.

let n = 0;
const trade = (over: Partial<StoredTrade> = {}): StoredTrade => ({
  broker: 'toss',
  accountId: '1',
  id: `t${n++}`,
  symbol: '000001',
  name: '가짜 전자',
  side: 'BUY',
  quantity: 2,
  price: 100,
  amount: 200,
  currency: 'KRW',
  commission: null,
  tax: null,
  executedAt: '2026-03-02',
  ...over,
});

test('filterTrades: 최근 것부터, 같은 날은 받은 순서 — 원본은 건드리지 않는다', () => {
  const list = [trade({ id: 'a', executedAt: '2025-12-31' }), trade({ id: 'b' }), trade({ id: 'c' }), trade({ id: 'd', executedAt: '2026-03-10' })];
  assert.deepEqual(filterTrades(list, NO_TRADE_FILTER).map((t) => t.id), ['d', 'b', 'c', 'a']);
  assert.deepEqual(list.map((t) => t.id), ['a', 'b', 'c', 'd']);
});

test('filterTrades: 증권사·계좌·매수매도·검색을 함께 건다. 검색은 대소문자·띄어쓰기를 무시하고 이름이 없어도 코드로 찾는다', () => {
  const list = [
    trade({ id: 'a' }),
    trade({ id: 'b', side: 'SELL' }),
    trade({ id: 'c', accountId: '2' }),
    trade({ id: 'd', broker: 'kis', accountId: '1', symbol: 'FAKE', name: null, currency: 'USD' }),
  ];
  const ids = (f: Partial<typeof NO_TRADE_FILTER>) => filterTrades(list, { ...NO_TRADE_FILTER, ...f }).map((t) => t.id);
  assert.deepEqual(ids({ broker: 'toss' }), ['a', 'b', 'c']);
  assert.deepEqual(ids({ broker: 'toss', accountId: '1', side: 'BUY' }), ['a']);
  assert.deepEqual(ids({ query: ' fa ke' }), ['d']);
  assert.deepEqual(ids({ query: '가짜전자' }), ['a', 'b', 'c']);
  assert.deepEqual(ids({ query: '없는종목' }), []);
});

test('tradeMonths·limitMonths: 달이 잘려도 합계는 그 달 전체, 통화는 섞지 않는다', () => {
  const list = filterTrades(
    [trade(), trade({ amount: 300 }), trade({ currency: 'USD', amount: 12.5 }), trade({ side: 'SELL', amount: 50, executedAt: '2025-03-09' })],
    NO_TRADE_FILTER,
  );
  const months = tradeMonths(list);
  assert.deepEqual(months.map((m) => [m.month, m.trades.length]), [['2026-03', 3], ['2025-03', 1]]);
  const cut = limitMonths(months, 2);
  assert.deepEqual(cut.map((m) => m.trades.length), [2]);
  assert.deepEqual(monthTotalLines(cut[0]), ['매수 500원 + $12.50']);
  assert.deepEqual(monthTotalLines(months[1]), ['매도 50원']); // 매수가 없던 달에 "매수 0원"을 적지 않는다
  assert.deepEqual(limitMonths(months, 3).map((m) => m.month), ['2026-03']);
  assert.deepEqual(limitMonths(months, 60), months);
  assert.deepEqual(tradeMonths([]), []);
  assert.equal(monthTitle('2026-03'), '2026년 3월');
});

test('선택지: 매매에 나온 증권사·계좌만, 별칭이 있으면 별칭과 함께', () => {
  const list = [trade(), trade({ accountId: '123-45-678901' }), trade({ broker: 'samsung' })];
  assert.deepEqual([...tradeBrokers(list)].sort(), ['samsung', 'toss']);
  const accounts = tradeAccounts(list, 'toss', [{ broker: 'toss', accountId: '1', label: '가짜 계좌' }]);
  assert.deepEqual(accounts.map((a) => a.id).sort(), ['1', '123-45-678901']);
  assert.match(accounts.find((a) => a.id === '1')!.text, /가짜 계좌/);
});

test('tradeCard: 이름이 없으면 코드, 수수료·세금을 모르면 적지 않는다', () => {
  const card = tradeCard(trade({ name: null }), []);
  assert.equal(card.name, '000001');
  assert.equal(card.sideText, '매수');
  assert.equal(card.amountText, '200원');
  assert.equal(card.priceText, '2주 × 100원');
  assert.equal(card.accountText, '토스증권');
  assert.equal(tradeCard(trade({ commission: 3, tax: 4 }), [{ broker: 'toss', accountId: '1', label: '가짜 계좌' }]).accountText, '토스증권 · 가짜 계좌 · 수수료·세금 7원');
});

test('droppedTradesText: 뺀 행이 있을 때만', () => {
  assert.equal(droppedTradesText(0), null);
  assert.match(droppedTradesText(2)!, /2건/);
});

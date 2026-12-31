import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { SaleGroup } from '../src/calc/afterSale';
import { clearAfterSaleData, loadAfterSaleData, type AfterSaleApi } from '../src/pages/realized/afterSaleData';
import type { LastPrices } from '../src/types';

// "판 뒤 주가"의 시세 받기 — 한 번에 묻고, 다시 펼치면 묻지 않으며, 토스가 안 되면 일봉을 부르지 않는지. 값은 지어낸 것.

const group = (symbol: string, currency = 'USD', firstDate = '2026-03-02'): SaleGroup => ({
  key: `${symbol}|${currency}`, symbol, name: null, currency, sells: [{ date: firstDate, price: 1 }], firstDate, lastDate: firstDate, quantity: 1, sellAmount: 1, boughtAgain: false,
});
let calls: string[] = [];
let reply: Partial<LastPrices> = {};
let candleFails = false;
let now = Date.parse('2026-12-31T00:00:00Z');
const api: AfterSaleApi = {
  getLastPrices: async (symbols) => {
    calls.push(`last:${symbols.join(',')}`);
    return { quotes: symbols.map((symbol) => ({ symbol, price: 2, currency: 'USD', tradedAt: null, source: 'toss' })), hasToss: true, hasKis: false, tossError: null, ...reply };
  },
  getDailyCandles: async (symbol, days) => {
    calls.push(`candles:${symbol}:${days}`);
    if (candleFails) throw new Error('x');
    return { candles: [] };
  },
};
const load = (groups: SaleGroup[], o: { force?: boolean; isCurrent?: () => boolean } = {}) => loadAfterSaleData(groups, api, { isCurrent: () => true, now: () => now, ...o });

beforeEach(() => {
  clearAfterSaleData();
  calls = [];
  reply = {};
  candleFails = false;
  now = Date.parse('2026-12-31T00:00:00Z');
});

test('현재가는 한 번에, 일봉은 종목마다 판 날까지 — 다시 부르면 묻지 않고, "다시 받기"는 현재가만', async () => {
  const groups = [group('FAKEA'), group('FAKEB', 'USD', '2026-12-21'), group('FAKEC', 'EUR')];
  const data = await load(groups);
  assert.equal(data?.quotes.size, 2);
  assert.deepEqual(calls, ['last:FAKEA,FAKEB', 'candles:FAKEA:314', 'candles:FAKEB:20']);
  calls = [];
  await load(groups);
  assert.deepEqual(calls, []);
  await load(groups, { force: true });
  assert.deepEqual(calls, ['last:FAKEA,FAKEB']);
  calls = [];
  now += 6 * 60_000;
  await load([groups[0]]);
  assert.deepEqual(calls, ['last:FAKEA']);
});

test('토스가 실패했거나 키가 없으면 일봉을 부르지 않고, 빈 결과를 기억하지 않는다', async () => {
  reply = { quotes: [], tossError: { code: 'BROKER_TOKEN_REVOKED' } };
  assert.equal((await load([group('FAKEA')]))?.tossError?.code, 'BROKER_TOKEN_REVOKED');
  reply = { quotes: [], hasToss: false };
  assert.equal((await load([group('FAKEA')]))?.hasToss, false);
  assert.deepEqual(calls, ['last:FAKEA', 'last:FAKEA']);
  reply = {};
  assert.equal((await load([group('FAKEA')]))?.quotes.size, 1);
});

test('일봉이 잇달아 실패하면 멈추고, 연도를 바꾸면 더 묻지 않는다', async () => {
  candleFails = true;
  const many = Array.from({ length: 20 }, (_, i) => group(`FAKE${String.fromCharCode(65 + i)}`));
  assert.equal((await load(many))?.candles.size, 0);
  assert.ok(calls.filter((c) => c.startsWith('candles')).length <= 5);
  clearAfterSaleData();
  calls = [];
  assert.equal(await load(many, { isCurrent: () => false }), null);
  assert.equal(calls.length, 1);
});

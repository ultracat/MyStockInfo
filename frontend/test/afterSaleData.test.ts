import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { afterSale, type SaleGroup } from '../src/calc/afterSale';
import { clearAfterSaleData, keepsPrevious, loadAfterSaleData, type AfterSaleApi } from '../src/pages/realized/afterSaleData';
import type { DailyCandle, LastPrices } from '../src/types';

// "판 뒤 주가"의 시세 받기 — 한 번에 묻고, 다시 펼치면 묻지 않으며, 토스가 안 되면 일봉을 부르지 않는지. 값은 지어낸 것.

const group = (symbol: string, currency = 'USD', firstDate = '2026-03-02'): SaleGroup => ({
  key: `${symbol}|${currency}`, symbol, name: null, currency, sells: [{ date: firstDate, price: 1 }], firstDate, lastDate: firstDate, quantity: 1, sellAmount: 1, boughtAgain: false,
});
let calls: string[] = [];
let reply: Partial<LastPrices> = {};
let candleFails = false;
let candleReply: DailyCandle[] = [];
let now = Date.parse('2026-12-31T00:00:00Z');
const api: AfterSaleApi = {
  getLastPrices: async (symbols) => {
    calls.push(`last:${symbols.join(',')}`);
    return { quotes: symbols.map((symbol) => ({ symbol, price: 2, currency: 'USD', tradedAt: null, source: 'toss' })), hasToss: true, hasKis: false, incomplete: [], tossError: null, kisError: null, ...reply };
  },
  getDailyCandles: async (symbol, days) => {
    calls.push(`candles:${symbol}:${days}`);
    if (candleFails) throw new Error('x');
    return { candles: candleReply };
  },
};
const load = (groups: SaleGroup[], o: { force?: boolean; isCurrent?: () => boolean } = {}) => loadAfterSaleData(groups, api, { isCurrent: () => true, now: () => now, ...o });

beforeEach(() => {
  clearAfterSaleData();
  calls = [];
  reply = {};
  candleFails = false;
  candleReply = [];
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

test('다른 해를 받다 난 실패가 이미 받은 해에 섞이지 않는다 — 찾은 분할은 그대로 의심으로 남는다', async () => {
  const bar = (date: string, close: number) => ({ date, open: close, high: close, low: close, close, volume: 1, currency: 'USD' });
  candleReply = [bar('2026-03-02', 1), bar('2026-03-03', 0.4), bar('2026-12-30', 0.6)];
  reply = { quotes: [{ symbol: 'FAKEA', price: 0.6, currency: 'USD', tradedAt: null, source: 'toss' }] };
  const reasons = async (o = {}) => {
    const d = (await load([group('FAKEA')], o))!;
    return [d.tossError, afterSale([group('FAKEA')], d.quotes, d.candles, 1, now).excluded.map((e) => e.reason)];
  };
  assert.deepEqual(await reasons(), [null, ['split']]);
  reply = { quotes: [], tossError: { error: 'x' }, incomplete: ['FAKEB'] };
  assert.ok((await load([group('FAKEB')]))?.tossError);
  assert.deepEqual(await reasons(), [null, ['split']]);
  // 그 해를 다시 받다 토스가 실패해 KIS로 채워도 받아 둔 일봉을 쓴다
  reply = { quotes: [{ symbol: 'FAKEA', price: 0.6, currency: 'USD', tradedAt: null, source: 'kis' }], hasKis: true, tossError: { error: 'x' } };
  assert.deepEqual(await reasons({ force: true }), [{ error: 'x' }, ['split']]);
  // KIS로 채운 값은 저장하지 않는다 — 토스를 다시 연결하고 펼치면 다시 묻는다
  calls = [];
  reply = {};
  assert.equal((await load([group('FAKEA')]))?.quotes.get('FAKEA')?.source, 'toss');
  assert.deepEqual(calls, ['last:FAKEA']);
});

test('KIS가 중간에 멈춤: 받은 종목만 저장하고 나머지는 "조회하지 못함"으로, 다시 펼치면 그것만 묻는다', async () => {
  const groups = [group('FAKEA'), group('FAKEB')];
  reply = { quotes: [{ symbol: 'FAKEA', price: 1, currency: 'USD', tradedAt: null, source: 'kis' }], hasToss: false, hasKis: true, incomplete: ['FAKEB'], kisError: { error: 'x' } };
  const d = (await load(groups))!;
  assert.deepEqual(afterSale(groups, d.quotes, d.candles, 1, now, d.incomplete).excluded.map((e) => e.reason), ['failed']);
  calls = [];
  reply = { hasToss: false, hasKis: true };
  assert.equal((await load(groups))?.quotes.size, 2);
  assert.deepEqual(calls, ['last:FAKEB']);
});

test('물을 종목이 없으면 키가 있는지 모른다(null) — 받은 때는 가장 먼저 받은 시세의 것', async () => {
  const eur = await load([group('FAKEC', 'EUR')]);
  assert.deepEqual([eur?.hasToss, eur?.hasKis, eur?.fetchedAt, calls.length], [null, null, null, 0]);
  const first = now;
  await load([group('FAKEA')]);
  now += 60_000;
  assert.equal((await load([group('FAKEA'), group('FAKEB')]))?.fetchedAt, first);
});

test('300종목이 넘으면 나눠 묻고, 앞 묶음이 막히면 남은 종목은 묻지 않은 것으로', async () => {
  candleFails = true;
  const many = Array.from({ length: 650 }, (_, i) => group(`F${i}`));
  const lasts = () => calls.filter((c) => c.startsWith('last')).length;
  assert.equal((await load(many))?.quotes.size, 650);
  assert.equal(lasts(), 3);
  clearAfterSaleData();
  calls = [];
  reply = { quotes: [], tossError: { error: 'x' }, incomplete: many.slice(0, 300).map((g) => g.symbol) };
  assert.equal((await load(many))?.incomplete.size, 650);
  assert.equal(lasts(), 1);
});

test('뒤에서 다시 받기: 실패하면 잘 받은 앞의 값을 두고, 앞도 실패였으면 새 답으로 바꾼다', () => {
  const ok = { tossError: null, kisError: null };
  const bad = { tossError: null, kisError: { error: 'x' } };
  assert.deepEqual([keepsPrevious(ok, bad), keepsPrevious(ok, ok), keepsPrevious(bad, ok), keepsPrevious(bad, bad)], [true, false, false, false]);
});

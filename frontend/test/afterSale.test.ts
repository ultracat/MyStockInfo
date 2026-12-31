import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterSale, afterSaleSummary, saleGroups, sortAfterSale, splitCheck } from '../src/calc/afterSale';
import type { DailyCandle, LastPrice, StoredTrade } from '../src/types';

// 실현손익 "판 뒤 주가" — 종목·계좌·가격은 지어낸 것.

let seq = 0;
const trade = (p: Partial<StoredTrade> & Pick<StoredTrade, 'quantity' | 'price' | 'executedAt'>): StoredTrade => ({
  broker: 'toss',
  accountId: 'a1',
  id: `t${++seq}`,
  symbol: '900001',
  name: '가짜전자',
  side: 'SELL',
  amount: p.quantity * p.price,
  currency: 'KRW',
  commission: null,
  tax: null,
  ...p,
});
const NOW = Date.parse('2026-12-31T06:00:00Z');
const quote = (symbol: string, price: number, p: Partial<LastPrice> = {}): [string, LastPrice] => [
  symbol,
  { symbol, price, currency: /^\d/.test(symbol) ? 'KRW' : 'USD', tradedAt: '2026-12-30T06:00:00Z', source: 'toss', ...p },
];
const candle = (date: string, close: number, low = close * 0.98, high = close * 1.02): DailyCandle => ({ date, open: close, high, low, close, volume: 1, currency: 'KRW' });
const none = new Map<string, DailyCandle[]>();

test('묶기: 고른 해·증권사의 매도만, 나눠 판 것은 수량 가중 평균 — 매수 기록이 없어도 넣는다', () => {
  const trades = [
    trade({ quantity: 10, price: 100, executedAt: '2026-03-02' }),
    trade({ quantity: 30, price: 160, executedAt: '2026-05-02', accountId: 'a2', broker: 'kis' }),
    trade({ quantity: 5, price: 900, executedAt: '2025-12-30' }),
    trade({ quantity: 0, price: 100, executedAt: '2026-06-01', symbol: '900002' }),
  ];
  const [g, ...rest] = saleGroups(trades, 2026, 'ALL');
  assert.equal(rest.length, 0);
  assert.deepEqual([g.quantity, g.sellAmount, g.firstDate, g.lastDate, g.sells.length], [40, 5800, '2026-03-02', '2026-05-02', 2]);
  assert.equal(saleGroups(trades, 2026, 'kis')[0].quantity, 30);
  const [r] = afterSale([g], new Map([quote('900001', 174)]), none, null, NOW).rows;
  assert.ok(Math.abs(r.changeRate - 0.2) < 1e-12);
  assert.equal(r.diff, 1160);
});

test('묶기: 같은 코드라도 통화가 다르면 따로, 이름은 있는 것 중 마지막', () => {
  const groups = saleGroups(
    [
      trade({ quantity: 1, price: 10, executedAt: '2026-01-02', symbol: 'fake', currency: 'USD', name: 'Old' }),
      trade({ quantity: 1, price: 10, executedAt: '2026-01-03', symbol: 'FAKE', currency: 'USD', name: null }),
      trade({ quantity: 1, price: 10, executedAt: '2026-01-04', symbol: 'FAKE', currency: 'EUR', name: null }),
    ],
    2026,
    'ALL'
  );
  assert.deepEqual(groups.map((g) => [g.key, g.name]), [['FAKE|USD', 'Old'], ['FAKE|EUR', null]]);
});

test('다시 산 종목: 첫 매도 다음 날부터의 매수(다른 증권사 포함)만 — 같은 날 매수는 순서를 몰라 세지 않는다', () => {
  const sell = trade({ quantity: 1, price: 100, executedAt: '2026-03-02' });
  const again = (executedAt: string) => saleGroups([sell, trade({ side: 'BUY', quantity: 1, price: 90, executedAt, broker: 'kis' })], 2026, 'toss')[0].boughtAgain;
  assert.deepEqual([again('2026-03-01'), again('2026-03-02'), again('2027-01-04')], [false, false, true]);
});

test('원화 차이는 지금 환율로, 환율이 없으면 그 줄과 합계만 비운다', () => {
  const groups = saleGroups(
    [trade({ quantity: 10, price: 100, executedAt: '2026-03-02' }), trade({ quantity: 2, price: 50, executedAt: '2026-03-02', symbol: 'FAKE', currency: 'USD' })],
    2026,
    'ALL'
  );
  const quotes = new Map([quote('900001', 90), quote('FAKE', 60)]);
  const a = afterSale(groups, quotes, none, 1000, NOW);
  assert.deepEqual(a.rows.map((r) => [r.diff, r.diffKrw]), [[-100, -100], [20, 20_000]]);
  assert.equal(a.totalDiffKrw, 19_900);
  assert.ok(Math.abs(a.totalRate! - 19_900 / 101_000) < 1e-12);
  const b = afterSale(groups, quotes, none, null, NOW);
  assert.deepEqual([b.rows[1].diff, b.rows[1].diffKrw, b.totalDiffKrw, b.totalRate], [20, null, null, null]);
  assert.deepEqual(sortAfterSale(b.rows, 'diff', false).map((r) => r.group.symbol), ['900001', 'FAKE']);
  assert.deepEqual(sortAfterSale(b.rows, 'diff', true).map((r) => r.group.symbol), ['900001', 'FAKE']);
  assert.deepEqual(sortAfterSale(b.rows, 'rate', false).map((r) => r.group.symbol), ['FAKE', '900001']);
});

test('뺀 이유: 시세 없음·다른 통화의 시세·오래 멈춘 종목·원화와 달러가 아닌 통화 — 요약에 모두 적는다', () => {
  const sell = (symbol: string, currency = 'KRW') => trade({ quantity: 1, price: 100, executedAt: '2026-03-02', symbol, currency });
  const groups = saleGroups([sell('900001'), sell('900002'), sell('900003', 'USD'), sell('900004'), sell('FAKE', 'EUR'), sell('900005')], 2026, 'ALL');
  const r = afterSale(groups, new Map([quote('900001', 112), quote('900003', 100), quote('900004', 100, { tradedAt: '2026-12-01T06:00:00Z' }), quote('900005', 20)]), none, null, NOW);
  assert.deepEqual(r.excluded.map((e) => [e.group.symbol, e.reason]), [['900002', 'no-quote'], ['900003', 'no-quote'], ['900004', 'stale'], ['FAKE', 'currency'], ['900005', 'split']]);
  assert.equal(r.excluded[4].quote?.price, 20);
  assert.equal(
    afterSaleSummary(r),
    '판 종목 6개 중 1개를 비교했습니다. 판 뒤 오른 종목 1개, 내린 종목 0개입니다. 뺀 종목: 액면분할이 있었는지 확인 1개, 현재가를 받지 못함 2개, 최근 2주 동안 거래 없음 1개, 원화·달러가 아닌 통화 1개.'
  );
  assert.equal(r.totalDiffKrw, 12);
  const empty = afterSale(groups.slice(1, 2), new Map(), none, null, NOW);
  assert.deepEqual([empty.totalDiffKrw, afterSaleSummary(empty)], [null, '판 종목 1개 중 0개를 비교했습니다. 뺀 종목: 현재가를 받지 못함 1개.']);
});

const sellAt = (date: string, price: number) => [{ date, price }];

test('분할 확인: 하루에 5분의 1이 되면 의심, 천천히 다섯 배가 되면 그대로 견준다', () => {
  const split = [candle('2026-03-02', 1000), candle('2026-03-03', 1010), candle('2026-03-04', 200), candle('2026-03-05', 205)];
  assert.equal(splitCheck(sellAt('2026-03-02', 1000), 210, 'KRW', split), 'suspect');
  assert.equal(splitCheck(sellAt('2026-03-04', 200), 210, 'KRW', split), 'ok', '분할 뒤에 판 것');
  assert.equal(splitCheck([...sellAt('2026-03-04', 200), ...sellAt('2026-03-02', 1000)], 210, 'KRW', split), 'suspect', '하나라도 분할 전에 팔았으면');
  const climb = Array.from({ length: 20 }, (_, i) => candle(`2026-03-${String(i + 1).padStart(2, '0')}`, 100 * 1.1 ** i));
  assert.equal(splitCheck(sellAt('2026-03-01', 100), 100 * 1.1 ** 20, 'KRW', climb), 'ok');
});

test('분할 확인: 분할 뒤 주가가 올라 지금 가격이 판 가격과 비슷해도 일봉으로 잡는다', () => {
  const c = [candle('2026-03-02', 1000), candle('2026-03-03', 500), candle('2026-03-04', 640), candle('2026-03-05', 800)];
  assert.equal(splitCheck(sellAt('2026-03-02', 1000), 950, 'KRW', c), 'suspect');
});

test('분할 확인: 병합, 아직 일봉에 없는 오늘의 분할, 판 가격이 그날 가격대와 다른 종목(코드 재사용·수정주가)', () => {
  assert.equal(splitCheck(sellAt('2026-03-02', 10), 100, 'USD', [candle('2026-03-02', 10), candle('2026-03-03', 100)]), 'suspect');
  assert.equal(splitCheck(sellAt('2026-03-02', 100), 50, 'USD', [candle('2026-03-02', 100)]), 'suspect');
  assert.equal(splitCheck(sellAt('2026-03-02', 100), 21, 'USD', [candle('2026-03-02', 20), candle('2026-03-03', 21)]), 'suspect');
});

test('분할 확인: 한국 날짜로 적힌 미국 매도는 전날 거래일 봉과도 맞춰 본다', () => {
  // 3월 3일(한국) 새벽에 판 것은 2일 거래 — 3일에 분할
  const c = [candle('2026-03-02', 100), candle('2026-03-03', 50), candle('2026-03-04', 51)];
  assert.equal(splitCheck(sellAt('2026-03-03', 100), 52, 'USD', c), 'suspect');
  assert.equal(splitCheck(sellAt('2026-03-03', 50), 52, 'USD', c), 'ok');
  assert.equal(splitCheck(sellAt('2026-03-07', 51), 52, 'USD', c), 'ok', '토요일');
});

test('분할 확인: 일봉이 없거나 판 날까지 닿지 않으면 비율로만 — 있을 법하면 "확인 못 함", 아니면 의심', () => {
  assert.equal(splitCheck(sellAt('2026-03-02', 100), 120, 'KRW', null), 'unchecked');
  assert.equal(splitCheck(sellAt('2026-03-02', 100), 50, 'KRW', null), 'suspect');
  assert.equal(splitCheck(sellAt('2026-03-02', 100), 200, 'KRW', []), 'suspect');
  assert.equal(splitCheck(sellAt('2022-03-02', 100), 120, 'KRW', [candle('2024-07-01', 110)]), 'unchecked');
});

test('분할 확인: 일봉이 판 날까지 닿지 않아도 있는 일봉 안의 분할과 마지막 봉 뒤의 분할은 잡는다', () => {
  const c = [candle('2024-08-01', 150), candle('2025-05-01', 160), candle('2025-05-02', 80), candle('2026-12-30', 95)];
  assert.equal(splitCheck(sellAt('2024-03-04', 100), 95, 'USD', c), 'suspect');
  assert.equal(splitCheck(sellAt('2024-03-04', 100), 80, 'USD', c.slice(0, 2)), 'suspect');
  assert.equal(splitCheck(sellAt('2024-03-04', 100), 155, 'USD', c.slice(0, 2)), 'unchecked');
});

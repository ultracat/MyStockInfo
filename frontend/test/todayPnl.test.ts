import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  holdingDayChange,
  TODAY_PNL_EMPTY_TEXT,
  TODAY_PNL_NO_FX_TEXT,
  todayPnl,
  todayPnlEmptyText,
  todayPnlExcludedNote,
  type TodayPnlHolding,
} from '../src/calc/todayPnl';

// 가짜 값만 쓴다(공개 종목 코드 + 지어낸 수량·가격).
const h = (o: Partial<TodayPnlHolding>): TodayPnlHolding => ({ symbol: '005930', name: '삼성전자', currency: 'KRW', quantity: 10, lastPrice: 60000, ...o });
const fx = (rate: number | null) => (amount: number, currency: string | null) =>
  currency === 'USD' ? (rate === null ? null : amount * rate) : amount;

test('holdingDayChange: 전일 종가가 있으면 (현재가 − 전일 종가) × 수량, 분모는 전일 평가금액', () => {
  assert.deepEqual(holdingDayChange(h({ previousClose: 59000 })), { change: 10000, prevValue: 590000 });
  assert.deepEqual(holdingDayChange(h({ previousClose: 61000 })), { change: -10000, prevValue: 610000 });
  assert.deepEqual(holdingDayChange(h({ previousClose: 60000 })), { change: 0, prevValue: 600000 });
});

test('holdingDayChange: 전일 종가가 없으면 증권사 일간 손익을 그대로, 분모는 평가금액 − 일간 손익', () => {
  assert.deepEqual(holdingDayChange(h({ dailyProfitLossAmount: -12000 })), { change: -12000, prevValue: 612000 });
  assert.deepEqual(holdingDayChange(h({ dailyProfitLossAmount: 0 })), { change: 0, prevValue: 600000 });
  // 둘 다 있으면 전일 종가가 먼저
  assert.deepEqual(holdingDayChange(h({ previousClose: 59000, dailyProfitLossAmount: 1 })), { change: 10000, prevValue: 590000 });
});

test('holdingDayChange: 값이 없으면 null — 0·음수·NaN 전일 종가, 현재가 0(CSV), 수량 0은 추정하지 않는다', () => {
  assert.equal(holdingDayChange(h({})), null);
  assert.equal(holdingDayChange(h({ previousClose: null, dailyProfitLossAmount: null })), null);
  assert.equal(holdingDayChange(h({ previousClose: 0 })), null);
  assert.equal(holdingDayChange(h({ previousClose: -1 })), null);
  assert.equal(holdingDayChange(h({ previousClose: Number.NaN })), null);
  assert.equal(holdingDayChange(h({ dailyProfitLossAmount: Number.NaN })), null);
  assert.equal(holdingDayChange(h({ lastPrice: 0, previousClose: 59000 })), null);
  assert.equal(holdingDayChange(h({ quantity: 0, previousClose: 59000 })), null);
});

test('todayPnl: 합계와 등락률(전일 평가금액 대비), 종목별 줄은 변동액 절댓값이 큰 순', () => {
  const p = todayPnl(
    [
      h({ previousClose: 59000 }), // +10,000 / 590,000
      h({ symbol: '000660', name: 'SK하이닉스', quantity: 2, lastPrice: 190000, previousClose: 200000 }), // -20,000 / 400,000
    ],
    fx(1400)
  );
  assert.equal(p.totalKrw, -10000);
  assert.ok(Math.abs((p.rate ?? 0) - -10000 / 990000) < 1e-12);
  assert.deepEqual(p.rows.map((r) => [r.symbol, r.changeKrw, r.partial]), [['000660', -20000, false], ['005930', 10000, false]]);
  assert.ok(Math.abs((p.rows[0].rate ?? 0) - -0.05) < 1e-12);
  assert.deepEqual([p.includedSymbols, p.noDataSymbols, p.noFxSymbols], [2, 0, 0]);
  assert.equal(todayPnlExcludedNote(p), null);
});

test('todayPnl: 달러 종목은 변동액을 현재 환율로 원화 환산해 더한다', () => {
  const p = todayPnl(
    [
      h({ previousClose: 59000 }),
      h({ symbol: 'AAPL', name: 'Apple', currency: 'USD', quantity: 3, lastPrice: 202, dailyProfitLossAmount: 6 }), // +6달러, 전일 600달러
    ],
    fx(1400)
  );
  assert.equal(p.totalKrw, 10000 + 6 * 1400);
  assert.ok(Math.abs((p.rate ?? 0) - 18400 / (590000 + 600 * 1400)) < 1e-12);
  const aapl = p.rows.find((r) => r.symbol === 'AAPL')!;
  assert.equal(aapl.changeKrw, 8400);
  assert.ok(Math.abs((aapl.rate ?? 0) - 0.01) < 1e-12);
});

test('todayPnl: 환율이 없으면 달러 종목은 합계에서 빠지고 "환율 없음"으로 알린다', () => {
  const p = todayPnl([h({ previousClose: 59000 }), h({ symbol: 'AAPL', name: 'Apple', currency: 'USD', quantity: 3, lastPrice: 202, dailyProfitLossAmount: 6 })], fx(null));
  assert.equal(p.totalKrw, 10000);
  assert.equal(p.rows.find((r) => r.symbol === 'AAPL')!.changeKrw, null);
  assert.deepEqual([p.includedSymbols, p.noDataSymbols, p.noFxSymbols], [1, 0, 1]);
  assert.equal(todayPnlExcludedNote(p), '일부 제외 — 1종목은 환율 없음');
});

test('todayPnl: 전일 종가가 없는 줄(CSV·PC 기준 행)은 "—"(null)이고 합계에서 빠진다 — 일부 제외', () => {
  const p = todayPnl(
    [
      h({ previousClose: 59000 }),
      h({ symbol: '035420', name: 'NAVER', quantity: 5, lastPrice: 200000 }),
      h({ symbol: '035720', name: '카카오', quantity: 1, lastPrice: 0 }),
    ],
    fx(1400)
  );
  assert.equal(p.totalKrw, 10000);
  assert.ok(Math.abs((p.rate ?? 0) - 10000 / 590000) < 1e-12, '분모에도 빠진 종목은 들어가지 않는다');
  assert.deepEqual(p.rows.map((r) => [r.symbol, r.changeKrw, r.rate === null]), [['005930', 10000, false], ['035420', null, true], ['035720', null, true]]);
  assert.deepEqual([p.includedSymbols, p.noDataSymbols], [1, 2]);
  assert.equal(todayPnlExcludedNote(p), '일부 제외 — 2종목은 전일 종가 없음');
});

test('todayPnl: 같은 종목이 여러 계좌에 있으면 합치고, 일부 줄만 값이 있으면 partial', () => {
  const p = todayPnl([h({ previousClose: 59000 }), h({ quantity: 5 }), h({ quantity: 1, dailyProfitLossAmount: 500 })], fx(1400));
  assert.equal(p.rows.length, 1);
  assert.equal(p.rows[0].changeKrw, 10500);
  assert.equal(p.rows[0].partial, true);
  assert.deepEqual([p.includedSymbols, p.noDataSymbols], [1, 1]);
});

test('todayPnl: 값 있는 줄이 하나도 없으면 합계는 0이 아니라 null, 수량 0인 줄은 세지 않는다', () => {
  const p = todayPnl([h({}), h({ symbol: '000660', name: 'SK하이닉스', quantity: 0, previousClose: 1 })], fx(1400));
  assert.equal(p.totalKrw, null);
  assert.equal(p.rate, null);
  assert.deepEqual(p.rows.map((r) => r.symbol), ['005930']);
  assert.equal(todayPnlExcludedNote(p), null, '값이 없을 땐 빈 안내 문구를 따로 쓴다');
  assert.equal(todayPnl([], fx(1400)).totalKrw, null);
});

test('todayPnlEmptyText: 합계가 없는 이유 — 전일 종가가 없어서와 환율이 없어서를 가른다', () => {
  const usd = h({ symbol: 'AAPL', name: 'Apple', currency: 'USD', quantity: 3, lastPrice: 202, dailyProfitLossAmount: 6 });
  const onlyNoFx = todayPnl([usd], fx(null));
  assert.equal(onlyNoFx.totalKrw, null);
  assert.equal(todayPnlEmptyText(onlyNoFx), TODAY_PNL_NO_FX_TEXT);
  assert.equal(todayPnlEmptyText(todayPnl([h({})], fx(null))), TODAY_PNL_EMPTY_TEXT);
  assert.equal(todayPnlEmptyText(todayPnl([], fx(1400))), TODAY_PNL_EMPTY_TEXT);
});

test('todayPnl: 한 종목이 "전일 종가 없음" 줄과 "환율 없음" 줄을 다 가지면 전일 종가 없음으로만 센다', () => {
  const usd = (o: Partial<TodayPnlHolding>) => h({ symbol: 'AAPL', name: 'Apple', currency: 'USD', quantity: 3, lastPrice: 202, ...o });
  const p = todayPnl([h({ previousClose: 59000 }), usd({ dailyProfitLossAmount: 6 }), usd({})], fx(null));
  assert.deepEqual([p.noDataSymbols, p.noFxSymbols], [1, 0]);
  assert.equal(todayPnlExcludedNote(p), '일부 제외 — 1종목은 전일 종가 없음');
});

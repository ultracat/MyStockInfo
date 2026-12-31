import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  holdingDayChange,
  quoteDayChange,
  symbolsNeedingQuotes,
  TODAY_PNL_EMPTY_TEXT,
  TODAY_PNL_NO_FX_TEXT,
  todayPnl,
  todayPnlEmptyText,
  todayPnlExcludedNote,
  todayPnlQuoteNote,
  todayPnlRowNotes,
  type TodayPnlHolding,
} from '../src/calc/todayPnl';
import type { DayQuote } from '../src/types';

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

// ---- 시세로 빈칸 채우기 ----
const q = (o: Partial<DayQuote> = {}): DayQuote => ({ symbol: '005930', price: 61000, previousClose: 60000, currency: 'KRW', source: 'kis', ...o });
const quotes = (...list: DayQuote[]) => new Map(list.map((x) => [x.symbol, x]));

test('시세: 현재가·전일 종가를 둘 다 시세에서 쓴다 — 증권사 현재가와 섞지 않는다', () => {
  const p = todayPnl([h({ broker: 'nh', lastPrice: 60500 })], fx(1400), quotes(q()));
  assert.equal(p.totalKrw, 10000); // (61000 − 60000) × 10, 60500은 쓰지 않는다
  assert.ok(Math.abs((p.rate ?? 0) - 10000 / 600000) < 1e-12);
  assert.equal(todayPnlQuoteNote(p), '1종목은 한국투자증권 시세로 계산');
  assert.deepEqual(todayPnlRowNotes(p.rows[0]), ['한국투자증권 시세']);
});

test('시세: 증권사 값이 늘 먼저 — 시세는 빈 줄만 채우고 분모는 합계에 든 보유만', () => {
  const p = todayPnl([h({ broker: 'toss', dailyProfitLossAmount: 5000 }), h({ broker: 'nh', quantity: 1 }), h({ broker: 'nh', symbol: '000660', name: 'SK하이닉스' })], fx(1400), quotes(q()));
  assert.equal(p.totalKrw, 5000 + 1000);
  assert.ok(Math.abs((p.rate ?? 0) - 6000 / (595000 + 60000)) < 1e-12);
  assert.equal(p.rows[0].partial, false);
  assert.equal(todayPnlExcludedNote(p), '일부 제외 — 1종목은 전일 종가 없음');
});

test('시세: 달러 종목은 현재 환율로, 환율이 없으면 "환율 없음"', () => {
  const lines = [h({ broker: 'kis', symbol: 'AAPL', name: 'Apple', currency: 'USD', quantity: 3, lastPrice: 200 })];
  const usd = quotes(q({ symbol: 'AAPL', price: 202, previousClose: 200, currency: 'USD', source: 'toss' }));
  assert.equal(todayPnl(lines, fx(1400), usd).totalKrw, 8400);
  const none = todayPnl(lines, fx(null), usd);
  assert.deepEqual([none.totalKrw, none.noFxSymbols, none.quoteSymbols.toss], [null, 1, 0]);
});

test('quoteDayChange: 실시간 보유는 15% 넘게 다르면, CSV 보유는 0.6배 이하·1.6배 이상이면 뺀다', () => {
  const at = (broker: TodayPnlHolding['broker'], lastPrice: number) => quoteDayChange(h({ broker, lastPrice }), q()) === 'mismatch';
  assert.deepEqual([at('nh', 60000), at('nh', 54000), at('nh', 50000), at('nh', 122000)], [false, false, true, true]);
  assert.deepEqual([at('samsung', 40000), at('samsung', 100000), at('samsung', 38000), at('samsung', 118000)], [false, false, true, true]);
  assert.equal(at('kb', 40000), false);
  // 현재가가 없으면 — CSV는 종목코드로만, 실시간 보유는 모르는 것으로
  assert.deepEqual(quoteDayChange(h({ broker: 'mirae', lastPrice: 0 }), q()), { change: 10000, prevValue: 600000 });
  assert.equal(quoteDayChange(h({ broker: 'nh', lastPrice: 0 }), q()), 'noData');
});

test('quoteDayChange: 하루 30% 넘는 등락(분할 당일의 조정 전 종가)·통화 불일치는 뺀다, 상한가는 넣는다', () => {
  const live = h({ broker: 'nh', lastPrice: 13000 });
  assert.equal(quoteDayChange(live, q({ price: 13000, previousClose: 65000 })), 'bigMove');
  assert.deepEqual(quoteDayChange(live, q({ price: 13000, previousClose: 10000 })), { change: 30000, prevValue: 100000 });
  assert.equal(quoteDayChange(h({ broker: 'nh', currency: 'USD', lastPrice: 61000 }), q()), 'noData');
  assert.equal(quoteDayChange(live, undefined), 'noData');
  assert.equal(quoteDayChange(live, 'untraded'), 'untraded');
});

test('시세가 크게 달라 뺀 종목은 이유를 따로 알린다 — 전부 빠졌으면 빈 안내 문구도 다르다', () => {
  const bad = h({ broker: 'nh', symbol: '000660', name: 'SK하이닉스', lastPrice: 300000 });
  const badQuote = q({ symbol: '000660' });
  const p = todayPnl([h({ previousClose: 59000 }), bad], fx(1400), quotes(badQuote));
  assert.equal(p.totalKrw, 10000);
  assert.equal(todayPnlExcludedNote(p), '일부 제외 — 1종목은 시세가 보유 가격과 크게 다름');
  assert.deepEqual(todayPnlRowNotes(p.rows[1]), ['시세가 보유 가격과 크게 다름']);
  assert.equal(todayPnlEmptyText(todayPnl([bad], fx(1400), quotes(badQuote))), '계산할 수 있는 보유가 없습니다 — 1종목은 시세가 보유 가격과 크게 다름');
});

test('CSV 보유는 마지막으로 입력한 수량이라고 알린다', () => {
  const p = todayPnl([h({ broker: 'samsung', lastPrice: 50000 })], fx(1400), quotes(q({ source: 'toss' })));
  assert.equal(p.storedQuantitySymbols, 1);
  assert.deepEqual(todayPnlRowNotes(p.rows[0]), ['토스증권 시세', '마지막으로 입력한 수량']);
});

test('symbolsNeedingQuotes: 증권사 값이 없는 줄만, 겹치는 종목은 한 번, 종목코드 꼴이 아니면 뺀다', () => {
  assert.deepEqual(
    symbolsNeedingQuotes([
      h({ previousClose: 59000 }),
      h({ symbol: '000660', broker: 'nh' }),
      h({ symbol: '000660', broker: 'samsung' }),
      h({ symbol: 'aapl', currency: 'USD' }),
      h({ symbol: '035420', quantity: 0 }),
      h({ symbol: 'KR0000000001' }),
      h({ symbol: '12345', currency: 'USD' }),
    ]),
    ['000660', 'AAPL']
  );
});

test('2:1 분할: 입력한 가격 100,000에 시세 51,500이면 옛 수량으로 세지 않는다', () => {
  assert.equal(quoteDayChange(h({ broker: 'samsung', lastPrice: 100000 }), q({ price: 51500, previousClose: 50000 })), 'mismatch');
});

test('빠진 이유는 따로 — 30% 넘는 등락·거래 없음을 "가격이 다름"이라고 하지 않는다', () => {
  const line = (symbol: string) => h({ broker: 'nh', symbol, name: symbol, lastPrice: 13000 });
  const map = new Map<string, DayQuote | 'untraded'>([
    ['000001', q({ symbol: '000001', price: 13000, previousClose: 26000 })],
    ['000002', 'untraded'],
  ]);
  const p = todayPnl([h({ previousClose: 59000 }), line('000001'), line('000002'), line('000003')], fx(1400), map);
  assert.equal(p.totalKrw, 10000);
  assert.equal(todayPnlExcludedNote(p), '일부 제외 — 1종목은 전일 종가 없음, 1종목은 최근 거래일에 거래 없음, 1종목은 하루 등락이 30%를 넘어 확인 필요');
  const notes = (s: string, loading = false) => todayPnlRowNotes(p.rows.find((r) => r.symbol === s)!, loading);
  assert.deepEqual(notes('000001'), ['하루 등락이 30%를 넘어 확인 필요']);
  assert.deepEqual(notes('000002'), ['최근 거래일에 거래 없음']);
  assert.deepEqual(notes('000003', true), ['시세를 받는 중']);
  // 이유가 섞이면 한 가지 이유로 뭉뚱그리지 않는다
  assert.equal(todayPnlEmptyText(todayPnl([line('000002'), line('000003')], fx(1400), map)), '계산할 수 있는 보유가 없습니다 — 1종목은 전일 종가 없음, 1종목은 최근 거래일에 거래 없음');
});

test('줄 안내: 일부 계좌만 시세·저장된 수량이면 "일부", KB증권은 "입력한"이라고 하지 않는다', () => {
  const notes = (...lines: TodayPnlHolding[]) => {
    const p = todayPnl(lines, fx(1400), quotes(q()));
    return [todayPnlRowNotes(p.rows[0]), todayPnlQuoteNote(p)];
  };
  const own = h({ broker: 'kis', previousClose: 59000 });
  assert.deepEqual(notes(own, h({ broker: 'samsung' })), [['일부 한국투자증권 시세', '일부 수량은 마지막으로 입력한 값'], '1종목은 한국투자증권 시세로 계산(일부 계좌만 시세를 쓴 종목 포함)']);
  assert.deepEqual(notes(h({ broker: 'nh' }), h({ broker: 'mirae' }))[0], ['한국투자증권 시세', '일부 수량은 마지막으로 입력한 값']);
  assert.deepEqual(notes(h({ broker: 'kb' }))[0], ['한국투자증권 시세', '마지막으로 저장된 수량']);
  assert.deepEqual(notes(h({ broker: 'kb' }), h({ broker: 'samsung' }))[0], ['한국투자증권 시세', '마지막으로 저장된 수량']);
  assert.deepEqual(notes(own, h({ broker: 'nh', lastPrice: 100000 }))[0], ['일부 계좌 제외: 시세가 보유 가격과 크게 다름']);
});

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FlatHolding } from '@frontend/calc/overview';
import { AMOUNT_MASK, setHideAmounts } from '@frontend/format';
import type { DividendRecord } from '@frontend/types';
import { monthTotals, recordRows } from '../src/view/dividends';
import { holdingCard } from '../src/view/holdings';
import { heroSummary, summaryTiles, type OverviewTileInput } from '../src/view/overview';
import { sheetsFxRow } from '../src/view/sheets';
import { monthTotalLines, tradeCard, tradeMonths } from '../src/view/trades';

// 금액 가리기 — 모바일 화면이 쓰는 글자(view 모델)가 가려지는지. 포맷터 자체와 소스 검사는 frontend/test/hideAmounts.test.ts.
// 계좌·종목·금액은 가짜 값. 가려져야 하는 숫자는 모두 9·8·7이 들어가게 골랐다.

afterEach(() => setHideAmounts(false));

const ACCOUNT = '123-45-678901';

function assertMasked(value: unknown, what: string): void {
  const text = JSON.stringify(value);
  assert.ok(text.includes(AMOUNT_MASK), `${what}: 가린 표시가 없다 — ${text}`);
  assert.doesNotMatch(text.replaceAll(ACCOUNT, ''), /987|789|97[,.]/, `${what}: 숫자가 남았다 — ${text}`);
}

const holding: FlatHolding = {
  broker: 'toss',
  accountId: ACCOUNT,
  symbol: 'AAA',
  name: '가짜전자',
  currency: 'KRW',
  quantity: 987,
  lastPrice: 1_000,
  purchaseAmount: 789_000,
};

const dividend: DividendRecord = {
  id: 'd1',
  broker: 'toss',
  accountId: ACCOUNT,
  symbol: 'AAA',
  name: '가짜전자',
  paidDate: '2026-04-15',
  amount: 9_870,
  currency: 'KRW',
  memo: null,
  tax: null,
};

const INPUT: OverviewTileInput = {
  holdings: [holding],
  dividends: [dividend],
  accountLabels: [],
  totalPurchaseKrw: 789_000,
  totalMarketKrw: 987_000,
  dividendFxRateFor: () => 1_400,
  monthlyAvgFxRates: {},
};

test('보유 카드: 수량·평가액·손익은 가려지고 종목명·손익률은 보인다', () => {
  setHideAmounts(true);
  const card = holdingCard({ symbol: 'AAA', name: '가짜전자', currency: 'USD', quantity: 987, marketValue: 9_870, profitLossAmount: 789, profitLossRate: 0.0876 }, 1_400);
  assertMasked(card, 'holdingCard');
  assert.equal(card.name, '가짜전자');
  assert.equal(card.plRateText, '+8.76%');
  assert.equal(card.quantityText, `${AMOUNT_MASK}주`);
});

test('대시보드: 총 평가금액·평가손익·배당 타일이 가려지고 비율은 보인다', () => {
  setHideAmounts(true);
  const hero = heroSummary(INPUT, 2026);
  assertMasked(hero, 'heroSummary');
  assert.equal(hero.plRateText, '+25.10%');
  assertMasked(summaryTiles(INPUT, 2026), 'summaryTiles');
});

test('배당: 월 합계와 기록 줄의 금액이 가려진다', () => {
  setHideAmounts(true);
  assertMasked(monthTotals([dividend], 2026, () => 1_400), 'monthTotals');
  const rows = recordRows([dividend], 2026);
  assertMasked(rows, 'recordRows');
  assert.equal(rows[0].amountText, `${AMOUNT_MASK}원`);
});

test('환율(PC 기준)은 내 돈이 아니라 가리지 않는다', () => {
  setHideAmounts(true);
  assert.equal(sheetsFxRow(1_400.5)?.value, '1,400.5원');
});

test('가리기를 끄면 금액이 그대로 보인다', () => {
  assert.equal(heroSummary(INPUT, 2026).totalText, '987,000원');
});

test('매매내역: 달 합계와 줄의 금액·수량·단가·수수료가 가려진다', () => {
  setHideAmounts(true);
  const t = {
    broker: 'toss' as const, accountId: ACCOUNT, id: 't1', symbol: 'AAA', name: '가짜전자', side: 'BUY' as const,
    quantity: 987, price: 789, amount: 978_743, currency: 'KRW', commission: 987, tax: null, executedAt: '2026-04-15',
  };
  assertMasked(monthTotalLines(tradeMonths([t])[0]), '달 합계');
  const card = tradeCard(t, []);
  for (const key of ['amountText', 'priceText', 'accountText'] as const) assertMasked(card[key], key);
  assert.equal(card.name, '가짜전자');
});

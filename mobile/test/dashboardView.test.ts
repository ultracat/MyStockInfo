import { test } from 'node:test';
import assert from 'node:assert/strict';
import { yearDividendTotal, dividendMonthlyRows, type FlatHolding } from '@frontend/calc/overview';
import type { DividendRecord, SnapshotRecord } from '@frontend/types';
import {
  defaultNetWorthPeriod,
  filterNetWorth,
  monthlyDividendBars,
  monthsBefore,
  netWorthChange,
  netWorthLines,
  netWorthRowsFor,
  netWorthValue,
  PULL_MAX,
  PULL_THRESHOLD,
  pullDistance,
  pullPhase,
  shouldRefreshOnRelease,
  stackedShares,
  topHoldings,
} from '../src/view/dashboard';
import { heroSummary, summaryTiles, DIVIDENDS_EMPTY_TEXT, type OverviewTileInput } from '../src/view/overview';

// 휴대폰 대시보드 화면 계산 — 종목·계좌·금액은 가짜 값.

const FX = 1400;
const toKrw = (amount: number, currency: string | null) => (currency === 'USD' ? amount * FX : amount);
const noFx = (amount: number, currency: string | null) => (currency === 'USD' ? null : amount);

function holding(symbol: string, value: number, over: Partial<FlatHolding> = {}): FlatHolding {
  return {
    broker: 'toss',
    accountId: '123-45-678901',
    symbol,
    name: `가짜${symbol}`,
    currency: 'KRW',
    quantity: 1,
    lastPrice: value,
    purchaseAmount: value,
    ...over,
  };
}

function dividend(paidDate: string, amount: number, currency: 'KRW' | 'USD' = 'KRW'): DividendRecord {
  return { id: `${paidDate}-${amount}`, broker: 'toss', accountId: '123-45-678901', symbol: 'A', name: '가짜', paidDate, amount, currency, memo: null, tax: null };
}

test('topHoldings: 같은 종목은 증권사·계좌를 합쳐 상위 n + 기타, 비중 합은 1', () => {
  const hs = [
    holding('A', 500),
    holding('A', 100, { broker: 'kis', accountId: '987-65-432109' }),
    holding('B', 300),
    holding('C', 200),
    holding('D', 100),
    holding('E', 50),
    holding('F', 50),
    holding('Z', 0),
  ];
  const t = topHoldings(hs, toKrw, 3);
  assert.deepEqual(t.rows.map((r) => [r.symbol, r.valueKrw]), [['A', 600], ['B', 300], ['C', 200]]);
  assert.deepEqual(t.rest && { count: t.rest.count, valueKrw: t.rest.valueKrw }, { count: 3, valueKrw: 200 });
  assert.equal(t.totalKrw, 1300);
  assert.equal(t.more, true);
  const sum = t.rows.reduce((s, r) => s + r.weight, 0) + (t.rest?.weight ?? 0);
  assert.ok(Math.abs(sum - 1) < 1e-12);
});

test('topHoldings: 종목이 n개 이하이면 기타 없음, 환율이 없으면 달러 종목은 빠진다', () => {
  const t = topHoldings([holding('A', 100), holding('US', 10, { currency: 'USD' })], noFx, 5);
  assert.deepEqual(t.rows.map((r) => r.symbol), ['A']);
  assert.equal(t.rest, null);
  assert.equal(t.more, false);
  assert.equal(t.rows[0].weight, 1);
  assert.equal(topHoldings([holding('US', 10, { currency: 'USD' })], toKrw, 5).rows[0].valueKrw, 14_000);
});

test('stackedShares: 글자 비율을 모두 더하면 정확히 100.0%, 막대 폭은 실제 비율', () => {
  const s = stackedShares([
    { label: '가', value: 1, color: 'a' },
    { label: '나', value: 1, color: 'b' },
    { label: '다', value: 1, color: 'c' },
  ]);
  assert.deepEqual(s.map((x) => x.pctText), ['33.4%', '33.3%', '33.3%']);
  const total = s.reduce((t, x) => t + Number(x.pctText.replace('%', '')), 0);
  assert.equal(total.toFixed(1), '100.0');
  assert.ok(Math.abs(s.reduce((t, x) => t + x.share, 0) - 1) < 1e-12);
});

test('stackedShares: 여러 모양에서도 100.0%, 0 이하는 빼고, 빈 입력은 빈 목록', () => {
  for (const values of [[374, 333, 294], [1, 2, 3, 4, 5, 6], [999_999, 1], [7, 0, 3]]) {
    const s = stackedShares(values.map((v, i) => ({ label: String(i), value: v, color: 'x' })));
    const total = s.reduce((t, x) => t + Number(x.pctText.replace('%', '')), 0);
    assert.equal(total.toFixed(1), '100.0', values.join(','));
    assert.ok(s.every((x) => x.value > 0));
  }
  assert.deepEqual(stackedShares([]), []);
  assert.deepEqual(stackedShares([{ label: 'a', value: 0, color: 'x' }]), []);
});

test('monthlyDividendBars: 12개월, 막대 합 = 올해 배당 합계(yearDividendTotal), 달러는 그 달 환율', () => {
  const ds = [dividend('2026-01-10', 1000), dividend('2026-01-20', 500), dividend('2026-03-05', 2, 'USD'), dividend('2026-11-30', 700), dividend('2025-12-01', 9999)];
  const rateFor = (m: string) => (m === '2026-03' ? 1500 : FX);
  const b = monthlyDividendBars(ds, 2026, rateFor, 12);
  assert.equal(b.bars.length, 12);
  assert.deepEqual(b.bars.map((x) => x.krw), [1500, 0, 3000, 0, 0, 0, 0, 0, 0, 0, 700, 0]);
  assert.equal(b.totalKrw, yearDividendTotal(dividendMonthlyRows(ds, 2026), rateFor).totalKrw);
  assert.equal(b.bars.reduce((s, x) => s + x.krw, 0), b.totalKrw);
  assert.equal(b.averageKrw, 5200 / 12);
  assert.equal(b.max, 3000);
});

test('monthlyDividendBars: 환율이 없는 달의 달러는 빼고 표시, 월평균 분모는 이번 달까지', () => {
  const ds = [dividend('2026-02-10', 1000), dividend('2026-02-11', 3, 'USD')];
  const b = monthlyDividendBars(ds, 2026, () => null, 4);
  assert.equal(b.bars[1].krw, 1000);
  assert.equal(b.bars[1].unconvertedUsd, true);
  assert.equal(b.totalKrw, 1000);
  assert.equal(b.months, 4);
  assert.equal(b.averageKrw, 250);
  assert.equal(monthlyDividendBars([], 2026, () => FX, 0).months, 1); // 0으로 나누지 않는다
});

const snap = (date: string, market: number, invested = 100): SnapshotRecord => ({
  date,
  totalMarketValueKrw: market,
  totalPurchaseAmountKrw: invested,
  totalProfitLossKrw: market - invested,
});

test('monthsBefore: 달 길이가 다르면 말일로', () => {
  assert.equal(monthsBefore('2026-12-22', 1), '2026-11-22');
  assert.equal(monthsBefore('2026-03-31', 1), '2026-02-28');
  assert.equal(monthsBefore('2024-03-31', 1), '2024-02-29');
  assert.equal(monthsBefore('2026-01-15', 3), '2025-10-15');
  assert.equal(monthsBefore('2026-12-22', 12), '2025-12-22');
});

test('filterNetWorth: 기간 시작일 포함, 날짜순, 전체는 모두', () => {
  const rows = [snap('2026-12-20', 3), snap('2025-01-01', 1), snap('2026-11-22', 2), snap('2026-11-21', 9), snap('2026-06-01', 5)];
  assert.deepEqual(filterNetWorth(rows, '1M', '2026-12-22').map((r) => r.date), ['2026-11-22', '2026-12-20']);
  assert.deepEqual(filterNetWorth(rows, '3M', '2026-12-22').map((r) => r.date), ['2026-11-21', '2026-11-22', '2026-12-20']);
  assert.deepEqual(filterNetWorth(rows, '1Y', '2026-12-22').map((r) => r.date), ['2026-06-01', '2026-11-21', '2026-11-22', '2026-12-20']);
  assert.equal(filterNetWorth(rows, 'ALL', '2026-12-22').length, 5);
  assert.equal(filterNetWorth(rows, 'ALL', '2026-12-22')[0].date, '2025-01-01');
});

test('defaultNetWorthPeriod: 3개월에 기록이 없으면 기록이 있는 가장 짧은 기간, 없으면 전체', () => {
  const recent = [snap('2026-12-01', 1), snap('2026-12-20', 2)];
  assert.equal(defaultNetWorthPeriod(recent, '2026-12-22'), '3M');
  const old = [snap('2026-03-01', 1), snap('2026-04-01', 2)];
  assert.equal(defaultNetWorthPeriod(old, '2026-12-22'), '1Y');
  assert.equal(defaultNetWorthPeriod([snap('2020-01-01', 1)], '2026-12-22'), 'ALL');
  assert.equal(defaultNetWorthPeriod([], '2026-12-22'), 'ALL');
});

test('netWorthChange·netWorthLines: 처음→끝 변화, 선은 폭·높이 안에', () => {
  assert.equal(netWorthChange([snap('2026-01-01', 100)]), null);
  assert.deepEqual(netWorthChange([snap('2026-01-01', 100), snap('2026-02-01', 120)]), { amount: 20, rate: 0.2 });
  const g = netWorthLines([snap('2026-01-01', 100, 90), snap('2026-02-01', 120, 95), snap('2026-03-01', 110, 100)], 300, 100)!;
  const nums = g.main.split(/[ML ]+/).filter(Boolean).map(Number);
  assert.ok(nums.every((n) => n >= 0 && n <= 300));
  assert.ok(g.main.startsWith('M 0 ') && g.main.includes('L 300 '));
  assert.ok(g.lo <= 90 && g.hi >= 120);
  assert.equal(netWorthLines([], 300, 100), null);
  assert.match(netWorthLines([snap('2026-01-01', 100)], 300, 100)!.main, /^M 142 [\d.]+ L 158 /);
});

test('순자산 흐름 총자산 보기: 기록한 날만, 값·변화·선은 총자산 기준(대출이 커서 음수여도 그려진다)', () => {
  const rows = [snap('2026-01-01', 100), { ...snap('2026-02-01', 110), totalAssetsKrw: -50 }, { ...snap('2026-03-01', 120), totalAssetsKrw: 150 }];
  const total = netWorthRowsFor(rows, 'total');
  assert.deepEqual(total.map((r) => r.date), ['2026-02-01', '2026-03-01']);
  assert.equal(netWorthRowsFor(rows, 'stock').length, 3);
  assert.equal(netWorthValue(total[1], 'total'), 150);
  assert.deepEqual(netWorthChange(total, 'total'), { amount: 200, rate: null });
  const g = netWorthLines(total, 300, 100, 'total')!;
  assert.ok(g.lo < -50 && g.hi > 150);
});

test('끌어서 새로고침: 절반 저항·최대 거리, 기준을 넘기고 맨 위에서 시작했을 때만', () => {
  assert.equal(pullDistance(-10), 0);
  assert.equal(pullDistance(40), 20);
  assert.equal(pullDistance(1000), PULL_MAX);
  assert.equal(pullPhase(0, false), 'idle');
  assert.equal(pullPhase(PULL_THRESHOLD - 1, false), 'pulling');
  assert.equal(pullPhase(PULL_THRESHOLD, false), 'ready');
  assert.equal(pullPhase(PULL_THRESHOLD, true), 'refreshing');
  assert.equal(shouldRefreshOnRelease(PULL_THRESHOLD, true, false), true);
  assert.equal(shouldRefreshOnRelease(PULL_THRESHOLD - 1, true, false), false);
  assert.equal(shouldRefreshOnRelease(PULL_THRESHOLD, false, false), false); // 목록 중간에서 시작한 손짓
  assert.equal(shouldRefreshOnRelease(PULL_THRESHOLD, true, true), false); // 이미 새로고침 중
});

const HERO_INPUT: OverviewTileInput = {
  holdings: [holding('A', 120_000, { purchaseAmount: 100_000 })],
  dividends: [dividend('2026-04-15', 3_000)],
  accountLabels: [],
  totalPurchaseKrw: 100_000,
  totalMarketKrw: 120_000,
  dividendFxRateFor: () => FX,
  monthlyAvgFxRates: {},
};

test('heroSummary: 요약 카드 값은 summaryTiles(데스크톱과 같은 값)와 한 벌', () => {
  const h = heroSummary(HERO_INPUT, 2026);
  const tiles = summaryTiles(HERO_INPUT, 2026);
  assert.equal(h.totalText, tiles[0].value);
  assert.equal(h.plText, tiles[1].value);
  assert.equal(h.plText, '+20,000원');
  assert.equal(h.plRateText, '+20.00%');
  assert.equal(h.tone, 'good');
  assert.deepEqual(h.withDividend, { text: '+23,000원', tone: 'good', unconverted: false });
  assert.equal(h.yearDividend.text, tiles[2].value);
  assert.equal(h.yearDividend.rateText, '3.00%');
  assert.deepEqual(h.yearDividend.notes, []);
});

test('heroSummary: 배당 기록이 없으면 배당 포함 없음, 올해 배당 "-" + 배당 화면과 같은 안내', () => {
  const h = heroSummary({ ...HERO_INPUT, dividends: [], totalMarketKrw: 90_000 }, 2026);
  assert.equal(h.withDividend, null);
  assert.equal(h.tone, 'critical');
  assert.deepEqual(h.yearDividend, { text: '-', rateText: null, notes: [DIVIDENDS_EMPTY_TEXT] });
});

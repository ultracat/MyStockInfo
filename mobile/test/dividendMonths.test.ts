import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { dividendMonthlyRows, yearDividendTotal } from '@frontend/calc/overview';
import { AMOUNT_MASK, setHideAmounts } from '@frontend/format';
import type { DividendRecord, UpcomingDividend } from '@frontend/types';
import { currentRateNote, dividendMonths, dividendViews, expectedGroups, forecastNotice, hasForecast, pendingDividends } from '../src/view/dividendMonths';

// 월별 배당 카드 계산 — 계좌·종목·금액은 가짜 값.

afterEach(() => setHideAmounts(false));

const ACCOUNT = '123-45-678901';
const TODAY = '2026-04-10';
const got = (paidDate: string, amount: number, currency: 'KRW' | 'USD' = 'KRW', symbol = 'A'): DividendRecord => ({
  id: `${paidDate}-${symbol}`, broker: 'toss', accountId: ACCOUNT, symbol, name: '가짜전자', paidDate, amount, currency, memo: null, tax: null,
});
const next = (payDate: string | null, grossAmount: number, over: Partial<UpcomingDividend> = {}): UpcomingDividend => ({
  status: 'projected', broker: 'toss', accountId: ACCOUNT, symbol: 'A', name: '가짜전자', currency: 'KRW', payDate, recordDate: null,
  quantity: 1, perShare: null, grossAmount, tax: 0, source: 'history', ...over,
});

test('보기 목록: 올해 → 앞으로 12개월 → 지난 해(최근 순), 기록이 없어도 올해와 12개월', () => {
  const recs = [got('2024-01-02', 1), got('2025-01-02', 1)];
  assert.deepEqual(dividendViews(recs, TODAY).map((v) => v.label), ['2026년', '앞으로 12개월', '2025년', '2024년']);
  assert.deepEqual(dividendViews([], TODAY).map((v) => v.view), [2026, 'next12']);
  assert.deepEqual([2025, 2026, 'next12' as const].map((v) => hasForecast(v, TODAY)), [false, true, true]);
});

test('지난 해: 받은 배당만, 합계는 대시보드 연도 합계와 같고 월평균은 12로 나눈다', () => {
  const recs = [got('2025-01-10', 1000), got('2025-01-20', 500), got('2025-03-05', 2, 'USD'), got('2026-01-05', 9999)];
  const rateFor = (m: string) => (m === '2025-03' ? 1500 : 1400);
  const d = dividendMonths(2025, recs, [next('2026-05-01', 777)], rateFor, TODAY);
  assert.deepEqual(d.bars.map((b) => b.receivedKrw), [1500, 0, 3000, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(d.totalKrw, yearDividendTotal(dividendMonthlyRows(recs, 2025), rateFor).totalKrw);
  assert.equal(d.expectedKrw, 0);
  assert.deepEqual(d.average, { krw: 4500 / 12, months: 12 });
  assert.equal(d.max, 3000);
});

test('올해: 받은 배당 + 이번 달부터 연말까지 예상(세후). 지난달·내년 예상은 넣지 않는다', () => {
  const recs = [got('2026-01-10', 1200), got('2026-04-02', 300)];
  const pending = [next('2026-03-30', 50), next('2026-04-20', 100), next('2026-12-20', 1000, { tax: null }), next('2027-01-20', 5000)];
  const d = dividendMonths(2026, recs, pending, () => 1400, TODAY);
  assert.deepEqual([d.bars[2].expectedKrw, d.bars[3].receivedKrw, d.bars[3].expectedKrw, d.bars[11].expectedKrw], [0, 300, 100, 846]);
  assert.deepEqual([d.receivedKrw, d.expectedKrw, d.totalKrw, d.average?.months], [1500, 946, 2446, 12]);
  assert.equal(d.max, 1200);
});

test('올해: 예상을 모르면(null) 받은 것만, 월평균은 이번 달까지로 나눈다', () => {
  const d = dividendMonths(2026, [got('2026-01-10', 1200)], null, () => null, TODAY);
  assert.deepEqual([d.totalKrw, d.average], [1200, { krw: 300, months: 4 }]);
});

test('월평균은 아는 달만 센다: 받은 기록이 없는 올해는 이번 달부터, 예상을 모르는 12개월은 내지 않는다', () => {
  const d = dividendMonths(2026, [], [next('2026-05-01', 900)], () => null, TODAY);
  assert.deepEqual(d.average, { krw: 100, months: 9 });
  assert.equal(dividendMonths('next12', [got('2026-04-02', 1200)], null, () => null, TODAY).average, null);
});

test('currentRateNote: 보이는 달의 달러를 오늘 환율로 바꿨을 때만(예상 포함), 대체 환율이면 출처', () => {
  const usd = [got('2025-03-05', 2, 'USD')];
  const pending = [next('2026-06-10', 5, { currency: 'USD' })];
  const note = (view: number | 'next12', avg: boolean, rate: number | null = 1400) => currentRateNote(view, usd, pending, () => rate, () => avg, null, TODAY);
  assert.match(note(2025, false)!, /현재 환율/);
  assert.equal(note(2025, true), null);
  assert.match(note('next12', false)!, /현재 환율/);
  assert.equal(note(2024, false), null);
  assert.equal(note(2025, false, null), null);
  const pc = { at: new Date(2026, 3, 9, 15, 5).toISOString(), source: 'pc-fetched' as const };
  assert.match(currentRateNote(2025, usd, null, () => 1400, () => false, pc, TODAY)!, /^달러 배당 일부 — 환율: PC 기준/);
});

test('앞으로 12개월: 이번 달부터 해를 넘겨 12칸, 1월 1일에도 그해 12월까지', () => {
  const d = dividendMonths('next12', [got('2026-03-01', 9), got('2026-04-02', 300)], [next('2027-03-15', 70), next('2027-04-15', 7)], () => 1400, TODAY);
  assert.deepEqual([d.bars[0].month, d.bars[11].month], ['2026-04', '2027-03']);
  assert.deepEqual([d.receivedKrw, d.expectedKrw], [300, 70]);
  const jan = dividendMonths('next12', [], [], () => null, '2027-01-01');
  assert.deepEqual([jan.bars[0].month, jan.bars[11].month, jan.max], ['2027-01', '2027-12', 0]);
});

test('환율이 없으면 달러는 빼고 그 달을 표시한다(받은 것·예상 모두)', () => {
  const d = dividendMonths(2026, [got('2026-02-10', 3, 'USD')], [next('2026-06-10', 5, { currency: 'USD' })], () => null, TODAY);
  assert.deepEqual(d.bars.filter((b) => b.unconvertedUsd).map((b) => b.month), ['2026-02', '2026-06']);
  assert.equal(d.totalKrw, 0);
  assert.equal(d.hasUnconvertedUsd, true);
});

test('pendingDividends: 이미 받은 배당은 빼고, 기록·일정을 모르면 null', () => {
  const items = [next('2026-04-09', 100), next('2026-05-09', 100)];
  assert.deepEqual(pendingDividends({ items, available: true }, [got('2026-04-09', 85)], [])?.map((i) => i.payDate), ['2026-05-09']);
  assert.equal(pendingDividends({ items, available: true }, null, []), null);
  assert.equal(pendingDividends({ items: null, available: true }, [], []), null);
  assert.equal(pendingDividends({ items: [], available: false }, [], []), null);
  assert.equal(pendingDividends({ items: [], available: true, builtAt: null }, [], []), null, '첫 조회가 모두 실패 — 예상 0원이 아니다');
  assert.deepEqual(pendingDividends({ items: [], available: true, builtAt: '2026-04-10T00:00:00Z' }, [], []), []);
});

test('forecastNotice: 키 없음·불러오는 중·실패를 구분하고, 다 받았으면 없다', () => {
  const base = { items: [] as unknown[] | null, available: true, error: null as string | null, builtAt: '2026-04-10T00:00:00Z' as string | null, refreshing: false };
  assert.equal(forecastNotice(base), null);
  assert.match(forecastNotice({ ...base, available: false })!, /한국투자증권 키/);
  assert.match(forecastNotice({ ...base, items: null })!, /불러오는 중/);
  assert.match(forecastNotice({ ...base, builtAt: null, refreshing: true })!, /불러오는 중/);
  assert.match(forecastNotice({ ...base, items: null, error: 'x' })!, /받지 못했습니다/);
  assert.match(forecastNotice({ ...base, failed: [{ symbol: 'A', name: '가짜전자' }] })!, /가짜전자/);
});

test('expectedGroups: 달마다 같은 종목은 합쳐 큰 순서, 합계는 막대의 예상과 같다', () => {
  const pending = [
    next('2026-05-02', 100), next('2026-05-09', 150, { accountId: '2' }), next('2026-05-20', 1, { symbol: 'U', name: '가짜 미국 ETF', currency: 'USD' }),
    next(null, 40, { recordDate: '2026-06-30' }), next('2027-01-05', 10),
  ];
  const groups = expectedGroups(2026, pending, () => 1000, TODAY);
  assert.deepEqual(groups.map((g) => [g.title, g.totalText, g.rows.map((r) => r.amountText)]), [
    ['2026년 5월', '1,250원', ['$1.00', '250원']],
    ['2026년 6월', '40원', ['40원']],
  ]);
  assert.equal(dividendMonths(2026, [], pending, () => 1000, TODAY).bars[4].expectedKrw, 1250);
  assert.deepEqual(expectedGroups(2025, pending, () => 1000, TODAY), []);
  assert.match(expectedGroups(2026, pending, () => null, TODAY)[0].totalText, /환율 미적용/);
});

test('금액 가리기: 예상 목록의 금액도 가려진다', () => {
  setHideAmounts(true);
  const [g] = expectedGroups(2026, [next('2026-05-02', 987)], () => null, TODAY);
  assert.ok(g.totalText.includes(AMOUNT_MASK) && g.rows[0].amountText.includes(AMOUNT_MASK));
});

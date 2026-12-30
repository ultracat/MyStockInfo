import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DividendRecord, UpcomingDividend } from '@frontend/types';
import {
  groupRecordsByMonth,
  monthTotals,
  recordRows,
  recordsEmptyText,
  upcomingCards,
  visibleUpcoming,
  yearOptions,
  yearTotal,
} from '../src/view/dividends';
import { DIVIDENDS_EMPTY_TEXT, UNCONVERTED_DIVIDEND_TEXT, USD_CURRENT_RATE_TEXT } from '../src/view/overview';

// 모바일 배당 화면 계산 — 계좌·종목·금액은 가짜 값.

const ACCOUNT = '123-45-678901';

function dividend(over: Partial<DividendRecord>): DividendRecord {
  return {
    id: 'd1',
    broker: 'toss',
    accountId: ACCOUNT,
    symbol: '000001',
    name: '가짜전자',
    paidDate: '2026-04-15',
    amount: 3_000,
    currency: 'KRW',
    memo: null,
    tax: null,
    ...over,
  };
}

function upcoming(over: Partial<UpcomingDividend>): UpcomingDividend {
  return {
    status: 'estimated',
    broker: 'kis',
    accountId: ACCOUNT,
    symbol: '000001',
    name: '가짜전자',
    currency: 'KRW',
    payDate: '2026-12-20',
    recordDate: '2026-12-01',
    quantity: 10,
    perShare: 100,
    grossAmount: 1_000,
    tax: null,
    source: 'ksd-schedule',
    ...over,
  };
}

test('recordsEmptyText는 대시보드의 배당 없음 문구와 같은 값', () => {
  assert.equal(recordsEmptyText, DIVIDENDS_EMPTY_TEXT);
  assert.equal(recordsEmptyText, '배당 기록이 없습니다. 설정에서 Google Sheets를 연결하거나 파일에서 가져오면 PC의 배당 기록이 보입니다.');
});

test('yearOptions — 기록이 없으면 올해만', () => {
  assert.deepEqual(yearOptions([], '2026-12-22'), [2026]);
});

test('yearOptions — 기록의 연도 + 올해, 중복 없이 최근 순', () => {
  const records = [
    dividend({ id: 'a', paidDate: '2024-03-10' }),
    dividend({ id: 'b', paidDate: '2026-01-05' }),
    dividend({ id: 'c', paidDate: '2024-11-30' }),
  ];
  assert.deepEqual(yearOptions(records, '2027-01-02'), [2027, 2026, 2024]);
});

test('yearOptions — 날짜가 이상한 기록은 연도로 세지 않는다', () => {
  assert.deepEqual(yearOptions([dividend({ paidDate: '' })], '2026-12-22'), [2026]);
});

test('monthTotals — 그 해 달마다 원화 + 달러 × 그 달 환율, 1월부터', () => {
  const rates: Record<string, number> = { '2026-04': 1_400, '2026-06': 1_300 };
  const rateFor = (month: string) => rates[month] ?? null;
  const records = [
    dividend({ id: 'a', paidDate: '2026-06-10', amount: 2_000 }),
    dividend({ id: 'b', paidDate: '2026-04-15', amount: 3_000 }),
    dividend({ id: 'c', paidDate: '2026-04-20', amount: 1.5, currency: 'USD' }),
    dividend({ id: 'd', paidDate: '2026-06-25', amount: 10, currency: 'USD' }),
    dividend({ id: 'e', paidDate: '2025-04-15', amount: 99_999 }), // 다른 해는 빠진다
  ];
  assert.deepEqual(monthTotals(records, 2026, rateFor), [
    { month: 4, text: '5,100원' }, // 3,000 + 1.5 × 1,400
    { month: 6, text: '15,000원' }, // 2,000 + 10 × 1,300
  ]);
});

test('monthTotals — 환율이 없는 달의 달러는 합치지 않고 따로 "환율 미적용"', () => {
  const rateFor = () => null;
  const records = [
    dividend({ id: 'a', paidDate: '2026-04-15', amount: 3_000 }),
    dividend({ id: 'b', paidDate: '2026-04-20', amount: 1.5, currency: 'USD' }),
    dividend({ id: 'c', paidDate: '2026-05-20', amount: 2, currency: 'USD' }),
  ];
  assert.deepEqual(monthTotals(records, 2026, rateFor), [
    { month: 4, text: '3,000원 + $1.50 (환율 미적용)' },
    { month: 5, text: '$2.00 (환율 미적용)' },
  ]);
});

test('monthTotals — 그 해 기록이 없으면 빈 목록', () => {
  assert.deepEqual(monthTotals([dividend({ paidDate: '2025-01-01' })], 2026, () => 1_400), []);
});

test('yearTotal — 원화 환산 합계, 환율이 없어 빠진 달러가 있으면 대시보드와 같은 안내', () => {
  const records = [
    dividend({ id: 'a', paidDate: '2026-04-15', amount: 3_000 }),
    dividend({ id: 'b', paidDate: '2026-05-20', amount: 2, currency: 'USD' }),
  ];
  // 5월 월평균을 PC 시트에서 받았으면 표시 없음, 못 받았으면(현재 환율) 표시
  assert.deepEqual(yearTotal(records, 2026, () => 1_000, (m) => m === '2026-05'), { text: '5,000원', note: null });
  assert.deepEqual(yearTotal(records, 2026, () => 1_000, () => false), { text: '5,000원', note: USD_CURRENT_RATE_TEXT });
  assert.deepEqual(yearTotal([records[0]], 2026, () => 1_000, () => false), { text: '3,000원', note: null }); // 달러가 없으면 기준 안내 없음
  assert.deepEqual(
    yearTotal(records, 2026, (m) => (m === '2026-04' ? 1_000 : null), () => false),
    { text: '3,000원', note: UNCONVERTED_DIVIDEND_TEXT },
  );
});

test('recordRows — 그 해 기록만 최근 지급일 순, 금액은 통화 그대로', () => {
  const records = [
    dividend({ id: 'a', paidDate: '2026-04-15', amount: 3_000 }),
    dividend({ id: 'b', paidDate: '2026-06-01', amount: 1.25, currency: 'USD', broker: 'kis', name: '가짜 ETF' }),
    dividend({ id: 'c', paidDate: '2025-12-31', amount: 500 }),
  ];
  assert.deepEqual(recordRows(records, 2026), [
    { key: 'b', dateText: '2026-06-01', name: '가짜 ETF', brokerText: '한국투자증권', amountText: '$1.25' },
    { key: 'a', dateText: '2026-04-15', name: '가짜전자', brokerText: '토스증권', amountText: '3,000원' },
  ]);
});

test('visibleUpcoming — 받은 것은 빼고, 확정은 모두 · 예상·추정은 이번 달 지급분까지(데스크톱 목록과 같게)', () => {
  const items = [
    upcoming({ symbol: 'A', payDate: '2026-12-20' }), // 예상, 이번 달 → 보임
    upcoming({ symbol: 'B', payDate: '2027-01-10' }), // 예상, 다음 달 → 안 보임
    upcoming({ symbol: 'C', payDate: '2027-02-10', status: 'confirmed' }), // 확정 → 보임
    upcoming({ symbol: 'D', payDate: '2026-12-15' }), // 이미 받음 → 안 보임
    upcoming({ symbol: 'E', payDate: null, recordDate: '2026-12-28', status: 'projected' }), // 지급일 미정, 기준일 이번 달 → 보임
  ];
  const received = [dividend({ broker: 'kis', symbol: 'D', paidDate: '2026-12-16' })];
  assert.deepEqual(
    visibleUpcoming(items, received, '2026-12-22', []).map((i) => i.symbol),
    ['A', 'C', 'E'],
  );
});

test('visibleUpcoming — 토스 기록의 표시용 계좌번호를 별칭으로 되돌려 받은 배당을 뺀다', () => {
  const items = [upcoming({ broker: 'toss', accountId: '1', symbol: 'A', payDate: '2026-12-20' })];
  const received = [dividend({ symbol: 'A', paidDate: '2026-12-20' })];
  assert.equal(visibleUpcoming(items, received, '2026-12-22', [{ broker: 'toss', accountId: '1', accountNumber: ACCOUNT }]).length, 0);
});

test('upcomingCards — 지급일 순(미정은 맨 뒤), 금액은 세전·통화 그대로', () => {
  const cards = upcomingCards([
    upcoming({ symbol: 'C', name: '가짜 미국 ETF', currency: 'USD', payDate: '2027-01-05', grossAmount: 3.456, status: 'confirmed' }),
    upcoming({ symbol: 'E', name: '가짜미정', payDate: null, recordDate: null, status: 'projected' }),
    upcoming({ symbol: 'A', name: '가짜전자', payDate: '2026-12-20', grossAmount: 1_234.4 }),
  ]);
  assert.deepEqual(
    cards.map(({ dateText, name, amountText, statusText }) => ({ dateText, name, amountText, statusText })),
    [
      { dateText: '2026-12-20', name: '가짜전자', amountText: '세전 1,234원', statusText: '예상' },
      { dateText: '2027-01-05', name: '가짜 미국 ETF', amountText: '세전 $3.46', statusText: '확정' },
      { dateText: '미정', name: '가짜미정', amountText: '세전 1,000원', statusText: '추정' },
    ],
  );
});

test('upcomingCards — 지급일이 미정이고 기준일만 있으면 기준일을 함께 보인다', () => {
  const [card] = upcomingCards([upcoming({ payDate: null, recordDate: '2026-12-28' })]);
  assert.equal(card.dateText, '미정 (기준 2026-12-28)');
});

test('groupRecordsByMonth — 최근 순 그대로 달마다 머리 줄, 합계 글자는 monthTotals와 같다', () => {
  const recs = [
    dividend({ id: 'a', paidDate: '2026-03-02', amount: 100 }),
    dividend({ id: 'b', paidDate: '2026-01-15', amount: 200 }),
    dividend({ id: 'c', paidDate: '2026-03-20', amount: 300 }),
    dividend({ id: 'd', paidDate: '2026-03-21', amount: 2, currency: 'USD' }),
  ];
  const months = monthTotals(recs, 2026, () => null);
  const groups = groupRecordsByMonth(recordRows(recs, 2026), months);
  assert.deepEqual(
    groups.map((g) => [g.title, g.rows.map((r) => r.key)]),
    [
      ['3월', ['d', 'c', 'a']],
      ['1월', ['b']],
    ],
  );
  assert.equal(groups[0].totalText, months.find((m) => m.month === 3)!.text);
  assert.match(groups[0].totalText, /환율 미적용/);
  assert.deepEqual(groupRecordsByMonth([], months), []);
});

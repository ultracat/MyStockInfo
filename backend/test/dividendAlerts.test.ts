import { resetDataDir } from './setup';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { inLastBuyNoticeWindow, lastBuyDay } from '../src/lastBuyDay';
import { findDividendChange } from '../src/dividendChange';
import { announcedDividends, planSymbolDividends, type AnnouncedDividend } from '../src/upcomingDividends';
import { checkDividendChanges, notifyRecordDates, queueDividendChanges, setNotifier } from '../src/alerts';
import { updatePlanner } from '../src/db/planner';
import { replaceSyncedDividends, listDividends, type NewDividendInput } from '../src/db/dividends';
import { setHideAmounts } from '../src/desktopSettings';

// 마지막 매수일·배당 변화 — 값은 지어낸 것.
const got: string[] = [];
beforeEach(() => {
  resetDataDir();
  got.length = 0;
  setNotifier((title, body) => void got.push(`${title}|${body}`));
});

const kr = (recordDate: string, cal = {}) => lastBuyDay({ recordDate, currency: 'KRW' }, cal);
const us = (recordDate: string, exDate?: string) => lastBuyDay({ recordDate, exDate, currency: 'USD' });

test('마지막 매수일(국내): 기준일 2거래일 전, 주말·연휴·연말 휴장을 건너뛴다', () => {
  assert.deepEqual(kr('2026-11-19'), { date: '2026-11-17', certain: true }); // 목 → 화
  assert.deepEqual(kr('2026-11-16'), { date: '2026-11-12', certain: true }); // 월 → 전주 목
  assert.deepEqual(kr('2026-11-15'), { date: '2026-11-11', certain: true }); // 일 → 금 기준
  assert.deepEqual(kr('2026-12-31'), { date: '2026-12-28', certain: true }); // 연말 휴장 → 30일 기준
  assert.deepEqual(kr('2026-09-28'), { date: '2026-09-22', certain: true }); // 추석 연휴(24~26일) 건너
});

test('마지막 매수일(국내): 휴장일 표가 없는 해는 확실하지 않다고 표시하고, KIS 휴장일 값이 있으면 그것을 쓴다', () => {
  assert.deepEqual(kr('2031-03-13'), { date: '2031-03-11', certain: false });
  const cal = { '2031-03-11': true, '2031-03-12': false, '2031-03-13': true, '2031-03-10': true };
  assert.deepEqual(kr('2031-03-13', cal), { date: '2031-03-10', certain: true });
});

test('마지막 매수일(미국): 배당락일 직전 거래일 — 배당락일을 모르면 기준일로 짐작하고 확실하지 않다고 표시', () => {
  assert.deepEqual(us('2026-11-18', '2026-11-18'), { date: '2026-11-17', certain: true });
  assert.deepEqual(us('2026-11-27', '2026-11-27'), { date: '2026-11-25', certain: true }); // 추수감사절(26일) 건너
  assert.deepEqual(us('2026-11-10', '2026-11-20'), { date: '2026-11-19', certain: true }); // 특별배당 — 배당락일이 기준일 뒤
  assert.deepEqual(us('2026-11-18'), { date: '2026-11-17', certain: false });
  assert.deepEqual(us('2026-11-15'), { date: '2026-11-12', certain: false }); // 일요일 → 금요일 기준
});

test('알림 창: 2거래일 전부터 마지막 매수일까지', () => {
  // 마지막 매수일 월요일 → 전주 목요일부터
  assert.equal(inLastBuyNoticeWindow('2026-11-16', '2026-11-11', 'KRW'), false);
  assert.equal(inLastBuyNoticeWindow('2026-11-16', '2026-11-12', 'KRW'), true);
  assert.equal(inLastBuyNoticeWindow('2026-11-16', '2026-11-16', 'KRW'), true);
  assert.equal(inLastBuyNoticeWindow('2026-11-16', '2026-11-17', 'KRW'), false);
});

const row = (record: string, per: number, pay = '', ex?: string) => ({ record_date: record, per_sto_divi_amt: String(per), divi_pay_dt: pay, ...(ex ? { ex_date: ex } : {}) });
const stock = { symbol: '123450', name: '가짜전자', currency: 'KRW' as const };

test('발표된 기준일만 — 지난 일정으로 짐작한 기준일은 매수일을 만들지 않는다', () => {
  const rows = [row('20260819', 100), row('20260917', 100), row('20261019', 100), row('20261119', 0), row('20261119', 0)];
  assert.deepEqual(announcedDividends(stock, rows, '2026-11-16').map((d) => [d.recordDate, d.lastBuyDate]), [['2026-11-19', '2026-11-17']]);
  assert.deepEqual(announcedDividends(stock, rows, '2026-11-18'), []); // 이미 늦었다
  const plans = planSymbolDividends(rows, '2026-11-16', '2026-12-31');
  assert.deepEqual(plans.map((p) => [p.recordDate, p.announced]), [['2026-11-19', true], ['2026-12-18', undefined]]);
});

const ev = (p: Partial<AnnouncedDividend> = {}): AnnouncedDividend => ({ ...stock, recordDate: '2026-11-19', lastBuyDate: '2026-11-17', lastBuyCertain: true, ...p });

test('마지막 매수일 알림: 배당마다 한 번, 불확실하면 "무렵", 끄면 없음, 많으면 묶음', () => {
  assert.equal(notifyRecordDates([ev()], '2026-11-12'), 0);
  assert.equal(notifyRecordDates([ev()], '2026-11-16'), 1);
  assert.deepEqual(got, ['배당 마지막 매수일 — 가짜전자|11-17까지 사야 이번 배당을 받습니다(기준일 11-19).']);
  assert.equal(notifyRecordDates([ev()], '2026-11-17'), 0);
  got.length = 0;
  notifyRecordDates([ev({ symbol: 'FAKE', name: 'FAKE', currency: 'USD', lastBuyCertain: false })], '2026-11-16');
  assert.match(got[0], /11-17 무렵\(미국 날짜\)까지 .*증권사에서 확인/);
  got.length = 0;
  notifyRecordDates([1, 2, 3, 4].map((n) => ev({ symbol: `11111${n}` })), '2026-11-16');
  assert.equal(got.length, 1);
  assert.match(got[0], /^배당 마지막 매수일 4건\|/);
  updatePlanner({ alerts: { hideDetails: true } });
  got.length = 0;
  notifyRecordDates([5, 6, 7, 8].map((n) => ev({ symbol: `11111${n}` })), '2026-11-16');
  assert.deepEqual(got, ['배당 마지막 매수일|MyStock에서 확인하세요.']);
  updatePlanner({ alerts: { dividendRecordDate: false } });
  assert.equal(notifyRecordDates([ev({ symbol: '999990' })], '2026-11-16'), 0);
});

// ---- 배당 변화
const quarterly = [
  row('20250930', 361, '2025/11/19'),
  row('20251231', 566, '2026/04/17'),
  row('20260331', 361, '2026/05/20'),
  row('20260630', 361, '2026/08/20'),
];

test('배당 변화: 분기 배당은 작년 같은 때와 비교한다(기말만 많은 것을 변화로 보지 않음)', () => {
  assert.equal(findDividendChange([...quarterly, row('20260930', 370, '2026/11/19')], '2026-11-19'), null);
  const c = findDividendChange([...quarterly, row('20260930', 500, '2026/11/19')], '2026-11-20')!;
  assert.deepEqual([c.basis, c.base, c.current], ['lastYear', 361, 500]);
  // 기말(566)은 작년 기말과 비교 — 자료가 없으면 직전과 비교한다
  const yearEnd = findDividendChange([row('20241231', 566, '2025/04/17'), ...quarterly.slice(0, 2)], '2026-04-17');
  assert.equal(yearEnd, null);
});

test('배당 변화: 연 배당은 작년 것과, 경계(20%)는 포함, 비교할 게 없으면 없음', () => {
  const y = (per: number) => [row('20241231', 1000, '2025/04/18'), row('20251231', per, '2026/04/17')];
  assert.equal(findDividendChange(y(1200), '2026-04-17')?.basis, 'lastYear');
  assert.equal(findDividendChange(y(1190), '2026-04-17'), null);
  assert.equal(Math.round(findDividendChange(y(800), '2026-04-17')!.rate * 100), -20);
  assert.equal(findDividendChange([row('20251231', 1000, '2026/04/17')], '2026-04-17'), null);
  // 1년 전 것이 없으면 직전 배당과
  assert.equal(findDividendChange([row('20260630', 100, '2026/08/20'), row('20260930', 50, '2026/11/19')], '2026-11-19')?.basis, 'previous');
});

test('배당 변화: 매달 분배는 최근 범위를 벗어날 때만 — 늘 오르내리는 분배금은 조용하다', () => {
  const m = (pers: number[]) => pers.map((p, i) => row(`2026${String(i + 1).padStart(2, '0')}15`, p, `2026/${String(i + 1).padStart(2, '0')}/17`));
  assert.equal(findDividendChange(m([100, 140, 90, 130, 100, 138]), '2026-06-17'), null);
  assert.equal(findDividendChange(m([100, 100, 101, 100, 100, 110]), '2026-06-17'), null);
  assert.equal(findDividendChange(m([100, 100, 101, 100, 100, 70]), '2026-06-18')?.basis, 'recent');
  assert.equal(findDividendChange(m([100, 100, 200]), '2026-03-17'), null, '비교할 지난 분배가 3번보다 적다');
});

test('배당 변화: 지급일이 맞지 않거나 모르면·금액 미정이면 비교하지 않는다', () => {
  const rows = [...quarterly, row('20260930', 500, '')];
  assert.equal(findDividendChange(rows, '2026-11-19'), null);
  assert.equal(findDividendChange([...quarterly, row('20260930', 500, '2026/11/19')], '2026-12-10'), null);
  assert.equal(findDividendChange([...quarterly, row('20260930', 0, '2026/11/19')], '2026-11-19'), null);
});

const input = (p: Partial<NewDividendInput>): NewDividendInput => ({ broker: 'toss', accountId: '1', symbol: '123450', name: '가짜전자', currency: 'KRW', amount: 100, paidDate: '2026-11-19', tax: 0, memo: null, ...p });
const at = Date.parse('2026-11-20T01:00:00Z');

test('배당 변화 알림: 처음 동기화·오래된 기록은 빼고, 조회 실패는 다음에 다시, 같은 수준은 다시 알리지 않는다', async () => {
  replaceSyncedDividends('toss', () => true, [input({})]);
  assert.equal(queueDividendChanges(listDividends(), '2026-11-20'), 0, '예전 기록이 없던 증권사 = 처음 동기화');

  replaceSyncedDividends('toss', () => true, [input({ paidDate: '2026-08-20' }), input({}), input({ accountId: '2', amount: 200 }), input({ paidDate: '2026-10-01' })]);
  const added = listDividends().filter((d) => d.paidDate !== '2026-08-20');
  assert.equal(queueDividendChanges(added, '2026-11-20'), 1, '계좌가 달라도 한 번, 7일 지난 것은 제외');

  const rows = [...quarterly, row('20260930', 500, '2026/11/19')];
  assert.equal(await checkDividendChanges(at, async () => { throw new Error('연결 실패'); }), 0);
  setHideAmounts(true);
  assert.equal(await checkDividendChanges(at, async () => rows), 1);
  assert.deepEqual(got, ['배당 변화 — 가짜전자|주당 배당이 작년 같은 때보다 늘었습니다.']);
  assert.equal(await checkDividendChanges(at, async () => rows), 0, '대기 목록이 비었다');

  // 다음 분기도 같은 500원 — 작년 같은 때(361)와 달라도 이미 알린 수준
  queueDividendChanges(added.map((d) => ({ ...d, paidDate: '2026-11-18' })), '2026-11-20');
  assert.equal(await checkDividendChanges(at, async () => rows), 0);
});

test('배당 변화 알림: 문구에 전후 주당 금액, 끄면 없음', async () => {
  setHideAmounts(false);
  replaceSyncedDividends('toss', () => true, [input({ paidDate: '2026-08-20' }), input({})]);
  const added = listDividends().filter((d) => d.paidDate === '2026-11-19');
  queueDividendChanges(added, '2026-11-20');
  await checkDividendChanges(at, async () => [...quarterly, row('20260930', 180.5, '2026/11/19')]);
  assert.match(got[0], /작년 같은 때보다 50% 줄었습니다\(361원 → 180\.5원\)/);
  updatePlanner({ alerts: { dividendChange: false } });
  assert.equal(queueDividendChanges(added, '2026-11-20'), 0);
});

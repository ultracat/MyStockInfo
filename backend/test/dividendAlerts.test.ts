import { resetDataDir } from './setup';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { canStillBuy, inLastBuyNoticeWindow, lastBuyDay } from '../src/lastBuyDay';
import { findDividendChange } from '../src/dividendChange';
import { announcedDividends, planSymbolDividends, type AnnouncedDividend } from '../src/upcomingDividends';
import { checkDividendChanges, maybeBackgroundDividendSync, notifyRecordDates, queueDividendChanges, setNotifier } from '../src/alerts';
import { getPlanner, updatePlanner } from '../src/db/planner';
import { itemsFromSnapshot } from '../src/upcomingDividends';
import { DATA_DIR } from './setup';
import fs from 'node:fs';
import path from 'node:path';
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

const ev = (p: Partial<AnnouncedDividend> = {}): AnnouncedDividend => ({ ...stock, recordDate: '2026-11-19', payDate: null, lastBuyDate: '2026-11-17', lastBuyCertain: true, perShare: 100, ...p });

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
const change = (rows: Parameters<typeof findDividendChange>[0], paid: string) => {
  const c = findDividendChange(rows, paid);
  assert.notEqual(c, 'unmatched');
  return c as Exclude<typeof c, 'unmatched'>;
};
const quarterly = [
  row('20250930', 361, '2025/11/19'),
  row('20251231', 566, '2026/04/17'),
  row('20260331', 361, '2026/05/20'),
  row('20260630', 361, '2026/08/20'),
];

test('배당 변화: 분기 배당은 작년 같은 때와 비교한다(기말만 많은 것을 변화로 보지 않음)', () => {
  assert.equal(findDividendChange([...quarterly, row('20260930', 370, '2026/11/19')], '2026-11-19'), null);
  const c = change([...quarterly, row('20260930', 500, '2026/11/19')], '2026-11-20')!;
  assert.deepEqual([c.basis, c.base, c.current], ['lastYear', 361, 500]);
  // 기말(566)은 작년 기말과 비교 — 자료가 없으면 직전과 비교한다
  const yearEnd = findDividendChange([row('20241231', 566, '2025/04/17'), ...quarterly.slice(0, 2)], '2026-04-17');
  assert.equal(yearEnd, null);
});

test('배당 변화: 연 배당은 작년 것과, 경계(20%)는 포함, 비교할 게 없으면 없음', () => {
  const y = (per: number) => [row('20241231', 1000, '2025/04/18'), row('20251231', per, '2026/04/17')];
  assert.equal(change(y(1200), '2026-04-17')?.basis, 'lastYear');
  assert.equal(findDividendChange(y(1190), '2026-04-17'), null);
  assert.equal(Math.round(change(y(800), '2026-04-17')!.rate * 100), -20);
  assert.equal(findDividendChange([row('20251231', 1000, '2026/04/17')], '2026-04-17'), null);
  // 1년 전 것이 없으면 직전 배당과
  const q3 = [row('20260331', 100, '2026/05/20'), row('20260630', 100, '2026/08/20')];
  assert.equal(change([...q3, row('20260930', 50, '2026/11/19')], '2026-11-19')?.basis, 'previous');
  assert.equal(change([q3[1], row('20260930', 50, '2026/11/19')], '2026-11-19'), null, '지난 배당이 하나면 주기를 모른다');
});

test('배당 변화: 매달 분배는 최근 범위를 벗어날 때만 — 늘 오르내리는 분배금은 조용하다', () => {
  const m = (pers: number[]) => pers.map((p, i) => row(`2026${String(i + 1).padStart(2, '0')}15`, p, `2026/${String(i + 1).padStart(2, '0')}/17`));
  assert.equal(findDividendChange(m([100, 140, 90, 130, 100, 138]), '2026-06-17'), null);
  assert.equal(findDividendChange(m([100, 100, 101, 100, 100, 110]), '2026-06-17'), null);
  assert.equal(change(m([100, 100, 101, 100, 100, 70]), '2026-06-18')?.basis, 'recent');
  assert.equal(findDividendChange(m([100, 100, 200]), '2026-03-17'), null, '비교할 지난 분배가 3번보다 적다');
});

test('배당 변화: 지급일이 맞지 않거나 모르면·금액 미정이면 비교하지 않는다', () => {
  const rows = [...quarterly, row('20260930', 500, '')];
  assert.equal(findDividendChange(rows, '2026-11-19'), 'unmatched');
  assert.equal(findDividendChange([...quarterly, row('20260930', 500, '2026/11/19')], '2026-12-10'), 'unmatched');
  assert.equal(findDividendChange([...quarterly, row('20260930', 0, '2026/11/19')], '2026-11-19'), 'unmatched');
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
  assert.equal(await checkDividendChanges(at + 3600_000, async () => rows), 0, '실패하면 2시간 쉰다');
  setHideAmounts(true);
  assert.equal(await checkDividendChanges(at + 2 * 3600_000, async () => rows), 1);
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

test('마지막 매수일(국내): KIS가 12-31을 영업일이라고 해도 증시 휴장일은 쉬는 날이다', () => {
  const cal = { '2026-12-28': true, '2026-12-29': true, '2026-12-30': true, '2026-12-31': true };
  assert.deepEqual(kr('2026-12-31', cal), { date: '2026-12-28', certain: true });
  assert.deepEqual(kr('2027-01-04', { ...cal, '2027-01-01': false, '2027-01-04': true }), { date: '2026-12-29', certain: true });
  // KIS만 아는 임시 휴장
  assert.deepEqual(kr('2026-11-19', { '2026-11-18': false }), { date: '2026-11-16', certain: true });
  // 표가 없는 해의 연말은 KIS 값이 다 있어도 확실하지 않다
  const y2031 = Object.fromEntries(['26', '29', '30', '31'].map((d) => [`2031-12-${d}`, true]));
  assert.equal(kr('2031-12-31', { ...y2031, '2031-12-27': false, '2031-12-28': false }).certain, false);
});

test('다가오는 배당 추정 지급일도 KIS 값보다 연말 휴장일이 먼저다', () => {
  const monthEnd = ['0731', '0831', '0930', '1030', '1130'].map((d) => row(`2026${d}`, 100, `2026/${d.slice(0, 2)}/${d.slice(2)}`));
  const holding = { broker: 'samsung', accountId: 'a', symbol: '123450', name: '가짜', currency: 'KRW', quantity: 1 } as Parameters<typeof itemsFromSnapshot>[1][number];
  const items = itemsFromSnapshot({ confirmed: [], krCalendar: { '2026-12-31': true }, kr: { '123450': monthEnd }, us: {} }, [holding], '2026-12-10', '');
  assert.deepEqual(items.map((i) => i.recordDate), ['2026-12-30']);
});

test('미국 특별배당: 기준일이 지났어도 배당락일 전이면 남는다', () => {
  const rows = [row('20261110', 5, '2026/11/19', '2026-11-20'), row('20261030', 1, '2026/11/13', '2026-10-30')];
  const out = announcedDividends({ symbol: 'FAKE', name: 'FAKE', currency: 'USD' }, rows, '2026-11-12');
  assert.deepEqual(out.map((d) => [d.recordDate, d.lastBuyDate, d.lastBuyCertain, d.perShare]), [['2026-11-10', '2026-11-19', true, 5]]);
});

test('국내는 마지막 매수일 정규장이 끝나면 늦었다, 미국은 그날 밤 장이 남았다', () => {
  const kst = (t: string) => Date.parse(`2026-11-17T${t}:00+09:00`);
  const d = { lastBuyDate: '2026-11-17', currency: 'KRW' as const };
  assert.equal(canStillBuy(d, kst('15:29')), true);
  assert.equal(canStillBuy(d, kst('15:30')), false);
  assert.equal(canStillBuy({ ...d, currency: 'USD' }, kst('20:00')), true);
  assert.equal(canStillBuy({ ...d, lastBuyDate: '2026-11-18' }, kst('20:00')), true);
  assert.equal(canStillBuy({ ...d, lastBuyDate: '2026-11-16' }, kst('09:00')), false);
});

test('마지막 매수일 알림: 금액이 미정이면 적는다', () => {
  notifyRecordDates([ev({ perShare: null }), ev({ symbol: 'FAKE', currency: 'USD', perShare: null })], '2026-11-16');
  assert.match(got[0], /\(기준일 11-19, 금액 미정\)/);
  assert.match(got[1], /금액 확인 안 됨/);
});

test('배당 변화: 지급 횟수가 바뀌어 회당 금액이 달라진 것은 변화로 보지 않는다', () => {
  const y = [row('20241231', 1000, '2025/04/18'), row('20251231', 1000, '2026/04/17')];
  const interim = [...y, row('20260630', 500, '2026/08/20')];
  assert.equal(change(interim, '2026-08-20'), null, '첫 중간배당');
  assert.equal(change([...interim, row('20261231', 500, '2027/04/16')], '2027-04-16'), null, '그해 기말');
  assert.equal(change([...interim, row('20261231', 1500, '2027/04/16')], '2027-04-16')?.basis, 'lastYear', '횟수도 금액도 늘었으면 알린다');
  const monthly = ['01', '02', '03', '04', '05', '06'].map((m) => row(`2026${m}15`, 400, `2026/${m}/17`));
  assert.equal(change([...monthly, row('20260622', 100, '2026/06/24')], '2026-06-24'), null, '매달 → 매주로 바뀐 첫 회');
});

test('배당 변화 알림: 맞는 일정이 아직 없으면 6시간 뒤 다시 찾고, 7일이 지나면 버린다', async () => {
  setHideAmounts(false);
  replaceSyncedDividends('toss', () => true, [input({ paidDate: '2026-08-20' }), input({})]);
  queueDividendChanges(listDividends().filter((d) => d.paidDate === '2026-11-19'), '2026-11-20');
  let calls = 0;
  const none = async () => (calls++, quarterly);
  assert.equal(await checkDividendChanges(at, none), 0);
  assert.equal(await checkDividendChanges(at + 3600_000, none), 0);
  assert.equal(calls, 1, '6시간 안에는 다시 부르지 않는다');
  assert.equal(await checkDividendChanges(at + 7 * 3600_000, async () => [...quarterly, row('20260930', 500, '2026/11/19')]), 1);
  queueDividendChanges(listDividends().filter((d) => d.paidDate === '2026-11-19'), '2026-11-20');
  await checkDividendChanges(at + 8 * 864e5, none);
  await checkDividendChanges(at + 9 * 864e5, none);
  assert.equal(calls, 1);
});

test('배당 입금을 꺼 둔 예전 파일은 배당 변화도 끈 채로 시작하고, KIS 키 없이 배당 변화만으로는 동기화하지 않는다', async () => {
  const write = (alerts: object) => fs.writeFileSync(path.join(DATA_DIR, 'planner.json'), JSON.stringify({ alerts }));
  write({ dividendReceived: false });
  assert.equal(getPlanner().alerts.dividendChange, false);
  assert.equal(getPlanner().alerts.disclosures, true);
  updatePlanner({ alerts: { dividendChange: true } });
  assert.deepEqual([getPlanner().alerts.dividendReceived, getPlanner().alerts.dividendChange], [false, true]);
  assert.equal(await maybeBackgroundDividendSync(at), false);
  resetDataDir();
  assert.equal(getPlanner().alerts.dividendChange, true);
});

test('배당 변화: 특별배당 한 번은 주기 변화로 보지 않는다 — 진짜 삭감·증액은 알린다', () => {
  const q = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i).flatMap((y) => [row(`${y}0331`, 100, `${y}/05/20`), row(`${y}0630`, 100, `${y}/08/20`), row(`${y}0930`, 100, `${y}/11/20`), row(`${y}1231`, 100, `${y + 1}/04/16`)]);
  const past = q(2024, 2025);
  const special = row('20250815', 300, '2025/09/10');
  assert.equal(change([...past, special, row('20260331', 50, '2026/05/20')], '2026-05-20')?.rate, -0.5, '작년 특별배당 + 삭감');
  assert.equal(change([...past, special, row('20260331', 150, '2026/05/20')], '2026-05-20')?.rate, 0.5, '작년 특별배당 + 증액');
  assert.equal(change([...past, row('20260215', 300, '2026/03/10'), row('20260331', 50, '2026/05/20')], '2026-05-20')?.rate, -0.5, '올해 특별배당 + 삭감');
  // 분기 → 반기: 3월·9월을 거르고 회당 두 배
  assert.equal(change([...past, row('20260630', 200, '2026/08/20')], '2026-08-20'), null, '뜸해진 첫 회');
});

test('마지막 매수일 알림: 지급이 몇 달 뒤이거나 미정이고 금액도 미정인 연말 배당도 알린다', () => {
  const rows = [row('20251231', 1000, '2026/04/17'), row('20261231', 0, '2027/04/16')];
  const other = { ...stock, symbol: '543210', name: '가짜화학' };
  const items = (today: string) => [...announcedDividends(stock, rows, today), ...announcedDividends(other, [row('20261231', 700)], today)];
  assert.deepEqual(items('2026-12-10').map((d) => [d.lastBuyDate, d.payDate, d.perShare]), [['2026-12-28', '2027-04-16', null], ['2026-12-28', null, 700]]);
  assert.equal(notifyRecordDates(items('2026-12-10'), '2026-12-10'), 0, '아직 2거래일 전이 아니다');
  assert.equal(notifyRecordDates(items('2026-12-24'), '2026-12-24'), 2);
  assert.match(got[0], /가짜전자\|12-28까지 사야 이번 배당을 받습니다\(기준일 12-31, 금액 미정\)/);
  assert.match(got[1], /가짜화학\|12-28까지 사야 이번 배당을 받습니다\(기준일 12-31\)/);
});

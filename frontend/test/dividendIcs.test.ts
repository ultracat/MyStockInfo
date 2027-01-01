import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildIcs, dividendIcsPlan, escapeIcsText, foldIcsLine, icsIncompleteReason, type DividendIcsOptions } from '../src/calc/dividendIcs';
import { DividendIcsMenu } from '../src/pages/dividends/DividendIcsMenu';
import { setHideAmounts } from '../src/format';
import type { BuyableDividend, UpcomingDividend } from '../src/types';

// 캘린더 파일(.ics) — 종목·계좌·금액은 모두 가짜.

afterEach(() => setHideAmounts(false));

const TODAY = '2026-12-31';
const NOW = new Date('2026-12-31T01:02:03.456Z');
const ALL: DividendIcsOptions = { payDays: true, lastBuyDays: true, amounts: false };
const up = (p: Partial<UpcomingDividend> = {}): UpcomingDividend => ({
  status: 'estimated', broker: 'toss', accountId: '123-45-678901', symbol: '000001', name: '가짜전자', currency: 'KRW',
  payDate: '2027-01-20', recordDate: '2027-01-15', quantity: 10, perShare: 1234, grossAmount: 12340, tax: null, source: 'ksd-schedule', ...p,
});
const buy = (p: Partial<BuyableDividend> = {}): BuyableDividend => ({
  symbol: '000001', name: '가짜전자', currency: 'KRW', recordDate: '2027-01-15', payDate: '2027-01-20', lastBuyDate: '2027-01-13', lastBuyCertain: true, perShare: 1234, ...p,
});
const plan = (all: UpcomingDividend[], buyable: BuyableDividend[] = [], options = ALL, pending = all) => dividendIcsPlan({ all, pending, buyable, today: TODAY }, options);
const unfold = (ics: string) => ics.replace(/\r\n /g, '');

test('escapeIcsText: 역슬래시·쌍반점·쉼표·줄바꿈을 이스케이프하고 제어 문자는 뺀다', () => {
  assert.equal(escapeIcsText('a\\b;c,d\r\ne\nf\rg'), 'a\\\\b\\;c\\,d\\ne\\nf\\ng');
  assert.equal(escapeIcsText('가\u0000나\u0007'), '가 나 ');
});

test('foldIcsLine: 75바이트를 넘지 않고, 한글·이모지를 자르지 않고, 이으면 원래 줄이다', () => {
  for (const line of ['a'.repeat(75), 'a'.repeat(76), `SUMMARY:${'가'.repeat(100)}`, `X:a${'나'.repeat(60)}`, `Y:${'📈'.repeat(40)}`]) {
    const folded = foldIcsLine(line);
    for (const part of folded.split('\r\n')) {
      assert.ok(Buffer.byteLength(part) <= 75, part);
      assert.ok(!part.includes('\ufffd') && Buffer.from(part).toString() === part, '글자가 잘리지 않는다');
    }
    assert.equal(folded.replace(/\r\n /g, ''), line);
  }
  assert.equal(foldIcsLine('a'.repeat(75)), 'a'.repeat(75));
});

test('buildIcs: CRLF, BOM 없음, 필수 줄, 하루 종일 일정의 끝은 다음 날(해 넘김)', () => {
  const ics = buildIcs([{ uid: 'u1@mystock', date: '2026-12-31', summary: '가짜, 전자', description: '줄1\n줄2' }], NOW);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.doesNotMatch(ics.replaceAll('\r\n', ''), /[\r\n]/);
  const lines = ics.split('\r\n');
  for (const l of ['UID:u1@mystock', 'DTSTAMP:20261231T010203Z', 'DTSTART;VALUE=DATE:20261231', 'DTEND;VALUE=DATE:20270101', 'SUMMARY:가짜\\, 전자', 'DESCRIPTION:줄1\\n줄2']) assert.ok(lines.includes(l), l);
  const seq = (d: Date) => Number(/SEQUENCE:(\d+)/.exec(buildIcs([{ uid: 'u', date: TODAY, summary: '', description: '' }], d))![1]);
  assert.ok(seq(new Date(NOW.getTime() + 60_000)) > seq(NOW) && seq(NOW) < 2 ** 31);
});

test('일정: 확정이 아니면 (예상), 마지막 매수일은 발표된 것만', () => {
  const r = plan(
    [up({ status: 'confirmed' }), up({ symbol: '000002', name: '가짜화학', payDate: '2027-02-20', recordDate: '2027-02-15', status: 'projected' })],
    [buy()]
  );
  assert.deepEqual(r.events.map((e) => [e.date, e.summary]), [
    ['2027-01-13', '가짜전자 배당 마지막 매수일'],
    ['2027-01-20', '가짜전자 배당 지급일'],
    ['2027-02-20', '가짜화학 배당 지급일 (예상)'],
  ]);
  assert.match(r.events[2].description, /짐작한 날짜.*\n기준일: 2027-02-15 \(추정\)/);
  assert.deepEqual([r.payDays, r.lastBuyDays, r.noPayDate], [2, 1, 0]);
});

test('일정: "무렵"과 미국 날짜를 제목에 적는다', () => {
  const titles = plan([], [buy({ lastBuyCertain: false }), buy({ symbol: 'FAKE', name: '가짜ETF', currency: 'USD', lastBuyCertain: false }), buy({ symbol: 'FAKF', name: '가짜펀드', currency: 'USD' })], { ...ALL, payDays: false }).events.map((e) => e.summary);
  assert.deepEqual(new Set(titles), new Set(['가짜전자 배당 마지막 매수일 무렵 (예상)', '가짜ETF 배당 마지막 매수일 무렵 (예상, 미국 날짜)', '가짜펀드 배당 마지막 매수일 (미국 날짜)']));
});

test('일정: 지급일이 없으면 만들지 않고 센다, 지난 날짜와 고르지 않은 종류는 뺀다', () => {
  const r = plan([up({ payDate: null })], [buy({ payDate: null })]);
  assert.deepEqual([r.payDays, r.lastBuyDays, r.noPayDate], [0, 1, 1]);
  assert.deepEqual(plan([up({ payDate: '2026-12-30', recordDate: '2026-12-28' })], [buy({ recordDate: '2026-12-31', lastBuyDate: '2026-12-29', payDate: null })], { ...ALL, payDays: true }).events, []);
  assert.deepEqual(plan([up()], [buy()], { ...ALL, lastBuyDays: false }).events.map((e) => e.date), ['2027-01-20']);
});

test('일정: 여러 계좌의 같은 배당은 하나, 하나라도 확정이 아니면 (예상), 날짜는 확정 건', () => {
  const r = plan([up({ broker: 'kis', status: 'confirmed', payDate: '2027-01-21', recordDate: '2027-01-14' }), up(), up({ accountId: '123-45-678902' })]);
  assert.deepEqual(r.events.map((e) => [e.date, e.summary]), [['2027-01-21', '가짜전자 배당 지급일 (예상)']]);
});

test('일정: 받은 배당은 뺀다 — 매수 기한 표의 지급일로 되살아나지 않는다', () => {
  const all = [up(), up({ accountId: '123-45-678902' })];
  assert.equal(plan(all, [buy()], ALL, []).payDays, 0);
  assert.equal(plan(all, [buy()], ALL, [all[1]]).payDays, 1);
  assert.equal(plan([], [buy({ perShare: null })]).payDays, 1, '목록에 없던 발표된 배당은 넣는다');
});

test('UID: 추정 → 발표 → 확정으로 바뀌고 날짜가 움직여도 같다', () => {
  const uidOf = (p: Partial<UpcomingDividend>) => plan([up(p)]).events[0].uid;
  const first = uidOf({ status: 'projected', recordDate: '2027-01-15', payDate: '2027-01-19' });
  assert.equal(first, 'pay-KR-000001-m202701@mystock');
  assert.equal(uidOf({ recordDate: '2027-01-14', payDate: '2027-01-21' }), first);
  assert.equal(uidOf({ status: 'confirmed', recordDate: '2027-01-14', payDate: '2027-02-02' }), first);
  assert.notEqual(uidOf({ recordDate: '2027-02-15', payDate: '2027-02-20' }), first);
  assert.notEqual(plan([], [buy()], { ...ALL, payDays: false }).events[0].uid, first);
});

test('UID: 매주 분배는 주로 가르고, 휴일로 하루 당겨져도 앞 주가 빠져도 같다', () => {
  const weeks = ['2027-01-08', '2027-01-15', '2027-01-22', '2027-01-29', '2027-02-05'];
  const uids = (dates: string[]) => plan(dates.map((d) => up({ status: 'projected', recordDate: d, payDate: d }))).events.map((e) => e.uid);
  const a = uids(weeks);
  assert.equal(new Set(a).size, 5);
  assert.deepEqual(uids(weeks.slice(1)), a.slice(1));
  assert.deepEqual(uids(['2027-01-08', '2027-01-14', ...weeks.slice(2)]), a);
});

test('UID: 한 달에 정기와 특별이 있으면 따로, 같은 계좌의 가까운 두 배당도 합치지 않는다', () => {
  const r = plan([up({ recordDate: '2027-01-15' }), up({ recordDate: '2027-01-17', payDate: '2027-01-25' })]);
  assert.equal(r.events.length, 2);
  assert.equal(new Set(r.events.map((e) => e.uid)).size, 2);
});

test('개인정보: 계좌번호·증권사는 언제나 없고, 금액·수량은 고른 때만, 가리기 중에는 골라도 없다', () => {
  const text = (amounts: boolean) => unfold(buildIcs(plan([up(), up({ broker: 'kis', accountId: '123-45-678902' })], [buy()], { ...ALL, amounts }).events, NOW));
  const money = /24\\,680|1\\,234|20주|금액\(세전\)|주당/;
  assert.doesNotMatch(text(false), money);
  assert.match(text(true), /금액\(세전\): 24\\,680원\\n수량: 20주\\n주당\(세전\): 1\\,234원/);
  for (const t of [text(false), text(true)]) assert.doesNotMatch(t, /123-45|67890|toss|토스|한국투자|kis/i);
  setHideAmounts(true);
  assert.doesNotMatch(text(true), money);
  assert.doesNotMatch(text(true), /•/);
});

test('icsIncompleteReason: 못 받은 것이 있으면 이유를, 다 받았으면 null', () => {
  const ok = { items: [1], available: true, builtAt: new Date(2026, 11, 31, 9).toISOString(), refreshing: false, error: null };
  assert.equal(icsIncompleteReason(ok, TODAY), null);
  assert.match(icsIncompleteReason({ ...ok, error: 'x' }, TODAY)!, /전에 받은 일정만/);
  assert.equal(icsIncompleteReason({ ...ok, items: null, error: 'x' }, TODAY), '배당 일정을 받지 못했습니다.');
  assert.match(icsIncompleteReason({ ...ok, builtAt: null }, TODAY)!, /일부 받지 못했습니다/);
  assert.match(icsIncompleteReason({ ...ok, failed: [{ symbol: 'B', name: '가짜펀드' }] }, TODAY)!, /가짜펀드/);
  assert.match(icsIncompleteReason({ ...ok, missing: [{ symbol: 'B', name: '가짜신규' }] }, TODAY)!, /가짜신규/);
  assert.match(icsIncompleteReason({ ...ok, builtAt: new Date(2026, 11, 30, 9).toISOString() }, TODAY)!, /2026-12-30에 받은/);
});

test('메뉴: 금액은 꺼진 채 시작하고 가리기 중에는 고를 수 없다, 키가 없으면 그리지 않고 받는 중에는 저장할 수 없다', () => {
  const state = { items: [up()], buyable: [], available: true, error: null, builtAt: NOW.toISOString(), refreshing: false };
  const html = (p: Partial<typeof state> = {}) => renderToStaticMarkup(createElement(DividendIcsMenu, { state: { ...state, ...p }, pending: state.items, records: [] }));
  const boxes = (h: string) => [...h.matchAll(/<input[^>]*>/g)].map((m) => `${/checked/.test(m[0]) ? 'on' : 'off'}${/disabled/.test(m[0]) ? '-disabled' : ''}`);
  assert.deepEqual(boxes(html()), ['on', 'on', 'off']);
  assert.doesNotMatch(html(), /<button[^>]*disabled/);
  assert.match(html({ refreshing: true }), /<button[^>]*disabled[^>]*>일정을 받는 중/);
  assert.equal(html({ available: false }), '');
  setHideAmounts(true);
  assert.deepEqual(boxes(html()), ['on', 'on', 'off-disabled']);
});

// ---- UID가 휴일에 흔들리지 않는지 ------------------------------------------------------------------------------------------

const day = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 864e5).toISOString().replace(/T.*/, '');
/** 기준일 목록 → 기준일 순서대로의 지급일 UID. */
const uidsOf = (dates: string[]) => {
  const byDate = new Map(plan(dates.map((d) => up({ status: 'projected', recordDate: d, payDate: day(d, 5) }))).events.map((e) => [e.date, e.uid]));
  return dates.map((d) => byDate.get(day(d, 5))!);
};
const months = Array.from({ length: 12 }, (_, i) => i + 1);
const lastDay = (m: number, y = 2027) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const nominal = (m: number, d: number, y = 2027) => `${y}-${String(m).padStart(2, '0')}-${String(Math.min(d, lastDay(m, y))).padStart(2, '0')}`;

test('UID: 매달 분배 — 1일·15일·20일·말일 무렵 기준일이 앞뒤 4일 움직여도 그 회차도 다른 회차도 그대로다', () => {
  for (const year of [2027, 2028]) {
    for (const d of [1, 2, 5, 10, 15, 20, 30, 31]) {
      const base = months.map((m) => nominal(m, d, year));
      const want = uidsOf(base);
      assert.equal(new Set(want).size, 12);
      for (let i = 0; i < 12; i++) {
        for (let s = -4; s <= 4; s++) {
          if (d >= 30 && i === 1 && lastDay(2, year) + s < 25) continue; // 2월 말일은 사흘까지(25일이 경계)
          assert.deepEqual(uidsOf(base.map((x, k) => (k === i ? day(x, s) : x))), want, `${d}일, ${base[i]} ${s}일`);
        }
      }
    }
  }
});

test('UID: 분기·연 배당 — 12월 말 기준일이 30일·31일·1월 초 어디로 잡혀도 같다', () => {
  const a = uidsOf(['2026-12-31', '2027-03-31', '2027-06-30', '2027-09-30']);
  assert.deepEqual(uidsOf(['2026-12-30', '2027-04-02', '2027-06-28', '2027-10-01']), a);
  assert.equal(uidsOf(['2027-01-02'])[0], a[0]);
});

test('UID: 매주 분배 — 어느 요일이든 하루 이틀, 월요일은 앞 금요일·화요일로 움직여도 그대로다', () => {
  for (let w = 0; w < 7; w++) {
    const base = Array.from({ length: 20 }, (_, i) => day('2027-01-04', w + 7 * i));
    const want = uidsOf(base);
    assert.equal(new Set(want).size, 20);
    for (let i = 0; i < 20; i++) for (let s = -3; s <= 3; s++) assert.deepEqual(uidsOf(base.map((x, k) => (k === i ? day(x, s) : x))), want, `${base[i]} ${s}일`);
    assert.deepEqual(uidsOf(base.slice(1)), want.slice(1), '앞 회차가 지나가도');
  }
});

test('UID: 특별 배당이 끼어도 정기 배당은 그대로고, 한 계획 안에서 겹치는 UID가 없다', () => {
  const base = months.map((m) => nominal(m, 15));
  const want = uidsOf(base);
  for (const special of ['2027-03-10', '2027-03-15', '2027-03-19', '2027-03-26']) {
    const all = [...base.map((d) => up({ status: 'projected', recordDate: d, payDate: day(d, 5) })), up({ recordDate: special, payDate: '2027-04-09' })];
    const uids = plan(all).events.map((e) => e.uid);
    assert.equal(new Set(uids).size, 13, special);
    for (const u of want) assert.ok(uids.includes(u), `${special}: ${u}`);
  }
  // 기준일이 같은 정기 + 특별(확정 두 건), 지급일까지 같은 것도
  const c = (payDate: string) => up({ broker: 'kis', status: 'confirmed', payDate });
  const same = plan([c('2027-01-20'), c('2027-01-25'), c('2027-01-25'), c('2027-01-25'), up({ payDate: '2027-01-25' })], [buy()]);
  assert.equal(same.payDays, 4);
  assert.equal(new Set(same.events.map((e) => e.uid)).size, same.events.length);
  assert.notEqual(plan([up({ symbol: 'A/B' })]).events[0].uid, plan([up({ symbol: 'A B' })]).events[0].uid);
});

test('발표됐지만 목록에 없는 배당: 지급일 미정이면 세고, 정해졌으면 넣고, 받았거나 이미 있는 것은 두 번 세지 않는다', () => {
  const unpaid = (payDate: string | null) => [{ symbol: '000001', name: '가짜전자', currency: 'KRW' as const, recordDate: '2026-12-30', payDate }];
  const run = (p: Partial<Parameters<typeof dividendIcsPlan>[0]>) => dividendIcsPlan({ all: [], pending: [], buyable: [], today: TODAY, ...p }, ALL);
  assert.deepEqual([run({ unpaid: unpaid(null) }).noPayDate, run({ unpaid: unpaid(null) }).events.length], [1, 0]);
  assert.deepEqual(run({ unpaid: unpaid('2027-04-20') }).events.map((e) => [e.date, e.summary]), [['2027-04-20', '가짜전자 배당 지급일 (예상)']]);
  assert.equal(run({ unpaid: unpaid(null), records: [{ symbol: '000001', paidDate: '2026-12-31' }] }).noPayDate, 0);
  assert.equal(run({ unpaid: unpaid(null), records: [{ symbol: '000001', paidDate: '2026-11-20' }] }).noPayDate, 1, '지난 회차를 받은 기록');
  const item = up({ recordDate: '2026-12-30' });
  assert.deepEqual([run({ all: [item], pending: [item], unpaid: unpaid(null) })].map((r) => [r.payDays, r.noPayDate]), [[1, 0]]);
  assert.equal(run({ all: [item], unpaid: unpaid('2027-04-20') }).payDays, 0, '받은 배당을 되살리지 않는다');
});

test('금액: 지난 배당으로 짐작한 금액에는 추정이라고 적는다', () => {
  const text = (p: Partial<UpcomingDividend>) => plan([up(p)], [], { ...ALL, amounts: true }).events[0].description;
  assert.match(text({ status: 'projected', lastBuyDate: '2027-01-13' }), /금액\(세전, 추정\): 12,340원\n수량: 10주\n주당\(세전, 추정\): 1,234원/);
  assert.match(text({}), /금액\(세전\): .*\n수량: 10주\n주당\(세전\)/);
});

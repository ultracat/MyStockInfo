import { resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, kstToday } from '@ultracat/korea-broker-api/util';
import { setCredentialFields } from '../src/credentials';
import { upsertWatchlistEntry } from '../src/db/watchlist';
import { updatePlanner } from '../src/db/planner';
import { replaceAllHoldings } from '../src/db/holdingsStore';
import { lastBuyDay } from '../src/lastBuyDay';
import { getAnnouncedDividends, getUpcomingDividends } from '../src/upcomingDividends';
import { checkRecordDates, maybeBackgroundDividendSync, setNotifier } from '../src/alerts';

// 한국투자증권 키가 있을 때만 도는 경로 — 가짜 서버. 키·종목은 가짜다.

let paths: string[] = [];
let ksd: Array<{ record_date: string; per_sto_divi_amt: string; divi_pay_dt: string }> = [];
const record = addDays(kstToday(), 40);
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL) => {
  const u = new URL(String(url));
  if (u.pathname === '/oauth2/tokenP') return json({ access_token: 'kis-token', token_type: 'Bearer', expires_in: 86400 });
  paths.push(u.pathname);
  const ok = { rt_cd: '0', msg_cd: 'OK', msg1: '' };
  if (u.pathname.endsWith('/rights-by-ice')) {
    const d = record.replace(/-/g, '');
    return json({ ...ok, output1: [{ ca_title: '현금배당', record_dt: d, div_lock_dt: d, pay_dt: '' }] });
  }
  if (u.pathname.endsWith('/ksdinfo/dividend')) return json({ ...ok, output1: ksd });
  return json({ ...ok, output: [], output1: [], output2: [] });
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

beforeEach(async () => {
  resetDataDir();
  paths = [];
  ksd = [];
  await setCredentialFields('kis', { appKey: 'fake-key', appSecret: 'fake-secret', accountNumber: '12345678', accountProductCode: '01' });
});

test('미국 관심종목의 기준일은 ICE 일정 한 번으로 찾고, 주당 금액은 모름(null)이다', async () => {
  upsertWatchlistEntry({ symbol: 'FAKE', name: 'FAKE', market: null, currency: 'USD' });
  const { items } = await getAnnouncedDividends();
  assert.deepEqual(items.map((i) => [i.symbol, i.recordDate, i.perShare]), [['FAKE', record, null]]);
  assert.equal(paths.filter((p) => p.endsWith('/rights-by-ice')).length, 1);
  assert.equal(paths.filter((p) => p.includes('/overseas-price/') && p.endsWith('/period-rights')).length, 0);
});

test('배당 입금을 꺼도 배당 변화가 켜져 있고 한국투자증권 키가 있으면 백그라운드로 동기화한다', async () => {
  const at = Date.parse('2026-12-28T10:00:00+09:00');
  updatePlanner({ alerts: { dividendReceived: false, dividendChange: false } });
  assert.equal(await maybeBackgroundDividendSync(at), false);
  updatePlanner({ alerts: { dividendChange: true } });
  assert.equal(await maybeBackgroundDividendSync(at), true);
});

test('지급이 몇 달 뒤인 배당: 목록·12개월 밖으로 새지 않고 buyable에만, 알림은 간다', async () => {
  const today = kstToday();
  // 오늘 이후 처음으로 아직 살 수 있는 기준일 — 어느 날 돌려도 알림 창(2거래일 전~당일) 안이다
  let rec = today;
  while (lastBuyDay({ recordDate: rec, currency: 'KRW' }).date <= today) rec = addDays(rec, 1);
  ksd = [{ record_date: rec.replace(/-/g, ''), per_sto_divi_amt: '0', divi_pay_dt: addDays(rec, 106).replace(/-/g, '/') }];
  const hold = (broker: 'samsung' | 'mirae', accountId: string) =>
    ({ broker, accountId, symbol: '123450', name: '가짜전자', currency: 'KRW', quantity: 3, purchaseAmount: 300 }) as Parameters<typeof replaceAllHoldings>[0][number];
  replaceAllHoldings([hold('samsung', 'a'), hold('mirae', 'b')], () => false);

  const r = await getUpcomingDividends({ horizonMonths: 12 });
  assert.deepEqual(r.items, [], '금액을 짐작할 지난 배당이 없으니 예상에는 없다');
  assert.deepEqual(r.buyable!.map((d) => [d.symbol, d.recordDate, d.payDate, d.perShare]), [['123450', rec, addDays(rec, 106), null]], '계좌가 둘이어도 한 줄');

  ksd[0].per_sto_divi_amt = '500';
  await getUpcomingDividends({ refresh: true });
  const got: string[] = [];
  setNotifier((title) => void got.push(title));
  assert.equal(await checkRecordDates(Date.parse(`${today}T10:00:00+09:00`)), 1);
  assert.deepEqual(got, ['배당 마지막 매수일 — 가짜전자']);
  const month = await getUpcomingDividends();
  assert.deepEqual([month.items.length, month.buyable!.length, month.buyable![0].perShare], [0, 1, 500], '이번 달 목록에는 없다');
});

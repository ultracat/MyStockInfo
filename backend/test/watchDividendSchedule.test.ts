import { resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, kstToday } from '@ultracat/korea-broker-api/util';
import { setCredentialFields } from '../src/credentials';
import { upsertWatchlistEntry } from '../src/db/watchlist';
import { updatePlanner } from '../src/db/planner';
import { getAnnouncedDividends } from '../src/upcomingDividends';
import { maybeBackgroundDividendSync } from '../src/alerts';

// 한국투자증권 키가 있을 때만 도는 경로 — 가짜 서버. 키·종목은 가짜다.

let paths: string[] = [];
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
  return json({ ...ok, output: [], output1: [], output2: [] });
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

beforeEach(async () => {
  resetDataDir();
  paths = [];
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

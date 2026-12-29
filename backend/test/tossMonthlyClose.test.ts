import { resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { setCredentialFields } from '../src/credentials';
import { fetchTossMonthlyClosePrices } from '../src/tossMonthlyClose';
import { getCachedCloses, setCachedCloses } from '../src/db/monthlyCloseCache';
import { kstMonthsAgo } from '@ultracat/korea-broker-api/util';

// 앱 쪽 월별 종가(확정된 달을 로컬 캐시에 저장하는 래퍼) — 일봉 조회·월말 고르기는 brokers/test/tossSpecExamples.test.ts가 공식 예시로 본다.
// 가짜 토스 서버: 일봉 첫 페이지(다음 페이지 있음) → 마지막 페이지. 값은 지어낸 것.
const candle = (timestamp: string, closePrice: string) => ({ closePrice, currency: 'KRW', highPrice: closePrice, lowPrice: closePrice, openPrice: closePrice, timestamp, volume: '1000' });
let pages: unknown[] = [];

const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL) => {
  const u = new URL(String(url));
  const body = u.pathname === '/oauth2/token' ? { access_token: 'tok', token_type: 'Bearer', expires_in: 3600 } : u.pathname === '/api/v1/candles' ? pages.shift() : { error: `no handler ${u.pathname}` };
  return new Response(JSON.stringify(body), { status: body ? 200 : 404, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

beforeEach(async () => {
  resetDataDir();
  await setCredentialFields('toss', { clientId: 'toss-client-monthly', clientSecret: 'toss-secret' });
});

test('일봉 → 월말 종가(다음 페이지 → 마지막 페이지)', async () => {
  pages = [
    { result: { candles: [candle('2026-03-25T00:00:00+09:00', '72000'), candle('2026-03-24T00:00:00+09:00', '71600')], nextBefore: '2026-03-24T00:00:00+09:00' } },
    { result: { candles: [candle('2026-02-27T00:00:00+09:00', '71000')], nextBefore: null } },
  ];
  const closes = await fetchTossMonthlyClosePrices('005930', 24, { forceRefresh: true });
  assert.ok(closes.length > 0);
  assert.ok(closes.every((c) => Number.isFinite(c.closePrice)));
});

// 달마다 봉 하나, 한 페이지에 `size`달. 두 번째 페이지부터는 `failBack`이면 실패한다.
let calls = 0;
function serveMonths(all: string[], size: number, failBack = false) {
  calls = 0;
  const newest = [...all].sort().reverse();
  const page = (from: number) => ({
    result: { candles: newest.slice(from, from + size).map((m) => candle(`${m}-15T00:00:00+09:00`, String(1000 + Number(m.slice(5))))), nextBefore: from + size < newest.length ? `${from + size}` : null },
  });
  pages = { shift: () => { calls++; return failBack && calls > 1 ? undefined : page((calls - 1) * size); } } as unknown as unknown[];
}
const ago = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => kstMonthsAgo(from - i));
const cache = (symbol: string, months: string[]) => setCachedCloses(symbol, { coveredFrom: months[0], months: Object.fromEntries(months.map((m) => [m, { closePrice: 500, currency: 'KRW' }])) });

test('캐시와 최신 페이지 사이에 빈 달이 있으면 메우고, 새로 확정된 달을 이어 적는다', async () => {
  const all = ago(30, 0);
  cache('GAP', ago(30, 14));
  serveMonths(all, 9);
  const closes = await fetchTossMonthlyClosePrices('GAP', 24, { forceRefresh: true });
  assert.deepEqual(closes.map((c) => c.month), all);
  assert.equal(closes[0].closePrice, 500); // 이미 확정된 달은 그대로
  assert.deepEqual(Object.keys(getCachedCloses('GAP')!.months).sort(), ago(30, 2)); // 지난달·이번 달은 아직 확정이 아니다
  assert.equal(getCachedCloses('GAP')!.coveredFrom, kstMonthsAgo(30));

  serveMonths(all, 9);
  assert.equal((await fetchTossMonthlyClosePrices('GAP', 24, { forceRefresh: true })).length, all.length);
  assert.equal(calls, 1); // 이제 최신 한 페이지면 된다
});

test('거래정지로 원래 없는 달은 한 번만 확인한다', async () => {
  const all = [...ago(30, 14), ...ago(8, 0)];
  cache('HALT', ago(30, 14));
  serveMonths(all, 9);
  await fetchTossMonthlyClosePrices('HALT', 24, { forceRefresh: true });
  assert.ok(calls > 1);
  serveMonths(all, 9);
  assert.deepEqual((await fetchTossMonthlyClosePrices('HALT', 24, { forceRefresh: true })).map((c) => c.month), all);
  assert.equal(calls, 1);
});

test('빈 달을 메우다 실패하면 이어 적지 않고 다음에 다시 메운다', async () => {
  const all = ago(30, 0);
  cache('FAIL', ago(30, 14));
  serveMonths(all, 9, true);
  const partial = await fetchTossMonthlyClosePrices('FAIL', 24, { forceRefresh: true });
  assert.equal(partial.length, 17 + 9); // 있는 것은 돌려준다
  assert.deepEqual(Object.keys(getCachedCloses('FAIL')!.months).sort(), ago(30, 14));
  serveMonths(all, 9);
  assert.equal((await fetchTossMonthlyClosePrices('FAIL', 24, { forceRefresh: true })).length, all.length);
});

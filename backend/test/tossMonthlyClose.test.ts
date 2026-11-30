import { resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { setCredentialFields } from '../src/credentials';
import { fetchTossMonthlyClosePrices } from '../src/tossMonthlyClose';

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

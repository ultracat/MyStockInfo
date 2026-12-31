import './setup';
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { invalidateBrokerTokens } from '@ultracat/korea-broker-api';
import { clearCredential, setCredentialFields } from '../src/credentials';
import { createApp } from '../src/server';

// 실현손익 "판 뒤 주가"의 마지막 가격(GET /api/quotes/last) — 토스는 묶음 한 번, 일봉은 부르지 않고, 밀려나면 다시 발급하지 않는다.
// 키·종목·가격은 가짜 값. 응답 캐시가 섞이지 않게 테스트마다 다른 종목코드를 쓴다.

const TOKEN = 'test-token';
const TRADED_AT = '2026-10-01T06:00:00Z';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let toss: 'ok' | 'evicted' = 'ok';
let kis: 'ok' | 'offline' = 'ok';
let calls: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  if (u.hostname === '127.0.0.1') return realFetch(url, init);
  if (u.hostname.includes('koreainvestment')) {
    calls.push(`kis:${u.pathname.split('/').pop()}`);
    if (kis === 'offline') throw new TypeError('fetch failed');
    if (u.pathname.includes('token')) return json({ access_token: 'k', token_type: 'Bearer', expires_in: 86400 });
    if (u.pathname.endsWith('price-detail')) return json({ rt_cd: '0', output: { last: '55', base: '50', curr: 'USD' } });
    return json({ rt_cd: '0', output: { stck_prpr: '1100', stck_sdpr: '1000' } });
  }
  calls.push(`toss:${u.pathname}`);
  if (u.pathname === '/oauth2/token') return json({ access_token: 'tok', token_type: 'Bearer', expires_in: 86400 });
  if (toss === 'evicted') return json({ error: { code: 'invalid-token', message: 'invalid token' } }, 401);
  // GONE으로 시작하는 종목은 응답에서 빠진다(상장폐지·바뀐 코드)
  const list = (u.searchParams.get('symbols') ?? '').split(',').filter((s) => !s.startsWith('GONE'));
  return json({ result: list.map((symbol) => ({ symbol, lastPrice: '120', currency: /^\d/.test(symbol) ? 'KRW' : 'USD', timestamp: TRADED_AT })) });
}) as typeof fetch;
const realConsoleError = console.error;
console.error = () => {};
after(() => {
  globalThis.fetch = realFetch;
  console.error = realConsoleError;
});

const useKeys = async (o: { toss?: boolean; kis?: boolean }) => {
  clearCredential('toss');
  clearCredential('kis');
  if (o.toss) await setCredentialFields('toss', { clientId: 'FAKE', clientSecret: 'FAKE' });
  if (o.kis) await setCredentialFields('kis', { appKey: 'FAKE', appSecret: 'FAKE', accountNumber: '12345678', productCode: '01' });
  calls = [];
};
beforeEach(async () => {
  toss = 'ok';
  kis = 'ok';
  await invalidateBrokerTokens('toss');
  await invalidateBrokerTokens('kis');
});

type Body = { quotes: Array<{ symbol: string; price: number; currency: string; tradedAt: string | null; source: string }>; hasToss: boolean; hasKis: boolean; tossError: { code?: string } | null };
async function get(symbols: string): Promise<{ status: number; body: Body }> {
  const server = createApp({ apiToken: TOKEN }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/api/quotes/last?symbols=${encodeURIComponent(symbols)}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    return { status: res.status, body: (await res.json()) as Body };
  } finally {
    server.close();
  }
}
const count = (name: string) => calls.filter((c) => c === name).length;

test('종목이 없으면 400, 키가 없으면 빈 목록과 키 여부(바깥 호출 없음)', async () => {
  await useKeys({});
  assert.equal((await get('')).status, 400);
  assert.deepEqual((await get('310001,FAKEA')).body, { quotes: [], hasToss: false, hasKis: false, tossError: null });
  assert.equal(calls.length, 0);
});

test('토스: 묶음 한 번, 일봉 없음 — 오래 멈춘 종목도 체결 시각과 함께, 빠진 종목만 KIS로', async () => {
  await useKeys({ toss: true, kis: true });
  const { body } = await get('310011,FAKEB,fakeb,GONEA,KR0000000001');
  assert.deepEqual(body.quotes, [
    { symbol: '310011', price: 120, currency: 'KRW', tradedAt: TRADED_AT, source: 'toss' },
    { symbol: 'FAKEB', price: 120, currency: 'USD', tradedAt: TRADED_AT, source: 'toss' },
    { symbol: 'GONEA', price: 55, currency: 'USD', tradedAt: null, source: 'kis' },
  ]);
  assert.deepEqual([count('toss:/api/v1/prices'), count('toss:/api/v1/candles'), count('kis:price-detail')], [1, 0, 1]);
});

test('토스가 밀려남: 토큰을 다시 받지 않고 code를 알리며 KIS로 채운다', async () => {
  await useKeys({ toss: true, kis: true });
  await get('FAKEC');
  toss = 'evicted';
  const { body } = await get('310021,FAKED');
  assert.equal(body.tossError?.code, 'BROKER_TOKEN_REVOKED');
  assert.deepEqual(body.quotes.map((q) => [q.price, q.source]), [[1100, 'kis'], [55, 'kis']]);
  assert.equal(count('toss:/oauth2/token'), 1);
});

test('KIS가 통째로 안 되면 첫 종목에서 멈춘다', async () => {
  await useKeys({ kis: true });
  kis = 'offline';
  assert.deepEqual((await get('310031,310032,FAKEE')).body.quotes, []);
  assert.equal(calls.length, 1);
});

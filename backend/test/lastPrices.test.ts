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
/** `reject` — BAD로 시작하는 종목이 있으면 묶음째 400. `rejectAll` — 모두 400. `tokenDown` — 토큰 발급이 400. */
let toss: 'ok' | 'evicted' | 'reject' | 'rejectAll' | 'tokenDown' = 'ok';
let kis: 'ok' | 'offline' | 'limited' = 'ok';
let kisPrices = 0;
let calls: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  if (u.hostname === '127.0.0.1') return realFetch(url, init);
  if (u.hostname.includes('koreainvestment')) {
    calls.push(`kis:${u.pathname.split('/').pop()}`);
    if (kis === 'offline') throw new TypeError('fetch failed');
    if (u.pathname.includes('token')) return json({ access_token: 'k', token_type: 'Bearer', expires_in: 86400 });
    if (kis === 'limited' && ++kisPrices > 2) return json({ rt_cd: '1', msg_cd: 'EGW00201', msg1: '초당 거래건수를 초과하였습니다.' }, 500);
    if (u.pathname.endsWith('price-detail')) return json({ rt_cd: '0', output: { last: '55', base: '50', curr: 'USD' } });
    return json({ rt_cd: '0', output: { stck_prpr: '1100', stck_sdpr: '1000' } });
  }
  calls.push(`toss:${u.pathname}`);
  if (u.pathname === '/oauth2/token' && toss === 'tokenDown') return json({ error: 'invalid_client' }, 400);
  if (u.pathname === '/oauth2/token') return json({ access_token: 'tok', token_type: 'Bearer', expires_in: 86400 });
  if (toss === 'evicted') return json({ error: { code: 'invalid-token', message: 'invalid token' } }, 401);
  if (toss === 'rejectAll' || (toss === 'reject' && /(^|,)BAD/.test(u.searchParams.get('symbols') ?? ''))) return json({ error: { code: 'invalid-symbol', message: 'x' } }, 400);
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
  kisPrices = 0;
  await invalidateBrokerTokens('toss');
  await invalidateBrokerTokens('kis');
});

type Body = { quotes: Array<{ symbol: string; price: number; currency: string; tradedAt: string | null; source: string }>; hasToss: boolean; hasKis: boolean; incomplete: string[]; tossError: { code?: string; error?: string; detail?: string } | null; kisError: { error: string } | null };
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
  assert.deepEqual((await get('310001,FAKEA')).body, { quotes: [], hasToss: false, hasKis: false, incomplete: [], tossError: null, kisError: null });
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
  const { body } = await get('310031,310032,FAKEE');
  assert.deepEqual([body.quotes, body.incomplete], [[], ['310031', '310032', 'FAKEE']]);
  assert.ok(body.kisError);
  assert.equal(calls.length, 1);
});

test('KIS 호출 한도: 받은 것은 주고, 묻지 못한 종목과 멈춘 것을 알린다', async () => {
  await useKeys({ kis: true });
  kis = 'limited';
  const { body } = await get('310041,310042,310043,310044');
  assert.deepEqual([body.quotes.length, body.incomplete], [2, ['310043', '310044']]);
  assert.ok(body.kisError);
});

test('모르는 종목이 묶음을 거절시켜도 나머지는 모두 받는다 — 그 종목만 빠지고 오류가 아니다', async () => {
  await useKeys({ toss: true });
  toss = 'reject';
  const healthy = Array.from({ length: 197 }, (_, i) => `FAKG${i}`);
  const { body } = await get([...healthy.slice(0, 50), 'BADA', ...healthy.slice(50, 120), 'BADB', ...healthy.slice(120)].join(','));
  assert.deepEqual([body.quotes.length, body.incomplete, body.tossError], [197, [], null]);
  assert.ok(count('toss:/api/v1/prices') <= 35);
});

test('나누는 호출에는 상한이 있다 — 못 물은 종목은 "조회하지 못함"', async () => {
  await useKeys({ toss: true });
  toss = 'reject';
  // 앞의 절반은 정상, 뒤의 절반은 둘에 하나가 모르는 종목
  const { body } = await get(Array.from({ length: 200 }, (_, i) => (i >= 100 && i % 2 ? `BADC${i}` : `FAKH${i}`)).join(','));
  assert.equal(count('toss:/api/v1/prices'), 60);
  assert.ok(body.quotes.length >= 100 && body.incomplete.length > 0);
  assert.equal(body.tossError, null);
});

test('토스가 모두 거절: 20번에서 멈추고, 문장에 요청 경로와 종목코드가 없다', async () => {
  await useKeys({ toss: true });
  toss = 'rejectAll';
  const { body } = await get(Array.from({ length: 100 }, (_, i) => `FAKI${i}`).join(','));
  assert.equal(count('toss:/api/v1/prices'), 20);
  assert.equal(body.incomplete.length, 100);
  assert.doesNotMatch(JSON.stringify(body.tossError), /api\/|symbols|FAKI/);
  assert.equal(body.tossError?.detail, undefined);
});

test('토큰 발급이 실패하면 나누지 않는다 — 발급 요청은 한 번뿐', async () => {
  await useKeys({ toss: true });
  toss = 'tokenDown';
  const { body } = await get(Array.from({ length: 300 }, (_, i) => `FAKJ${i}`).join(','));
  assert.equal(count('toss:/oauth2/token'), 1);
  assert.equal(body.incomplete.length, 300);
});

test('물어본 종목이 하나씩 모두 거절되면 토스 오류가 아니라 시세가 없는 종목이다', async () => {
  await useKeys({ toss: true });
  toss = 'reject';
  const { body } = await get('BADK1,BADK2,BADK3');
  assert.deepEqual([body.quotes, body.incomplete, body.tossError], [[], [], null]);
});

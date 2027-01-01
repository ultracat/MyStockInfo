import './setup';
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { invalidateBrokerTokens } from '@ultracat/korea-broker-api';
import { clearCredential, setCredentialFields } from '../src/credentials';
import { fetchDayQuotes } from '../src/dayQuotes';
import { createApp } from '../src/server';

// "오늘 손익"의 빈칸용 시세(GET /api/quotes/day) — 현재가와 전일 종가가 한 출처에서 오고, 토스가 밀려나도 다시 발급하지 않으며 KIS로 대신한다.
// 키·종목·가격은 가짜 값. 응답 캐시(토스 일봉 4시간 등)가 섞이지 않게 테스트마다 다른 종목코드를 쓴다.

const TOKEN = 'test-token';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const daysAgo = (d: number) => new Date(Date.now() - d * 86400_000).toISOString();

/** `badSymbol` — 묶음에 모르는 종목(NOPE)이 있으면 통째로 400. `candleEvicted` — 현재가는 되고 일봉에서 밀려난다. `tokenDown` — 토큰 발급이 400. */
let toss: 'ok' | 'evicted' | 'down' | 'badSymbol' | 'candleEvicted' | 'tokenDown' = 'ok';
let kis: 'ok' | 'offline' | 'badSymbol' = 'ok';
let tradedAt: string | null = daysAgo(0);
let kisExtra: Record<string, string> = {};
let calls: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  if (u.hostname === '127.0.0.1') return realFetch(url, init);
  if (u.hostname.includes('koreainvestment')) {
    calls.push(`kis:${u.pathname.split('/').pop()}`);
    if (kis === 'offline') throw new TypeError('fetch failed');
    if (u.pathname.includes('token')) return json({ access_token: 'k', token_type: 'Bearer', expires_in: 86400 });
    if (u.pathname.endsWith('price-detail')) return json({ rt_cd: '0', output: { last: '55', base: '50', curr: 'USD', ...kisExtra } });
    if (kis === 'badSymbol' && u.searchParams.get('FID_INPUT_ISCD')?.endsWith('0')) return json({ rt_cd: '1', msg_cd: 'OPSQ0002', msg1: '없는 종목' });
    return json({ rt_cd: '0', output: { stck_prpr: '1100', stck_sdpr: '1000', ...kisExtra } });
  }
  calls.push(`toss:${u.pathname}`);
  if (u.pathname === '/oauth2/token' && toss === 'tokenDown') return json({ error: 'invalid_client' }, 400);
  if (u.pathname === '/oauth2/token') return json({ access_token: 'tok', token_type: 'Bearer', expires_in: 86400 });
  if (toss === 'evicted') return json({ error: { code: 'invalid-token', message: 'invalid token' } }, 401);
  if (toss === 'down') return json({ error: { code: 'internal', message: 'down' } }, 400);
  if (u.pathname === '/api/v1/prices') {
    const list = (u.searchParams.get('symbols') ?? '').split(',');
    if (toss === 'badSymbol' && list.includes('NOPE')) return json({ error: { code: 'invalid-symbol', message: 'x' } }, 400);
    return json({ result: list.map((symbol) => ({ symbol, lastPrice: '120', currency: /^\d/.test(symbol) ? 'KRW' : 'USD', timestamp: tradedAt })) });
  }
  if (toss === 'candleEvicted') return json({ error: { code: 'invalid-token', message: 'invalid token' } }, 401);
  const candle = (d: number, close: string) => ({ timestamp: daysAgo(d), closePrice: close, openPrice: close, highPrice: close, lowPrice: close, volume: '1', currency: 'USD' });
  assert.equal(u.searchParams.get('adjusted'), 'false', '수정주가를 쓰지 않는다');
  return json({ result: { candles: [candle(0, '120'), candle(1, '100'), candle(2, '90')], nextBefore: null } });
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
  tradedAt = daysAgo(0);
  kisExtra = {};
  await invalidateBrokerTokens('toss');
  await invalidateBrokerTokens('kis');
});

type Body = { quotes: Array<{ symbol: string; price: number; previousClose: number; currency: string; source: string }>; untraded: string[]; tossError: { code?: string } | null; error?: string };
async function get(symbols: string): Promise<{ status: number; body: Body }> {
  const server = createApp({ apiToken: TOKEN }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/api/quotes/day?symbols=${encodeURIComponent(symbols)}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    return { status: res.status, body: (await res.json()) as Body };
  } finally {
    server.close();
  }
}
const row = (b: Body, symbol: string) => b.quotes.find((q) => q.symbol === symbol);
const count = (name: string) => calls.filter((c) => c === name).length;

test('종목이 없거나 너무 많으면 400, 키가 없으면 빈 목록(바깥 호출 없음)', async () => {
  await useKeys({});
  assert.equal((await get('')).status, 400);
  assert.equal((await get(Array.from({ length: 301 }, (_, i) => `A${i}`).join(','))).status, 400);
  assert.deepEqual((await get('300001,FAKEA')).body, { quotes: [], untraded: [], tossError: null });
  assert.equal(calls.length, 0);
});

test('토스만: 국내·미국 모두 토스의 현재가와 직전 거래일 실제 종가 — 현재가는 한 번에, 겹친 종목은 한 번', async () => {
  await useKeys({ toss: true });
  const { body } = await get('300011,FAKEB,fakeb');
  assert.deepEqual(row(body, '300011'), { symbol: '300011', price: 120, previousClose: 100, currency: 'KRW', source: 'toss' });
  assert.deepEqual(row(body, 'FAKEB'), { symbol: 'FAKEB', price: 120, previousClose: 100, currency: 'USD', source: 'toss' });
  assert.equal(body.quotes.length, 2);
  assert.equal(count('toss:/api/v1/prices'), 1);
  assert.equal(count('toss:/api/v1/candles'), 2);
});

test('토스 + KIS: 국내는 KIS 한 응답의 현재가·기준가, 미국은 토스 — 두 출처를 섞지 않는다', async () => {
  await useKeys({ toss: true, kis: true });
  const { body } = await get('300021,FAKEC');
  assert.deepEqual(row(body, '300021'), { symbol: '300021', price: 1100, previousClose: 1000, currency: 'KRW', source: 'kis' });
  assert.equal(row(body, 'FAKEC')?.source, 'toss');
  assert.equal(count('kis:inquire-price'), 1);
});

test('KIS만: 미국은 현재가상세의 현재가·전일 종가', async () => {
  await useKeys({ kis: true });
  const { body } = await get('FAKED');
  assert.deepEqual(body, { quotes: [{ symbol: 'FAKED', price: 55, previousClose: 50, currency: 'USD', source: 'kis' }], untraded: [], tossError: null });
});

test('토스가 다른 기기에 밀려남: 토큰을 다시 받지 않고 code를 알리며, KIS로 채운다', async () => {
  await useKeys({ toss: true, kis: true });
  await get('FAKEE'); // 토큰을 받아 정상 조회
  toss = 'evicted';
  const issued = count('toss:/oauth2/token');
  const first = await get('300031,FAKEF');
  assert.equal(first.status, 200);
  assert.equal(first.body.tossError?.code, 'BROKER_TOKEN_REVOKED');
  assert.deepEqual(first.body.quotes.map((q) => q.source), ['kis', 'kis']);
  await get('300032,FAKEG');
  assert.equal(count('toss:/oauth2/token'), issued);
});

test('토스 실패 + KIS 키 없음: 빈칸으로 두고 일봉은 부르지 않는다', async () => {
  await useKeys({ toss: true });
  toss = 'down';
  const { status, body } = await get('300041,FAKEH');
  assert.equal(status, 200);
  assert.deepEqual(body.quotes, []);
  assert.ok(body.tossError);
  assert.equal(count('toss:/api/v1/candles'), 0);
});

test('KIS가 통째로 안 되면 첫 종목에서 멈추고 국내도 토스로 — 종목만의 오류면 그 종목만 토스로', async () => {
  await useKeys({ toss: true, kis: true });
  kis = 'offline';
  const a = await get('300051,300052,300053');
  assert.deepEqual(a.body.quotes.map((q) => q.source), ['toss', 'toss', 'toss']);
  assert.equal(calls.filter((c) => c.startsWith('kis:')).length, 1);
  kis = 'badSymbol';
  const b = await get('300060,300061');
  assert.deepEqual([row(b.body, '300060')?.source, row(b.body, '300061')?.source], ['toss', 'kis']);
});

test('오래전에 멈춘 종목(거래 정지)과 펀드 코드처럼 종목코드 꼴이 아닌 것은 뺀다', async () => {
  await useKeys({ toss: true });
  tradedAt = daysAgo(40);
  const halted = (await get('FAKEI')).body;
  assert.deepEqual([halted.quotes, halted.untraded], [[], ['FAKEI']]);
  tradedAt = null; // 체결 시각을 모르면 어느 날의 등락인지 모른다
  assert.deepEqual((await get('FAKEJ')).body, { quotes: [], untraded: [], tossError: null });
  calls = [];
  assert.deepEqual((await get('KR0000000001,12345')).body.quotes, []);
  assert.equal(count('toss:/api/v1/prices'), 0);
});

test('어제가 마지막 체결이면 오늘 개장 뒤에는 뺀다 — 개장 전·주말에는 그 등락이 최근 거래일 것이라 쓴다. KIS에 다시 묻지 않는다', async () => {
  await useKeys({ toss: true, kis: true });
  tradedAt = '2026-12-21T15:00:00-05:00'; // 뉴욕 월요일 장중
  const before = await fetchDayQuotes(['FAKEK'], new Date('2026-12-22T08:00:00-05:00'));
  assert.deepEqual([before.quotes.length, before.untraded], [1, []]);
  calls = [];
  const opened = await fetchDayQuotes(['FAKEK'], new Date('2026-12-22T10:00:00-05:00'));
  assert.deepEqual([opened.quotes, opened.untraded], [[], ['FAKEK']]);
  assert.equal(calls.filter((c) => c.startsWith('kis:')).length, 0);
});

test('KIS: 장이 열린 날 거래량 0인데 등락이 있으면 뺀다 — 현재가가 기준가와 같으면 변동 0', async () => {
  await useKeys({ kis: true });
  const open = new Date('2026-12-22T10:00:00+09:00');
  kisExtra = { acml_vol: '0' };
  assert.deepEqual((await fetchDayQuotes(['300071'], open)).untraded, ['300071']);
  assert.equal((await fetchDayQuotes(['300071'], new Date('2026-12-22T08:00:00+09:00'))).quotes.length, 1);
  kisExtra = { acml_vol: '0', stck_prpr: '1000' };
  assert.equal((await fetchDayQuotes(['300072'], open)).quotes[0].price, 1000);
  kisExtra = { tvol: '0' };
  assert.deepEqual((await fetchDayQuotes(['FAKEL'], new Date('2026-12-22T10:00:00-05:00'))).untraded, ['FAKEL']);
});

test('일봉 단계에서 밀려나도 그 응답에 알린다 — 토큰을 다시 받지 않는다', async () => {
  await useKeys({ toss: true });
  toss = 'candleEvicted';
  const { body } = await get('FAKEM');
  assert.equal(body.tossError?.code, 'BROKER_TOKEN_REVOKED');
  assert.equal(count('toss:/oauth2/token'), 1); // 처음 한 번뿐
});

test('모르는 종목 하나로 묶음이 거절되면 한 번만 나눠 묻는다 — 인증·한도 오류는 나누지 않는다', async () => {
  await useKeys({ toss: true });
  toss = 'badSymbol';
  const { body } = await get('FAKEN,NOPE,FAKEO');
  assert.deepEqual(body.quotes.map((q) => q.symbol).sort(), ['FAKEN', 'FAKEO']);
  assert.equal(body.tossError, null);
  assert.equal(count('toss:/api/v1/prices'), 4); // 묶음 1 + 나눈 3
  calls = [];
  toss = 'evicted';
  await get('FAKEP,FAKEQ');
  assert.equal(count('toss:/api/v1/prices'), 1);
});

test('토큰 발급이 400으로 실패하면 묶음을 나누지 않는다 — 발급 요청은 한 번뿐', async () => {
  await useKeys({ toss: true });
  toss = 'tokenDown';
  const { body } = await get(Array.from({ length: 12 }, (_, i) => `FAKR${i}`).join(','));
  assert.deepEqual(body.quotes, []);
  assert.ok(body.tossError);
  assert.equal(count('toss:/oauth2/token'), 1);
  assert.equal(count('toss:/api/v1/prices'), 0);
});

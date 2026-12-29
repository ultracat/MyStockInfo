import './setup';
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { invalidateBrokerTokens } from '@ultracat/korea-broker-api';
import { createMemoryPlatform } from '../src/core/memoryPlatform';
import { matchRoute, parseQuery } from '../src/core/http';
import { platform, setPlatform } from '../src/core/platform';
import { watchlistRoutes } from '../src/core/routes/watchlist';
import { replaceAllWatchlist } from '../src/db/watchlist';

// 관심종목 시세 — 휴대폰(`?quotes=1`)은 토스 실패의 이유를 받고 국내는 KIS로 채운다. 데스크톱 응답(쿼리 없음)은 그대로. 키·종목·가격은 가짜 값.
// 시세 응답 캐시(5초)가 테스트끼리 섞이지 않게 테스트마다 다른 종목코드를 쓴다.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let toss: 'ok' | 'ip' | 'evicted' | 'down' = 'ok';
/** KIS 상태 — 토큰 발급 실패 / 네트워크 끊김 / 시세 호출의 네트워크 끊김 / 첫 종목만 업무 오류. */
let kis: 'ok' | 'token' | 'offline' | 'quoteOffline' | 'badSymbol' = 'ok';
let calls: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL) => {
  const u = new URL(String(url));
  const isKis = u.hostname.includes('koreainvestment');
  calls.push(`${isKis ? 'kis' : 'toss'}:${u.pathname}`);
  if (isKis) {
    if (kis === 'offline') throw new TypeError('fetch failed');
    if (kis === 'token' && u.pathname.includes('token')) return json({ error_code: 'EGW00133', error_description: '접근토큰 발급 잠시 후 다시 시도하세요(1분당 1회)' }, 403);
    if (u.pathname.includes('token')) return json({ access_token: 'k', token_type: 'Bearer', expires_in: 86400 });
    if (kis === 'quoteOffline') throw new TypeError('fetch failed');
    if (kis === 'badSymbol' && u.searchParams.get('FID_INPUT_ISCD')?.endsWith('0')) return json({ rt_cd: '1', msg_cd: 'OPSQ0002', msg1: '없는 종목' });
    return json({ rt_cd: '0', output: { stck_prpr: '1100', stck_sdpr: '1000' } });
  }
  if (u.pathname === '/oauth2/token') return json({ access_token: 'tok', token_type: 'Bearer', expires_in: 86400 });
  if (toss === 'ip') return json({ error: { code: 'ip-not-allowed', message: 'IP address not allowed' } }, 403);
  if (toss === 'evicted') return json({ error: { code: 'invalid-token', message: 'invalid token' } }, 401);
  if (toss === 'down') return json({ error: { code: 'internal', message: 'down' } }, 500);
  if (u.pathname === '/api/v1/prices') {
    return json({ result: (u.searchParams.get('symbols') ?? '').split(',').map((symbol) => ({ symbol, lastPrice: '1200', currency: 'KRW', timestamp: '2026-12-30T01:00:00Z' })) });
  }
  return json({ result: { candles: [] } });
}) as typeof fetch;

const realConsoleError = console.error;
console.error = () => {};
const desktop = platform();
after(() => {
  globalThis.fetch = realFetch;
  console.error = realConsoleError;
  setPlatform(desktop);
});

beforeEach(async () => {
  toss = 'ok';
  kis = 'ok';
  setPlatform(createMemoryPlatform());
  await invalidateBrokerTokens('toss');
  await invalidateBrokerTokens('kis');
  calls = [];
});

const entry = (symbol: string, currency = 'KRW') => ({ symbol, name: `가짜 ${symbol}`, market: null, currency, addedAt: '2026-01-02T00:00:00.000Z' });
const keys = {
  toss: () => platform().credentials.set('toss', { clientId: 'FAKE', clientSecret: 'FAKE' }),
  kis: () => platform().credentials.set('kis', { appKey: 'FAKE', appSecret: 'FAKE', accountNumber: '12345678', productCode: '01' }),
};

async function get(query: string) {
  const m = matchRoute(watchlistRoutes, 'GET', '/watchlist')!;
  return m.route.handler({ params: {}, query: parseQuery(query), body: undefined });
}
type Quotes = { entries: Array<{ lastPrice: number | null; changeRate: number | null }>; tossError: { error?: string; detail?: string; code?: string } | null };
const quotes = async () => (await get('?quotes=1')).json as Quotes;
const tossPriceCalls = () => calls.filter((c) => c === 'toss:/api/v1/prices').length;
const tossDataCalls = () => calls.filter((c) => c.startsWith('toss:/api/')).length;

test('휴대폰 시세: 정상이면 tossError는 null, 목록이 비어도 같은 모양', async () => {
  assert.deepEqual((await get('?quotes=1')).json, { entries: [], tossError: null });
  await keys.toss();
  replaceAllWatchlist([entry('100001')]);
  const r = await quotes();
  assert.equal(r.entries[0].lastPrice, 1200);
  assert.equal(r.tossError, null);
});

test('토스가 허용 IP 밖이라 실패: 이유를 돌려주고, KIS 키가 없으면 현재가는 null(0이 아니다)', async () => {
  await keys.toss();
  replaceAllWatchlist([entry('100002')]);
  toss = 'ip';
  const r = await quotes();
  assert.deepEqual([r.entries[0].lastPrice, r.entries[0].changeRate], [null, null]);
  assert.match(`${r.tossError?.error} ${r.tossError?.detail}`, /ip-not-allowed|IP address not allowed/);
  assert.equal(r.tossError?.code, undefined);
});

test('토스 실패 + KIS 키: 국내는 KIS 현재가·등락률, 해외는 null — 토스는 실패한 한 번 말고 더 부르지 않는다', async () => {
  await keys.toss();
  await keys.kis();
  replaceAllWatchlist([entry('100003'), entry('FAKEA', 'USD')]);
  toss = 'ip';
  const r = await quotes();
  assert.equal(r.entries[0].lastPrice, 1100);
  assert.ok(Math.abs(r.entries[0].changeRate! - 0.1) < 1e-9);
  assert.deepEqual([r.entries[1].lastPrice, r.entries[1].changeRate], [null, null]);
  assert.ok(r.tossError);
  assert.equal(tossDataCalls(), 1);
});

test('밀려남: 200에 BROKER_TOKEN_REVOKED를 싣고 토큰을 다시 받지 않는다 — KIS 키가 있으면 국내 시세는 온다', async () => {
  await keys.toss();
  replaceAllWatchlist([entry('100004')]);
  await quotes(); // 토큰을 받아 정상 조회
  replaceAllWatchlist([entry('100005')]);
  toss = 'evicted';
  const issued = calls.filter((c) => c === 'toss:/oauth2/token').length;
  const first = await get('?quotes=1');
  assert.equal(first.status, 200);
  assert.equal((first.json as Quotes).tossError?.code, 'BROKER_TOKEN_REVOKED');
  await keys.kis();
  const second = await quotes();
  assert.equal(second.tossError?.code, 'BROKER_TOKEN_REVOKED');
  assert.equal(second.entries[0].lastPrice, 1100);
  assert.equal(calls.filter((c) => c === 'toss:/oauth2/token').length, issued);
});

test('KIS 키만: 국내는 현재가와 등락률, 토스 오류는 없다', async () => {
  await keys.kis();
  replaceAllWatchlist([entry('100006')]);
  const r = await quotes();
  assert.equal(r.entries[0].lastPrice, 1100);
  assert.ok(Math.abs(r.entries[0].changeRate! - 0.1) < 1e-9);
  assert.equal(r.tossError, null);
  assert.equal(calls.filter((c) => c.startsWith('toss:')).length, 0);
});

test('데스크톱 응답은 그대로: 토스가 실패하거나 밀려나도 배열 200, KIS로 대신하지 않는다', async () => {
  await keys.toss();
  await keys.kis();
  for (const [mode, symbol] of [['down', '100007'], ['ip', '100008'], ['evicted', '100009']] as const) {
    toss = mode;
    replaceAllWatchlist([entry(symbol)]);
    const r = await get('');
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, [{ ...entry(symbol), lastPrice: null, changeRate: null }], mode);
  }
  assert.ok(tossPriceCalls() > 0);
});

const many = (from: number) => Array.from({ length: 5 }, (_, i) => entry(String(from + i)));
const kisTokenCalls = () => calls.filter((c) => c === 'kis:/oauth2/tokenP').length;
const kisQuoteCalls = () => calls.filter((c) => c.includes('inquire-price')).length;

test('KIS가 통째로 안 되면 첫 종목에서 멈춘다 — 종목마다 토큰 발급을 되풀이하지 않는다', async () => {
  await keys.toss();
  await keys.kis();
  toss = 'ip';
  for (const [mode, from] of [['token', 200010], ['offline', 200020]] as const) {
    kis = mode;
    calls = [];
    replaceAllWatchlist(many(from));
    const r = await quotes();
    assert.ok(r.entries.every((e) => e.lastPrice === null));
    assert.equal(kisTokenCalls(), 1, mode);
    assert.equal(kisQuoteCalls(), 0, mode);
  }
  kis = 'quoteOffline'; // 토큰은 받았는데 시세 호출이 끊김
  calls = [];
  replaceAllWatchlist(many(200030));
  await quotes();
  assert.deepEqual([kisTokenCalls(), kisQuoteCalls()], [1, 1]);
});

test('토스는 되고 KIS만 안 될 때도 등락률 기준가를 첫 종목에서 멈춘다 — 현재가는 토스로 다 나온다', async () => {
  await keys.toss();
  await keys.kis();
  kis = 'offline';
  replaceAllWatchlist(many(200040));
  const r = await quotes();
  assert.ok(r.entries.every((e) => e.lastPrice === 1200));
  assert.equal(kisTokenCalls(), 1);
});

test('한 종목만의 KIS 업무 오류는 그 종목만 비우고 계속한다', async () => {
  await keys.kis();
  kis = 'badSymbol';
  replaceAllWatchlist(many(200050));
  const r = await quotes();
  assert.deepEqual(r.entries.map((e) => e.lastPrice), [null, 1100, 1100, 1100, 1100]);
  assert.ok(r.entries.slice(1).every((e) => e.changeRate !== null));
});

test('영문이 섞인 국내 종목코드(0005A0 꼴)도 KIS로 받는다 — 휴대폰·데스크톱 모두. 해외 심볼은 부르지 않는다', async () => {
  await keys.kis();
  replaceAllWatchlist([entry('0005A0'), entry('FAKEAB', 'USD')]);
  const r = await quotes();
  assert.deepEqual(r.entries.map((e) => e.lastPrice), [1100, null]);
  assert.ok(Math.abs(r.entries[0].changeRate! - 0.1) < 1e-9);
  assert.equal(kisQuoteCalls(), 2); // 0005A0의 현재가와 기준가뿐
  const desktopRows = (await get('')).json as Quotes['entries'];
  assert.deepEqual(desktopRows.map((e) => e.lastPrice), [1100, null]);
});

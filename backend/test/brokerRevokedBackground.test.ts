import { resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { BrokerTokenRevokedError, invalidateBrokerTokens } from '@ultracat/korea-broker-api';
import { setCredentialFields } from '../src/credentials';
import { checkNewWarnings, checkTargetPrices, maybeBackgroundDividendSync, setNotifier } from '../src/alerts';
import { toErrorReply } from '../src/core/errors';
import { invalidateTokensFor } from '../src/brokerIds';
import { syncAllDividends } from '../src/dividendSyncAll';
import { clearBrokerRevokedNotice } from '../src/brokerRevokedNotice';
import { replaceAllHoldings } from '../src/db/holdingsStore';
import { updatePlanner } from '../src/db/planner';
import { upsertWatchlistEntry } from '../src/db/watchlist';

// 창 없이 트레이에만 있을 때 토스 토큰이 다른 기기에 밀려나면 백그라운드 확인(목표가·매수 유의사항·배당 동기화)이 스스로 "연결 끊김"을
// 알려야 한다 — 화면 요청(라우트)이 없으니 core/errors.ts의 409 경로가 돌지 않는다. 키·종목·값은 가짜다.

const REVOKED = ['연결 끊김 — 토스증권', '다른 기기에서 사용 중이라 토스증권 연결이 끊어졌습니다.'];
const MONDAY_10 = Date.parse('2026-12-28T10:00:00+09:00');

let issued = 0;
let tossValid: string | null = null;
let kisPriceCalls: string[] = [];
let notices: string[][] = [];
/** 있으면 KIS 응답(현재가 제외)을 이 Promise가 풀릴 때까지 붙잡는다 — 다른 증권사 동기화가 아직 도는 상황. */
let kisHold: Promise<void> | null = null;
/** 종목 → 가짜 매수 유의사항 유형. */
let warnings: Record<string, string[]> = {};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  if (u.hostname.includes('koreainvestment')) {
    if (u.pathname === '/oauth2/tokenP') return json({ access_token: 'kis-token', token_type: 'Bearer', expires_in: 86400 });
    if (u.pathname.endsWith('/inquire-price')) {
      kisPriceCalls.push(u.searchParams.get('FID_INPUT_ISCD') ?? '');
      return json({ rt_cd: '0', msg_cd: 'OK', msg1: '', output: { stck_prpr: '100' } });
    }
    if (kisHold) await kisHold;
    return json({ rt_cd: '1', msg_cd: 'X', msg1: 'no handler' }, 500);
  }
  if (u.pathname === '/oauth2/token') {
    tossValid = `tok-${++issued}`;
    return json({ access_token: tossValid, token_type: 'Bearer', expires_in: 86400 });
  }
  if ((init?.headers as Record<string, string> | undefined)?.Authorization !== `Bearer ${tossValid}`) return json({ error: 'invalid token' }, 401);
  if (u.pathname === '/api/v1/prices') {
    const symbols = (u.searchParams.get('symbols') ?? '').split(',');
    return json({ result: symbols.map((symbol) => ({ symbol, lastPrice: '10', currency: 'KRW', timestamp: '2026-12-24T01:00:00Z' })) });
  }
  const warned = /^\/api\/v1\/stocks\/(\w+)\/warnings$/.exec(u.pathname);
  if (warned) return json({ result: (warnings[warned[1]] ?? []).map((warningType) => ({ warningType, startDate: '2026-01-01', endDate: null })) });
  return json({ result: [] });
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

/** 관심종목에 넣고 그 종목의 목표가만 둔다 — 관심종목에 없는 목표가는 알리지 않는다. */
function watchTarget(t: { symbol: string; above: number; below: null }): void {
  upsertWatchlistEntry({ symbol: t.symbol, name: t.symbol, market: null, currency: null, addedPrice: null });
  updatePlanner({ watchTargets: [t] });
}

let seq = 0;
/** 토큰을 하나 받은 뒤 휴대폰이 같은 키로 새로 발급한 것처럼 만든다. */
async function pushedOut(): Promise<number> {
  watchTarget({ symbol: '000010', above: 1000, below: null });
  await checkTargetPrices(MONDAY_10);
  assert.deepEqual(notices, [], '연결돼 있는 동안은 조용하다');
  tossValid = 'other-device-token';
  return issued;
}

beforeEach(async () => {
  resetDataDir();
  notices = [];
  kisPriceCalls = [];
  kisHold = null;
  warnings = {};
  setNotifier((title, body) => notices.push([title, body]));
  await setCredentialFields('toss', { clientId: `client-${++seq}`, clientSecret: 'secret' });
  await invalidateBrokerTokens('toss');
  clearBrokerRevokedNotice('toss');
});

test('목표가 확인 중 밀려나면 연결 끊김을 한 번 알린다 — 다시 발급하지 않는다', async () => {
  const before = await pushedOut();
  watchTarget({ symbol: '000020', above: 50, below: null });
  assert.equal(await checkTargetPrices(MONDAY_10), 0);
  assert.equal(await checkTargetPrices(MONDAY_10 + 300_000), 0);
  assert.deepEqual(notices, [REVOKED]);
  assert.equal(issued, before);
});

test('배당 백그라운드 동기화 중 밀려나도 알린다', async () => {
  const before = await pushedOut();
  assert.equal(await maybeBackgroundDividendSync(MONDAY_10), true);
  assert.deepEqual(notices, [REVOKED]);
  assert.equal(issued, before);
});

test('매수 유의사항 확인 중 밀려나도 알린다 — 여러 종목이어도 한 번', async () => {
  const before = await pushedOut();
  replaceAllHoldings(
    ['000031', '000032'].map((symbol) => ({ broker: 'samsung' as const, accountId: '123-45-678901', symbol, name: '가짜', quantity: 1, averagePurchasePrice: 1 })),
    () => false
  );
  assert.equal(await checkNewWarnings(), 0);
  assert.deepEqual(notices, [REVOKED]);
  assert.equal(issued, before);
});

test('화면 요청과 백그라운드가 합쳐서 한 번 — 다시 연결하고 또 밀려나면 다시 한 번', async () => {
  await pushedOut();
  await maybeBackgroundDividendSync(MONDAY_10);
  assert.equal(toErrorReply(new BrokerTokenRevokedError('toss')).status, 409);
  await checkTargetPrices(MONDAY_10);
  assert.equal(notices.length, 1);
  clearBrokerRevokedNotice('toss');
  assert.equal(toErrorReply(new BrokerTokenRevokedError('toss')).status, 409);
  await checkTargetPrices(MONDAY_10);
  assert.equal(notices.length, 2, '라우트가 먼저 알렸으면 백그라운드는 다시 알리지 않는다');
});

test('밀려난 동안 국내 목표가는 한국투자증권 시세로 확인한다(해외는 못 한다)', async () => {
  await setCredentialFields('kis', { appKey: `kis-${seq}`, appSecret: 'secret', accountNumber: '12345678', accountProductCode: '01' });
  await pushedOut();
  assert.deepEqual(kisPriceCalls, [], '토스가 되는 동안은 KIS를 부르지 않는다');
  watchTarget({ symbol: '000040', above: 50, below: null });
  assert.equal(await checkTargetPrices(MONDAY_10), 1);
  assert.deepEqual(kisPriceCalls, ['000040']);
  assert.deepEqual(notices.map((n) => n[0]), ['연결 끊김 — 토스증권', '목표가 도달 — 000040']);
});

test('다른 증권사 동기화가 끝나기 전에 다시 연결하면 뒤늦은 알림이 없고, 그다음 끊김은 다시 알린다', { timeout: 20_000 }, async () => {
  await setCredentialFields('kis', { appKey: `kis-${seq}`, appSecret: 'secret', accountNumber: '12345678', accountProductCode: '01' });
  await pushedOut();
  let release = () => {};
  kisHold = new Promise<void>((r) => (release = r));
  const sync = syncAllDividends();
  try {
    for (let i = 0; i < 200 && notices.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(notices, [REVOKED], '토스가 실패한 순간 알린다 — KIS를 기다리지 않는다');
    invalidateTokensFor('toss'); // KIS가 도는 동안 "다시 연결"
  } finally {
    release();
  }
  const { errors } = await sync;
  assert.ok(errors.some((e) => e.broker === 'toss'));
  assert.equal(notices.length, 1, '다시 연결한 뒤 옛 끊김을 알리지 않는다');

  watchTarget({ symbol: '000050', above: 1000, below: null });
  await checkTargetPrices(MONDAY_10); // 새 토큰으로 연결
  tossValid = 'other-device-token-2';
  watchTarget({ symbol: '000051', above: 1000, below: null });
  await checkTargetPrices(MONDAY_10);
  assert.deepEqual(notices, [REVOKED, REVOKED], '두 번째 끊김도 알린다');
});

test('첫 유의사항 확인이 전부 실패하면 "처음은 기록만"이 끝나지 않는다 — 다시 연결한 뒤 원래 있던 것을 새것으로 알리지 않는다', async () => {
  const hold = (...symbols: string[]) =>
    replaceAllHoldings(symbols.map((symbol) => ({ broker: 'samsung' as const, accountId: '123-45-678901', symbol, name: '가짜', quantity: 1, averagePurchasePrice: 1 })), () => false);
  hold('000061');
  warnings = { '000061': ['INVESTMENT_WARNING'] };
  await pushedOut();
  assert.equal(await checkNewWarnings(), 0);
  invalidateTokensFor('toss');
  assert.equal(await checkNewWarnings(), 0, '이번이 사실상 첫 확인 — 기록만');
  hold('000061', '000062');
  warnings['000062'] = ['OVERHEATED'];
  assert.equal(await checkNewWarnings(), 1, '그 뒤 새로 붙은 것은 알린다');
});

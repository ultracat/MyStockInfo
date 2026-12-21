import { resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { invalidateBrokerTokens } from '@ultracat/korea-broker-api';
import { setCredentialFields } from '../src/credentials';
import { setNotifier } from '../src/alerts';
import { clearBrokerRevokedNotice } from '../src/brokerRevokedNotice';
import { createApp } from '../src/server';

// 토스 "다른 기기에 밀려남"(brokerSetup.ts의 tokenRevocation: { toss: 'throw' }) — 만료 전 토큰이 401을 받으면 다시 발급하지 않고
// 409 + code BROKER_TOKEN_REVOKED로 응답하고 OS 알림은 다시 연결 전까지 한 번만. 다시 연결(POST /api/accounts/toss/reconnect)이 푼다.
// 토큰 관리자의 정책 자체는 brokers/test/tokenManager.test.ts. 계좌·값은 가짜다.

const ACCOUNT = '1';
const TOKEN = 'test-token';

let issued = 0;
/** 가짜 토스가 지금 받아 주는 토큰 — 테스트가 바꾸면 "다른 기기가 같은 키로 새로 발급"한 것과 같다. */
let tossValid: string | null = null;
let notices: Array<{ title: string; body: string }> = [];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const price = (krw: string) => ({ krw, usd: null });

// 앱 서버(127.0.0.1)는 진짜 fetch로, 토스(그 밖)는 가짜 응답으로 — 바깥으로는 나가지 않는다.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  if (u.hostname === '127.0.0.1') return realFetch(url, init);
  if (u.pathname === '/oauth2/token') {
    tossValid = `tok-${++issued}`;
    return json({ access_token: tossValid, token_type: 'Bearer', expires_in: 86400 });
  }
  const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
  if (auth !== `Bearer ${tossValid}`) return json({ error: 'invalid token' }, 401);
  if (u.pathname === '/api/v1/holdings') {
    return json({
      result: {
        totalPurchaseAmount: price('0'),
        marketValue: { amount: price('0'), amountAfterCost: price('0') },
        profitLoss: { amount: price('0'), amountAfterCost: price('0'), rate: '0', rateAfterCost: '0' },
        dailyProfitLoss: { amount: price('0'), rate: '0' },
        items: [],
      },
    });
  }
  if (u.pathname === '/api/v1/buying-power') return json({ result: { cashBuyingPower: '0', currency: u.searchParams.get('currency') } });
  return json({ error: `no handler ${u.pathname}` }, 404);
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const server = createApp({ apiToken: TOKEN }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { Authorization: `Bearer ${TOKEN}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : null };
  } finally {
    server.close();
  }
}

// 캐시(보유 30초)에 가리지 않게 매번 새로 조회한다.
const getHoldings = () => call('GET', `/api/holdings/toss/${ACCOUNT}?refresh=true`);

/** 정상 조회로 토큰을 하나 받은 뒤, 다른 기기가 같은 키로 새로 발급한 것처럼 지금 토큰을 무효로 만든다. */
async function connectThenGetPushedOut(): Promise<void> {
  const ok = await getHoldings();
  assert.equal(ok.status, 200);
  tossValid = 'other-device-token';
}

let keySeq = 0;
let currentKey: Record<string, string> = {};
beforeEach(async () => {
  resetDataDir();
  notices = [];
  setNotifier((title, body) => notices.push({ title, body }));
  currentKey = { clientId: `client-${++keySeq}`, clientSecret: 'secret' };
  await setCredentialFields('toss', currentKey);
  // 앞 테스트의 메모리 토큰·밀려남 상태·알림 기록을 버리고 새로 시작한다(토스는 저장만으로도 버리지만 그 규칙과 상관없이 확실히).
  await invalidateBrokerTokens('toss');
  clearBrokerRevokedNotice('toss');
});

test('밀려나면 409와 code — 다시 발급하지 않는다', async () => {
  await connectThenGetPushedOut();
  const issuedBefore = issued;

  const r = await getHoldings();

  assert.equal(r.status, 409);
  assert.equal(r.body?.code, 'BROKER_TOKEN_REVOKED');
  assert.equal(r.body?.broker, 'toss');
  assert.equal(r.body?.error, '다른 기기에서 사용 중이라 토스증권 연결이 끊어졌습니다.');
  assert.equal(issued, issuedBefore, '/oauth2/token을 다시 부르지 않는다(다른 기기의 토큰을 죽이지 않게)');
  assert.equal(notices.length, 1, 'OS 알림 한 번');
});

test('알림은 한 번 — 밀려난 뒤 조회가 이어져도 다시 연결 전까지 OS 알림 1회', async () => {
  await connectThenGetPushedOut();

  for (let i = 0; i < 3; i++) assert.equal((await getHoldings()).status, 409);

  assert.deepEqual(notices, [{ title: '연결 끊김 — 토스증권', body: '다른 기기에서 사용 중이라 토스증권 연결이 끊어졌습니다.' }]);
});

test('다시 연결 — 204, 다음 조회는 새 토큰으로 200, 그 뒤 또 밀려나면 알림이 다시 1회', async () => {
  await connectThenGetPushedOut();
  assert.equal((await getHoldings()).status, 409);
  const issuedBefore = issued;

  const re = await call('POST', '/api/accounts/toss/reconnect');
  assert.equal(re.status, 204);

  const after = await getHoldings();
  assert.equal(after.status, 200);
  assert.equal(issued, issuedBefore + 1, '다시 연결 뒤 한 번 새로 발급');
  assert.equal(notices.length, 1);

  tossValid = 'other-device-token-2';
  assert.equal((await getHoldings()).status, 409);
  assert.equal((await getHoldings()).status, 409);
  assert.equal(notices.length, 2, '다시 연결로 알림 기록도 풀려서 새로 밀려나면 또 한 번 알린다');
});

test('키를 새로 저장해도 풀린다 — 새 키로 바로 연결되고, 또 밀려나면 알림이 다시 1회', async () => {
  await connectThenGetPushedOut();
  assert.equal((await getHoldings()).status, 409);
  assert.equal(notices.length, 1);

  const saved = await call('POST', '/api/settings/credentials/toss', { fields: { clientId: 'client-new', clientSecret: 'secret-new' } });
  assert.equal(saved.status, 204);
  assert.equal((await getHoldings()).status, 200, '키 저장이 밀려남을 푼다(invalidateBrokerTokens)');

  tossValid = 'other-device-token-3';
  assert.equal((await getHoldings()).status, 409);
  assert.equal(notices.length, 2, '키 저장이 "알림 한 번" 기록도 지운다');
});

test('같은 키를 다시 저장해도 풀린다(토스만) — 바로 연결되고, 또 밀려나면 알림이 다시 1회', async () => {
  await connectThenGetPushedOut();
  assert.equal((await getHoldings()).status, 409);
  assert.equal(notices.length, 1);

  const saved = await call('POST', '/api/settings/credentials/toss', { fields: { ...currentKey } });
  assert.equal(saved.status, 204);
  assert.equal((await getHoldings()).status, 200, '바뀐 값이 없어도 토스는 저장하면 토큰·밀려남을 버린다(credentials.ts)');

  tossValid = 'other-device-token-4';
  assert.equal((await getHoldings()).status, 409);
  assert.equal(notices.length, 2, '같은 키 저장도 "알림 한 번" 기록을 지운다');
});

test('모르는 증권사 다시 연결은 400', async () => {
  const r = await call('POST', '/api/accounts/nope/reconnect');
  assert.equal(r.status, 400);
  const csvOnly = await call('POST', '/api/accounts/samsung/reconnect');
  assert.equal(csvOnly.status, 400, 'CSV 전용 증권사는 연결이 없다');
});

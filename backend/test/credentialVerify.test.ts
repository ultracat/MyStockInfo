import { resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { invalidateBrokerTokens } from '@ultracat/korea-broker-api';
import { matchRoute, type CoreReply } from '../src/core/http';
import { marketSettingsRoutes } from '../src/core/routes/marketSettings';
import { hasCredential, setCredentialFields } from '../src/credentials';

// 키를 저장한 뒤의 연결 확인(POST /settings/credentials/:broker/verify) — 가짜 증권사 서버. 토큰은 한 번만 받아야 한다
// (한국투자증권 1분에 한 번, NH는 발급마다 알림, 토스는 키 하나에 토큰 하나). 키·계좌는 모두 가짜.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let calls: string[] = [];
let rejectToken = false;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL) => {
  const { pathname } = new URL(String(url));
  calls.push(pathname);
  if (pathname.startsWith('/oauth2/token')) {
    if (rejectToken) return json({ error_code: 'EGW00103', error_description: '유효하지 않은 AppKey입니다.' }, 403);
    return json({ access_token: 'tok', token_type: 'Bearer', expires_in: 86400 });
  }
  if (pathname === '/api/v1/accounts') return json({ result: [1, 2].map((n) => ({ accountSeq: n, accountNo: `123-45-67890${n}`, accountType: 'GENERAL' })) });
  if (pathname.endsWith('/inquire-balance') && pathname.includes('domestic')) {
    return json({ rt_cd: '0', msg_cd: 'KIOK0000', output1: [], output2: [{ pchs_amt_smtl_amt: '0', evlu_amt_smtl_amt: '0', evlu_pfls_smtl_amt: '0' }] });
  }
  if (pathname === '/api/v1/trading/kr-stock/inquiry/balance') return json({ rsp_cd: '00000', rsp_msg: '', Out: {}, Out1: [] });
  return json({ rt_cd: '1', msg_cd: 'FAKE', msg1: '가짜 서버에 없는 조회' }, 400);
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));
const realError = console.error;
const realWarn = console.warn;
console.error = console.warn = () => {};
process.on('exit', () => Object.assign(console, { error: realError, warn: realWarn }));

const KIS = { appKey: 'fake-app', appSecret: 'fake-secret', accountNumber: '12345678', accountProductCode: '01' };
const DB = { appKey: 'fake-app', appSecret: 'fake-secret', accountNumber: '123-45-678901' };
const TOSS = { clientId: 'fake-id', clientSecret: 'fake-secret' };
const tokenCalls = () => calls.filter((p) => p.startsWith('/oauth2/token')).length;

async function verify(broker: string): Promise<CoreReply> {
  const m = matchRoute(marketSettingsRoutes, 'POST', `/settings/credentials/${broker}/verify`);
  assert.ok(m);
  return m.route.handler({ params: m.params, query: {}, body: undefined });
}

beforeEach(async () => {
  resetDataDir();
  for (const b of ['toss', 'kis', 'db'] as const) await invalidateBrokerTokens(b);
  calls = [];
  rejectToken = false;
});

test('토스: 계좌 목록을 한 번 조회해 계좌 수를 준다 — 토큰 한 번', async () => {
  await setCredentialFields('toss', TOSS);
  assert.deepEqual(await verify('toss'), { status: 200, json: { accounts: 2 } });
  assert.equal(tokenCalls(), 1);
  assert.equal(calls.filter((p) => p === '/api/v1/accounts').length, 1);
});

test('한국투자증권: 계좌 목록은 입력값을 되돌릴 뿐이라 잔고를 조회해 확인한다 — 토큰 한 번', async () => {
  await setCredentialFields('kis', KIS);
  assert.deepEqual(await verify('kis'), { status: 200, json: { accounts: 1 } });
  assert.equal(tokenCalls(), 1);
  assert.ok(calls.some((p) => p.includes('domestic') && p.endsWith('/inquire-balance')));
});

test('DB증권: 국내 잔고 하나만 조회해 확인한다 — 토큰 한 번', async () => {
  await setCredentialFields('db', DB);
  assert.deepEqual(await verify('db'), { status: 200, json: { accounts: 1 } });
  assert.deepEqual(calls, ['/oauth2/token', '/api/v1/trading/kr-stock/inquiry/balance']);
});

for (const [broker, fields] of [['kis', KIS], ['db', DB]] as const) {
  test(`${broker} 틀린 키: 이유를 담아 실패하고, 키는 그대로 두며, 뒤늦게라도 토큰을 다시 받지 않는다`, async () => {
    rejectToken = true;
    await setCredentialFields(broker, fields);
    const r = await verify(broker);
    assert.ok(r.status >= 400, String(r.status));
    assert.match((r.json as { error: string }).error, /.+/);
    // 속도 제한에 밀린 다른 요청이 있으면 응답 뒤에 토큰을 또 부른다 — 그것까지 센다.
    await new Promise((done) => setTimeout(done, 2000));
    assert.equal(tokenCalls(), 1);
    assert.equal(hasCredential(broker), true);
  });
}

test('키가 없으면 409, CSV 전용·모르는 증권사는 400 — 증권사를 부르지 않는다', async () => {
  assert.equal((await verify('toss')).status, 409);
  assert.equal((await verify('samsung')).status, 400);
  assert.equal((await verify('nope')).status, 400);
  assert.equal(calls.length, 0);
});

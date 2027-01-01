import './setup';
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { invalidateBrokerTokens } from '@ultracat/korea-broker-api';
import { matchRoute, parseQuery, type CoreReply } from '../src/core/http';
import { platform, setPlatform } from '../src/core/platform';
import { createMemoryPlatform } from '../src/core/memoryPlatform';
import { brokerRoutes } from '../src/core/routes/brokers';
import { knownAccountIds } from '../src/knownAccounts';

// 모바일 5단계 Task 6 — 증권사 라우트를 Express 없이(matchRoute + 핸들러) 메모리 Platform + 가짜 토스 fetch로 부른다.
// 응답 모양은 phase1Routes.test.ts(데스크톱 특성 테스트)와 같아야 한다. 계좌·종목·금액은 가짜 값.

const ACCOUNT_NO = '123-45-678901';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const price = (krw: string) => ({ krw, usd: null });

let tossAccounts: () => Response | Promise<Response> = () => json({ result: [{ accountSeq: 1, accountNo: ACCOUNT_NO, accountType: 'GENERAL' }] });
let tossHoldings: () => Response = () => json({ error: 'no handler' }, 404);
let kisComponents: (symbol: string) => Response = () => json({ error: 'no handler' }, 404);
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL) => {
  const u = new URL(String(url));
  if (u.pathname === '/oauth2/token') return json({ access_token: 'tok', token_type: 'Bearer', expires_in: 86400 });
  if (u.pathname === '/api/v1/accounts') return tossAccounts();
  if (u.pathname === '/api/v1/holdings') return tossHoldings();
  if (u.pathname === '/api/v1/buying-power') return json({ result: { cashBuyingPower: '1000', currency: u.searchParams.get('currency') } });
  if (u.pathname === '/oauth2/tokenP') return json({ access_token: 'kis-tok', token_type: 'Bearer', expires_in: 86400 });
  if (u.pathname.endsWith('/inquire-component-stock-price')) return kisComponents(u.searchParams.get('FID_INPUT_ISCD')!);
  return json({ error: `no handler ${u.pathname}` }, 404);
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

// 실패 경로(502)를 일부러 타므로 서버 쪽 오류 로그는 조용히 한다.
const realConsoleError = console.error;
console.error = () => {};

const desktop = platform();
beforeEach(async () => {
  setPlatform(createMemoryPlatform({ credentials: { toss: { clientId: 'fake-id', clientSecret: 'fake-secret' } } }));
  await invalidateBrokerTokens('toss');
  tossHoldings = () => json({ error: 'no handler' }, 404);
});
after(() => {
  setPlatform(desktop);
  console.error = realConsoleError;
});

/** '/api' 아래 경로(쿼리 포함)를 표에서 찾아 부른다 — 모바일 라우터가 할 일과 같다. 쿼리는 문자열만(반복 키는 undefined). */
async function call(method: string, url: string, body: unknown = {}): Promise<CoreReply> {
  const m = matchRoute(brokerRoutes, method, url);
  assert.ok(m, `${method} ${url} 일치하는 코어 라우트가 있어야 한다`);
  return m.route.handler({ params: m.params, query: parseQuery(url.includes('?') ? url.slice(url.indexOf('?')) : ''), body });
}

test('GET /holdings/toss/:accountId: Express 없이 보유 조회 + 메모리 저장소에 write-through', async () => {
  // 팔아서 사라진 종목(가짜) — 조회 결과(0건)로 교체돼야 한다. 다른 계좌 행은 그대로.
  const stale = { broker: 'toss', accountId: '1', symbol: '000001', name: '가짜전자', market: 'KR', currency: 'KRW', quantity: 1 };
  const other = { ...stale, broker: 'samsung', accountId: '987-65-432109' };
  platform().store<unknown[]>('holdings.json', []).write([stale, other]);
  tossHoldings = () =>
    json({
      result: {
        totalPurchaseAmount: price('300'),
        marketValue: { amount: price('360'), amountAfterCost: price('359') },
        profitLoss: { amount: price('60'), amountAfterCost: price('59'), rate: '0.2', rateAfterCost: '0.19' },
        dailyProfitLoss: { amount: price('5'), rate: '0.01' },
        items: [],
      },
    });
  assert.deepEqual(await call('GET', '/holdings/toss/1?refresh=true'), {
    status: 200,
    json: {
      broker: 'toss',
      accountId: '1',
      totalPurchaseAmountKrw: 300,
      totalPurchaseAmountUsd: null,
      totalMarketValueKrw: 359,
      totalMarketValueUsd: null,
      totalProfitLossKrw: 59,
      totalProfitLossUsd: null,
      profitLossRate: 0.19,
      cashBalanceKrw: 1000,
      cashBalanceUsd: 1000,
      positions: [],
    },
  });
  // write-through가 데스크톱 파일이 아니라 지금 Platform의 저장소로 갔다.
  assert.deepEqual(platform().store<unknown[]>('holdings.json', []).read(), [other]);
});

test('증권사 500 → toErrorReply 502(본문 긴 숫자열 가림), 키 없으면 409, 모르는 증권사 500', async () => {
  tossHoldings = () => json({ error: 'boom 12345678901' }, 500);
  assert.deepEqual(await call('GET', '/holdings/toss/1?refresh=true'), {
    status: 502,
    json: { error: '토스증권 API 호출 실패: /api/v1/holdings', detail: '{"error":"boom ###########"}' },
  });
  assert.deepEqual(await call('GET', '/holdings/nope/1'), { status: 500, json: { error: '지원하지 않는 증권사입니다: nope' } });

  setPlatform(createMemoryPlatform());
  assert.deepEqual(await call('GET', '/holdings/toss/1'), { status: 409, json: { error: '토스증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await call('GET', '/accounts/toss'), { status: 409, json: { error: '토스증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await call('GET', '/toss/cash-flows'), { status: 409, json: { error: '토스증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await call('GET', '/nh/cash-flows'), { status: 409, json: { error: 'NH투자증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await call('GET', '/kiwoom/cash-flows'), { status: 409, json: { error: '키움증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await call('GET', '/kis/etf-lookthrough?symbols=000001'), { status: 409, json: { error: '한국투자증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await call('POST', '/kb/sync-holdings'), { status: 409, json: { error: 'KB증권 API 키가 설정되지 않았습니다.' } });
});

test('ETF 구성: 받지 못한 종목은 failed로, 구성이 없는 주식은 어느 쪽에도 없다', async () => {
  setPlatform(createMemoryPlatform({ credentials: { kis: { appKey: 'fake', appSecret: 'fake', accountNumber: '12345678-01' } } }));
  await invalidateBrokerTokens('kis');
  const row = { stck_shrn_iscd: '000099', hts_kor_isnm: '가짜전자', etf_cnfg_issu_rlim: '20.5' };
  kisComponents = (s) => (s === '000083' ? json({ rt_cd: '1', msg1: '가짜 오류' }, 400) : json({ rt_cd: '0', output1: {}, output2: s === '000081' ? [row] : [] }));
  assert.deepEqual(await call('GET', '/kis/etf-lookthrough?symbols=000081,000082,000083'), {
    status: 200,
    json: { etfs: { '000081': [{ symbol: '000099', name: '가짜전자', weight: 20.5 }] }, failed: ['000083'] },
  });
});

test('GET /accounts·/accounts/toss, POST reconnect — 메모리 자격증명으로', async () => {
  const list = await call('GET', '/accounts');
  assert.equal(list.status, 200);
  assert.deepEqual((list.json as Array<{ id: string; configured: boolean }>).filter((b) => b.configured).map((b) => b.id), ['toss', 'kb', 'samsung', 'mirae']);
  assert.deepEqual(await call('GET', '/accounts/toss?refresh=true'), {
    status: 200,
    json: [{ id: '1', accountNumber: ACCOUNT_NO, accountType: 'GENERAL' }],
  });
  assert.deepEqual(await call('POST', '/accounts/toss/reconnect'), { status: 204 });
  assert.deepEqual(await call('POST', '/accounts/samsung/reconnect'), { status: 400, json: { error: 'API 연동이 없는 증권사입니다: samsung' } });
});

test('계좌 목록 기억(knownAccounts): 성공한 목록만, 실패·빈 목록은 "모름", 키를 바꾸거나 지우면 잊는다', async () => {
  const normal = tossAccounts;
  const key = (id: string) => ({ clientId: id, clientSecret: 'fake-secret' });
  try {
    await platform().credentials.clear('toss');
    await platform().credentials.set('toss', key('a'));
    assert.equal(knownAccountIds('toss'), null);
    tossAccounts = () => json({ error: 'boom' }, 400);
    assert.notEqual((await call('GET', '/accounts/toss?refresh=true')).status, 200);
    assert.equal(knownAccountIds('toss'), null);
    tossAccounts = () => json({ result: [] });
    assert.equal((await call('GET', '/accounts/toss?refresh=true')).status, 200);
    assert.equal(knownAccountIds('toss'), null, '빈 목록으로는 아무것도 빼지 않는다');
    tossAccounts = normal;
    await call('GET', '/accounts/toss?refresh=true');
    assert.deepEqual([...(knownAccountIds('toss') ?? [])], ['1']);
    // 목록을 알던 중 조회가 실패해도 알던 것은 그대로(같은 키다)
    tossAccounts = () => json({ error: 'boom' }, 400);
    await call('GET', '/accounts/toss?refresh=true');
    assert.deepEqual([...(knownAccountIds('toss') ?? [])], ['1']);
    await platform().credentials.set('toss', key('b'));
    assert.equal(knownAccountIds('toss'), null);

    // 옛 키로 시작한 조회가 키를 바꾼 뒤에 끝나면 기억하지 않는다
    let started = () => {};
    const reached = new Promise<void>((r) => (started = r));
    let release = (_: Response) => {};
    tossAccounts = () => {
      started();
      return new Promise<Response>((r) => (release = r));
    };
    const late = call('GET', '/accounts/toss?refresh=true');
    await reached;
    await platform().credentials.set('toss', key('c'));
    release(normal() as Response);
    await late;
    assert.equal(knownAccountIds('toss'), null);
  } finally {
    tossAccounts = normal;
  }
});

test('보유 조회가 예수금의 마지막 값을 남기고, 계좌 목록에서 사라진 계좌의 값은 지운다', async () => {
  const now = new Date().toISOString();
  platform().store<unknown[]>('cash-balances.json', []).write([{ broker: 'toss', accountId: '77', krw: { amount: 1, fetchedAt: now }, usd: null }]);
  tossHoldings = () =>
    json({ result: { totalPurchaseAmount: price('0'), marketValue: { amount: price('0'), amountAfterCost: price('0') }, profitLoss: { amount: price('0'), amountAfterCost: price('0'), rate: '0', rateAfterCost: '0' }, dailyProfitLoss: { amount: price('0'), rate: '0' }, items: [] } });
  assert.equal((await call('GET', '/holdings/toss/1?refresh=true')).status, 200);
  assert.equal((await call('GET', '/accounts/toss?refresh=true')).status, 200);
  const rows = platform().store<{ accountId: string; krw: { amount: number } }[]>('cash-balances.json', []).read();
  assert.deepEqual(rows.map((r) => [r.accountId, r.krw.amount]), [['1', 1000]]);
});

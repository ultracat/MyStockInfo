import './setup';
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { invalidateBrokerTokens, type ApiBrokerId } from '@ultracat/korea-broker-api';
import { matchRoute, type CoreReply } from '../src/core/http';
import { platform, setPlatform, type KvStore, type Platform } from '../src/core/platform';
import { brokerRoutes } from '../src/core/routes/brokers';

// 모바일 5단계 Task 6 — 증권사 라우트를 Express 없이(matchRoute + 핸들러) 메모리 Platform + 가짜 토스 fetch로 부른다.
// 응답 모양은 phase1Routes.test.ts(데스크톱 특성 테스트)와 같아야 한다. 계좌·종목·금액은 가짜 값.

const ACCOUNT_NO = '123-45-678901';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const price = (krw: string) => ({ krw, usd: null });

let tossHoldings: () => Response = () => json({ error: 'no handler' }, 404);
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL) => {
  const u = new URL(String(url));
  if (u.pathname === '/oauth2/token') return json({ access_token: 'tok', token_type: 'Bearer', expires_in: 86400 });
  if (u.pathname === '/api/v1/accounts') return json({ result: [{ accountSeq: 1, accountNo: ACCOUNT_NO, accountType: 'GENERAL' }] });
  if (u.pathname === '/api/v1/holdings') return tossHoldings();
  if (u.pathname === '/api/v1/buying-power') return json({ result: { cashBuyingPower: '1000', currency: u.searchParams.get('currency') } });
  return json({ error: `no handler ${u.pathname}` }, 404);
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

// 실패 경로(502)를 일부러 타므로 서버 쪽 오류 로그는 조용히 한다.
const realConsoleError = console.error;
console.error = () => {};

/** 파일 대신 Map에 담는 Platform — 자격증명도 메모리(토스 키 있음/없음을 테스트가 정한다). */
function memoryPlatform(creds: Partial<Record<ApiBrokerId, Record<string, string>>>): Platform {
  const data = new Map<string, unknown>();
  return {
    store<T>(fileName: string, initial: T): KvStore<T> {
      const read = () => (data.has(fileName) ? (data.get(fileName) as T) : initial);
      const write = (v: T) => void data.set(fileName, v);
      return { read, write, update: (fn) => { const next = fn(read()); write(next); return next; } };
    },
    stockNames: { get: () => null, put: () => {} },
    credentials: {
      has: (b) => b in creds,
      list: () => Object.keys(creds) as ApiBrokerId[],
      get: async (b) => creds[b] ?? null,
      set: async () => ({ changed: false }),
      clear: async () => {},
    },
    secrets: { get: async () => null, set: async () => {} },
    notify: () => {},
  };
}

const desktop = platform();
beforeEach(async () => {
  setPlatform(memoryPlatform({ toss: { clientId: 'fake-id', clientSecret: 'fake-secret' } }));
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
  const search = new URLSearchParams(url.includes('?') ? url.slice(url.indexOf('?') + 1) : '');
  const query: Record<string, string | undefined> = {};
  for (const k of new Set(search.keys())) {
    const all = search.getAll(k);
    query[k] = all.length === 1 ? all[0] : undefined;
  }
  return m.route.handler({ params: m.params, query, body });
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

  setPlatform(memoryPlatform({}));
  assert.deepEqual(await call('GET', '/holdings/toss/1'), { status: 409, json: { error: '토스증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await call('GET', '/accounts/toss'), { status: 409, json: { error: '토스증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await call('GET', '/toss/cash-flows'), { status: 409, json: { error: '토스증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await call('GET', '/nh/cash-flows'), { status: 409, json: { error: 'NH투자증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await call('GET', '/kiwoom/cash-flows'), { status: 409, json: { error: '키움증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await call('GET', '/kis/etf-lookthrough?symbols=000001'), { status: 409, json: { error: '한국투자증권 API 키가 설정되지 않았습니다.' } });
  assert.deepEqual(await call('POST', '/kb/sync-holdings'), { status: 409, json: { error: 'KB증권 API 키가 설정되지 않았습니다.' } });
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

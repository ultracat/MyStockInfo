import { DATA_DIR, resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setCredentialFields } from '../src/credentials';
import { setNhMaxPagesForTest } from '@ultracat/korea-broker-api';
import { syncNhDividends } from '../src/dividendSync/nh';
import { listDividends } from '../src/db/dividends';

// NH 배당 동기화(앱의 로컬 저장소에 쓰는 쪽) — 브로커 쪽 HTTP 흐름·해석은 brokers/test/nhClient.test.ts.
// 가짜 서버·계좌번호는 그쪽과 같은 모양의 가짜 값이다.

const LIVE = '11111111101';
const AGENT = '22222222202';
const MOCK = '33333333303';

interface Call {
  host: string;
  path: string;
  headers: Record<string, string>;
  input: Record<string, string> | null;
  query: URLSearchParams;
}

type Reply = { status?: number; body: unknown; headers?: Record<string, string>; delayMs?: number };
type Handler = (call: Call, nth: number) => Reply;

let calls: Call[] = [];
let handlers: Record<string, Handler> = {};
let tokenSeq = 0;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const defaultHandlers = (): Record<string, Handler> => ({
  '/oauth2/token': () => ({ body: { access_token: `tok-${++tokenSeq}`, token_type: 'Bearer', expires_in: 86400 } }),
  '/n2/acctinfo': () => ({
    body: {
      rsp_cd: '00000',
      rsp_msg: '조회가 완료되었습니다.',
      Output_0: [
        { acct_no: MOCK, acct_type: '03' },
        { acct_no: LIVE, acct_type: '01' },
        { acct_no: AGENT, acct_type: '02' },
        { acct_no: '99999999999', acct_type: '09' },
      ],
    },
  }),
  '/krstock/inquiry/v1/balance': () => ({
    body: { rsp_cd: '00166', rsp_msg: '조회가 완료되었습니다.', Output_0: { dca: 1000, tot_byn_amt: 0, tot_eal_amt: 0, tot_eal_pls: 0 } },
    headers: { cts: 'END', cts_flag: 'N' },
  }),
  '/gbstock/inquiry/v1/balance': () => ({ body: { rsp_cd: '00166', rsp_msg: '조회가 완료되었습니다.', Output_0: { fc_dca: 12.5 } } }),
  '/common/inquiry/v1/totalTransaction': () => ({ body: { rsp_cd: '00000', rsp_msg: '조회할 내용이 없습니다.' } }),
  '/gbstock/inquiry/v1/dailyTransaction': () => ({ body: { rsp_cd: '00000', rsp_msg: '조회할 내용이 없습니다.' } }),
});

const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries((init?.headers ?? {}) as Record<string, string>)) headers[k.toLowerCase()] = v;
  const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : null;
  const call: Call = { host: u.host, path: u.pathname, headers, input: body?.Input_0 ?? null, query: u.searchParams };
  calls.push(call);
  const h = handlers[u.pathname];
  if (!h) return json({ error: `no handler ${u.pathname}` }, 404);
  const nth = calls.filter((c) => c.path === u.pathname).length;
  const r = h(call, nth);
  if (r.delayMs) await new Promise((resolve) => setTimeout(resolve, r.delayMs));
  return json(r.body, r.status ?? 200, r.headers);
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

let keySeq = 0;
beforeEach(async () => {
  resetDataDir();
  calls = [];
  handlers = defaultHandlers();
  await setCredentialFields('nh', { appKey: `app-key-${++keySeq}`, appSecret: 'app-secret' });
});

test('배당 동기화: 실전 계좌만 조회하고(모의투자는 moapi도 부르지 않음) 그 계좌 NH 배당을 API 내용으로 교체한다', async () => {
  handlers['/common/inquiry/v1/totalTransaction'] = (call) => ({
    body: {
      Output_0:
        call.input?.act_no === LIVE
          ? [{ trd_dt: '20260415', iem_cd: 'A005930', iem_nm: '가짜전자', sps_cd_krl_anm: '배당금입금', cur_cd: 'KRW', trd_amt: 846, tax_sum: 154 }]
          : [],
    },
  });
  handlers['/gbstock/inquiry/v1/dailyTransaction'] = () => ({
    body: { Output_0: [{ trd_dt: '20260512', iem_cd: 'AAPL', sps_cd_nm: '해외배당금입금', cur_cd_nm: 'USD', fc_trd_amt: 2.55, fc_tax_sum: 0.45 }] },
  });
  // 이전에 있던 NH 기록(다음 동기화에서 API에 없으면 지워져야 함)과 다른 증권사 기록(그대로 남아야 함)
  fs.writeFileSync(
    path.join(DATA_DIR, 'dividends.json'),
    JSON.stringify([
      { id: 'old-nh', broker: 'nh', accountId: LIVE, symbol: '000660', name: '옛기록', currency: 'KRW', amount: 1, tax: 0, paidDate: '2025-01-01', memo: null },
      { id: 'keep', broker: 'samsung', accountId: 'X', symbol: '005930', name: '삼성', currency: 'KRW', amount: 1, tax: 0, paidDate: '2025-01-01', memo: null },
    ])
  );

  const r = await syncNhDividends();
  assert.equal(r.broker, 'nh');
  assert.deepEqual([r.added, r.removed, r.total], [3, 1, 3], '일반 계좌 국내 1·해외 1 + 주문대리인 계좌 해외 1');
  assert.ok(calls.every((c) => c.host === 'api.nhplug.com:8443'), '모의투자 도메인은 부르지 않는다');
  assert.ok(!calls.some((c) => c.input?.act_no === MOCK), '모의투자 계좌는 조회하지 않는다');

  const all = listDividends();
  assert.ok(all.some((d) => d.id === 'keep'));
  assert.ok(!all.some((d) => d.id === 'old-nh'));
  const nh = all.filter((d) => d.broker === 'nh');
  assert.deepEqual(
    nh.map((d) => [d.accountId, d.symbol, d.currency, d.amount, d.tax]).sort(),
    [
      [AGENT, 'AAPL', 'USD', 2.55, 0.45],
      [LIVE, '005930', 'KRW', 846, 154],
      [LIVE, 'AAPL', 'USD', 2.55, 0.45],
    ].sort()
  );
});

test('연속조회 상한에 닿으면 조용히 끊지 않고 던진다 — 배당 동기화가 잘린 목록으로 기존 기록을 지우지 않게', async () => {
  setNhMaxPagesForTest(3);
  try {
    handlers['/common/inquiry/v1/totalTransaction'] = (_c, nth) => ({
      body: { rsp_cd: '00000', Output_0: [] },
      headers: { cts: `C${nth}`, cts_flag: 'Y' },
    });
    const before = listDividends().length;
    const result = await syncNhDividends().catch((e: unknown) => e);
    assert.ok(result instanceof Error, '동기화가 실패로 끝난다');
    assert.match((result as Error).message, /3페이지를 넘어/);
    assert.equal(listDividends().length, before, '배당 기록은 그대로');
  } finally {
    setNhMaxPagesForTest(200);
  }
});

test('배당 동기화: 0건을 받은 계좌는 계좌별로 기존 기록을 남긴다(다른 계좌에 기록이 있어도)', async () => {
  handlers['/common/inquiry/v1/totalTransaction'] = (call) => ({
    body: {
      Output_0:
        call.input?.act_no === LIVE
          ? [{ trd_dt: '20260415', iem_cd: 'A005930', iem_nm: '가짜전자', sps_cd_krl_anm: '배당금입금', cur_cd: 'KRW', trd_amt: 846, tax_sum: 154 }]
          : [],
    },
  });
  // 해외는 두 계좌 다 0건 → 주문대리인 계좌(AGENT)는 이번에 0건
  fs.writeFileSync(
    path.join(DATA_DIR, 'dividends.json'),
    JSON.stringify([
      { id: 'agent-old', broker: 'nh', accountId: AGENT, symbol: 'AAPL', name: '애플', currency: 'USD', amount: 1, tax: 0, paidDate: '2025-01-01', memo: null },
      { id: 'null-acct', broker: 'nh', accountId: null, symbol: 'MSFT', name: '마소', currency: 'USD', amount: 1, tax: 0, paidDate: '2025-01-01', memo: null },
    ])
  );

  const r = await syncNhDividends();
  assert.deepEqual([r.added, r.removed, r.total], [1, 0, 1]);
  const ids = listDividends().map((d) => d.id);
  assert.ok(ids.includes('agent-old'), '0건 계좌의 기존 기록은 남는다');
  assert.ok(ids.includes('null-acct'), '계좌가 둘 이상이면 계좌 칸이 빈 기록은 어느 계좌 것인지 몰라 남긴다');
});

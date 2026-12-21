import { resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { setCredentialFields } from '../src/credentials';
import { createApp } from '../src/server';

// `GET /api/nh/realized` — 실현손익 화면의 "NH 공식 실현손익과 비교" 카드(국내·해외)가 쓰는 응답 모양.
// 브로커 쪽 요청·해석은 brokers/test/nhClient.test.ts. 여기선 앱이 줄을 카드 모양으로 바꾸는 것과 실패 처리만 본다.
// 계좌번호·종목·금액은 가짜 값이다.

const LIVE = '11111111101';
const AGENT = '22222222202';
const MOCK = '33333333303';
const TOKEN = 'test-token';

interface Call {
  path: string;
  input: Record<string, string> | null;
}
type Reply = { status?: number; body: unknown };
type Handler = (call: Call) => Reply;

let calls: Call[] = [];
let handlers: Record<string, Handler> = {};
let tokenSeq = 0;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const defaultHandlers = (): Record<string, Handler> => ({
  '/oauth2/token': () => ({ body: { access_token: `tok-${++tokenSeq}`, token_type: 'Bearer', expires_in: 86400 } }),
  '/n2/acctinfo': () => ({
    body: {
      rsp_cd: '00000',
      Output_0: [
        { acct_no: MOCK, acct_type: '03' },
        { acct_no: LIVE, acct_type: '01' },
        { acct_no: AGENT, acct_type: '02' },
      ],
    },
  }),
});

// 앱 서버(127.0.0.1)는 진짜 fetch로, NH(그 밖)는 가짜 응답으로 — 바깥으로는 나가지 않는다.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  if (u.hostname === '127.0.0.1') return realFetch(url, init);
  const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : null;
  const call: Call = { path: u.pathname, input: body?.Input_0 ?? null };
  calls.push(call);
  const h = handlers[u.pathname];
  if (!h) return json({ error: `no handler ${u.pathname}` }, 404);
  const r = h(call);
  return json(r.body, r.status ?? 200);
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

async function getRealized(from: string, to: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const server = createApp({ apiToken: TOKEN }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/api/nh/realized?from=${from}&to=${to}`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  } finally {
    server.close();
  }
}

let keySeq = 0;
beforeEach(async () => {
  resetDataDir();
  calls = [];
  handlers = defaultHandlers();
  await setCredentialFields('nh', { appKey: `app-key-${++keySeq}`, appSecret: 'app-secret' });
});

const tradingPnl = (call: Call): Reply => {
  const overseas = call.input?.dmt_ose_dit_cd === '2';
  if (call.input?.act_no !== LIVE) return { body: { rsp_cd: '00166' } }; // 0건이면 블록이 아예 안 온다
  return {
    body: {
      rsp_cd: '00166',
      Output_0: overseas
        ? [
            { iem_cd: ' aapl ', iem_nm: '가짜애플', sll_dcp_cns_qty: 2, sll_dcp_cns_amt: 400000, byn_dcp_cns_amt: 350000, rzt_pls_amt: 30000, sll_xns_amt: 500 },
            { iem_cd: 'MSFT', iem_nm: '', sll_dcp_cns_qty: 0, rzt_pls_amt: 0 },
          ]
        : [
            { iem_cd: 'A005930', iem_nm: '가짜전자', sll_dcp_cns_qty: 3, sll_dcp_cns_amt: 360, byn_dcp_cns_amt: 300, rzt_pls_amt: 55, sll_xns_amt: 5 },
            { iem_cd: '000660', iem_nm: '가짜하이', sll_dcp_cns_qty: 0, rzt_pls_amt: 0 },
          ],
      Output_1: { dcp_sll_qty: 3, fc_rzt_pls_sum: 55 },
    },
  };
};

test('NH 공식 실현손익: 실전 계좌만, 국내·해외(미국) 종목별 줄을 카드 모양으로 — 매도 수량 0은 뺀다', async () => {
  handlers['/common/inquiry/v1/tradingPnl'] = tradingPnl;
  const r = await getRealized('2026-01-01', '2026-06-30');

  assert.equal(r.status, 200);
  assert.deepEqual(r.body.accountIds, [LIVE, AGENT], '모의투자 계좌는 빠진다');
  assert.ok(!calls.some((c) => c.input?.act_no === MOCK), '모의투자 계좌는 조회하지 않는다');
  assert.deepEqual(r.body.rows, [
    { accountId: LIVE, date: '2026-06-30', symbol: '005930', name: '가짜전자', quantity: 3, sellAmount: 360, buyAmount: 300, realized: 55, fee: 5, tax: 0 },
  ]);
  assert.deepEqual(r.body.overseasRows, [
    { accountId: LIVE, date: '2026-06-30', symbol: 'AAPL', name: '가짜애플', quantity: 2, sellAmount: 400000, buyAmount: 350000, realized: 30000, fee: 500, tax: 0 },
  ]);
  const domestic = calls.filter((c) => c.path === '/common/inquiry/v1/tradingPnl' && c.input?.dmt_ose_dit_cd === '1');
  const overseas = calls.filter((c) => c.path === '/common/inquiry/v1/tradingPnl' && c.input?.dmt_ose_dit_cd === '2');
  assert.equal(domestic.length, 2, '실전 계좌 둘 다 국내 조회');
  assert.equal(overseas.length, 2, '실전 계좌 둘 다 해외 조회');
});

test('NH 공식 실현손익: 해외 조회가 한 계좌라도 실패하면 overseasRows만 null, 국내는 그대로', async () => {
  handlers['/common/inquiry/v1/tradingPnl'] = (call) =>
    call.input?.dmt_ose_dit_cd === '2' && call.input?.act_no === AGENT
      ? { status: 500, body: { rsp_cd: 'IGW50000', rsp_msg: '가짜 서버 오류' } }
      : tradingPnl(call);
  const r = await getRealized('2026-07-01', '2026-09-30');

  assert.equal(r.status, 200);
  assert.equal(r.body.overseasRows, null, '일부 계좌만 담은 해외 목록을 정상처럼 돌려주지 않는다');
  assert.deepEqual(
    (r.body.rows as { symbol: string }[]).map((x) => x.symbol),
    ['005930'],
  );
});

import { DATA_DIR, resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setCredentialFields } from '../src/credentials';
import { syncKiwoomDividends } from '../src/dividendSync/kiwoom';
import { listDividends } from '../src/db/dividends';

// 키움 배당 동기화(앱의 로컬 저장소에 쓰는 쪽) — 브로커 쪽 응답 해석·HTTP 흐름은 brokers/test/kiwoomClient.test.ts.
// 가짜 서버는 최소한(토큰·계좌 하나·kt00015)만, 계좌번호는 가짜 값.
const ACCT_NO = '0123456789';

interface Call {
  path: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
}
let calls: Call[] = [];
let kt00015: (call: Call) => unknown = () => ({ trst_ovrl_trde_prps_array: [], return_code: 0 });

const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries((init?.headers ?? {}) as Record<string, string>)) headers[k.toLowerCase()] = v;
  const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : null;
  const call: Call = { path: u.pathname, headers, body };
  calls.push(call);
  let reply: unknown = { return_code: 1505, return_msg: `no handler ${u.pathname} ${headers['api-id']}` };
  if (u.pathname === '/oauth2/token') reply = { token: 'kw-tok', token_type: 'bearer', expires_dt: '20991231235959', return_code: 0 };
  else if (headers['api-id'] === 'ka00001') reply = { acctNo: ACCT_NO, return_code: 0 };
  else if (headers['api-id'] === 'kt00015') reply = kt00015(call);
  return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

let keySeq = 0;
beforeEach(async () => {
  resetDataDir();
  calls = [];
  kt00015 = () => ({ trst_ovrl_trde_prps_array: [], return_code: 0 });
  await setCredentialFields('kiwoom', { appKey: `kw-app-${++keySeq}`, appSecret: 'kw-secret' });
});
const apiCalls = (id: string) => calls.filter((c) => c.headers['api-id'] === id);

test('키움 배당 동기화: 그 계좌 키움 배당을 API 내용으로 교체, 다른 증권사 기록은 그대로', async () => {
  kt00015 = (call) => ({
    trst_ovrl_trde_prps_array:
      call.body?.tp === '6' && call.body?.strt_dt === '20260101'
        ? [{ trde_dt: '20260415', stk_cd: 'A005930', stk_nm: '가짜전자', rmrk_nm: '배당금입금', crnc_cd: 'KRW', exct_amt: '000000000000846', incm_resi_tax: '000000000000154' }]
        : [],
    return_code: 0,
  });
  fs.writeFileSync(
    path.join(DATA_DIR, 'dividends.json'),
    JSON.stringify([
      { id: 'old', broker: 'kiwoom', accountId: null, symbol: '000660', name: '옛기록', currency: 'KRW', amount: 1, tax: 0, paidDate: '2025-01-01', memo: null },
      { id: 'keep', broker: 'samsung', accountId: 'X', symbol: '005930', name: '삼성', currency: 'KRW', amount: 1, tax: 0, paidDate: '2025-01-01', memo: null },
    ])
  );
  const r = await syncKiwoomDividends();
  assert.deepEqual([r.broker, r.added, r.removed, r.total], ['kiwoom', 1, 1, 1]);
  const all = listDividends();
  assert.ok(all.some((d) => d.id === 'keep') && !all.some((d) => d.id === 'old'));
  const kw = all.filter((d) => d.broker === 'kiwoom');
  assert.deepEqual(kw.map((d) => [d.accountId, d.symbol, d.amount, d.tax]), [[ACCT_NO, '005930', 846, 154]]);
  assert.ok(apiCalls('kt00015').every((c) => c.body?.tp === '6'));
});

test('키움 배당 동기화: 조회 시작일(2015-01-01)보다 이른 기록은 API가 보지 않은 기간이라 지우지 않는다', async () => {
  kt00015 = (call) => ({
    trst_ovrl_trde_prps_array:
      call.body?.tp === '6' && call.body?.strt_dt === '20260101'
        ? [{ trde_dt: '20260415', stk_cd: 'A005930', stk_nm: '가짜전자', rmrk_nm: '배당금입금', crnc_cd: 'KRW', exct_amt: '000000000000846', incm_resi_tax: '000000000000154' }]
        : [],
    return_code: 0,
  });
  fs.writeFileSync(
    path.join(DATA_DIR, 'dividends.json'),
    JSON.stringify([
      { id: 'ancient', broker: 'kiwoom', accountId: ACCT_NO, symbol: '000660', name: '오래된기록', currency: 'KRW', amount: 1, tax: 0, paidDate: '2014-12-31', memo: null },
    ])
  );
  const r = await syncKiwoomDividends();
  assert.deepEqual([r.added, r.removed], [1, 0]);
  assert.ok(listDividends().some((d) => d.id === 'ancient'));
});

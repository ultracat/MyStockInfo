import { DATA_DIR, resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setCredentialFields } from '../src/credentials';
import { syncKisDividends } from '../src/dividendSync/kis';
import { listDividends } from '../src/db/dividends';

// 한국투자증권 배당 동기화(앱의 로컬 저장소에 쓰는 쪽) — 응답 해석은 brokers/test/kisClient.test.ts.
// 가짜 서버는 최소한(토큰·기간별계좌권리현황 CTRGA011R)만, 계좌번호는 가짜 값.
let rights: Array<Record<string, string>> = [];

const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL) => {
  const u = new URL(String(url));
  let reply: unknown = { rt_cd: '1', msg1: `no handler ${u.pathname}` };
  if (u.pathname === '/oauth2/tokenP') reply = { access_token: 'kis-tok', token_type: 'Bearer', expires_in: 86400 };
  else if (u.pathname === '/uapi/domestic-stock/v1/trading/period-rights') reply = { rt_cd: '0', msg_cd: 'KIOK0000', msg1: '정상', output: rights };
  return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

let keySeq = 0;
beforeEach(async () => {
  resetDataDir();
  rights = [];
  await setCredentialFields('kis', { appKey: `kis-app-${++keySeq}`, appSecret: 'kis-secret', accountNumber: '12345678-01' });
});

test('KIS 배당 동기화: 조회 시작일(2000-01-01)보다 이른 기록과 달러 기록은 지우지 않고, 그 사이 원화 기록은 API 내용으로 바꾼다', async () => {
  rights = [{ pdno: '005930', shtn_pdno: '005930', prdt_name: '가짜전자', last_alct_amt: '1000', tax_amt: '154', cash_dfrm_dt: '20250415', rght_type_cd: '03' }];
  fs.writeFileSync(
    path.join(DATA_DIR, 'dividends.json'),
    JSON.stringify([
      { id: 'ancient', broker: 'kis', accountId: null, symbol: '000660', name: '오래된기록', currency: 'KRW', amount: 1, tax: 0, paidDate: '1999-12-31', memo: null },
      { id: 'stale', broker: 'kis', accountId: null, symbol: '000660', name: '교체될기록', currency: 'KRW', amount: 1, tax: 0, paidDate: '2020-01-01', memo: null },
      { id: 'usd', broker: 'kis', accountId: null, symbol: 'T', name: '직접입력', currency: 'USD', amount: 1, tax: 0, paidDate: '2020-01-01', memo: null },
    ])
  );
  const r = await syncKisDividends();
  assert.deepEqual([r.added, r.removed], [1, 1]);
  const kis = listDividends().filter((d) => d.broker === 'kis');
  assert.deepEqual(kis.map((d) => d.id).filter((id) => id === 'ancient' || id === 'usd' || id === 'stale').sort(), ['ancient', 'usd']);
  const synced = kis.find((d) => d.symbol === '005930');
  assert.deepEqual([synced?.amount, synced?.tax, synced?.paidDate], [846, 154, '2025-04-15']);
});

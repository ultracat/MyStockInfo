import { resetDataDir } from './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { setCredentialFields } from '../src/credentials';
import { listTrades } from '../src/db/tradesStore';
import { getDataDir } from '../src/paths';
import { createApp } from '../src/server';

// `GET /api/trades/:broker/:accountId` — 해외 체결만 실패한 부분 결과를 failedMarkets로 알린다. 계좌번호·종목·금액은 가짜 값이다.

const ACCOUNT = '11111111101';
const TOKEN = 'test-token';
let overseasFails = true;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  if (u.hostname === '127.0.0.1') return realFetch(url, init);
  switch (u.pathname) {
    case '/oauth2/token':
      return json({ access_token: 'tok', token_type: 'Bearer', expires_in: 86400 });
    case '/n2/acctinfo':
      return json({ rsp_cd: '00000', Output_0: [{ acct_no: ACCOUNT, acct_type: '01' }] });
    case '/common/inquiry/v1/totalTransaction':
      return json({ Output_0: [{ trd_dt: '20260105', iem_cd: 'A005930', iem_nm: '가짜전자', sps_cd_krl_anm: '장내매수', cur_cd: 'KRW', trd_qty: 1, trd_uit_pr: 100, trd_amt: 100 }] });
    case '/gbstock/inquiry/v1/dailyTransaction':
      return overseasFails ? json({ rsp_cd: 'IGW50025', rsp_msg: '일시 오류' }, 500) : json({ Output_0: [] });
    default:
      return json({ error: 'no handler' }, 404);
  }
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

test('매매내역: 해외만 실패하면 국내 체결과 failedMarkets, 다 받으면 failedMarkets 없음', async () => {
  resetDataDir();
  await setCredentialFields('nh', { appKey: 'app-key', appSecret: 'app-secret' });
  const server = createApp({ apiToken: TOKEN }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const get = async () => {
      const res = await fetch(`http://127.0.0.1:${port}/api/trades/nh/${ACCOUNT}?from=2026-01-01&to=2026-01-31&refresh=true`, { headers: { Authorization: `Bearer ${TOKEN}` } });
      assert.equal(res.status, 200);
      return (await res.json()) as { trades: { symbol: string }[]; failedMarkets?: string[]; stored?: false };
    };
    const partial = await get();
    assert.deepEqual(partial.trades.map((t) => t.symbol), ['005930']);
    assert.deepEqual(partial.failedMarkets, ['US']);
    assert.equal(listTrades({ broker: 'nh' }).length, 1, '받은 국내 체결은 저장한다');

    overseasFails = false;
    const full = await get();
    assert.equal('failedMarkets' in full, false);
    assert.equal('stored' in full, false);

    // 저장에 실패해도 조회 결과는 보여 주되 stored: false로 알린다 — 지난해 채우기가 "받았다"고 기록하지 않게.
    const file = path.join(getDataDir(), 'trades.json');
    fs.rmSync(file);
    fs.mkdirSync(file); // 파일 자리에 폴더를 두어 쓰기를 실패시킨다
    const unsaved = await get();
    assert.equal(unsaved.trades.length, 1);
    assert.equal(unsaved.stored, false);
  } finally {
    server.close();
  }
});

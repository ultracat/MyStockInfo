import { resetDataDir } from './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/server';
import { setCredentialFields } from '../src/credentials';

// 매수 유의사항 라우트 — "없음"과 "확인하지 못함"을 `checked`로 가른다. 종목은 지어낸 것.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  if (u.hostname === '127.0.0.1') return realFetch(url, init);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (u.pathname === '/oauth2/token') return json({ access_token: 'tok', token_type: 'Bearer', expires_in: 86400 });
  if (u.pathname.includes('000073')) return json({ error: '가짜 오류' }, 400);
  return json({ result: u.pathname.includes('000072') ? [{ warningType: 'OVERHEATED', startDate: '2026-01-01', endDate: null }] : [] });
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

test('유의사항: 토스 키가 없으면 checked 0, 있으면 확인한 종목 수 — 실패한 종목은 세지 않는다', async () => {
  resetDataDir();
  const server = createApp({ apiToken: 'fake-token' }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  try {
    const get = async () => {
      const res = await realFetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/market-info/warnings?symbols=000071,000072,000073`, { headers: { Authorization: 'Bearer fake-token' } });
      return (await res.json()) as { bySymbol: Record<string, unknown[]>; checked: number; tossKey: boolean };
    };
    assert.deepEqual(await get(), { bySymbol: {}, checked: 0, tossKey: false });
    await setCredentialFields('toss', { clientId: 'fake', clientSecret: 'fake' });
    const r = await get();
    assert.deepEqual([Object.keys(r.bySymbol), r.checked, r.tossKey], [['000072'], 2, true]);
  } finally {
    server.close();
  }
});

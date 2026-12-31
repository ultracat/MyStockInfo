import { resetDataDir } from './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kstToday } from '@ultracat/korea-broker-api/util';
import { appStore } from '../src/core/platform';
import { setCredentialFields } from '../src/credentials';
import { getSectorsFor } from '../src/marketInsights';

// ETF 구성 종목 중 주식으로 확인된 코드(stockComponents) — 종목은 지어낸 것.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL) => {
  const u = new URL(String(url));
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (u.pathname === '/oauth2/tokenP') return json({ access_token: 'tok', token_type: 'Bearer', expires_in: 86400 });
  if (u.pathname.endsWith('/inquire-component-stock-price')) {
    const row = (code: string) => ({ stck_shrn_iscd: code, hts_kor_isnm: `가짜${code}`, etf_cnfg_issu_rlim: '25' });
    return json({ rt_cd: '0', output1: {}, output2: ['000090', '000095', '000060', 'US0000CHIP'].map(row) });
  }
  return json({ error: 'no handler' }, 404);
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

test('섹터: ETF 구성 종목은 종목 표에 있는 것(우선주 포함)만 주식으로 알린다 — ETF 속 ETF·다른 코드의 해외 주식은 뺀다', async () => {
  resetDataDir();
  assert.deepEqual((await getSectorsFor(['000070'])).stockComponents, []);
  await setCredentialFields('toss', { clientId: 'fake', clientSecret: 'fake' });
  await setCredentialFields('kis', { appKey: 'fake', appSecret: 'fake', accountNumber: '12345678-01' });
  appStore<unknown>('toss-sector-cache.json', null).write({ date: kstToday(), bySymbol: { '000090': ['IT'], CHIP: ['IT'] } });
  appStore<unknown>('toss-sector-etf-cache.json', null).write({ date: kstToday(), etfBySymbol: { '000060': ['IT'] } });
  const r = await getSectorsFor(['000070', 'CHIP']);
  assert.deepEqual([r.sources, r.stockComponents], [{ '000070': 'etf-components', CHIP: 'stock' }, ['000090', '000095']]);
});

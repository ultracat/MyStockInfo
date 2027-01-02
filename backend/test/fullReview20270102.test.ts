import { resetDataDir } from './setup';
import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { kstToday } from '@ultracat/korea-broker-api/util';
import { appStore } from '../src/core/platform';
import { getCredentialFields, setCredentialFields, clearCredential, hasCredential } from '../src/credentials';
import { bumpKeyGeneration } from '../src/keyGeneration';
import { singleRun } from '../src/dividendSync/singleRun';
import { getSectorsFor } from '../src/marketInsights';
import { fetchKrRows, fetchUsRows, planSymbolDividends } from '../src/upcomingDividends';
import { listDividends } from '../src/db/dividends';
import { listTrades } from '../src/db/tradesStore';
import { parseTradeImportRow } from '../src/importRows';
import type { DividendSyncResult } from '../src/dividendSyncTypes';

// 2027-01-02 전체 검토에서 고친 것들의 회귀 테스트. 종목·금액·계좌는 모두 지어낸 값.
const realFetch = globalThis.fetch;
type Handler = (u: URL) => unknown;
let handler: Handler = () => undefined;
globalThis.fetch = (async (url: string | URL) => {
  const u = new URL(String(url));
  if (/token/.test(u.pathname)) return new Response(JSON.stringify({ access_token: 'tok', token_type: 'Bearer', expires_in: 86400 }), { status: 200 });
  const body = handler(u);
  return new Response(JSON.stringify(body ?? { error: 'fail' }), { status: body === undefined ? 404 : 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

beforeEach(() => {
  resetDataDir();
  handler = () => undefined;
});

const result = (total: number) => ({ broker: 'toss', added: 0, removed: 0, unchanged: 0, total, byKind: { dividend: 0, etfDistribution: 0, taxRefund: 0 }, skipped: 0 }) as DividendSyncResult;

test('배당 동기화: 도는 중에 키가 바뀌면 저장 직전에 멈추고, 바뀐 뒤의 호출은 새로 돈다', async () => {
  const gates: Array<() => void> = [];
  const saved: number[] = [];
  let n = 0;
  const sync = singleRun('toss', async (assertSameKey) => {
    const id = ++n;
    await new Promise<void>((r) => gates.push(r));
    assertSameKey();
    saved.push(id);
    return result(id);
  });
  const first = sync();
  assert.equal(sync(), first, '같은 키면 하나로 합친다');
  bumpKeyGeneration('toss');
  const second = sync();
  assert.notEqual(second, first);
  gates.forEach((g) => g());
  await assert.rejects(first, /API 키가 바뀌어/);
  assert.equal((await second).total, 2);
  assert.deepEqual(saved, [2]);
});

test('섹터 표: 일부 호출이 실패하면 그 섹터는 이전 표를 잇고, 받은 것은 바로 쓰며, 잠시 뒤에만 다시 만든다', async () => {
  await setCredentialFields('toss', { clientId: 'fake', clientSecret: 'fake' });
  appStore<unknown>('toss-sector-cache.json', null).write({ date: '2026-01-01', bySymbol: { '000010': ['IT'], '000020': ['금융'], '000030': ['금융'] } });
  appStore<unknown>('toss-sector-etf-cache.json', null).write({ date: kstToday(), etfBySymbol: {} });
  let calls = 0;
  handler = (u) => {
    calls++;
    if (u.pathname === '/api/v1/sectors') return { result: { sectors: [{ sectorId: 'a', name: 'IT', depth: 0 }, { sectorId: 'b', name: '금융', depth: 0 }] } };
    if (u.pathname === '/api/v1/sectors/a/stocks') return { result: { stocks: u.searchParams.get('marketCountry') === 'KR' ? [{ symbol: '000030' }] : [] } };
    return undefined; // 금융 섹터는 실패
  };
  const r = await getSectorsFor(['000010', '000020', '000030']);
  assert.deepEqual(r.bySymbol, { '000020': ['금융'], '000030': ['IT', '금융'] });
  assert.equal(r.date, kstToday(), '받은 만큼 쓴다 — 날짜가 없으면 화면이 표 전체를 버린다');
  assert.equal(appStore<{ partial?: number } | null>('toss-sector-cache.json', null).read()?.partial, 1);
  const before = calls;
  await getSectorsFor(['000020']);
  assert.equal(calls, before, '잠시 뒤에 다시 받는다');
});

test('미국 배당: ICE 일정(앞뒤 120일)이 비어도 기간별권리의 지난 배당을 쓴다(연·반기 배당)', async () => {
  await setCredentialFields('kis', { appKey: 'fake', appSecret: 'fake', accountNumber: '12345678-01' });
  handler = (u) => {
    if (u.pathname.includes('period-rights')) return { rt_cd: '0', output: [{ pdno: 'X', rght_type_cd: '03', acpl_bass_dt: '20260601', alct_frcr_unpr: '0.5', crcy_cd: 'USD', dfnt_yn: 'Y' }] };
    return { rt_cd: '0', output1: [] };
  };
  const past = ['20240603', '20250602', '20260601'];
  const all = handler;
  handler = (u) => {
    const body = all(u) as { output?: Array<Record<string, string>> };
    if (!body.output) return body;
    const from = Object.entries(Object.fromEntries(u.searchParams)).find(([k]) => /STRT/i.test(k))![1];
    return { ...body, output: past.filter((d) => d >= from).map((d) => ({ ...body.output![0], acpl_bass_dt: d })) };
  };
  const rows = await fetchUsRows(['X'], '2026-12-20');
  assert.deepEqual(rows.X?.map((r) => r.record_date), ['2025-06-02', '2026-06-01'], '400일에 한 번뿐이면 800일로 넓힌다');
  assert.deepEqual(planSymbolDividends(rows.X!, '2026-12-20', '2027-12-20').map((p) => p.recordDate.slice(0, 7)), ['2027-06'], '연 1회 배당도 예상에 나온다');
  handler = () => ({ rt_cd: '0', output: [], output1: [] });
  assert.deepEqual(await fetchUsRows(['Y'], '2026-12-20'), { Y: [] });
});

test('국내 배당 예상: 연 1회 배당 종목은 기간을 넓혀 주기를 알아본다(금액 미정 일정이 먼저 올라와도)', async () => {
  await setCredentialFields('kis', { appKey: 'a', appSecret: 's', accountNumber: '12345678-01' });
  const all = [
    { record_date: '20241231', per_sto_divi_amt: '900', divi_pay_dt: '2025/04/18' },
    { record_date: '20251231', per_sto_divi_amt: '1000', divi_pay_dt: '2026/04/17' },
    { record_date: '20261231', per_sto_divi_amt: '0', divi_pay_dt: '' },
  ];
  let calls = 0;
  handler = (u) => {
    if (!u.pathname.endsWith('/ksdinfo/dividend')) return undefined;
    calls++;
    return { rt_cd: '0', output1: all.filter((r) => r.record_date >= u.searchParams.get('F_DT')!) };
  };
  const rows = await fetchKrRows(['000001'], '2026-12-20');
  assert.equal(calls, 2);
  assert.equal(rows['000001']?.length, 3);
  const plan = planSymbolDividends(rows['000001']!, '2026-12-20', '2028-06-30');
  assert.ok(plan.some((p) => p.recordDate === '2026-12-31' && p.perShare > 0), '금액 미정인 올해 기준일');
  assert.ok(plan.some((p) => p.recordDate.startsWith('2027-12')), '다음 해 기준일');
  calls = 0;
  handler = () => (calls++, { rt_cd: '0', output1: [] });
  assert.deepEqual(await fetchKrRows(['000002'], '2026-12-20'), { '000002': [] });
  assert.equal(calls, 1, '배당이 없는 종목은 한 번만 부른다');
});

test('tax 칸이 생기기 전의 배당 기록은 null로 읽는다(시트에 "undefined"가 적히지 않게)', () => {
  appStore<unknown[]>('dividends.json', []).write([{ id: '1', broker: 'kb', accountId: '123-45-678901', symbol: 'A', name: 'A', currency: 'KRW', amount: 1, paidDate: '2026-01-01', memo: null }]);
  assert.equal(listDividends()[0].tax, null);
});

test('자격증명: 다시 암호화하는 사이 지운 키는 되살아나지 않는다', async () => {
  await setCredentialFields('kis', { appKey: 'old', appSecret: 's', accountNumber: '12345678-01' });
  // 평문으로 저장된 항목 + 이제 암호화할 수 있는 PC를 흉내 낸다. 암호화하는 순간 사용자가 키를 지운다.
  const Module = require('node:module') as { _load: (request: string, ...rest: unknown[]) => unknown };
  const fake = {
    getSelectedStorageBackend: () => 'gnome_libsecret',
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (s: string) => {
      if (hasCredential('kis')) clearCredential('kis');
      return Buffer.from(`fake:${s}`);
    },
    decryptStringAsync: async (b: Buffer) => ({ result: b.toString().replace(/^fake:/, ''), shouldReEncrypt: false }),
  };
  const load = Module._load;
  const m = mock.method(Module, '_load', (request: string, ...rest: unknown[]) => (request === 'electron' ? { safeStorage: fake } : load(request, ...rest)));
  try {
    assert.equal(await getCredentialFields('kis'), null);
    assert.equal(hasCredential('kis'), false);
  } finally {
    m.mock.restore();
  }
});

test('매매 통화를 소문자로 적어도 같은 통화로 읽는다 — 가져올 때도, 예전에 저장된 행도', () => {
  const row = { broker: 'kb', accountId: '123-45-678901', id: '1', symbol: '000010', name: 'A', side: 'BUY', quantity: 1, price: 1, amount: 1, currency: 'krw', commission: null, tax: null, executedAt: '2026-01-02' };
  const parsed = parseTradeImportRow(row);
  assert.ok('input' in parsed && parsed.input.currency === 'KRW');
  appStore<unknown[]>('trades.json', []).write([row]);
  assert.equal(listTrades()[0].currency, 'KRW');
});

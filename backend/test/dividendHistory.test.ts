import { readJson, resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { KisOverseasPeriodRight } from '@ultracat/korea-broker-api';
import { kstToday } from '@ultracat/korea-broker-api/util';
import { setCredentialFields } from '../src/credentials';
import { replaceAllHoldings } from '../src/db/holdingsStore';
import { getDividendHistory, historyStale, krDividendHistory, usDividendHistory } from '../src/dividendHistory';

// 종목·금액은 모두 지어낸 것.
const kr = (record_date: string, per: number, over: object = {}) => ({ record_date, per_sto_divi_amt: String(per), divi_pay_dt: '', face_val: '100', stk_divi_rate: '0', ...over });
const us = (acpl_bass_dt: string, per: string, over: object = {}) => ({ acpl_bass_dt, alct_frcr_unpr: per, rght_type_cd: '03', crcy_cd: 'USD', dfnt_yn: 'Y', ...over }) as KisOverseasPeriodRight;

test('국내: 같은 기준일은 금액 있는 쪽, 금액이 다르면 conflict, 미정은 null, 액면가가 바뀐 날은 분할', () => {
  const h = krDividendHistory([
    kr('20251231', 0), kr('20241231', 500), kr('20241231', 0), kr('20240630', 100), kr('20240630', 120),
    kr('20231231', 2500, { face_val: '500' }), kr('20230331', 0, { face_val: '500', stk_divi_rate: '3' }),
  ]);
  assert.deepEqual(h.events, [
    { recordDate: '2023-12-31', perShare: 2500 },
    { recordDate: '2024-06-30', perShare: 100, conflict: true },
    { recordDate: '2024-12-31', perShare: 500 },
    { recordDate: '2025-12-31', perShare: null },
  ]);
  assert.deepEqual(h.splits, ['2024-06-30']);
  assert.deepEqual(krDividendHistory([kr('20231231', 10, { face_val: '0' }), kr('20241231', 10)]).splits, []);
});

test('미국: 배당·특별배당·분할을 나누고, 확정이 있으면 예정은 버린다', () => {
  const h = usDividendHistory([
    us('20250310', '0.25'), us('20250310', '0.24', { dfnt_yn: 'N' }), us('20250610', '0.25'), us('20250610', '1.5', { rght_type_cd: '75' }),
    us('20250801', '0', { rght_type_cd: '14' }), us('20250910', '0.3', { crcy_cd: 'CAD' }), us('20250901', '0', { rght_type_cd: '11' }),
  ]);
  assert.deepEqual(h, {
    events: [
      { recordDate: '2025-03-10', perShare: 0.25 },
      { recordDate: '2025-06-10', perShare: 0.25 },
      { recordDate: '2025-06-10', perShare: 1.5, special: true },
    ],
    splits: ['2025-08-01'],
  });
});

test('다시 받을 때: 7일, 금액 미정이 있으면 하루, 해가 바뀌면 바로', () => {
  const h = { events: [{ recordDate: '2026-06-30', perShare: 1 }], splits: [], from: '2020-01-01', fetchedOn: '2026-08-10' };
  assert.equal(historyStale(h, '2020-01-01', '2026-08-16'), false);
  assert.equal(historyStale(h, '2020-01-01', '2026-08-17'), true);
  assert.equal(historyStale({ ...h, events: [{ recordDate: '2026-06-30', perShare: null }] }, '2020-01-01', '2026-08-11'), true);
  assert.equal(historyStale(h, '2021-01-01', '2026-08-11'), true);
});

let failing = new Set<string>();
let calls: string[] = [];
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
const LAST_YEAR = Number(kstToday().slice(0, 4)) - 1;
globalThis.fetch = (async (url: string | URL) => {
  const u = new URL(String(url));
  if (u.pathname.startsWith('/oauth2/token')) return json({ access_token: 'fake', token_type: 'Bearer', expires_in: 86400 });
  const symbol = u.searchParams.get('SHT_CD') ?? u.searchParams.get('PDNO') ?? '?';
  calls.push(`${symbol}:${u.searchParams.get('F_DT') ?? u.searchParams.get('INQR_STRT_DT')}`);
  if (failing.has(symbol)) return json({ rt_cd: '1', msg_cd: 'X', msg1: '가짜 오류' });
  if (u.pathname.endsWith('/ksdinfo/dividend')) return json({ rt_cd: '0', msg1: '', output1: [kr(`${LAST_YEAR}1231`, 500)] });
  return json({ rt_cd: '0', msg1: '', output: u.searchParams.get('PRDT_TYPE_CD') === '512' ? [us(`${LAST_YEAR}0610`, '0.25')] : [] });
}) as typeof fetch;

type HoldingInput = Parameters<typeof replaceAllHoldings>[0][number];
const held = (symbol: string, currency = 'KRW', accountId = 'a') => ({ broker: 'samsung', accountId, symbol, name: `가짜${symbol}`, currency, quantity: 1, averagePurchasePrice: 1 }) as HoldingInput;
beforeEach(() => {
  resetDataDir();
  failing = new Set();
  calls = [];
});

test('조회: 키가 없으면 available false, 종목마다 한 번만 6년 전부터 받아 저장하고, 실패는 기다렸다가(다시 받기는 바로)', async () => {
  replaceAllHoldings([held('000010'), held('000010', 'KRW', 'b'), held('000020'), held('FAKE', 'USD'), held('FUND01')], () => false);
  assert.equal((await getDividendHistory()).available, false);
  assert.equal(calls.length, 0);
  await setCredentialFields('kis', { appKey: 'k', appSecret: 's', accountNumber: '10000001', accountProductCode: '01' });
  failing.add('000020');
  const [first, second] = await Promise.all([getDividendHistory(), getDividendHistory()]);
  const from = `${LAST_YEAR - 5}0101`;
  assert.deepEqual([...new Set(calls)].sort(), [`000010:${from}`, `000020:${from}`, `FAKE:${from}`]);
  assert.equal(calls.filter((c) => c.startsWith('000010')).length, 1);
  assert.deepEqual(first.stocks.map((s) => [s.symbol, s.currency, s.events[0].perShare]), [['000010', 'KRW', 500], ['FAKE', 'USD', 0.25]]);
  assert.deepEqual(second.stocks, first.stocks);
  assert.deepEqual([first.failed.map((s) => s.symbol), first.unsupported.map((s) => s.symbol)], [['000020'], ['FUND01']]);

  failing.clear();
  calls = [];
  assert.equal((await getDividendHistory()).failed.length, 1);
  assert.equal(calls.length, 0);
  assert.equal((await getDividendHistory({ retry: true })).failed.length, 0);
  assert.deepEqual(calls, [`000020:${from}`]);

  // 판 종목은 저장본에서 빠진다
  replaceAllHoldings([held('000010'), held('000030')], () => false);
  await getDividendHistory();
  assert.deepEqual(Object.keys(readJson<object>('dividend-history.json')).sort(), ['KRW:000010', 'KRW:000030']);
});

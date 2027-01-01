import { DATA_DIR, readJson, resetDataDir } from './setup';
import fs from 'node:fs';
import path from 'node:path';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { KisOverseasPeriodRight } from '@ultracat/korea-broker-api';
import { addDays, kstToday } from '@ultracat/korea-broker-api/util';
import { setCredentialFields } from '../src/credentials';
import { replaceAllHoldings } from '../src/db/holdingsStore';
import { getDividendHistory, historyStale, krDividendHistory, losesHistory, usDividendHistory } from '../src/dividendHistory';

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
  assert.equal(historyStale({ ...h, events: [] }, '2020-01-01', '2026-08-11'), true);
  assert.equal(historyStale(h, '2021-01-01', '2026-08-11'), true);
});

let failing = new Set<string>();
let krRows: object[] | null = null;
let calls: string[] = [];
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
const LAST_YEAR = Number(kstToday().slice(0, 4)) - 1;
globalThis.fetch = (async (url: string | URL) => {
  const u = new URL(String(url));
  if (u.pathname.startsWith('/oauth2/token')) return json({ access_token: 'fake', token_type: 'Bearer', expires_in: 86400 });
  const symbol = u.searchParams.get('SHT_CD') ?? u.searchParams.get('PDNO') ?? '?';
  calls.push(`${symbol}:${u.searchParams.get('F_DT') ?? u.searchParams.get('INQR_STRT_DT')}`);
  if (failing.has(symbol)) return json({ rt_cd: '1', msg_cd: 'X', msg1: '가짜 오류' });
  if (u.pathname.endsWith('/ksdinfo/dividend')) return json({ rt_cd: '0', msg1: '', output1: krRows ?? [kr(`${LAST_YEAR}1231`, 500)] });
  return json({ rt_cd: '0', msg1: '', output: u.searchParams.get('PRDT_TYPE_CD') === '512' ? [us(`${LAST_YEAR}0610`, '0.25')] : [] });
}) as typeof fetch;

type HoldingInput = Parameters<typeof replaceAllHoldings>[0][number];
const held = (symbol: string, currency = 'KRW', accountId = 'a') => ({ broker: 'samsung', accountId, symbol, name: `가짜${symbol}`, currency, quantity: 1, averagePurchasePrice: 1 }) as HoldingInput;
beforeEach(() => {
  resetDataDir();
  failing = new Set();
  krRows = null;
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
  assert.deepEqual(Object.keys(readJson<{ stocks: object }>('dividend-history.json').stocks).sort(), ['KRW:000010', 'KRW:000030']);
});

test('losesHistory: 끝난 해의 아는 금액이 빠질 때만 — 올해·미정·받는 기간 앞은 보지 않는다', () => {
  const h = (...dates: string[]) => ({ events: dates.map((recordDate) => ({ recordDate, perShare: 1 as number | null })), splits: [] });
  const loses = (a: ReturnType<typeof h>, b: ReturnType<typeof h>) => losesHistory(a, b, '2021-01-01', '2026-08-10');
  assert.equal(loses(h('2024-12-31'), h()), true);
  assert.equal(loses(h('2020-12-31', '2026-03-31'), h()), false);
  assert.equal(loses(h('2024-12-31'), h('2024-12-31', '2025-12-31')), false);
  assert.equal(loses({ events: [{ recordDate: '2024-12-31', perShare: null }], splits: [] }, h()), false);
  assert.equal(loses(h('2024-12-31'), { events: [{ recordDate: '2024-12-31', perShare: null }], splits: [] }), true);
});

const FILE = path.join(DATA_DIR, 'dividend-history.json');
type SavedFile = { version: number; stocks: Record<string, Record<string, unknown>> };
/** 저장본을 고쳐 쓴다 — 며칠 지난 상태를 만든다. */
const edit = (patch: Record<string, unknown>) => {
  const file = readJson<SavedFile>('dividend-history.json');
  for (const k of Object.keys(file.stocks)) file.stocks[k] = { ...file.stocks[k], ...patch };
  fs.writeFileSync(FILE, JSON.stringify(file));
};
let account = 20000000;
const setKis = () => setCredentialFields('kis', { appKey: `k${++account}`, appSecret: 's', accountNumber: String(account), accountProductCode: '01' });
const LAST = `${LAST_YEAR}-12-31`;

test('빈 응답이나 지난 배당이 빠진 응답은 받아 둔 이력을 덮지 않고 실패로 친다', async () => {
  await setKis();
  replaceAllHoldings([held('000010')], () => false);
  const old = addDays(kstToday(), -10);
  const dates = async (retry = false) => (await getDividendHistory({ retry })).stocks[0].events.map((e) => e.recordDate);
  assert.deepEqual(await dates(), [LAST]);
  edit({ fetchedOn: old });

  krRows = [];
  assert.deepEqual(await dates(), [LAST]);
  assert.equal(readJson<SavedFile>('dividend-history.json').stocks['KRW:000010'].fetchedOn, old);
  calls = [];
  assert.deepEqual(await dates(), [LAST]);
  assert.equal(calls.length, 0, '30분 쉰다');

  krRows = [kr(`${LAST_YEAR}0630`, 100)];
  assert.deepEqual(await dates(true), [LAST]);
  // 며칠째 그대로면 증권사가 고친 것으로 받아들인다 — 빈 응답은 끝까지 아니다
  edit({ lostSince: addDays(kstToday(), -3) });
  krRows = [];
  assert.deepEqual(await dates(true), [LAST]);
  krRows = [kr(`${LAST_YEAR}0630`, 100)];
  assert.deepEqual(await dates(true), [`${LAST_YEAR}-06-30`]);
  assert.equal(readJson<SavedFile>('dividend-history.json').stocks['KRW:000010'].lostSince, undefined);
});

test('저장본 모양이 틀리거나 형식 번호가 다르면 다시 받는다', async () => {
  await setKis();
  replaceAllHoldings([held('000010')], () => false);
  const good = { fetchedOn: kstToday(), from: `${LAST_YEAR - 5}-01-01`, events: [{ recordDate: LAST, perShare: 1 }], splits: [] };
  const bad = [null, [], 'x', { 'KRW:000010': good }, { version: 0, stocks: { 'KRW:000010': good } }, { version: 1, stocks: null },
    ...[null, {}, { ...good, events: undefined }, { ...good, events: [null] }, { ...good, events: [{ recordDate: LAST, perShare: '1' }] }, { ...good, splits: null }].map((v) => ({ version: 1, stocks: { 'KRW:000010': v } }))];
  for (const v of bad) {
    fs.writeFileSync(FILE, JSON.stringify(v));
    assert.equal((await getDividendHistory()).stocks[0]?.events[0]?.perShare, 500, JSON.stringify(v));
  }
});

test('한국투자증권 키를 바꾸면 실패한 종목을 기다리지 않고 다시 받는다', async () => {
  await setKis();
  replaceAllHoldings([held('000010')], () => false);
  failing.add('000010');
  assert.equal((await getDividendHistory()).failed.length, 1);
  failing.clear();
  assert.equal((await getDividendHistory()).failed.length, 1);
  await setKis();
  assert.equal((await getDividendHistory()).failed.length, 0);
});

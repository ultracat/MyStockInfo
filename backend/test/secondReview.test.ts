import { DATA_DIR, readJson, resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { addDays, kstToday } from '@ultracat/korea-broker-api/util';
import { clearCredential, setCredentialFields } from '../src/credentials';
import { listDividends } from '../src/db/dividends';
import { removeWatchlistEntry, upsertWatchlistEntry } from '../src/db/watchlist';
import { listTrades, migrateKrwTradeSymbols, replaceAllTrades, upsertFromImport, type ImportTradeInput } from '../src/db/tradesStore';
import { replaceAllHoldings } from '../src/db/holdingsStore';
import { updatePlanner } from '../src/db/planner';
import { parseDividendImportRow, parseHoldingImportRow, parseTradeImportRow } from '../src/importRows';
import { getUpcomingDividends, itemsFromSnapshot, type UpcomingDividend } from '../src/upcomingDividends';
import { clearDartKey, getDartKey, hasDartKey, setDartKey } from '../src/dart/dartKey';
import { checkDartFilings } from '../src/dart/dartFilings';
import { getEximbankAuthKey, setEximbankAuthKey } from '../src/fx/eximbankKey';
import { getGoogleClientCredentials, setGoogleClientCredentials } from '../src/google/clientCredentials';
import { createBackupZip, restoreBackupZip } from '../src/backup';
import { checkNewWarnings, checkTargetPrices, setNotifier } from '../src/alerts';
import { createApp } from '../src/server';

// 2차 리뷰(2026-12-30)에서 재현된 문제들의 회귀 테스트. 키·계좌·종목·금액은 모두 가짜다.

const realFetch = globalThis.fetch;
const realNow = Date.now;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
/** 정오에서 시작하는 시계 — `advance`로 몇 분씩 넘겨도 날짜가 바뀌지 않는다. ⚠ 되돌리지 않는다(요청 간격 제한이 이 시계로 기다린다). */
const base = Date.parse('2026-12-28T12:00:00+09:00') - realNow();
let shift = 0;
Date.now = () => realNow() + base + shift;
const advance = (min: number) => void (shift += min * 60_000);

let failing = new Set<string>(); // 'confirmed' 또는 종목코드
let kisCalls: string[] = [];
let warned: string[] = [];
let dartList: unknown[] = [];
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  if (u.hostname === '127.0.0.1') return realFetch(url, init);
  if (u.hostname === 'opendart.fss.or.kr') return json({ status: '000', total_count: dartList.length, total_page: 1, list: dartList });
  if (u.pathname.startsWith('/oauth2/token')) return json({ access_token: 'fake', token_type: 'Bearer', expires_in: 86400 });
  if (u.hostname.includes('koreainvestment')) {
    const what = u.pathname.endsWith('/ksdinfo/dividend') ? u.searchParams.get('SHT_CD')! : u.pathname.endsWith('/trading/period-rights') ? 'confirmed' : 'other';
    kisCalls.push(what);
    if (failing.has(what)) return json({ rt_cd: '1', msg_cd: 'X', msg1: '가짜 오류' });
    return json({ rt_cd: '0', msg_cd: 'OK', msg1: '', output: [], output1: [], output2: [] });
  }
  if (u.pathname === '/api/v1/prices') {
    return json({ result: u.searchParams.get('symbols')!.split(',').map((symbol) => ({ symbol, lastPrice: '150', currency: 'USD', timestamp: null })) });
  }
  const w = /\/stocks\/(\w+)\/warnings$/.exec(u.pathname);
  if (w) warned.push(w[1]);
  return json({ result: [] });
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

let account = 10000000;
beforeEach(() => {
  resetDataDir();
  failing = new Set();
  kisCalls = [];
  warned = [];
  dartList = [];
});

type HoldingInput = Parameters<typeof replaceAllHoldings>[0][number];
const held = (broker: string, symbol: string) => ({ broker, accountId: 'a', symbol, name: `가짜${symbol}`, currency: 'KRW', quantity: 1, averagePurchasePrice: 1 }) as HoldingInput;
/** 덜 받은 상태는 계좌마다 메모리에 남는다 — 테스트마다 다른 계좌. */
const setKis = () => setCredentialFields('kis', { appKey: `k${++account}`, appSecret: 's', accountNumber: String(account), accountProductCode: '01' });
const settle = async () => {
  for (let i = 0; i < 200 && (await getUpcomingDividends()).refreshing; i++) await new Promise((r) => setTimeout(r, 20));
  return getUpcomingDividends();
};

test('1. 다가오는 배당: 덜 받은 갱신은 예전 받은 시각을 두고, 못 받은 것만 10분 뒤 다시 받는다', async () => {
  await setKis();
  replaceAllHoldings([held('samsung', '000010'), held('samsung', '000020')], () => false);
  assert.ok((await getUpcomingDividends()).builtAt);
  const file = path.join(DATA_DIR, 'upcoming-dividends.json');
  const old = '2026-12-27T00:00:00.000Z';
  fs.writeFileSync(file, JSON.stringify({ ...readJson<object>('upcoming-dividends.json'), builtDate: '2026-12-27', builtAt: old }));

  failing = new Set(['000020', 'confirmed']);
  assert.equal((await settle()).builtAt, old, '받은 시각은 그대로');
  assert.equal(readJson<{ builtDate: string }>('upcoming-dividends.json').builtDate, '2026-12-27');
  kisCalls = [];
  advance(9);
  assert.equal((await getUpcomingDividends()).refreshing, false);
  assert.deepEqual(kisCalls, [], '10분 안에는 부르지 않는다');

  advance(2);
  await settle();
  assert.deepEqual([...new Set(kisCalls)].sort(), ['000020', 'confirmed'], '이미 받은 000010은 다시 부르지 않는다');
  kisCalls = [];
  advance(11);
  await settle();
  assert.deepEqual(kisCalls, [], '두 번째 실패 뒤에는 20분');

  failing.clear();
  advance(10);
  assert.notEqual((await settle()).builtAt, old);
  assert.equal(readJson<{ builtDate: string }>('upcoming-dividends.json').builtDate, kstToday());
});

test('1. 처음부터 하나도 못 받으면 저장하지 않고 쉬며, 새로고침은 바로 다시 받는다', async () => {
  await setKis();
  replaceAllHoldings([held('samsung', '000010')], () => false);
  failing = new Set(['000010', 'confirmed']);
  assert.equal((await getUpcomingDividends()).builtAt, null);
  assert.equal(fs.existsSync(path.join(DATA_DIR, 'upcoming-dividends.json')), false);
  kisCalls = [];
  await getUpcomingDividends();
  assert.deepEqual(kisCalls, []);
  failing.clear();
  assert.ok((await getUpcomingDividends({ refresh: true })).builtAt);
});

test('1. 늘 실패하는 종목 하나가 받은 시각을 멈추지 않는다 — 이어서 세 번 실패하면 알리고 하루 한 번만 해 본다', async () => {
  await setKis();
  replaceAllHoldings([held('samsung', '000010'), held('samsung', 'BADFUND')], () => false);
  failing = new Set(['BADFUND']);
  const once = await settle();
  assert.equal(once.builtAt, null);
  assert.deepEqual([once.failed, once.missing], [[], [{ symbol: 'BADFUND', name: '가짜BADFUND' }]], '한 번 실패한 종목도 빠졌다고 준다 — 배당이 없는 종목은 아니다');
  advance(11);
  assert.equal((await settle()).builtAt, null);
  advance(21);
  const r = await settle();
  assert.ok(r.builtAt);
  assert.deepEqual(r.failed, [{ symbol: 'BADFUND', name: '가짜BADFUND' }]);
  kisCalls = [];
  advance(40);
  await settle();
  assert.deepEqual(kisCalls, [], '그날은 더 부르지 않는다');

  advance(24 * 60);
  let next = await settle();
  assert.notEqual(next.builtAt, r.builtAt, '다음 날은 한 번에 받은 날을 적는다');
  assert.equal(kisCalls.filter((c) => c === 'BADFUND').length, 1);
  assert.equal(next.failed?.length, 1);

  // 하루에 한 번만 켜도 세 번째 날에는 적는다(횟수는 날이 바뀌어도 이어 센다)
  replaceAllHoldings([held('samsung', '000010'), held('samsung', 'BADFUND'), held('samsung', 'BADFUND2')], () => false);
  failing.add('BADFUND2');
  for (const stamped of [false, false, true]) {
    advance(24 * 60);
    assert.equal((await settle()).builtAt !== next.builtAt, stamped);
  }
  next = await settle();
  assert.equal(next.failed?.length, 2);

  // 종목이 아니라 조회 자체가 안 되면 포기하지 않는다
  advance(24 * 60);
  failing = new Set(['BADFUND', 'BADFUND2', '000010']);
  for (let i = 0; i < 5; i++) {
    assert.equal((await settle()).builtAt, next.builtAt);
    advance(31);
  }
  failing.clear();
  const ok = await settle();
  assert.notEqual(ok.builtAt, next.builtAt);
  assert.deepEqual(ok.failed, []);
});

test('2. 가져오기: 원화 행의 종목코드 앞자리 0을 채운다(달러·영문 코드는 그대로)', () => {
  const trade = { broker: 'samsung', accountId: 'a', side: 'BUY', quantity: 1, price: 1, amount: 1, executedAt: '2026-12-01' };
  const div = { broker: 'samsung', amount: 1, paidDate: '2026-12-01' };
  const symbolOf = (r: ReturnType<typeof parseTradeImportRow> | ReturnType<typeof parseDividendImportRow> | ReturnType<typeof parseHoldingImportRow>) => ('input' in r ? r.input.symbol : r.error);
  assert.equal(symbolOf(parseTradeImportRow({ ...trade, symbol: '5930', currency: 'KRW' })), '005930');
  assert.equal(symbolOf(parseTradeImportRow({ ...trade, symbol: '5930', currency: 'USD' })), '5930');
  assert.equal(symbolOf(parseTradeImportRow({ ...trade, symbol: '0000A0', currency: 'KRW' })), '0000A0');
  assert.equal(symbolOf(parseDividendImportRow({ ...div, symbol: '660', currency: 'KRW' })), '000660');
  assert.equal(symbolOf(parseHoldingImportRow({ broker: 'samsung', accountId: 'a', symbol: '5930', currency: 'KRW', quantity: 1, averagePurchasePrice: 1 })), '005930');
});

test('3. 매매내역 가져오기: 다른 행이 직접 적은 id는 내용이 같은 id 없는 행이 물려받지 않는다', () => {
  const t = (id?: string, symbol = '000010'): ImportTradeInput => ({ broker: 'samsung', accountId: 'a', id, symbol, side: 'BUY', quantity: 1, price: 100, amount: 100, currency: 'KRW', executedAt: '2026-12-01' });
  for (const rows of [[t('id-1'), t()], [t(), t('id-1')]]) {
    replaceAllTrades([t('id-1')], () => false);
    upsertFromImport(rows);
    assert.equal(listTrades().length, 2);
    upsertFromImport(rows);
    assert.equal(listTrades().length, 2, '같은 파일을 다시 넣어도 늘지 않는다');
    replaceAllTrades([t('id-1')], () => false);
    replaceAllTrades(rows, () => false);
    assert.equal(new Set(listTrades().map((x) => x.id)).size, 2);
  }
  // 앞자리 0이 빠진 채 저장된 옛 행은 바로잡힌다
  replaceAllTrades([t('old', '10')], () => false);
  upsertFromImport([t()]);
  assert.deepEqual(listTrades().map((x) => [x.id, x.symbol]), [['old', '000010']]);
});

const conf = (symbol: string, recordDate: string | null, payDate: string): UpcomingDividend => ({
  status: 'confirmed', broker: 'kis', accountId: 'K', symbol, name: symbol, currency: 'KRW', payDate, recordDate, quantity: 10, perShare: 100, grossAmount: 1000, tax: 150, source: 'kis-account',
});
const planned = (symbol: string, records: string[], c: UpcomingDividend[], today: string, until: string, payAfter = 4) => {
  const rows = records.map((d) => ({ record_date: d.replace(/-/g, ''), per_sto_divi_amt: '100', divi_pay_dt: addDays(d, payAfter).replace(/-/g, '/') }));
  const h = { ...held('kis', symbol), accountId: 'K' } as unknown as Parameters<typeof itemsFromSnapshot>[1][number];
  return itemsFromSnapshot({ confirmed: c, krCalendar: {}, kr: { [symbol]: rows }, us: {} }, [h], today, 'K', () => false, until).map((i) => `${i.status} ${i.recordDate}`);
};

test('2. 앞자리 0이 빠진 채 저장된 옛 원화 행은 파일을 열 때 한 번 채운다 — id는 그대로, 달러·영문은 그대로, 옛 백업을 복원해도', async () => {
  const uuid = (n: number) => `${n}1111111-1111-4111-8111-111111111111`;
  const t = (id: string, symbol: string, p: object = {}) => ({ broker: 'samsung', accountId: 'a', id, symbol, name: null, side: 'BUY', quantity: 1, price: 100, amount: 100, currency: 'KRW', commission: null, tax: null, executedAt: '2026-12-01', ...p });
  const old = [
    t(uuid(1), '10'), t(uuid(2), '10'), // 같은 거래 두 건 — 둘 다 옛 행이면 합치지 않는다
    t(uuid(3), '20'), t(uuid(4), '000020'), // 고쳐서 다시 넣은 사본 — 옛 행을 버린다
    t('broker-1', '30'), t(uuid(5), '000030'), // 증권사 id는 버리지 않는다
    t(uuid(6), '10', { currency: 'USD' }), t(uuid(7), 'K55301B12345'), t(uuid(8), '0000A0'),
  ];
  const want = [[uuid(1), '000010'], [uuid(2), '000010'], [uuid(4), '000020'], ['broker-1', '000030'], [uuid(5), '000030'], [uuid(6), '10'], [uuid(7), 'K55301B12345'], [uuid(8), '0000A0']];
  const file = path.join(DATA_DIR, 'trades.json');
  const div = { id: 'd', broker: 'samsung', accountId: 'a', symbol: '10', name: '가짜', currency: 'KRW', amount: 1, paidDate: '2026-12-01', memo: null, tax: null };
  const writeOld = () => {
    fs.writeFileSync(file, JSON.stringify(old));
    fs.writeFileSync(path.join(DATA_DIR, 'dividends.json'), JSON.stringify([div, { ...div, id: 'u', currency: 'USD' }]));
  };
  const check = () => {
    assert.deepEqual(listTrades().map((x) => [x.id, x.symbol]), want);
    assert.deepEqual(readJson<{ id: string; symbol: string }[]>('trades.json').map((x) => [x.id, x.symbol]), want);
    assert.deepEqual(listDividends().map((d) => [d.id, d.symbol]).sort(), [['d', '000010'], ['u', '10']]);
  };
  writeOld();
  const backup = (await createBackupZip('password123')).buffer; // 옛 행이 든 백업
  check();
  assert.equal(migrateKrwTradeSymbols(listTrades()), null, '두 번째부터는 바꿀 것이 없다');
  await restoreBackupZip(backup, 'password123');
  check();
});

test('4. 확정 건은 기준일이 같은 배당만 가린다 — 매주 분배의 같은 달 다른 배당은 남고, 매달·분기는 두 번 세지 않는다', () => {
  const weekly = ['2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27', '2026-12-04', '2026-12-11', '2026-12-18', '2026-12-24'];
  assert.deepEqual(planned('400000', weekly, [conf('400000', '2026-12-11', '2026-12-15')], '2026-12-14', '2026-12-31'), ['confirmed 2026-12-11', 'estimated 2026-12-18', 'estimated 2026-12-24']);
  // 매주인데 다음 일정이 아직 없으면 추정도 남는다
  assert.deepEqual(planned('400000', weekly.slice(0, 6), [conf('400000', '2026-12-11', '2026-12-15')], '2026-12-14', '2026-12-24'), ['confirmed 2026-12-11', 'projected 2026-12-18']);

  // 매달: 일정에 아직 없는 12월분을 15일로 짐작했는데 확정은 10일 — 같은 배당이다
  const monthly = ['2026-07-15', '2026-08-14', '2026-09-15', '2026-10-15', '2026-11-13'];
  assert.deepEqual(planned('300000', monthly, [conf('300000', '2026-12-10', '2026-12-17')], '2026-12-14', '2026-12-31'), ['confirmed 2026-12-10']);
  // 분기: 발표된 일정과 확정의 기준일이 하루 달라도(휴장일 표기) 한 번
  const quarterly = ['2026-03-31', '2026-06-30', '2026-09-30', '2026-12-31'];
  assert.deepEqual(planned('200000', quarterly, [conf('200000', '2026-12-30', '2027-01-20')], '2027-01-04', '2027-01-31', 20), ['confirmed 2026-12-30']);
  // 확정에 기준일이 없으면 달로
  assert.deepEqual(planned('300000', [...monthly, '2026-12-15'], [conf('300000', null, '2026-12-17')], '2026-12-14', '2026-12-31'), ['confirmed null']);
});

test('5. 키 파일이 손상돼도 다시 저장·지우기·비밀번호 백업 복원이 되고, 손상본은 남는다', async () => {
  const client = { clientId: '1-a.apps.googleusercontent.com', clientSecret: 'fake-secret-1' };
  await setDartKey('a'.repeat(40));
  await setEximbankAuthKey('b'.repeat(32));
  await setGoogleClientCredentials(client);
  const backup = (await createBackupZip('password123')).buffer;
  const files = ['dart-key.json', 'eximbank-key.json', 'google-client.json', 'google-account.json'];
  const corrupt = () => files.forEach((f) => fs.writeFileSync(path.join(DATA_DIR, f), '{'));

  corrupt();
  assert.equal(hasDartKey(), false);
  assert.equal(await getEximbankAuthKey(), null);
  await setDartKey('c'.repeat(40));
  assert.equal(await getDartKey(), 'c'.repeat(40));
  corrupt();
  clearDartKey();
  assert.ok((await createBackupZip('password123')).buffer.length > 0);
  corrupt();
  assert.equal((await restoreBackupZip(backup, 'password123')).secrets, 'restored');
  assert.deepEqual([await getDartKey(), await getEximbankAuthKey(), await getGoogleClientCredentials()], ['a'.repeat(40), 'b'.repeat(32), client]);
  for (const f of files) assert.ok(fs.readdirSync(DATA_DIR).some((n) => n.startsWith(`${f}.cache-corrupt-`)), f);
});

test('6. 미국 목표가: 한국 자정을 넘겨도 같은 장에서는 한 번, 다음 장에서는 다시', async () => {
  await setCredentialFields('toss', { clientId: 'fake', clientSecret: 'fake' });
  updatePlanner({ watchTargets: [{ symbol: 'FAKE', above: 100, below: null }] });
  upsertWatchlistEntry({ symbol: 'FAKE', name: '가짜', market: null, currency: 'USD', addedPrice: null });
  setNotifier(() => {});
  const at = (t: string) => checkTargetPrices(Date.parse(`${t}:00+09:00`));
  assert.equal(await at('2026-12-16T23:55'), 1);
  assert.equal(await at('2026-12-17T00:00'), 0);
  assert.equal(await at('2026-12-17T07:00'), 0);
  assert.equal(await at('2026-12-17T21:00'), 1);
  // 관심종목에서 지우면 목표가가 계획에 남아 있어도 알리지 않는다
  removeWatchlistEntry('FAKE');
  assert.equal(await at('2026-12-18T21:00'), 0);
});

test('7. 공시·매수 유의사항: 키를 지운 증권사의 옛 보유 행은 보지 않는다', async () => {
  await setCredentialFields('toss', { clientId: 'fake', clientSecret: 'fake' });
  replaceAllHoldings([held('kiwoom', '000010'), held('samsung', '000020')], () => false);
  await checkNewWarnings();
  assert.deepEqual(warned, ['000020']);

  await setDartKey('f'.repeat(40));
  const at = Date.parse('2026-12-28T10:00:00+09:00');
  await checkDartFilings(at);
  const filing = (n: number, stock: string) => ({ rcept_no: `2026122800000${n}`, stock_code: stock, corp_name: '가짜', report_nm: '유상증자결정', rcept_dt: '20261228' });
  dartList = [filing(2, '000010'), filing(1, '000020')];
  assert.deepEqual((await checkDartFilings(at + 600_000)).map((f) => f.symbol), ['000020']);
});

test('8. 동기화 증권사의 배당을 직접 넣으면 그 증권사 이름으로 알린다', async () => {
  const server = createApp({ apiToken: 't' }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const post = async (broker: string, currency: string) => {
    const res = await realFetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/dividends`, {
      method: 'POST', headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
      body: JSON.stringify({ broker, symbol: 'FAKE', name: 'FAKE', currency, amount: 1, paidDate: '2026-12-01' }),
    });
    return [res.status, ((await res.json()) as { error?: string }).error?.split(' 배당은')[0]];
  };
  try {
    await setCredentialFields('kiwoom', { appKey: 'fake', secretKey: 'fake', appSecret: 'fake' });
    await setKis();
    assert.deepEqual(await post('kiwoom', 'USD'), [409, '키움증권의']);
    assert.deepEqual(await post('kis', 'KRW'), [409, '한국투자증권의 원화']);
    assert.deepEqual(await post('kis', 'USD'), [201, undefined]);
  } finally {
    clearCredential('kiwoom');
    server.close();
  }
});

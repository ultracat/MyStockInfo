import { DATA_DIR, resetDataDir } from './setup';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { invalidateBrokerTokens } from '@ultracat/korea-broker-api';
import { maybeBackgroundDividendSync } from '../src/alerts';
import { restoreBackupZip } from '../src/backup';
import { setCredentialFields } from '../src/credentials';
import { deleteAccountLabel, listAccountLabels, replaceAllAccountLabels, upsertAccountLabel } from '../src/db/accountLabels';
import { addDividend, listDividends } from '../src/db/dividends';
import { listHoldings } from '../src/db/holdingsStore';
import { updatePlanner } from '../src/db/planner';
import { cacheStockName } from '../src/db/stockNames';
import { deleteTrade, listTrades, splitSharedTradeIds } from '../src/db/tradesStore';
import { syncTossDividends } from '../src/dividendSync/toss';
import { AUTO_EXPORT_STATE_FILE } from '../src/google/store';
import * as googleStore from '../src/google/store';
import * as oauth from '../src/google/oauth';
import { clearGoogleClientCredentials, setGoogleClientCredentials } from '../src/google/clientCredentials';
import { parseHoldingImportRow } from '../src/importRows';
import { importDividendsRecords } from '../src/routes/dividends';
import { importHoldingsRecords } from '../src/routes/holdingsStore';
import { importTradesRecords } from '../src/routes/tradesStore';

// 2026-12-31 재검토(데이터 안전)에서 고친 것 — 키·계좌·금액은 가짜다.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;
/** 토스 서버가 응답하는지 — false면 네트워크가 없는 상황. */
let online = true;
let accountCalls = 0;
const ONE_ACCOUNT = [{ accountSeq: 1, accountNo: '99999999999' }];
let tossAccounts = ONE_ACCOUNT;
let withoutDividends = new Set<number>();
/** 계좌 순번 → 배당 금액(없으면 846). */
let amounts: Record<number, string> = {};
/** 같은 배당을 몇 건 돌려주는지. */
let copies = 1;
let tokenGate: Promise<void> | null = null;
let tokenRequested = () => {};
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const u = new URL(input instanceof Request ? input.url : String(input));
  if (u.hostname === '127.0.0.1') return realFetch(input, init);
  if (u.hostname === 'oauth2.googleapis.com') {
    tokenRequested();
    if (tokenGate) await tokenGate;
    return json({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600 });
  }
  if (u.hostname.endsWith('googleapis.com')) return json({ email: 'fake@example.com' });
  if (u.pathname === '/api/v1/accounts') accountCalls++;
  if (!online) throw new TypeError('fetch failed');
  if (u.pathname === '/oauth2/token') return json({ access_token: 't', token_type: 'Bearer', expires_in: 3600 });
  if (u.pathname === '/api/v1/accounts') return json({ result: tossAccounts.map((a) => ({ ...a, accountType: 'BROKERAGE' })) });
  if (u.pathname === '/api/v1/transactions') {
    const seq = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get('X-Tossinvest-Account');
    if (withoutDividends.has(Number(seq))) return json({ result: { transactions: [], hasNext: false, nextCursor: null } });
    return json({
      result: {
        transactions: Array.from({ length: copies }, () => ({ settled: true, isCancellation: false, currency: 'KRW', symbol: '005930', netAmount: amounts[Number(seq)] ?? '846', tax: '154', transactionType: 'DIVIDEND', settlementDate: '2026-05-01' })),
        hasNext: false,
        nextCursor: null,
      },
    });
  }
  return json({}, 404);
}) as typeof fetch;

let seq = 0;
async function connectToss(): Promise<void> {
  await setCredentialFields('toss', { clientId: `client-${++seq}`, clientSecret: 'secret' });
  await invalidateBrokerTokens('toss');
}

beforeEach(() => {
  resetDataDir();
  online = true;
  accountCalls = 0;
  tossAccounts = ONE_ACCOUNT;
  withoutDividends = new Set();
  amounts = {};
  copies = 1;
  tokenGate = null;
  tokenRequested = () => {};
  cacheStockName({ symbol: '005930', name: '가짜전자', market: 'KR', currency: 'KRW', cachedAt: new Date().toISOString() });
});

const dividend = { broker: 'samsung', accountId: 'S1', symbol: '005930', currency: 'KRW', amount: 300, paidDate: '2026-01-06', tax: 46 };
const TRADE_ID = '11111111-1111-4111-8111-111111111111';
const trade = { broker: 'samsung', accountId: 'S1', id: TRADE_ID, symbol: '005930', name: '가짜전자', side: 'BUY', quantity: 1, price: 100, amount: 100, currency: 'KRW', executedAt: '2026-03-02' };
const copied = { ...trade, price: 200, amount: 200, executedAt: '2026-04-02' };

test('토스 표시용 계좌번호를 고치거나 지워도 다음 동기화가 배당을 한 벌 더 쌓지 않는다', async () => {
  await connectToss();
  upsertAccountLabel('toss', '1', { accountNumber: '123-45-678901' });
  const other = addDividend({ broker: 'samsung', accountId: '123-45-678901', symbol: 'X', name: 'x', currency: 'KRW', amount: 1, paidDate: '2026-01-01' });
  await syncTossDividends();
  const toss = () => listDividends().filter((d) => d.broker === 'toss').map((d) => d.accountId);
  assert.deepEqual(toss(), ['123-45-678901']);

  upsertAccountLabel('toss', '1', { accountNumber: '123-45-678902' });
  assert.deepEqual(toss(), ['123-45-678902'], '번호를 고치는 순간 기록도 따라간다');
  await syncTossDividends();
  assert.deepEqual(toss(), ['123-45-678902']);

  deleteAccountLabel('toss', '1');
  await syncTossDividends();
  assert.deepEqual(toss(), ['99999999999']);

  upsertAccountLabel('toss', '1', { accountNumber: '123-45-678901' });
  await syncTossDividends();
  replaceAllAccountLabels([{ broker: 'toss', accountId: '1', label: '별칭만' }]);
  await syncTossDividends();
  assert.equal(toss().length, 1);
  assert.deepEqual(listAccountLabels(), [{ broker: 'toss', accountId: '1', label: '별칭만' }], '예전 번호는 별칭(시트·휴대폰으로 나간다)에 섞이지 않는다');
  assert.equal(listDividends().find((d) => d.id === other.id)?.accountId, '123-45-678901', '다른 증권사 기록은 그대로');
});

test('토스 표시용 번호: 확인된 기록은 고치는 즉시, 처음 보는 옛 기록은 다음 동기화가 정리한다', async () => {
  await connectToss();
  const toss = () => listDividends().map((d) => d.accountId);
  // 이 기능 전에 저장된 기록 — 옛 표기를 확인할 근거가 없다
  upsertAccountLabel('toss', '1', { accountNumber: '123-45-678901' });
  addDividend({ broker: 'toss', accountId: '123-45-678901', symbol: '005930', name: 'n', currency: 'KRW', amount: 846, tax: 154, paidDate: '2026-05-01' });
  deleteAccountLabel('toss', '1');
  assert.deepEqual(toss(), ['123-45-678901']);
  await syncTossDividends();
  assert.deepEqual(toss(), ['99999999999']);
  // 확인된 뒤에는 바로 옮긴다 — 동기화 전에도 화면이 계좌를 맞춘다
  upsertAccountLabel('toss', '1', { accountNumber: '123-45-678901' });
  await syncTossDividends();
  upsertAccountLabel('toss', '1', { accountNumber: '123-45-678902' });
  assert.deepEqual(toss(), ['123-45-678902']);
  deleteAccountLabel('toss', '1');
  assert.deepEqual(toss(), ['99999999999']);
});

test('토스 표시용 번호를 다른 계좌 번호로 잘못 적었다 고쳐도 그 계좌 배당이 옮겨지거나 늘지 않는다', async () => {
  await connectToss();
  tossAccounts = [{ accountSeq: 1, accountNo: '11111111111' }, { accountSeq: 2, accountNo: '22222222222' }];
  const toss = () => listDividends().map((d) => d.accountId).sort();
  for (const before of ['첫 동기화 전', '동기화 뒤']) {
    withoutDividends = new Set([1]);
    if (before === '첫 동기화 전') addDividend({ broker: 'toss', accountId: '22222222222', symbol: '005930', name: 'n', currency: 'KRW', amount: 846, tax: 154, paidDate: '2026-05-01' });
    upsertAccountLabel('toss', '1', { accountNumber: '22222222222' });
    upsertAccountLabel('toss', '1', { accountNumber: '11111111111' });
    assert.deepEqual(toss(), ['22222222222'], before);
    await syncTossDividends();
    await syncTossDividends();
    assert.deepEqual(toss(), ['22222222222'], before);
  }
  // 겹친 채 동기화해도 두 계좌가 서로의 기록을 지우지 않는다
  withoutDividends = new Set();
  upsertAccountLabel('toss', '1', { accountNumber: '22222222222' });
  await syncTossDividends();
  await syncTossDividends();
  assert.deepEqual(toss(), ['11111111111', '22222222222']);
});

const TWO_ACCOUNTS = [{ accountSeq: 1, accountNo: '11111111111' }, { accountSeq: 2, accountNo: '22222222222' }];
const setNumber = (seq: string, accountNumber: string) => upsertAccountLabel('toss', seq, { accountNumber });
const tossRows = () => listDividends().filter((d) => d.broker === 'toss').map((d) => `${d.accountId}:${d.amount}`).sort();
const syncTwice = async () => { await syncTossDividends(); await syncTossDividends(); };

for (const secondEmpty of [false, true]) {
  test(`토스 두 계좌의 표시용 번호를 맞바꾸거나 같게 적어도 배당은 한 벌이다${secondEmpty ? '(한 계좌는 배당 없음)' : ''}`, async () => {
    const start = async () => {
      resetDataDir();
      await connectToss();
      tossAccounts = TWO_ACCOUNTS;
      amounts = { 1: '1000', 2: '2000' };
      if (secondEmpty) withoutDividends = new Set([2]);
    };
    const expected = (one: string, two: string) => [`${one}:1000`, ...(secondEmpty ? [] : [`${two}:2000`])].sort();

    await start();
    setNumber('1', 'AAA');
    setNumber('2', 'BBB');
    await syncTossDividends();
    setNumber('1', 'BBB');
    setNumber('2', 'AAA');
    assert.deepEqual(tossRows(), expected('BBB', 'AAA'), '맞바꾼 직후, 동기화 전');
    await syncTwice();
    assert.deepEqual(tossRows(), expected('BBB', 'AAA'), '맞바꾼 뒤 동기화');

    await start();
    setNumber('1', 'BBB');
    await syncTossDividends();
    setNumber('2', 'BBB');
    await syncTwice();
    assert.deepEqual(tossRows(), expected('11111111111', '22222222222'), '같은 번호면 API 번호로');
    setNumber('1', 'AAA');
    await syncTwice();
    assert.deepEqual(tossRows(), expected('AAA', 'BBB'), '잘못 적은 번호를 고친 뒤');
    deleteAccountLabel('toss', '2');
    await syncTwice();
    assert.deepEqual(tossRows(), expected('AAA', '22222222222'), '한쪽을 지운 뒤');
  });
}

test('토스 키를 다른 계정 것으로 바꾸면 남은 표시용 번호를 새 계좌에 쓰지 않고, 되돌리면 예전 계정의 기록을 다시 잇는다', async () => {
  await connectToss();
  setNumber('1', 'AAA');
  await syncTossDividends();
  await connectToss();
  tossAccounts = [{ accountSeq: 1, accountNo: '88888888888' }];
  await syncTwice();
  assert.deepEqual(tossRows(), ['88888888888:846', 'AAA:846']);
  setNumber('1', 'CCC');
  assert.deepEqual(tossRows(), ['AAA:846', 'CCC:846'], '번호를 고쳐도 예전 계정의 기록은 그대로');
  await connectToss();
  tossAccounts = ONE_ACCOUNT;
  await syncTwice();
  assert.equal(tossRows().length, 2);
});

test('다른 토스 계정의 키로 바꾸면(같은 순번, 다른 API 번호) 예전 계정의 배당을 자기 것으로 보지 않는다', async () => {
  await connectToss();
  await syncTossDividends();
  await connectToss();
  tossAccounts = [{ accountSeq: 1, accountNo: '88888888888' }];
  await syncTossDividends();
  assert.deepEqual(listDividends().map((d) => d.accountId).sort(), ['88888888888', '99999999999']);
});

test('토스 키를 바꾼 뒤 첫 동기화 전에 표시용 번호를 적어도 예전 계정의 기록은 그대로고, 되돌리면 다시 잇는다', async () => {
  await connectToss();
  setNumber('1', 'AAA');
  await syncTossDividends();
  await connectToss();
  tossAccounts = [{ accountSeq: 1, accountNo: '88888888888' }];
  setNumber('1', 'CCC');
  assert.deepEqual(tossRows(), ['AAA:846'], '첫 동기화 전');
  await syncTwice();
  assert.deepEqual(tossRows(), ['AAA:846', 'CCC:846']);
  await connectToss();
  tossAccounts = ONE_ACCOUNT;
  setNumber('1', 'DDD');
  await syncTwice();
  assert.deepEqual(tossRows(), ['CCC:846', 'DDD:846']);
});

test('예전 버전이 두 벌로 쌓은 토스 배당: 계좌가 하나면 새로 받은 것과 똑같은 옛 행만 1:1로 정리한다', async () => {
  const old = (accountId: string, amount = 846, broker: 'toss' | 'samsung' = 'toss') =>
    addDividend({ broker, accountId, symbol: '005930', name: 'n', currency: 'KRW', amount, tax: 154, paidDate: '2026-05-01' });
  // 다른 토스 계정의 기록(tossAccount가 있다)을 먼저 만들어 둔다
  await connectToss();
  tossAccounts = [{ accountSeq: 1, accountNo: '88888888888' }];
  await syncTossDividends();
  await connectToss();
  tossAccounts = ONE_ACCOUNT;
  setNumber('1', 'NEW');
  const others = [old('OLD', 500).id, old('OLD', 846, 'samsung').id, listDividends().find((d) => d.accountId === '88888888888')!.id];
  old('OLD');
  old('NEW');
  // 실제로 같은 날 같은 금액을 두 번 받았다 — API도 두 건을 준다
  copies = 2;
  old('OLD');
  old('NEW');
  const r = await syncTossDividends();
  assert.equal(r.removed, 2);
  await syncTossDividends();
  assert.deepEqual(tossRows(), ['88888888888:846', 'NEW:846', 'NEW:846', 'OLD:500']);
  for (const id of others) assert.ok(listDividends().some((d) => d.id === id));
});

test('예전 버전이 두 벌로 쌓은 토스 배당: 계좌가 둘이거나 조회가 실패하면 지우지 않는다', async () => {
  await connectToss();
  setNumber('1', 'NEW');
  for (const accountId of ['OLD', 'NEW']) addDividend({ broker: 'toss', accountId, symbol: '005930', name: 'n', currency: 'KRW', amount: 846, tax: 154, paidDate: '2026-05-01' });
  online = false;
  await assert.rejects(syncTossDividends());
  assert.equal(tossRows().length, 2);
  online = true;
  tossAccounts = [{ accountSeq: 1, accountNo: '99999999999' }, { accountSeq: 2, accountNo: '22222222222' }];
  withoutDividends = new Set([2]);
  await syncTwice();
  assert.deepEqual(tossRows(), ['NEW:846', 'OLD:846']);
});

test('배당 시트 가져오기: 시트 행이 전부 API 동기화 것이면 직접 입력한 배당을 지우지 않는다', async () => {
  await connectToss();
  await importDividendsRecords([dividend]);
  const r = await importDividendsRecords([{ ...dividend, broker: 'toss', accountId: '1' }], { fullReplace: true });
  assert.deepEqual(r, { added: 0, failed: [], skipped: 1 });
  assert.equal(listDividends().length, 1);
});

test('배당 CSV를 다시 가져오면 이미 있는 기록은 1:1로 건너뛰고 수를 알린다', async () => {
  // 같은 날 같은 금액을 두 번 받은 두 행은 처음엔 둘 다 들어간다
  assert.equal((await importDividendsRecords([dividend, dividend])).added, 2);
  const again = await importDividendsRecords([dividend, dividend, dividend, { ...dividend, amount: 301 }, { ...dividend, accountId: 'S2' }]);
  assert.equal(again.added, 3);
  assert.equal(again.duplicates, 2);
  assert.equal(listDividends().length, 5);
});

test('매매 CSV: 행을 id까지 복사해 고친 행은 다른 거래로 저장하고, 다시 가져와도 늘지 않는다', async () => {
  assert.equal((await importTradesRecords([trade, copied])).added, 2);
  assert.deepEqual(listTrades().map((t) => t.price).sort(), [100, 200]);
  const ids = listTrades().map((t) => t.id);
  assert.equal(new Set(ids).size, 2);
  await importTradesRecords([trade, copied]);
  assert.deepEqual(listTrades().map((t) => t.id).sort(), ids.sort());
  // 전부 같은 행은 같은 거래가 두 번 들어온 것 — 몇 건인지 알린다
  const same = await importTradesRecords([trade, trade]);
  assert.deepEqual([same.added, same.duplicates], [1, 1]);
  assert.equal(listTrades().length, 2);
});

const saved = () => listTrades().map((t) => [t.price, t.commission ?? 0]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

for (const fullReplace of [false, true]) {
  test(`매매 ${fullReplace ? '시트' : 'CSV'}: 복사한 행이 있는 파일을 다시 정렬해 가져와도 원래 행의 id가 그대로다`, async () => {
    await importTradesRecords([trade, copied], { fullReplace });
    const ids = Object.fromEntries(listTrades().map((t) => [t.price, t.id]));
    assert.equal(ids[100], TRADE_ID);
    for (let i = 0; i < 2; i++) await importTradesRecords([copied, trade], { fullReplace });
    assert.deepEqual(Object.fromEntries(listTrades().map((t) => [t.price, t.id])), ids);
    assert.equal(listTrades().length, 2);
  });
}

test('매매 CSV: 복사한 행만 다시 가져와도 원본을 덮어쓰지 않는다', async () => {
  // 원본이 증권사 체결번호인 계좌도 같다
  for (const id of [TRADE_ID, '20260302-0001']) {
    resetDataDir();
    await importTradesRecords([{ ...trade, id }, { ...copied, id }]);
    await importTradesRecords([{ ...copied, id }]);
    assert.deepEqual(saved(), [[100, 0], [200, 0]]);
    assert.ok(listTrades().some((t) => t.id === id && t.price === 100));
  }
});

test('매매 가져오기: 수수료만 다른 같은 id의 두 행은 둘 다 남는다', async () => {
  const rows = [{ ...trade, commission: 1 }, { ...trade, commission: 9 }];
  for (const fullReplace of [false, true]) {
    resetDataDir();
    const r = await importTradesRecords(rows, { fullReplace });
    assert.equal(r.added, 2);
    await importTradesRecords([...rows].reverse(), { fullReplace });
    if (!fullReplace) await importTradesRecords([rows[1]]);
    assert.deepEqual(saved(), [[100, 1], [100, 9]]);
    assert.equal(new Set(listTrades().map((t) => t.id)).size, 2);
  }
});

test('매매 시트(전체 교체): 전부 같은 두 행도 둘 다 남긴다', async () => {
  for (let i = 0; i < 2; i++) assert.equal((await importTradesRecords([trade, trade], { fullReplace: true })).added, 2);
  assert.equal(new Set(listTrades().map((t) => t.id)).size, 2);
});

test('예전 시트 가져오기가 한 id로 저장해 둔 두 거래도 다시 가져올 때 나뉜다', async () => {
  const row = { ...trade, commission: null, tax: null };
  fs.writeFileSync(path.join(DATA_DIR, 'trades.json'), JSON.stringify([row, { ...row, price: 200, amount: 200, executedAt: '2026-04-02' }]));
  await importTradesRecords([trade, copied]);
  assert.deepEqual(saved(), [[100, 0], [200, 0]]);
  assert.equal(new Set(listTrades().map((t) => t.id)).size, 2);
});

test('예전에 한 id로 저장된 거래는 저장소를 열 때 한 번 나뉜다 — 증권사 체결번호는 그대로', async () => {
  const row = { ...trade, commission: null, tax: null };
  const write = (rows: unknown[]) => fs.writeFileSync(path.join(DATA_DIR, 'trades.json'), JSON.stringify(rows));
  const kbLive = { ...row, broker: 'kb', id: '20260302-1' };
  const kis = { ...row, broker: 'kis', accountId: '12345678-01', id: '20260302-0001' };
  const api = [kis, { ...kis, price: 200 }, { ...kis, id: TRADE_ID }, { ...kis, id: TRADE_ID, price: 200 }, kbLive, { ...kbLive, price: 200 }];
  write([row, { ...row, price: 200, amount: 200 }, ...api]);
  const first = listTrades();
  const mine = first.filter((t) => t.broker === 'samsung');
  assert.deepEqual(mine.map((t) => t.price), [100, 200]);
  assert.equal(mine[0].id, TRADE_ID);
  assert.notEqual(mine[1].id, TRADE_ID);
  assert.deepEqual(first.slice(2).map((t) => t.id), api.map((t) => t.id));
  // 파일에 남아 다시 열어도 같은 id다
  const onDisk = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'trades.json'), 'utf8'));
  assert.deepEqual(onDisk.map((t: { id: string }) => t.id), first.map((t) => t.id));
  assert.equal(splitSharedTradeIds(onDisk), null);

  await importTradesRecords([{ ...trade, id: mine[1].id, price: 250, amount: 250 }], { update: true });
  assert.deepEqual(listTrades({ broker: 'samsung' }).map((t) => t.price), [100, 250]);
  deleteTrade('samsung', 'S1', TRADE_ID);
  assert.deepEqual(listTrades({ broker: 'samsung' }).map((t) => t.price), [250]);
});

test('매매 시트 가져오기: id가 겹친 두 행 중 하나를 지워도 다른 하나는 남는다', async () => {
  await importTradesRecords([trade, copied], { fullReplace: true });
  assert.equal(listTrades().length, 2);
  deleteTrade('samsung', 'S1', TRADE_ID);
  assert.deepEqual(listTrades().map((t) => t.price), [200]);
});

const OTHER_ID = '22222222-2222-4222-8222-222222222222';

test('매매 가져오기: 복사한 행의 새 id는 파일의 다른 id와 겹치지 않고, 나눈 수를 알린다', async () => {
  for (const fullReplace of [false, true]) {
    resetDataDir();
    assert.equal((await importTradesRecords([trade, copied], { fullReplace })).newIds, 1);
    const copyId = listTrades().find((t) => t.price === 200)!.id;
    // 다시 내보낸 파일에서 복사본을 300으로 고치고, 첫 행을 또 복사해 200으로 만들었다
    const r = await importTradesRecords([trade, { ...trade, id: copyId, price: 300, amount: 300 }, copied], { fullReplace });
    assert.deepEqual([r.added, r.newIds], [3, 1]);
    assert.deepEqual(saved(), [[100, 0], [200, 0], [300, 0]]);
    assert.equal(new Set(listTrades().map((t) => t.id)).size, 3);
    assert.equal((await importTradesRecords(listTrades(), { fullReplace })).newIds, 0);
  }
});

test('매매 CSV: 원본을 고친 행이 복사본 뒤에 있어도 원본이 고쳐진다', async () => {
  await importTradesRecords([trade, copied]);
  await importTradesRecords([copied, { ...trade, price: 150, amount: 150 }]);
  assert.deepEqual(saved(), [[150, 0], [200, 0]]);
  assert.equal(listTrades().find((t) => t.price === 150)?.id, TRADE_ID);
});

test('화면의 수정: 다른 거래와 같은 내용으로 고쳐도 그 행이 바뀌고, 없는 행이면 이유를 알린다', async () => {
  await importTradesRecords([trade, copied]);
  const r = await importTradesRecords([copied], { update: true });
  assert.deepEqual([r.added, r.failed], [1, []]);
  assert.deepEqual(saved(), [[200, 0], [200, 0]]);
  assert.ok(listTrades().some((t) => t.id === TRADE_ID && t.price === 200));
  const missing = await importTradesRecords([{ ...trade, id: OTHER_ID }], { update: true });
  assert.deepEqual([missing.added, missing.failed.length], [0, 1]);
  assert.equal(listTrades().length, 2);
});

test('예전에 한 id로 저장된 두 거래: id 없는 시트를 가져와도 id가 겹치지 않는다', async () => {
  const rows = [trade, copied].map((t) => ({ ...t, commission: null, tax: null }));
  fs.writeFileSync(path.join(DATA_DIR, 'trades.json'), JSON.stringify(rows));
  await importTradesRecords(rows.map((t) => ({ ...t, id: '' })), { fullReplace: true });
  assert.deepEqual(saved(), [[100, 0], [200, 0]]);
  assert.equal(new Set(listTrades().map((t) => t.id)).size, 2);
});

test('보유종목 가져오기: 시세를 못 받고 평가금액이 비었거나 0이면 수량×현재가로 계산한다', async () => {
  const row = { broker: 'samsung', accountId: 'S1', symbol: '005930', currency: 'KRW', quantity: 10, averagePurchasePrice: 90, lastPrice: 100 };
  for (const extra of [{}, { marketValue: 0 }]) {
    await importHoldingsRecords([{ ...row, ...extra }]);
    const [h] = listHoldings();
    assert.deepEqual([h.marketValue, h.profitLossAmount], [1000, 100]);
  }
  await importHoldingsRecords([{ ...row, marketValue: 990 }]);
  assert.equal(listHoldings()[0].marketValue, 990, '적어 둔 평가금액은 그대로 쓴다');
});

test('원화 종목코드는 시장 칸이 비었거나 국내 시장이면 6자리로 채우고, 해외 시장이면 그대로 둔다', () => {
  const parse = (market: string, currency: string) => {
    const r = parseHoldingImportRow({ broker: 'samsung', accountId: 'S1', symbol: '5930', market, currency, quantity: 1, averagePurchasePrice: 1 });
    assert.ok('input' in r);
    return [r.input.symbol, r.input.market];
  };
  assert.deepEqual(parse('KOSPI', 'KRW'), ['005930', 'KOSPI']);
  assert.deepEqual(parse('KOSDAQ', 'KRW'), ['005930', 'KOSDAQ']);
  for (const market of ['', 'KR', 'KRX', 'konex', 'Kospi', 'KOSPI ', '코스피', '코스닥', '국내', '한국', 'KOR', 'NXT']) assert.equal(parse(market, 'KRW')[0], '005930', market);
  assert.deepEqual(parse('HK', 'KRW'), ['5930', 'HK']);
  for (const market of ['hk', '홍콩', 'NASDAQ', 'JP']) assert.equal(parse(market, 'KRW')[0], '5930', market);
  assert.deepEqual(parse('US', 'USD'), ['5930', 'US']);
});

test('배당 백그라운드 동기화: 전부 실패하면 30분 뒤 다시 하고, 성공하면 4시간을 기다린다', async () => {
  await connectToss();
  updatePlanner({ alerts: { dividendReceived: true } });
  const at = Date.parse('2026-12-28T10:00:00+09:00');
  const min = 60_000;
  online = false;
  assert.equal(await maybeBackgroundDividendSync(at), true);
  online = true;
  assert.equal(await maybeBackgroundDividendSync(at + 29 * min), false);
  assert.equal(await maybeBackgroundDividendSync(at + 30 * min), true);
  assert.ok(accountCalls > 0);
  assert.equal(listDividends().length, 1);
  assert.equal(await maybeBackgroundDividendSync(at + 90 * min), false);
  assert.equal(await maybeBackgroundDividendSync(at + 271 * min), true);
});

test('복원: 손으로 만든 백업의 자동 내보내기 상태는 받지 않는다', async () => {
  const zip = new AdmZip();
  zip.addFile(AUTO_EXPORT_STATE_FILE, Buffer.from(JSON.stringify({ enabled: true })));
  const r = await restoreBackupZip(zip.toBuffer());
  assert.deepEqual([r.restored, r.skipped], [[], [AUTO_EXPORT_STATE_FILE]]);
  assert.equal(fs.existsSync(path.join(DATA_DIR, AUTO_EXPORT_STATE_FILE)), false);
});

test('복원: 폴더가 수만 겹인 작은 zip이 메모리를 다 쓰지 않는다', async () => {
  const depth = 32_000; // 약 64KB — 예전 adm-zip(0.6.1)은 1GB 가까이 썼다
  const flat = Buffer.from('x'.repeat(depth));
  const nested = Buffer.from('a/'.repeat(depth / 2 - 1) + 'aa');
  const zip = new AdmZip();
  zip.addFile(flat.toString(), Buffer.from('{}'));
  const buf = zip.toBuffer();
  for (let i = buf.indexOf(flat); i >= 0; i = buf.indexOf(flat)) nested.copy(buf, i);
  const before = process.memoryUsage().rss;
  await restoreBackupZip(buf).catch(() => undefined);
  const grownMb = (process.memoryUsage().rss - before) / 1e6;
  assert.ok(grownMb < 150, `메모리가 ${Math.round(grownMb)}MB 늘었다`);
  assert.deepEqual(fs.readdirSync(DATA_DIR).filter((n) => n.startsWith('a')), []);
});

test('Google 로그인이 끝나는 도중 클라이언트를 지우면 늦은 응답이 연결을 되살리지 않는다', { timeout: 10_000 }, async () => {
  const client = { clientId: '1-a.apps.googleusercontent.com', clientSecret: 'fakefakefake' };
  /** 로그인을 시작하고 콜백 주소를 돌려준다(Electron 밖에서는 로그인 주소를 콘솔에 적는다). */
  const begin = async (): Promise<string> => {
    let authUrl = '';
    const log = console.log;
    console.log = (...args: unknown[]) => { authUrl ||= /https:\S+/.exec(String(args[0]))?.[0] ?? ''; };
    try {
      await oauth.startConnectFlow();
      while (!authUrl) await new Promise((r) => setTimeout(r, 5));
    } finally {
      console.log = log;
    }
    const q = new URL(authUrl).searchParams;
    return `${q.get('redirect_uri')}?code=c&state=${q.get('state')}`;
  };

  await setGoogleClientCredentials(client);
  let release = () => {};
  tokenGate = new Promise<void>((r) => (release = r));
  const reached = new Promise<void>((r) => (tokenRequested = r));
  const callback = realFetch(await begin());
  await reached;
  // DELETE /api/google/client와 같은 순서
  oauth.cancelConnectFlow();
  await googleStore.clearAccount();
  clearGoogleClientCredentials();
  release();
  await callback;
  const state = await googleStore.getState();
  assert.deepEqual([state.refreshToken, state.accessToken, state.email], [null, null, null]);
  assert.deepEqual(oauth.getConnectStatus(), { state: 'idle' });

  // 취소한 뒤 새로 시작한 로그인은 정상으로 끝난다
  tokenGate = null;
  await setGoogleClientCredentials(client);
  await realFetch(await begin());
  assert.equal((await googleStore.getState()).refreshToken, 'RT');
  assert.deepEqual(oauth.getConnectStatus(), { state: 'connected' });
});

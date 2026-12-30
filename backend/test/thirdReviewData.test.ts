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
import { deleteAccountLabel, replaceAllAccountLabels, upsertAccountLabel } from '../src/db/accountLabels';
import { addDividend, listDividends } from '../src/db/dividends';
import { listHoldings } from '../src/db/holdingsStore';
import { updatePlanner } from '../src/db/planner';
import { cacheStockName } from '../src/db/stockNames';
import { deleteTrade, listTrades } from '../src/db/tradesStore';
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
  if (u.pathname === '/api/v1/accounts') return json({ result: [{ accountSeq: 1, accountNo: '99999999999', accountType: 'BROKERAGE' }] });
  if (u.pathname === '/api/v1/transactions') {
    return json({
      result: {
        transactions: [
          { settled: true, isCancellation: false, currency: 'KRW', symbol: '005930', netAmount: '846', tax: '154', transactionType: 'DIVIDEND', settlementDate: '2026-05-01' },
        ],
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
  assert.equal(listDividends().find((d) => d.id === other.id)?.accountId, '123-45-678901', '다른 증권사 기록은 그대로');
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
  // 내용까지 같은 행은 같은 거래가 두 번 들어온 것
  assert.equal((await importTradesRecords([trade, trade])).added, 1);
  assert.equal(listTrades().length, 2);
});

test('매매 시트 가져오기: id가 겹친 두 행 중 하나를 지워도 다른 하나는 남는다', async () => {
  await importTradesRecords([trade, copied], { fullReplace: true });
  assert.equal(listTrades().length, 2);
  deleteTrade('samsung', 'S1', TRADE_ID);
  assert.deepEqual(listTrades().map((t) => t.price), [200]);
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

test('원화 종목코드는 시장 칸이 KOSPI·KOSDAQ이어도 6자리로 채운다', () => {
  const parse = (market: string, currency: string) => {
    const r = parseHoldingImportRow({ broker: 'samsung', accountId: 'S1', symbol: '5930', market, currency, quantity: 1, averagePurchasePrice: 1 });
    assert.ok('input' in r);
    return [r.input.symbol, r.input.market];
  };
  assert.deepEqual(parse('KOSPI', 'KRW'), ['005930', 'KOSPI']);
  assert.deepEqual(parse('KOSDAQ', 'KRW'), ['005930', 'KOSDAQ']);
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

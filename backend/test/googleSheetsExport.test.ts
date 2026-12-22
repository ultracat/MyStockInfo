import { resetDataDir } from './setup';
import { beforeEach, afterEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { getAdapter } from '@ultracat/korea-broker-api';
import { replaceAllHoldings } from '../src/db/holdingsStore';
import { upsertAccountLabel } from '../src/db/accountLabels';
import { upsertSnapshot } from '../src/db/portfolioSnapshots';
import { setUsdKrwRate } from '../src/db/settings';
import * as googleStore from '../src/google/store';
import { buildExportPayload, exportAll } from '../src/google/sheetsSync';
import { APP_VERSION } from '../src/generated/appInfo';

const SHEET_ID = 'fake-sheet-id';
const TABS = ['Holdings', 'Trades', 'Dividends', 'AccountLabels', 'Snapshots', 'Meta'];

const realFetch = globalThis.fetch;
let writes: { tab: string; values: string[][] }[] = [];
let failTab: string | null = null;

/** 가짜 Sheets API — 연결된 스프레드시트에 6개 탭이 다 있다고 답하고, 쓰기만 순서대로 기록한다. */
const fakeSheets = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  assert.equal(url.hostname, 'sheets.googleapis.com');
  if (init?.method === 'PUT') {
    const { range, values } = JSON.parse(String(init.body)) as { range: string; values: string[][] };
    if (range === failTab) return Response.json({ error: { message: 'fake failure' } }, { status: 500 });
    writes.push({ tab: range, values });
  }
  return Response.json({ sheets: TABS.map((title) => ({ properties: { title } })) });
}) as typeof fetch;

beforeEach(async () => {
  resetDataDir();
  writes = [];
  failTab = null;
  globalThis.fetch = fakeSheets;
  await googleStore.setTokens({ refreshToken: 'fake-refresh', accessToken: 'fake-access', expiresAt: Date.now() + 3_600_000 });
  await googleStore.setSpreadsheetInfo(SHEET_ID, `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`);

  replaceAllHoldings(
    [{ broker: 'toss', accountId: '1', symbol: '000000', name: '가짜종목', quantity: 1, averagePurchasePrice: 100 }],
    () => false
  );
  upsertAccountLabel('toss', '1', { label: '예시계좌', accountNumber: '123-45-678901' });
  upsertSnapshot({ date: '2000-01-02', totalMarketValueKrw: 110, totalPurchaseAmountKrw: 100, totalProfitLossKrw: 10 });
  setUsdKrwRate(1000);
});

afterEach(() => {
  globalThis.fetch = realFetch;
  mock.restoreAll();
});

test('exportAll — 6개 탭을 각 헤더로 쓰고 Meta를 처음(진행 중)과 맨 마지막(완료)에 쓴다', async () => {
  const result = await exportAll();
  assert.equal(result.spreadsheetId, SHEET_ID);
  assert.match(result.spreadsheetUrl, /fake-sheet-id/);
  assert.deepEqual(writes.map((w) => w.tab), ['Meta', ...TABS]);
  // 첫 Meta는 "내보내는 중" — exportedAt만 빈칸이고 나머지는 최종과 같다.
  assert.deepEqual(writes[0].values, [
    ['key', 'value'],
    ['schemaVersion', '1'],
    ['exportedAt', ''],
    ['usdKrwRate', '1000'],
    ['appVersion', APP_VERSION],
  ]);

  const rows = Object.fromEntries(writes.map((w) => [w.tab, w.values]));
  assert.deepEqual(rows.AccountLabels, [
    ['broker', 'accountId', 'label', 'accountNumber'],
    ['toss', '1', '예시계좌', '123-45-678901'],
  ]);
  assert.deepEqual(rows.Snapshots, [
    ['date', 'totalMarketValueKrw', 'totalPurchaseAmountKrw', 'totalProfitLossKrw'],
    ['2000-01-02', '110', '100', '10'],
  ]);
  assert.deepEqual(rows.Meta, [
    ['key', 'value'],
    ['schemaVersion', '1'],
    ['exportedAt', result.exportedAt],
    ['usdKrwRate', '1000'],
    ['appVersion', APP_VERSION],
  ]);
  assert.equal(new Date(result.exportedAt).toISOString(), result.exportedAt);
  // 기존 탭의 토스 계좌번호 바꿔치기는 그대로.
  assert.equal(rows.Holdings[1][1], '123-45-678901');
});

test('exportAll — 데이터 탭 쓰기가 실패하면 마지막 Meta의 exportedAt은 빈칸으로 남는다', async () => {
  failTab = 'Dividends';
  await assert.rejects(exportAll(), /fake failure/);
  const lastMeta = writes.filter((w) => w.tab === 'Meta').at(-1);
  assert.deepEqual(lastMeta?.values.find((r) => r[0] === 'exportedAt'), ['exportedAt', '']);
});

test('AccountLabels — 표시 번호가 빈 토스 별칭은 API 계좌번호로 채우고, 직접 입력한 번호가 우선하며 행은 만들지 않는다', async () => {
  const toss = getAdapter('toss');
  mock.method(toss, 'isConfigured', () => true);
  mock.method(toss, 'listAccounts', async () => [
    { id: '1', accountNumber: '999-99-999999' },
    { id: '2', accountNumber: '222-22-222222' },
    { id: '3', accountNumber: '333-33-333333' },
  ]);
  upsertAccountLabel('toss', '2', { label: '번호없음' });
  upsertAccountLabel('kis', '2', { label: '다른증권사' });

  const { accountLabels } = await buildExportPayload();
  assert.deepEqual(accountLabels.slice(1), [
    ['toss', '1', '예시계좌', '123-45-678901'],
    ['toss', '2', '번호없음', '222-22-222222'],
    ['kis', '2', '다른증권사', ''],
  ]);
});

test('buildExportPayload — 두 번 만들어도 같고 exportedAt이 없으며 시트를 부르지 않는다', async () => {
  const first = await buildExportPayload();
  assert.deepEqual(await buildExportPayload(), first);
  assert.deepEqual(first.meta.map((r) => r[0]), ['key', 'schemaVersion', 'usdKrwRate', 'appVersion']);
  assert.equal(writes.length, 0);
});

test('환율을 알 수 없으면 usdKrwRate는 빈칸', async () => {
  setUsdKrwRate(null);
  const { meta } = await buildExportPayload();
  assert.deepEqual(meta.find((r) => r[0] === 'usdKrwRate'), ['usdKrwRate', '']);
});

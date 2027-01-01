import { resetDataDir } from './setup';
import { HOLDINGS_SHEET_HEADER } from '../src/google/sheetSchemas';
import { beforeEach, afterEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { getAdapter } from '@ultracat/korea-broker-api';
import { listHoldings, replaceAllHoldings } from '../src/db/holdingsStore';
import { upsertAccountLabel } from '../src/db/accountLabels';
import { upsertAccountTaxType } from '../src/db/accountTaxTypes';
import { upsertSnapshot } from '../src/db/portfolioSnapshots';
import { updatePlanner } from '../src/db/planner';
import { upsertWatchlistEntry } from '../src/db/watchlist';
import { setUsdKrwRate } from '../src/db/settings';
import * as googleStore from '../src/google/store';
import { addDividend } from '../src/db/dividends';
import {
  _setMonthlyAvgRateSourceForTest,
  buildExportPayload,
  exportAll,
  exportDataType,
  importDataType,
  MOBILE_SPREADSHEET_TITLE,
} from '../src/google/sheetsSync';
import { APP_VERSION } from '../src/generated/appInfo';

/** 사용자가 직접 고치는 기본 "MyStock" 시트 — 데이터 탭 세 개만 있다. */
const SHEET_ID = 'fake-sheet-id';
const MAIN_TABS = ['Holdings', 'Trades', 'Dividends'];
/** 휴대폰용 시트 — 자동(전체) 내보내기만 쓴다. */
const PHONE_ID = 'fake-phone-sheet-id';
const TABS = ['Holdings', 'Trades', 'Dividends', 'AccountLabels', 'Snapshots', 'FxMonthly', 'Watchlist', 'Meta'];

const realFetch = globalThis.fetch;
let writes: { sheet: string; tab: string; values: string[][] }[] = [];
let failTab: string | null = null;
/** 탭 추가(batchUpdate addSheet) — '<시트 ID>:<탭>' */
let addedTabs: string[] = [];
/** 새로 만든 스프레드시트 — 이름과 탭 */
let created: { title: string; tabs: string[] }[] = [];
/** Drive 이름 검색에 걸리는 파일 이름 → ID */
let driveFiles: Record<string, string> = {};
/** 시트별로 지금 있는 탭 */
let sheetTabs: Record<string, string[]> = {};
/** 탭의 행 수(없으면 새 탭 기본값 1,000) — '<시트 ID>:<탭>' */
let gridRows: Record<string, number> = {};

/** 가짜 Sheets·Drive API — 시트마다 있는 탭으로 답하고, 쓰기·탭 추가·생성을 순서대로 기록한다. */
const fakeSheets = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  if (url.hostname === 'www.googleapis.com') {
    const name = /name = '(.*?)'/.exec(url.searchParams.get('q') ?? '')?.[1] ?? '';
    const id = driveFiles[name.replace(/\\'/g, "'")];
    return Response.json({ files: id ? [{ id, webViewLink: `https://docs.google.com/spreadsheets/d/${id}/edit` }] : [] });
  }
  assert.equal(url.hostname, 'sheets.googleapis.com');
  if (url.pathname === '/v4/spreadsheets' && init?.method === 'POST') {
    const body = JSON.parse(String(init.body)) as { properties: { title: string }; sheets: { properties: { title: string } }[] };
    const id = `new-${created.length}`;
    created.push({ title: body.properties.title, tabs: body.sheets.map((t) => t.properties.title) });
    sheetTabs[id] = body.sheets.map((t) => t.properties.title);
    return Response.json({ spreadsheetId: id, spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${id}/edit` });
  }
  const sheet = url.pathname.split('/')[3].replace(/:batchUpdate$/, '');
  if (url.pathname.endsWith(':batchUpdate')) {
    const request = (
      JSON.parse(String(init?.body)) as {
        requests: { addSheet?: { properties: { title: string } }; appendDimension?: { sheetId: number; dimension: string; length: number } }[];
      }
    ).requests[0];
    if (request.appendDimension) {
      const { sheetId, dimension, length } = request.appendDimension;
      assert.equal(dimension, 'ROWS');
      const key = `${sheet}:${sheetTabs[sheet][sheetId]}`;
      gridRows[key] = (gridRows[key] ?? 1000) + length;
      return Response.json({});
    }
    const title = request.addSheet!.properties.title;
    addedTabs.push(`${sheet}:${title}`);
    sheetTabs[sheet] = [...(sheetTabs[sheet] ?? []), title];
    return Response.json({});
  }
  if (init?.method === 'PUT') {
    const { range, values } = JSON.parse(String(init.body)) as { range: string; values: string[][] };
    if (range === failTab) return Response.json({ error: { message: 'fake failure' } }, { status: 500 });
    // 실제 API가 모자란 행을 늘려 주는지는 문서에 없다 — 가짜 서버는 엄격하게 거절한다.
    if (values.length > (gridRows[`${sheet}:${range}`] ?? 1000)) return Response.json({ error: { message: 'exceeds grid limits' } }, { status: 400 });
    writes.push({ sheet, tab: range, values });
  }
  if (/\/values\/[^:]+$/.test(url.pathname) && init?.method !== 'PUT') {
    return Response.json({ values: [] });
  }
  return Response.json({ spreadsheetId: sheet, sheets: (sheetTabs[sheet] ?? []).map((title, sheetId) => ({ properties: { sheetId, title, gridProperties: { rowCount: gridRows[`${sheet}:${title}`] ?? 1000 } } })) });
}) as typeof fetch;

beforeEach(async () => {
  resetDataDir();
  writes = [];
  failTab = null;
  addedTabs = [];
  created = [];
  driveFiles = {};
  gridRows = {};
  sheetTabs = { [SHEET_ID]: [...MAIN_TABS], [PHONE_ID]: [...TABS] };
  globalThis.fetch = fakeSheets;
  await googleStore.setTokens({ refreshToken: 'fake-refresh', accessToken: 'fake-access', expiresAt: Date.now() + 3_600_000 });
  await googleStore.setSpreadsheetInfo(SHEET_ID, `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`);
  await googleStore.setMobileSpreadsheetInfo(PHONE_ID, `https://docs.google.com/spreadsheets/d/${PHONE_ID}/edit`);

  replaceAllHoldings(
    [{ broker: 'toss', accountId: '1', symbol: '000000', name: '가짜종목', quantity: 1, averagePurchasePrice: 100 }],
    () => false
  );
  upsertAccountLabel('toss', '1', { label: '예시계좌', accountNumber: '123-45-678901' });
  upsertSnapshot({ date: '2000-01-02', totalMarketValueKrw: 110, totalPurchaseAmountKrw: 100, totalProfitLossKrw: 10 });
  upsertSnapshot({ date: '2000-01-03', totalMarketValueKrw: 110, totalPurchaseAmountKrw: 100, totalProfitLossKrw: 10, totalAssetsKrw: 500 });
  setUsdKrwRate(1000);
});

afterEach(() => {
  globalThis.fetch = realFetch;
  mock.restoreAll();
  _setMonthlyAvgRateSourceForTest(null);
});

test('exportAll — 휴대폰용 시트에만 모든 탭을 각 헤더로 쓰고 Meta를 처음(진행 중)과 맨 마지막(완료)에 쓴다', async () => {
  mock.method(getAdapter('toss'), 'isConfigured', () => true); // 키가 없으면 토스 행은 휴대폰용에서 빠진다
  mock.method(getAdapter('toss'), 'listAccounts', async () => []);
  const fetchedAt = listHoldings()[0].updatedAt; // 토스 행을 받은 시각
  const result = await exportAll();
  assert.equal(result.spreadsheetId, PHONE_ID);
  assert.match(result.spreadsheetUrl, /fake-phone-sheet-id/);
  assert.deepEqual(writes.map((w) => w.tab), ['Meta', ...TABS]);
  assert.ok(writes.every((w) => w.sheet === PHONE_ID));
  assert.deepEqual(addedTabs, []);
  // 첫 Meta는 "내보내는 중" — exportedAt만 빈칸이고 나머지는 최종과 같다.
  assert.deepEqual(writes[0].values, [
    ['key', 'value'],
    ['schemaVersion', '1'],
    ['exportedAt', ''],
    ['usdKrwRate', '1000'],
    ['appVersion', APP_VERSION],
    ['holdingsFetchedAt.toss', fetchedAt],
  ]);

  const rows = Object.fromEntries(writes.map((w) => [w.tab, w.values]));
  assert.deepEqual(rows.AccountLabels, [
    ['broker', 'accountId', 'label', 'accountNumber', 'taxType'],
    ['toss', '1', '예시계좌', '123-45-678901', ''],
  ]);
  assert.deepEqual(rows.Snapshots, [
    ['date', 'totalMarketValueKrw', 'totalPurchaseAmountKrw', 'totalProfitLossKrw', 'totalAssetsKrw'],
    ['2000-01-02', '110', '100', '10', ''],
    ['2000-01-03', '110', '100', '10', '500'],
  ]);
  assert.deepEqual(rows.Meta, [
    ['key', 'value'],
    ['schemaVersion', '1'],
    ['exportedAt', result.exportedAt],
    ['usdKrwRate', '1000'],
    ['appVersion', APP_VERSION],
    ['holdingsFetchedAt.toss', fetchedAt],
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

test('AccountLabels — 표시 번호가 빈 토스 별칭은 API 계좌번호로 채우고, 직접 입력한 번호가 우선하며 별칭 없는 토스 계좌도 행을 만든다(폰 역맵)', async () => {
  const toss = getAdapter('toss');
  mock.method(toss, 'isConfigured', () => true);
  mock.method(toss, 'listAccounts', async () => [
    { id: '1', accountNumber: '999-99-999999' },
    { id: '2', accountNumber: '222-22-222222' },
    { id: '3', accountNumber: '333-33-333333' },
  ]);
  upsertAccountLabel('toss', '2', { label: '번호없음' });
  upsertAccountLabel('kis', '2', { label: '다른증권사' });
  upsertAccountTaxType('toss', '3', 'ISA');
  upsertAccountTaxType('kb', '123-45-678901', 'IRP'); // 별칭 없이 유형만 정한 계좌

  const { accountLabels } = await buildExportPayload();
  assert.deepEqual(accountLabels.slice(1), [
    ['toss', '1', '예시계좌', '123-45-678901', ''],
    ['toss', '2', '번호없음', '222-22-222222', ''],
    ['kis', '2', '다른증권사', '', ''],
    ['toss', '3', '', '333-33-333333', 'ISA'],
    ['kb', '123-45-678901', '', '', 'IRP'],
  ]);
});

test('buildExportPayload — 두 번 만들어도 같고 exportedAt이 없으며 시트를 부르지 않는다', async () => {
  const first = await buildExportPayload();
  assert.deepEqual(await buildExportPayload(), first);
  assert.deepEqual(first.meta.map((r) => r[0]), ['key', 'schemaVersion', 'usdKrwRate', 'appVersion']);
  assert.equal(writes.length, 0);
});

function usdDividend(paidDate: string, amount: number) {
  addDividend({ broker: 'kis', accountId: '123-45-678901', symbol: 'FAKE', name: 'Fake Corp', currency: 'USD', amount, paidDate, memo: null, tax: null });
}

test('FxMonthly — 달러 배당이 있는 달마다 PC가 배당 환산에 쓰는 월평균 환율(달 순서), 원화 배당 달·환율 없는 달은 빼고 Meta 앞에 쓴다', async () => {
  usdDividend('2026-03-10', 1.5);
  usdDividend('2026-01-15', 2);
  usdDividend('2026-03-20', 1);
  usdDividend('2025-12-05', 3); // 환율 없음 — 행을 만들지 않는다(폰은 현재 환율)
  addDividend({ broker: 'kis', accountId: '123-45-678901', symbol: '000001', name: '가짜전자', currency: 'KRW', amount: 500, paidDate: '2026-02-01', memo: null, tax: null });
  const asked: string[] = [];
  _setMonthlyAvgRateSourceForTest(async (month) => {
    asked.push(month);
    return month === '2025-12' ? null : { rate: month === '2026-01' ? 1450.25 : 1400.5, sampleCount: 20 };
  });
  const { fxMonthly } = await buildExportPayload();
  assert.deepEqual(fxMonthly, [
    ['month', 'usdKrwRate'],
    ['2026-01', '1450.25'],
    ['2026-03', '1400.5'],
  ]);
  assert.deepEqual(asked.sort(), ['2025-12', '2026-01', '2026-03']);

  await exportAll();
  const tabs = writes.map((w) => w.tab);
  assert.deepEqual(tabs.slice(-3), ['FxMonthly', 'Watchlist', 'Meta']);
  assert.deepEqual(writes.find((w) => w.tab === 'FxMonthly')?.values, fxMonthly);
});

test('FxMonthly — 환율 조회가 던져도 내보내기는 막지 않고 그 달만 뺀다, 달러 배당이 없으면 헤더만', async () => {
  assert.deepEqual((await buildExportPayload()).fxMonthly, [['month', 'usdKrwRate']]);
  usdDividend('2026-01-15', 2);
  _setMonthlyAvgRateSourceForTest(async () => {
    throw new Error('fake network');
  });
  assert.deepEqual((await buildExportPayload()).fxMonthly, [['month', 'usdKrwRate']]);
});

test('환율을 알 수 없으면 usdKrwRate는 빈칸', async () => {
  setUsdKrwRate(null);
  const { meta } = await buildExportPayload();
  assert.deepEqual(meta.find((r) => r[0] === 'usdKrwRate'), ['usdKrwRate', '']);
});

test('화면별 내보내기·가져오기는 기본 시트에 쓰고 새 탭을 만들지 않는다', async () => {
  await exportDataType('holdings');
  await importDataType('trades');
  assert.deepEqual(writes.map((w) => `${w.sheet}:${w.tab}`), [`${SHEET_ID}:Holdings`]);
  assert.deepEqual(addedTabs, []);
  assert.deepEqual(created, []);
});

test('기본 시트에서 데이터 탭이 빠졌으면 그 탭만 채운다 — AccountLabels·Snapshots·Meta는 만들지 않는다', async () => {
  sheetTabs[SHEET_ID] = ['Holdings'];
  await exportDataType('holdings');
  assert.deepEqual(addedTabs.sort(), [`${SHEET_ID}:Dividends`, `${SHEET_ID}:Trades`]);
});

test('기본 시트가 없으면 데이터 탭 세 개로 "MyStock"을 만든다', async () => {
  await googleStore.clearSpreadsheetInfo();
  await exportDataType('holdings');
  assert.deepEqual(created, [{ title: 'MyStock', tabs: MAIN_TABS }]);
  assert.equal((await googleStore.getState()).mobileSpreadsheetId, PHONE_ID);
});

test('휴대폰용 시트가 없으면 한 번 만들고 그다음부터는 그 시트를 쓴다 — 기본 시트는 건드리지 않는다', async () => {
  await googleStore.clearMobileSpreadsheetInfo();
  const first = await exportAll();
  assert.deepEqual(created, [{ title: MOBILE_SPREADSHEET_TITLE, tabs: TABS }]);
  const state = await googleStore.getState();
  assert.equal(state.mobileSpreadsheetId, first.spreadsheetId);
  assert.equal(state.spreadsheetId, SHEET_ID);

  const second = await exportAll();
  assert.equal(second.spreadsheetId, first.spreadsheetId);
  assert.equal(created.length, 1);
  assert.ok(writes.every((w) => w.sheet === first.spreadsheetId));
});

test('저장된 휴대폰용 시트 ID가 없으면 같은 이름의 시트를 Drive에서 찾아 쓴다 — "MyStock"과 헷갈리지 않는다', async () => {
  await googleStore.clearMobileSpreadsheetInfo();
  driveFiles = { MyStock: SHEET_ID, [MOBILE_SPREADSHEET_TITLE]: PHONE_ID };
  const result = await exportAll();
  assert.equal(result.spreadsheetId, PHONE_ID);
  assert.deepEqual(created, []);
  assert.equal((await googleStore.getState()).mobileSpreadsheetId, PHONE_ID);
});

test('휴대폰용 시트로 저장된 ID나 이름으로 찾은 시트가 기본 시트와 같으면 쓰지 않고 새로 만든다', async () => {
  await googleStore.setMobileSpreadsheetInfo(SHEET_ID, `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`);
  driveFiles = { [MOBILE_SPREADSHEET_TITLE]: SHEET_ID };
  const result = await exportAll();
  assert.notEqual(result.spreadsheetId, SHEET_ID);
  assert.deepEqual(created, [{ title: MOBILE_SPREADSHEET_TITLE, tabs: TABS }]);
  assert.ok(writes.every((w) => w.sheet !== SHEET_ID));
  assert.deepEqual(addedTabs, []);
});

test('휴대폰용 시트의 Holdings만 끝에 name 컬럼이 있고, 기본 시트 내보내기에는 없다', async () => {
  const row = (symbol: string, name: string) => ({ broker: 'kb' as const, accountId: '123-45-678901', symbol, name, quantity: 2, averagePurchasePrice: 100 });
  replaceAllHoldings([row('000001', '가짜전자'), row('000002', '가짜하이')], () => false);
  const { holdings } = await buildExportPayload();
  assert.deepEqual(holdings[0], [...HOLDINGS_SHEET_HEADER, 'name']);
  assert.ok(holdings.every((r) => r.length === holdings[0].length));
  assert.deepEqual(holdings.slice(1).map((r) => [r[2], r.at(-1)]), [['000001', '가짜전자'], ['000002', '가짜하이']]);
});

test('키를 지운 API 증권사의 보유 행 — 휴대폰용 시트에서만 빠지고 기본 "MyStock" 시트에는 그대로 있다', async () => {
  const row = (broker: 'nh' | 'samsung', symbol: string) => ({ broker, accountId: '123-45-678901', symbol, name: '가짜', quantity: 1, averagePurchasePrice: 100 });
  replaceAllHoldings([row('nh', '000001'), row('samsung', '000002')], () => false);
  assert.deepEqual((await buildExportPayload()).holdings.slice(1).map((r) => r[0]), ['samsung']);
  assert.equal((await exportDataType('holdings')).rowCount, 2);
  assert.deepEqual(writes.at(-1)!.values.slice(1).map((r) => r[0]).sort(), ['nh', 'samsung']);
});

test('Watchlist — 등록 순서와 목표가를 쓰고, 목표가가 없으면 빈칸이다. 메모·현재가는 넣지 않는다', async () => {
  const a = upsertWatchlistEntry({ symbol: 'FAKE', name: 'Fake Corp', market: 'US', currency: 'USD', addedPrice: 12 });
  const b = upsertWatchlistEntry({ symbol: '000001', name: '가짜전자', market: null, currency: null });
  updatePlanner({ watchTargets: [{ symbol: 'FAKE', above: 15.5, below: null }, { symbol: 'OTHER', above: 1, below: null }] });
  const { watchlist } = await buildExportPayload();
  assert.deepEqual(watchlist, [
    ['order', 'symbol', 'name', 'market', 'currency', 'addedAt', 'targetAbove', 'targetBelow'],
    ['1', 'FAKE', 'Fake Corp', 'US', 'USD', a.addedAt, '15.5', ''],
    ['2', '000001', '가짜전자', '', '', b.addedAt, '', ''],
  ]);
});

test('Watchlist 탭이 없는 옛 휴대폰용 시트에는 내보낼 때 탭을 더한다', async () => {
  sheetTabs[PHONE_ID] = TABS.filter((t) => t !== 'Watchlist');
  await exportAll();
  assert.deepEqual(addedTabs, [`${PHONE_ID}:Watchlist`]);
});

test('탭의 행 수(새 탭 1,000행)보다 긴 내보내기 — 모자란 만큼만 행을 늘린 뒤 쓴다', async () => {
  replaceAllHoldings(
    Array.from({ length: 1500 }, (_, i) => ({ broker: 'samsung' as const, accountId: '123-45-678901', symbol: `F${i}`, name: '가짜', quantity: 1, averagePurchasePrice: 1 })),
    () => false
  );
  await exportAll();
  assert.equal(writes.find((w) => w.tab === 'Holdings')?.values.length, 1501);
  assert.deepEqual(gridRows, { [`${PHONE_ID}:Holdings`]: 1501 });
  await exportAll(); // 이미 넉넉하다 — 더 늘리지 않는다
  await exportDataType('holdings');
  assert.deepEqual(gridRows, { [`${PHONE_ID}:Holdings`]: 1501, [`${SHEET_ID}:Holdings`]: 1501 });
});

test('수량 0으로 저장된 보유(예전 버전이 저장한 전량 매도 종목)는 휴대폰용·기본 시트 어디에도 쓰지 않는다', async () => {
  const held = (symbol: string, quantity: number) => ({ broker: 'kb' as const, accountId: '123-45-678901', symbol, name: '가짜', quantity, averagePurchasePrice: 1 });
  replaceAllHoldings([held('000001', 2), held('000002', 0)], () => false);
  assert.deepEqual((await buildExportPayload()).holdings.slice(1).map((r) => r[2]), ['000001']);
  await exportDataType('holdings');
  assert.deepEqual(writes.at(-1)?.values.slice(1).map((r) => r[2]), ['000001']);
});

import { readJson, resetDataDir } from './setup';
import { request } from './helpers/appRequest';
import { beforeEach, afterEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { updatePlanner } from '../src/db/planner';
import { upsertWatchlistEntry } from '../src/db/watchlist';
import { clearCredential, setCredentialFields } from '../src/credentials';
import { replaceAllHoldings, replaceSnapshot } from '../src/db/holdingsStore';
import { upsertSnapshot } from '../src/db/portfolioSnapshots';
import { setUsdKrwRate } from '../src/db/settings';
import * as googleStore from '../src/google/store';
import * as oauth from '../src/google/oauth';
import { setGoogleClientCredentials } from '../src/google/clientCredentials';
import { exportAll, exportDataType, importDataType } from '../src/google/sheetsSync';
import { getAdapter } from '@ultracat/korea-broker-api';
import {
  _flushForTest,
  _startupCheckForTest,
  getAutoExportStatus,
  setAutoExportEnabled,
  startAutoExport,
  stopAutoExport,
} from '../src/google/autoExport';

/** 사용자가 직접 고치는 기본 "MyStock" 시트 — 자동 내보내기는 건드리지 않는다. */
const SHEET_ID = 'fake-sheet-id';
/** 휴대폰용 시트 — 자동 내보내기가 쓰는 곳. */
const PHONE_ID = 'fake-phone-sheet-id';
const TABS = ['Holdings', 'Trades', 'Dividends', 'AccountLabels', 'Snapshots', 'FxMonthly', 'Watchlist', 'Meta'];

const realFetch = globalThis.fetch;
/** 가짜 Google이 받은 요청 순서 — 'put:<탭>', 'clear:<탭>', 'read:<탭>', 'token', 'other' */
let calls: string[] = [];
/** Sheets 요청이 향한 스프레드시트 ID(생성 제외) */
let sheetIds: string[] = [];
let failSheets: { status: number; message: string; code?: string; details?: { reason: string }[] } | null = null;
/** 이 ID의 스프레드시트는 다른 계정 것 — 403. */
let foreignSheetId: string | null = null;
/** 이 ID의 스프레드시트는 지워졌다 — 404. */
let failOnlySheet: string | null = null;
/** 토큰 교환(로그인 콜백)이 성공하게. */
let loginOk = false;

const fakeGoogle = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  if (url.hostname === '127.0.0.1') return realFetch(input, init);
  // 요청마다 한 박자 쉰다 — 잠금이 없으면 동시에 도는 내보내기끼리 섞인다.
  await new Promise((resolve) => setImmediate(resolve));
  if (url.hostname === 'oauth2.googleapis.com') {
    calls.push('token');
    if (loginOk) return Response.json({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 3600 });
    return Response.json({ error: 'invalid_grant' }, { status: 400 });
  }
  if (url.pathname === '/oauth2/v2/userinfo') return Response.json({ email: 'fake@example.com' });
  if (url.hostname === 'www.googleapis.com') {
    calls.push('other');
    return Response.json({ files: [] });
  }
  assert.equal(url.hostname, 'sheets.googleapis.com');
  if (url.pathname !== '/v4/spreadsheets') sheetIds.push(url.pathname.split('/')[3].replace(/:.*$/, ''));
  if (foreignSheetId && url.pathname.includes(foreignSheetId)) {
    calls.push('other');
    return Response.json({ error: { message: 'The caller does not have permission', status: 'PERMISSION_DENIED' } }, { status: 403 });
  }
  if (failOnlySheet && url.pathname.includes(failOnlySheet)) {
    calls.push('other');
    return Response.json({ error: { message: 'Requested entity was not found.', status: 'NOT_FOUND' } }, { status: 404 });
  }
  if (url.pathname === '/v4/spreadsheets' && init?.method === 'POST') {
    calls.push('create');
    return Response.json({ spreadsheetId: 'new-sheet-id', spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/new-sheet-id/edit' });
  }
  if (failSheets) {
    calls.push('other');
    const { status, message, code, details } = failSheets;
    return Response.json({ error: { message, status: code, details } }, { status });
  }
  const values = /\/values\/([^:]+)(:clear)?$/.exec(url.pathname);
  if (init?.method === 'PUT') calls.push(`put:${(JSON.parse(String(init.body)) as { range: string }).range}`);
  else if (values?.[2]) calls.push(`clear:${values[1]}`);
  else if (values) calls.push(`read:${values[1]}`);
  else calls.push('other');
  return Response.json({ sheets: TABS.map((title) => ({ properties: { title } })) });
}) as typeof fetch;

/** 전체 내보내기 횟수 — 한 번에 Holdings를 한 번 쓴다. */
const exportCount = () => calls.filter((c) => c === 'put:Holdings').length;

const holding = (symbol: string, lastPrice = 100) => ({
  broker: 'samsung' as const,
  accountId: '123-45-678901',
  symbol,
  name: '가짜종목',
  quantity: 1,
  averagePurchasePrice: 100,
  lastPrice,
});
const setHoldings = (...rows: ReturnType<typeof holding>[]) => replaceAllHoldings(rows, () => false);

/** 30초를 흘려보내고 그때 시작한 내보내기가 끝날 때까지 기다린다. */
async function elapse(ms = 30_000): Promise<void> {
  mock.timers.tick(ms);
  await _flushForTest();
}

async function connect(expiresInMs = 3_600_000): Promise<void> {
  await googleStore.setTokens({ refreshToken: 'fake-refresh', accessToken: 'fake-access', expiresAt: Date.now() + expiresInMs });
  await googleStore.setSpreadsheetInfo(SHEET_ID, `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`);
  await googleStore.setMobileSpreadsheetInfo(PHONE_ID, `https://docs.google.com/spreadsheets/d/${PHONE_ID}/edit`);
}

beforeEach(async () => {
  resetDataDir();
  calls = [];
  sheetIds = [];
  failSheets = null;
  foreignSheetId = null;
  failOnlySheet = null;
  loginOk = false;
  globalThis.fetch = fakeGoogle;
  await connect();
  setUsdKrwRate(1000);
  mock.timers.enable({ apis: ['setTimeout'] });
  startAutoExport();
  setAutoExportEnabled(true);
});

afterEach(async () => {
  await _flushForTest();
  stopAutoExport();
  mock.timers.reset();
  mock.restoreAll();
  globalThis.fetch = realFetch;
});

test('쓰기 여러 번 → 첫 쓰기 30초 뒤에 한 번만 전체 내보내기', async () => {
  setHoldings(holding('000001'));
  mock.timers.tick(20_000);
  setHoldings(holding('000001', 101));
  upsertSnapshot({ date: '2000-01-02', totalMarketValueKrw: 101, totalPurchaseAmountKrw: 100, totalProfitLossKrw: 1 });
  await elapse(9_999);
  assert.deepEqual(calls, []);
  assert.equal(getAutoExportStatus().pending, true);

  await elapse(1);
  assert.equal(exportCount(), 1);
  assert.equal(calls.at(-1), 'put:Meta');
  const status = getAutoExportStatus();
  assert.equal(status.pending, false);
  assert.equal(status.lastError, null);
  assert.ok(status.lastAt && !Number.isNaN(Date.parse(status.lastAt)));
});

test('자동 내보내기는 휴대폰용 시트에만 쓰고 기본 "MyStock" 시트는 읽지도 쓰지도 않는다', async () => {
  setHoldings(holding('000001'));
  await elapse();
  assert.equal(exportCount(), 1);
  assert.ok(sheetIds.length > 0);
  assert.ok(sheetIds.every((id) => id === PHONE_ID));
  assert.ok(!calls.includes('create'));
});

test('휴대폰용 시트가 아직 없으면 한 번 만들고 다음부터는 그 시트를 쓴다', async () => {
  await googleStore.clearMobileSpreadsheetInfo();
  setHoldings(holding('000001'));
  await elapse();
  assert.equal(calls.filter((c) => c === 'create').length, 1);
  const state = await googleStore.getState();
  assert.equal(state.mobileSpreadsheetId, 'new-sheet-id');
  assert.equal(state.spreadsheetId, SHEET_ID);

  sheetIds = [];
  setHoldings(holding('000001', 101));
  await elapse();
  assert.equal(calls.filter((c) => c === 'create').length, 1);
  assert.equal(exportCount(), 2);
  assert.ok(sheetIds.every((id) => id === 'new-sheet-id'));
});

test('내용이 같으면 Sheets를 부르지 않는다 — 환율·행 순서만 바뀐 것도 같은 내용', async () => {
  setHoldings(holding('000001'), holding('000002'));
  await elapse();
  assert.equal(exportCount(), 1);

  calls = [];
  setUsdKrwRate(1234);
  setHoldings(holding('000002'), holding('000001'));
  await elapse();
  assert.deepEqual(calls, []);

  setHoldings(holding('000001', 101), holding('000002'));
  await elapse();
  assert.equal(exportCount(), 1);
});

test('연결돼 있지 않으면 아무것도 부르지 않고 오류도 남기지 않는다', async () => {
  await googleStore.clearAccount();
  setHoldings(holding('000001'));
  await elapse();
  assert.deepEqual(calls, []);
  assert.equal(getAutoExportStatus().lastError, null);
});

test('내보낼 데이터가 하나도 없으면 시트를 비우지 않는다', async () => {
  setHoldings();
  await elapse();
  assert.deepEqual(calls, []);
});

test('관심종목만 있는 PC도 시트를 비우지 않는다', async () => {
  setHoldings();
  upsertWatchlistEntry({ symbol: 'FAKE', name: 'Fake Corp', market: 'US', currency: 'USD' });
  await elapse();
  assert.deepEqual(calls, []);
});

test('관심종목·목표가가 바뀌면 다시 내보낸다 — 다른 계획만 바뀌면 내용이 같아 내보내지 않는다', async () => {
  setHoldings(holding('000001'));
  await elapse();
  assert.equal(exportCount(), 1);
  upsertWatchlistEntry({ symbol: 'FAKE', name: 'Fake Corp', market: 'US', currency: 'USD' });
  await elapse();
  assert.equal(exportCount(), 2);
  updatePlanner({ watchTargets: [{ symbol: 'FAKE', above: 15, below: null }] });
  await elapse();
  assert.equal(exportCount(), 3);
  updatePlanner({ dividendGoalMonthlyKrw: 1000 });
  await elapse();
  assert.equal(exportCount(), 3);
});

test('토큰이 죽었으면(invalid_grant) lastError만 남기고 재로그인을 시작하지 않는다', async () => {
  await setGoogleClientCredentials({ clientId: '1-fake.apps.googleusercontent.com', clientSecret: 'fake-secret-value' });
  await connect(-1000);
  setHoldings(holding('000001'));
  await elapse();
  assert.deepEqual(calls, ['token']);
  assert.match(getAutoExportStatus().lastError ?? '', /다시 연결/);
  assert.equal(getAutoExportStatus().lastAt, null);
  assert.equal(oauth.getConnectStatus().state, 'idle');
  assert.equal((await googleStore.getState()).refreshToken, 'fake-refresh'); // 재로그인은 계정부터 지운다
});

test('권한 범위 부족(403)도 재로그인 없이 lastError', async () => {
  failSheets = { status: 403, message: 'Request had insufficient authentication scopes.' };
  setHoldings(holding('000001'));
  await elapse();
  assert.match(getAutoExportStatus().lastError ?? '', /다시 연결/);
  assert.equal((await googleStore.getState()).refreshToken, 'fake-refresh');
  assert.equal(oauth.getConnectStatus().state, 'idle');
});

test('실패한 뒤에는 내용이 같아도 다음 쓰기 때 다시 내보낸다', async () => {
  setHoldings(holding('000001'));
  await elapse();
  failSheets = { status: 500, message: 'fake failure' };
  setHoldings(holding('000001', 101));
  await elapse();
  assert.match(getAutoExportStatus().lastError ?? '', /fake failure/);

  failSheets = null;
  calls = [];
  setHoldings(holding('000001')); // 마지막 성공 때와 같은 내용 — 시트는 실패한 시도가 건드렸을 수 있다
  await elapse();
  assert.equal(exportCount(), 1);
  assert.equal(getAutoExportStatus().lastError, null);
});

test('대기 중에 앱이 꺼지면 다음 실행에서 내보내고, 대기가 없었으면 시작할 때 아무것도 안 한다', async () => {
  setHoldings(holding('000001'));
  stopAutoExport(); // 앱 종료
  await elapse();
  assert.deepEqual(calls, []);

  startAutoExport();
  await elapse();
  assert.equal(exportCount(), 1);

  stopAutoExport();
  calls = [];
  startAutoExport();
  await elapse();
  assert.deepEqual(calls, []);
});

test('내보내기·가져오기는 한 줄로 선다 — 전체 내보내기 중간에 끼어들지 않는다', async () => {
  setHoldings(holding('000001'));
  await Promise.all([exportAll(), exportDataType('dividends'), importDataType('trades')]);
  const writes = calls.filter((c) => c !== 'other');
  const full = ['Meta', ...TABS].flatMap((tab) => [`clear:${tab}`, `put:${tab}`]);
  assert.deepEqual(writes, [...full, 'clear:Dividends', 'put:Dividends', 'read:Trades']);
});

test('설정 화면 상태 — 시트 ID와 자동 내보내기 결과를 준다', async () => {
  setHoldings(holding('000001'));
  await elapse();
  mock.timers.reset();
  const { status, body } = await request('GET', '/api/google/status');
  assert.equal(status, 200);
  const reply = body as {
    spreadsheetId: string;
    mobileSpreadsheet: { id: string; url: string } | null;
    autoExport: { lastAt: string; lastError: string | null };
  };
  assert.equal(reply.spreadsheetId, SHEET_ID);
  assert.deepEqual(reply.mobileSpreadsheet, { id: PHONE_ID, url: `https://docs.google.com/spreadsheets/d/${PHONE_ID}/edit` });
  assert.deepEqual(Object.keys(reply.autoExport), ['enabled', 'lastAt', 'lastError']);
  assert.equal(reply.autoExport.lastError, null);
});

test('앞 작업이 실패해도 잠금은 풀린다', async () => {
  failSheets = { status: 500, message: 'fake failure' };
  await assert.rejects(exportDataType('holdings'), /fake failure/);
  failSheets = null;
  await exportDataType('holdings');
  assert.equal(exportCount(), 1);
});

/** 새 PC 상태(자동 내보내기를 켠 적 없음)로 되돌린다. */
function freshPc(): void {
  stopAutoExport();
  resetDataDir();
  startAutoExport();
}

test('켜 둔 채 시작했는데 휴대폰용 시트가 없으면 데이터 쓰기 없이도 한 번 내보내 시트를 만든다', async () => {
  setHoldings(holding('000001'));
  await elapse();
  stopAutoExport();
  await googleStore.clearMobileSpreadsheetInfo();
  calls = [];
  startAutoExport();
  await _startupCheckForTest();
  assert.equal(getAutoExportStatus().pending, true);
  await elapse();
  assert.equal(calls.filter((c) => c === 'create').length, 1);
  assert.equal((await googleStore.getState()).mobileSpreadsheetId, 'new-sheet-id');
});

test('휴대폰용 시트가 이미 있으면 시작할 때 아무것도 안 한다 — 꺼져 있거나 연결 안 돼 있어도', async () => {
  setHoldings(holding('000001'));
  await elapse();
  stopAutoExport();
  calls = [];
  startAutoExport();
  await _startupCheckForTest();
  assert.equal(getAutoExportStatus().pending, false);

  stopAutoExport();
  await googleStore.clearMobileSpreadsheetInfo();
  setAutoExportEnabled(false);
  startAutoExport();
  await _startupCheckForTest();
  assert.equal(getAutoExportStatus().pending, false);

  stopAutoExport();
  setAutoExportEnabled(true);
  mock.timers.tick(30_000);
  await _flushForTest();
  await googleStore.clearAccount();
  await googleStore.clearMobileSpreadsheetInfo();
  stopAutoExport();
  startAutoExport();
  await _startupCheckForTest();
  assert.equal(getAutoExportStatus().pending, false);
});

test('기본은 꺼져 있다 — 쓰기가 있어도 예약·내보내기를 하지 않는다', async () => {
  freshPc();
  await connect();
  assert.equal(getAutoExportStatus().enabled, false);
  setHoldings(holding('000001'));
  assert.equal(getAutoExportStatus().pending, false);
  await elapse();
  assert.deepEqual(calls, []);
});

test('켜면 쓰기가 없어도 한 번 내보낸다 — 지난번과 내용이 같아도', async () => {
  setHoldings(holding('000001'));
  await elapse();
  setAutoExportEnabled(false);
  calls = [];
  setAutoExportEnabled(true);
  assert.equal(getAutoExportStatus().pending, true);
  await elapse();
  assert.equal(exportCount(), 1);
});

test('켠 설정은 파일에 남아 다시 시작해도 유지되고, 끄면 대기 중인 것도 취소한다', async () => {
  assert.equal(readJson<{ enabled: boolean }>('google-auto-export.json').enabled, true);
  stopAutoExport();
  startAutoExport();
  assert.equal(getAutoExportStatus().enabled, true);

  setHoldings(holding('000001'));
  setAutoExportEnabled(false);
  assert.equal(getAutoExportStatus().pending, false);
  await elapse();
  assert.deepEqual(calls, []);
});

test('POST /google/auto-export — 켜고 끄며 boolean이 아니면 400', async () => {
  setAutoExportEnabled(false);
  mock.timers.reset();
  assert.equal((await request('POST', '/api/google/auto-export', { enabled: 'yes' })).status, 400);
  assert.equal(getAutoExportStatus().enabled, false);
  const on = await request('POST', '/api/google/auto-export', { enabled: true });
  assert.equal(on.status, 200);
  assert.equal(getAutoExportStatus().enabled, true);
  await request('POST', '/api/google/auto-export', { enabled: false });
  assert.equal(getAutoExportStatus().enabled, false);
});

test('토스 계좌 목록을 못 받으면 자동 내보내기만 건너뛴다 — 수동은 그대로', async () => {
  const toss = getAdapter('toss');
  mock.method(toss, 'isConfigured', () => true);
  mock.method(toss, 'listAccounts', async () => {
    throw new Error('fake toss failure');
  });
  setHoldings(holding('000001'));
  await elapse();
  assert.deepEqual(calls, []);
  assert.equal(getAutoExportStatus().lastError, '토스 계좌 목록을 못 받아 이번 자동 내보내기를 건너뜀');

  await exportAll();
  assert.equal(exportCount(), 1);
});

const statusReply = async () =>
  (await request('GET', '/api/google/status')).body as {
    spreadsheetId: string | null;
    spreadsheetUrl: string | null;
    mobileSpreadsheet: { id: string; url: string } | null;
  };

test('연결을 해제했다 다시 연결하면 내용이 같아도 다시 내보낸다', async () => {
  setHoldings(holding('000001'));
  await elapse();
  await googleStore.clearAccount();
  await connect();
  calls = [];
  setHoldings(holding('000001'));
  await elapse();
  assert.equal(exportCount(), 1);
});

/** 해제했다가 다시 로그인한 상태(로그인 콜백은 거치지 않는다). */
async function reconnect(): Promise<void> {
  await googleStore.clearAccount();
  await googleStore.setTokens({ refreshToken: 'fake-refresh', accessToken: 'fake-access', expiresAt: Date.now() + 3_600_000 });
  await googleStore.markNewConnection();
  calls = [];
}

test('로그인 만료로 실패한 뒤 다시 연결하면 옛 오류를 바로 지우고, 데이터 쓰기가 없어도 내보낸다', async () => {
  await setGoogleClientCredentials({ clientId: '1-fake.apps.googleusercontent.com', clientSecret: 'fake-secret-value' });
  await connect(-1000); // 만료 → 갱신이 invalid_grant
  setHoldings(holding('000001'));
  await elapse();
  assert.match(getAutoExportStatus().lastError ?? '', /다시 연결/);
  assert.equal(exportCount(), 0);

  await googleStore.clearAccount();
  await connect();
  await googleStore.markNewConnection();
  assert.equal(getAutoExportStatus().lastError, null);
  await elapse();
  assert.equal(exportCount(), 1);
  assert.equal(getAutoExportStatus().lastError, null);
  assert.ok(getAutoExportStatus().lastAt);
});

test('자동 내보내기가 꺼져 있으면 다시 연결해도 내보내지 않는다', async () => {
  setAutoExportEnabled(false);
  setHoldings(holding('000001'));
  await connect();
  await googleStore.markNewConnection();
  await elapse();
  assert.equal(exportCount(), 0);
});

test('다시 연결한 뒤 상태 조회에서 시트가 확인되면 ID·링크를 그대로 보여 준다', async () => {
  mock.timers.reset();
  await reconnect();
  const reply = await statusReply();
  assert.equal(reply.spreadsheetId, SHEET_ID);
  assert.match(reply.spreadsheetUrl ?? '', /fake-sheet-id/);
  assert.equal(reply.mobileSpreadsheet?.id, PHONE_ID);
  const state = await googleStore.getState();
  assert.deepEqual([state.spreadsheetUnconfirmed, state.mobileSpreadsheetUnconfirmed], [false, false]);
  assert.deepEqual(calls, ['other', 'other']); // 시트마다 메타데이터 GET 한 번
  assert.deepEqual(sheetIds.sort(), [SHEET_ID, PHONE_ID].sort());
  await statusReply();
  assert.equal(calls.length, 2);
});

for (const [name, error] of [
  ['404', { status: 404, message: 'Requested entity was not found.', code: 'NOT_FOUND' }],
  ['권한 없음(403 PERMISSION_DENIED)', { status: 403, message: 'The caller does not have permission', code: 'PERMISSION_DENIED' }],
] as const) {
  test(`확인이 ${name}이면 저장해 둔 시트 ID를 지운다`, async () => {
    mock.timers.reset();
    await reconnect();
    failSheets = error;
    const reply = await statusReply();
    assert.deepEqual([reply.spreadsheetId, reply.mobileSpreadsheet], [null, null]);
    const state = await googleStore.getState();
    assert.deepEqual([state.spreadsheetId, state.mobileSpreadsheetId], [null, null]);
  });

  test(`휴대폰용 시트만 확인이 ${name}이면 그 ID만 지운다`, async () => {
    mock.timers.reset();
    await reconnect();
    foreignSheetId = error.status === 403 ? PHONE_ID : null;
    if (error.status === 404) failOnlySheet = PHONE_ID;
    const reply = await statusReply();
    assert.deepEqual([reply.spreadsheetId, reply.mobileSpreadsheet], [SHEET_ID, null]);
    const state = await googleStore.getState();
    assert.deepEqual([state.spreadsheetId, state.mobileSpreadsheetId], [SHEET_ID, null]);
  });
}

test('API가 꺼져 있다는 403은 ID를 지우지 않고 미확인으로 둔다 — 내보내기도 새 시트를 만들지 않는다', async () => {
  mock.timers.reset();
  await reconnect();
  failSheets = {
    status: 403,
    message: 'Google Sheets API has not been used in project 0 before or it is disabled.',
    code: 'PERMISSION_DENIED',
    details: [{ reason: 'SERVICE_DISABLED' }],
  };
  assert.equal((await statusReply()).spreadsheetId, null);
  setHoldings(holding('000001'));
  await assert.rejects(exportAll(), /disabled/);
  assert.ok(!calls.includes('create'));
  const state = await googleStore.getState();
  assert.deepEqual([state.spreadsheetId, state.spreadsheetUnconfirmed], [SHEET_ID, true]);
  assert.deepEqual([state.mobileSpreadsheetId, state.mobileSpreadsheetUnconfirmed], [PHONE_ID, true]);
});

test('확인이 그 밖의 오류면 미확인으로 두고 이번 실행에서는 다시 묻지 않는다', async () => {
  mock.timers.reset();
  await reconnect();
  failSheets = { status: 500, message: 'fake failure' };
  assert.equal((await statusReply()).spreadsheetId, null);
  assert.equal((await statusReply()).mobileSpreadsheet, null);
  assert.equal(calls.length, 2);
  const state = await googleStore.getState();
  assert.deepEqual([state.spreadsheetId, state.spreadsheetUnconfirmed], [SHEET_ID, true]);
});

test('로그인에 성공하면 곧바로 저장해 둔 시트를 확인한다', async () => {
  // 가짜 타이머를 켠 채로 둔다 — 로그인 대기 제한(5분) 타이머가 진짜면 테스트 프로세스가 그동안 안 끝난다.
  await setGoogleClientCredentials({ clientId: '1-fake.apps.googleusercontent.com', clientSecret: 'fake-secret-value' });
  await googleStore.clearAccount();
  calls = [];
  loginOk = true;
  const logs: string[] = [];
  mock.method(console, 'log', (line: string) => logs.push(String(line)));

  await oauth.startConnectFlow();
  while (!logs.some((l) => l.includes('accounts.google.com'))) await new Promise((resolve) => setImmediate(resolve));
  const authUrl = new URL(logs.join('\n').match(/https:\/\/accounts\.google\.com\S+/)![0]);
  const callback = `${authUrl.searchParams.get('redirect_uri')}?code=fake-code&state=${authUrl.searchParams.get('state')}`;
  await (await realFetch(callback, { headers: { Connection: 'close' } })).text();

  assert.equal(oauth.getConnectStatus().state, 'connected');
  const state = await googleStore.getState();
  assert.deepEqual([state.spreadsheetId, state.spreadsheetUnconfirmed], [SHEET_ID, false]);
  assert.deepEqual([state.mobileSpreadsheetId, state.mobileSpreadsheetUnconfirmed], [PHONE_ID, false]);
  oauth.resetStatus();
});

test('다른 계정으로 연결해 옛 휴대폰용 시트에 권한이 없으면 그 계정의 새 휴대폰용 시트를 만든다', async () => {
  await googleStore.markNewConnection();
  foreignSheetId = PHONE_ID;
  setHoldings(holding('000001'));
  await elapse();
  assert.ok(calls.includes('create'));
  const state = await googleStore.getState();
  assert.equal(state.mobileSpreadsheetId, 'new-sheet-id');
  assert.equal(state.spreadsheetId, SHEET_ID); // 기본 시트는 그대로
  assert.equal(getAutoExportStatus().lastError, null);
});

test('같은 연결에서의 403은 새 시트를 만들지 않고 오류', async () => {
  foreignSheetId = PHONE_ID;
  setHoldings(holding('000001'));
  await elapse();
  assert.ok(!calls.includes('create'));
  assert.match(getAutoExportStatus().lastError ?? '', /permission/);
});

const RETRY_MS = 5 * 60_000;

test('실패하면 5분 뒤 한 번만 다시 시도한다', async () => {
  failSheets = { status: 500, message: 'fake failure' };
  setHoldings(holding('000001'));
  await elapse();
  calls = [];
  await elapse(RETRY_MS - 1);
  assert.deepEqual(calls, []);
  await elapse(1);
  assert.ok(calls.length > 0);
  calls = [];
  await elapse(RETRY_MS);
  await elapse(RETRY_MS);
  assert.deepEqual(calls, []); // 다음 쓰기를 기다린다

  failSheets = null;
  setHoldings(holding('000001'));
  await elapse();
  assert.equal(exportCount(), 1);
});

test('다시 시도가 성공하면 오류가 지워진다', async () => {
  failSheets = { status: 500, message: 'fake failure' };
  setHoldings(holding('000001'));
  await elapse();
  failSheets = null;
  await elapse(RETRY_MS);
  assert.equal(exportCount(), 1);
  assert.equal(getAutoExportStatus().lastError, null);
});

for (const [name, stop] of [
  ['끄면', async () => setAutoExportEnabled(false)],
  ['연결을 해제하면', async () => googleStore.clearAccount()],
] as const) {
  test(`${name} 다시 시도하지 않는다`, async () => {
    failSheets = { status: 500, message: 'fake failure' };
    setHoldings(holding('000001'));
    await elapse();
    await stop();
    calls = [];
    await elapse(RETRY_MS);
    assert.deepEqual(calls, []);
  });
}

test('증권사 키를 지우면 데이터 쓰기가 없어도 다시 내보낸다 — 그 증권사의 옛 보유가 폰에 남지 않게', async () => {
  await setCredentialFields('nh', { appKey: 'k', appSecret: 's' });
  replaceAllHoldings([holding('000001'), { ...holding('000002'), broker: 'nh' as const }], () => false);
  await elapse();
  assert.equal(exportCount(), 1);
  clearCredential('nh');
  await elapse();
  assert.equal(exportCount(), 2);
});

test('값이 그대로인 증권사 조회는 시각만 적고 다시 내보내지 않는다 — 다른 데이터로 돌아도 시각만 다른 것은 같은 내용', async () => {
  await setCredentialFields('nh', { appKey: 'k', appSecret: 's' });
  const p = { symbol: '000002', name: '가짜', market: 'KR', currency: 'KRW', quantity: 1, lastPrice: 1, averagePurchasePrice: 1, purchaseAmount: 1, marketValue: 1, profitLossAmount: 0, profitLossRate: 0, commission: null, tax: null } as Parameters<typeof replaceSnapshot>[2][number];
  replaceSnapshot('nh', 'A1', [p]);
  await elapse();
  assert.equal(exportCount(), 1);
  replaceSnapshot('nh', 'A1', [p]);
  assert.ok(readJson('holdings-fetched.json'), '받은 시각은 적혔다');
  assert.equal(getAutoExportStatus().pending, false, '예약도 하지 않는다');
  calls = [];
  replaceAllHoldings([], () => true); // 같은 내용으로 다시 쓰기
  await elapse();
  assert.deepEqual(calls, [], '시각은 내용 비교에 들어가지 않는다');
  clearCredential('nh');
});

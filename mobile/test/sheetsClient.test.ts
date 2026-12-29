import { test } from 'node:test';
import assert from 'node:assert/strict';
import { batchGetUrl, parseSpreadsheetId, readSheet, READ_TABS, SheetsReadError } from '../src/sheets/sheetsClient';

// 시트 읽기 — 가짜 fetch·토큰. ID·토큰은 가짜 값.

const ID = 'FAKE_sheet-id_0123456789abcdefABCDEF';

test('parseSpreadsheetId: 주소 전체·ID만·잘못된 값', () => {
  assert.equal(parseSpreadsheetId(`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`), ID);
  assert.equal(parseSpreadsheetId(`  ${ID}  `), ID);
  assert.equal(parseSpreadsheetId(''), null);
  assert.equal(parseSpreadsheetId('short'), null);
  assert.equal(parseSpreadsheetId('https://example.com/whatever'), null);
  assert.equal(parseSpreadsheetId('https://docs.google.com/spreadsheets/d/abc/edit'), null);
});

test('batchGetUrl: 탭 8개를 ranges로, 서식 없는 값', () => {
  const url = batchGetUrl(ID, READ_TABS);
  assert.equal(
    url,
    `https://sheets.googleapis.com/v4/spreadsheets/${ID}/values:batchGet?ranges=Holdings&ranges=Trades&ranges=Dividends&ranges=AccountLabels&ranges=Snapshots&ranges=FxMonthly&ranges=Watchlist&ranges=Meta&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`,
  );
});

type Reply = { status: number; body?: unknown };

function fakes(replies: Reply[]) {
  const requests: Array<{ url: string; auth: string | null }> = [];
  const tokenCalls: boolean[] = [];
  let invalidated = 0;
  let n = 0;
  const fetch = ((url: string, init: RequestInit) => {
    requests.push({ url, auth: new Headers(init.headers).get('authorization') });
    const r = replies[requests.length - 1];
    if (!r) return Promise.reject(new TypeError('network error'));
    return Promise.resolve(new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status }));
  }) as typeof globalThis.fetch;
  const deps = {
    fetch,
    getToken: ({ interactive }: { interactive: boolean }) => {
      tokenCalls.push(interactive);
      return Promise.resolve(`fake-token-${++n}`);
    },
    invalidateToken: () => {
      invalidated++;
      return Promise.resolve();
    },
  };
  return { deps, requests, tokenCalls, invalidated: () => invalidated };
}

const okBody = { valueRanges: READ_TABS.map((t) => ({ values: t === 'meta' ? [['key', 'value'], ['schemaVersion', 1]] : [] })) };

test('readSheet: Bearer 토큰, 값은 문자열로', async () => {
  const f = fakes([{ status: 200, body: okBody }]);
  const snap = await readSheet(ID, f.deps, { interactive: false });
  assert.equal(f.requests[0].auth, 'Bearer fake-token-1');
  assert.deepEqual(snap.tabs.meta, [['key', 'value'], ['schemaVersion', '1']]);
  assert.deepEqual(snap.tabs.holdings, []);
  assert.deepEqual(f.tokenCalls, [false]);
});

test('readSheet: 401 → 토큰 버리고 비대화형으로 한 번만 재시도', async () => {
  const f = fakes([{ status: 401 }, { status: 200, body: okBody }]);
  await readSheet(ID, f.deps, { interactive: true });
  assert.equal(f.invalidated(), 1);
  assert.deepEqual(f.tokenCalls, [true, false]);
  assert.equal(f.requests[1].auth, 'Bearer fake-token-2');
});

test('readSheet: 401 두 번이면 auth 오류(더 재시도하지 않음)', async () => {
  const f = fakes([{ status: 401 }, { status: 401 }, { status: 200, body: okBody }]);
  await assert.rejects(readSheet(ID, f.deps, { interactive: false }), (e: unknown) => e instanceof SheetsReadError && e.kind === 'auth');
  assert.equal(f.requests.length, 2);
});

test('readSheet: 404·403·네트워크 오류 — 문구에 토큰이 없다', async () => {
  for (const [status, kind] of [
    [404, 'notFound'],
    [403, 'forbidden'],
    [500, 'server'],
  ] as const) {
    const f = fakes([{ status }]);
    await assert.rejects(readSheet(ID, f.deps, { interactive: false }), (e: unknown) => {
      return e instanceof SheetsReadError && e.kind === kind && !e.message.includes('fake-token');
    });
  }
  const f = fakes([]);
  await assert.rejects(readSheet(ID, f.deps, { interactive: false }), (e: unknown) => e instanceof SheetsReadError && e.kind === 'network');
});

test('readSheet: 탭이 빠져 400이면 탭 목록을 받아 있는 탭만 다시 읽는다', async () => {
  const f = fakes([
    { status: 400, body: { error: { message: 'Unable to parse range: Meta' } } },
    { status: 200, body: { sheets: [{ properties: { title: 'Holdings' } }, { properties: { title: 'Dividends' } }] } },
    { status: 200, body: { valueRanges: [{ values: [['broker']] }, {}] } },
  ]);
  const snap = await readSheet(ID, f.deps, { interactive: false });
  assert.match(f.requests[1].url, /\?fields=sheets\.properties\.title$/);
  assert.match(f.requests[2].url, /ranges=Holdings&ranges=Dividends&/);
  assert.deepEqual(snap.tabs, { holdings: [['broker']], dividends: [] });
});

test('readSheet: 날짜 칸은 문자열 그대로(FORMATTED_STRING)', async () => {
  const body = { valueRanges: READ_TABS.map((t) => ({ values: t === 'dividends' ? [['paidDate'], ['2026-01-05']] : [] })) };
  const f = fakes([{ status: 200, body }]);
  const snap = await readSheet(ID, f.deps, { interactive: false });
  assert.match(f.requests[0].url, /dateTimeRenderOption=FORMATTED_STRING/);
  assert.deepEqual(snap.tabs.dividends, [['paidDate'], ['2026-01-05']]);
});

test('readSheet: Watchlist 탭만 없는 옛 PC의 시트 — 나머지 탭은 다 읽고 watchlist는 undefined(빈 탭과 다르다)', async () => {
  const others = READ_TABS.filter((t) => t !== 'watchlist');
  const titles = ['Holdings', 'Trades', 'Dividends', 'AccountLabels', 'Snapshots', 'FxMonthly', 'Meta'];
  const f = fakes([
    { status: 400, body: { error: { message: 'Unable to parse range: Watchlist' } } },
    { status: 200, body: { sheets: titles.map((title) => ({ properties: { title } })) } },
    { status: 200, body: { valueRanges: others.map((t) => ({ values: [[`${t}-header`]] })) } },
  ]);
  const snap = await readSheet(ID, f.deps, { interactive: false });
  assert.doesNotMatch(f.requests[2].url, /Watchlist/);
  assert.equal(snap.tabs.watchlist, undefined);
  for (const t of others) assert.deepEqual(snap.tabs[t], [[`${t}-header`]], t);
});

test('readSheet: Watchlist 탭이 있는데 비었으면 빈 배열이다', async () => {
  const f = fakes([{ status: 200, body: okBody }]);
  assert.deepEqual((await readSheet(ID, f.deps, { interactive: false })).tabs.watchlist, []);
});

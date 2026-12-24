import { DATA_DIR, readJson, resetDataDir } from './setup';
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { HoldingPosition } from '@ultracat/korea-broker-api';
import { clearCredential, setCredentialFields } from '../src/credentials';
import { holdingFetchTimes, listHoldings, replaceAllHoldings, replaceSnapshot } from '../src/db/holdingsStore';
import { buildExportPayload, buildPhoneFileTabs } from '../src/google/sheetsSync';
import { setUsdKrwRate } from '../src/db/settings';
import { onJsonStoreWrite } from '../src/jsonStore';
import { trackAccountList } from '../src/knownAccounts';

// 저장된 보유 행을 증권사에서 마지막으로 받은 시각 — 휴대폰용 내보내기의 Meta `holdingsFetchedAt.<증권사>`. 계좌·종목은 지어낸 값.
const T0 = Date.parse('2026-12-20T00:00:00.000Z');
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const iso = (ms: number) => new Date(ms).toISOString();

let writes: string[] = [];
let off = () => {};
beforeEach(async () => {
  resetDataDir();
  setUsdKrwRate(1000);
  mock.timers.enable({ apis: ['Date'], now: T0 });
  writes = [];
  off = onJsonStoreWrite((f) => writes.push(f));
});
afterEach(() => {
  off();
  mock.timers.reset();
});

const pos = (symbol: string, market = 'KR', lastPrice = 100): HoldingPosition =>
  ({
    symbol, name: symbol, market, currency: market === 'US' ? 'USD' : 'KRW', quantity: 1, lastPrice, averagePurchasePrice: 100,
    purchaseAmount: 100, marketValue: lastPrice, profitLossAmount: 0, profitLossRate: 0, commission: null, tax: null,
  }) as HoldingPosition;
const timesOf = (accountId: string) => {
  const at = holdingFetchTimes();
  return listHoldings({ broker: 'nh', accountId }).map((h) => at(h));
};

test('값이 그대로인 조회도 "마지막으로 받은 시각"은 새로워진다 — holdings.json은 다시 쓰지 않고, 10분 안에는 표시도 다시 쓰지 않는다', () => {
  replaceSnapshot('nh', 'A1', [pos('000001')]);
  assert.deepEqual(timesOf('A1'), [T0]);
  writes = [];
  mock.timers.setTime(T0 + DAY);
  replaceSnapshot('nh', 'A1', [pos('000001')]);
  assert.deepEqual(writes, ['holdings-fetched.json'], '자동 내보내기가 보는 holdings.json은 그대로');
  assert.equal(listHoldings()[0].updatedAt, iso(T0));
  assert.deepEqual(timesOf('A1'), [T0 + DAY]);

  mock.timers.setTime(T0 + DAY + 9 * MIN);
  replaceSnapshot('nh', 'A1', [pos('000001')]);
  assert.equal(writes.length, 1, '1분 자동 새로고침마다 쓰지 않는다');
  mock.timers.setTime(T0 + DAY + 10 * MIN);
  replaceSnapshot('nh', 'A1', [pos('000001')]);
  assert.deepEqual(timesOf('A1'), [T0 + DAY + 10 * MIN]);
});

test('일부 시장만 실패한 조회는 남겨 둔 행의 시각을 올리지 않는다', () => {
  replaceSnapshot('nh', 'A1', [pos('000001'), pos('FAKE', 'US')]);
  mock.timers.setTime(T0 + DAY);
  replaceSnapshot('nh', 'A1', [pos('000001')], { keepMarkets: ['US'] }); // 값이 그대로여도
  assert.deepEqual(timesOf('A1'), [T0, T0]);
  replaceSnapshot('nh', 'A1', [pos('000001', 'KR', 200)], { keepMarkets: ['US'] });
  assert.deepEqual(timesOf('A1'), [T0 + DAY, T0]);
});

test('백업 복원 등으로 행이 바뀌면 옛 표시를 쓰지 않는다, 표시 파일이 깨져도 updatedAt으로', () => {
  replaceSnapshot('nh', 'A1', [pos('000001')]);
  mock.timers.setTime(T0 + 2 * DAY);
  replaceSnapshot('nh', 'A1', [pos('000001')]);
  const older = [{ ...listHoldings()[0], updatedAt: iso(T0 - DAY) }];
  fs.writeFileSync(path.join(DATA_DIR, 'holdings.json'), JSON.stringify(older));
  assert.deepEqual(timesOf('A1'), [T0 - DAY]);
  fs.writeFileSync(path.join(DATA_DIR, 'holdings-fetched.json'), '{ not json');
  assert.deepEqual(timesOf('A1'), [T0 - DAY]);
  fs.writeFileSync(path.join(DATA_DIR, 'holdings-fetched.json'), '{"a":1}');
  assert.deepEqual(timesOf('A1'), [T0 - DAY]);
  assert.ok(readJson('holdings.json'));
});

test('앞날의 시각(시계가 틀렸던 때)은 모르는 것으로 본다', () => {
  replaceSnapshot('nh', 'A1', [pos('000001')]);
  mock.timers.setTime(T0 - DAY);
  assert.deepEqual(timesOf('A1'), [null]);
  replaceSnapshot('nh', 'A1', [pos('000001')]);
  assert.deepEqual(timesOf('A1'), [T0 - DAY]);
});

const fetchedRows = (meta: string[][]) => meta.filter((r) => r[0].startsWith('holdingsFetchedAt.'));

test('내보내기 Meta: API 증권사마다 가장 오래된 행의 조회 시각 — CSV 전용·KB증권은 없고, 다시 내보내도 시각은 그대로', async () => {
  await setCredentialFields('nh', { appKey: 'fake-key', appSecret: 'fake-secret' });
  try {
    replaceSnapshot('nh', 'A1', [pos('000001')]);
    mock.timers.setTime(T0 + DAY);
    replaceSnapshot('nh', 'B1', [pos('000002')]);
    replaceSnapshot('kb', 'K1', [pos('000003')]);
    replaceAllHoldings([{ broker: 'samsung', accountId: 'S1', symbol: '000004', name: '가짜', quantity: 1, averagePurchasePrice: 1 }], () => true);
    mock.timers.setTime(T0 + 5 * DAY);
    const { tabs, exportedAt } = await buildPhoneFileTabs();
    assert.equal(exportedAt, iso(T0 + 5 * DAY));
    assert.deepEqual(fetchedRows(tabs.meta), [['holdingsFetchedAt.nh', iso(T0)]]);
    // 받아 둔 지금 계좌 목록에 없는 옛 계좌의 행은 시각에 넣지 않는다(행은 그대로 나간다)
    trackAccountList('nh')(['B1']);
    const payload = await buildExportPayload();
    assert.deepEqual(fetchedRows(payload.meta), [['holdingsFetchedAt.nh', iso(T0 + DAY)]]);
    assert.equal(payload.holdings.filter((r) => r[0] === 'nh').length, 2);
  } finally {
    await clearCredential('nh');
  }
});

test('내보내기 Meta: 시각을 모르는 행이 있으면 그 증권사는 적지 않는다(폰은 내보낸 시각으로)', async () => {
  await setCredentialFields('nh', { appKey: 'fake-key', appSecret: 'fake-secret' });
  try {
    replaceSnapshot('nh', 'A1', [pos('000001')]);
    fs.writeFileSync(path.join(DATA_DIR, 'holdings.json'), JSON.stringify([{ ...listHoldings()[0], updatedAt: '모름' }]));
    assert.deepEqual(fetchedRows((await buildExportPayload()).meta), []);
  } finally {
    await clearCredential('nh');
  }
});

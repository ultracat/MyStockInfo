import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { isPlatformConfigured, platform, setPlatform } from '@mystock/backend/core';
import { api } from '@frontend/api';
import { loadAllHoldings, resetAllHoldingsCache } from '@frontend/allHoldings';
import { boot, bootStores, resetDeviceData, type BootDeps, type BootWiring } from '../src/boot';
import type { FileBackend } from '../src/platform/fileStore';
import { KEYS_UNREAD_MESSAGE, type SecureStorage } from '../src/platform/secureCredentials';
import { createStartup } from '../src/startup';
import { SHEETS_STATE_FILE } from '../src/sheets/sheetsSync';
import { LAST_LIVE_FILE } from '../src/lastLive/lastLiveCache';
import { LAST_LIVE_RATE_FILE } from '../src/lastLive/lastLiveRate';

// 시작(boot)과 복구 출구를 실제 순서로 — 바깥 자원(파일·보안 저장소·증권사 HTTP)만 가짜. 키·계좌·시트 ID는 가짜 값.

const KIS = { appKey: 'FAKE-APP-KEY', appSecret: 'FAKE-SECRET', accountNumber: '12345678', productCode: '01' };
const SHEET_ID = 'FAKE-sheet-id_0123456789abcdefghijklmnopqrstuv';
const HOLDING = { broker: 'samsung', accountId: '123-45-678901', symbol: '005930', quantity: 3 };

const previous = isPlatformConfigured() ? platform() : null;
after(() => {
  if (previous) setPlatform(previous);
});

function memoryFiles(seed: Record<string, string>) {
  const files = new Map(Object.entries(seed));
  const state = { failList: false, failClear: false };
  const backend: FileBackend = {
    async list() {
      if (state.failList) throw new Error('readdir failed');
      return [...files.keys()];
    },
    read: async (name) => files.get(name) ?? null,
    write: async (name, data) => void files.set(name, data),
    async rename(from, to) {
      files.set(to, files.get(from)!);
      files.delete(from);
    },
    async clear() {
      if (state.failClear) throw new Error('rmdir failed');
      files.clear();
      // 실제 clear()는 폴더째 지우고 다시 만든다 — 목록이 계속 실패하는 상태에서도 그게 되는지는 fileStore.test.ts의 capacitorFileBackend 테스트가 본다.
      state.failList = false;
    },
  };
  return { backend, files, state };
}

function memorySecureStorage(seed: Record<string, string>) {
  const items = new Map(Object.entries(seed));
  const state = { locked: false };
  const guard = () => {
    if (state.locked) throw new Error('keystore locked');
  };
  const storage: SecureStorage = {
    async get(key) {
      guard();
      return items.get(key) ?? null;
    },
    async set(key, value) {
      guard();
      items.set(key, value);
    },
    async remove(key) {
      guard();
      items.delete(key);
    },
    async keys() {
      guard();
      return [...items.keys()];
    },
  };
  return { storage, items, state };
}

const offlineFetch: typeof fetch = async () => {
  throw new TypeError('offline');
};

function deps(files: FileBackend, storage: SecureStorage): BootDeps {
  return { files, secureStorage: storage, brokerFetch: offlineFetch };
}

async function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const original = console.error;
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.error = original;
  }
}

test('손상된 저장 파일이 있어도 앱이 뜬다 — 그 파일만 비우고 알리며, 다른 파일과 키는 그대로', async () => {
  const { backend, files } = memoryFiles({ 'dividends.json': '', 'holdings.json': JSON.stringify([HOLDING]) });
  const { storage } = memorySecureStorage({ 'cred:kis': JSON.stringify(KIS) });
  await quiet(async () => {
    await boot(deps(backend, storage));
    assert.deepEqual(await api.listDividends(), []);
    await bootStores()!.flush();
  });
  assert.deepEqual(bootStores()!.recovered(), ['dividends.json']);
  assert.deepEqual(await api.listHoldingsStore(), [HOLDING]);
  assert.equal((await api.getCredentialStatus()).kis, true);
  assert.equal(files.has('dividends.json'), false);
});

test('시작 때 보안 저장소 목록을 못 읽으면 키 상태는 "없음"이 아니라 오류 — 잠금이 풀리면 다음 요청에서 키가 보인다', async () => {
  const { backend } = memoryFiles({ 'holdings.json': JSON.stringify([HOLDING]) });
  const { storage, state } = memorySecureStorage({ 'cred:kis': JSON.stringify(KIS) });
  state.locked = true;
  await quiet(async () => {
    await boot(deps(backend, storage));
    await assert.rejects(api.getCredentialStatus(), (err: Error) => err.message === KEYS_UNREAD_MESSAGE);
    await assert.rejects(api.listBrokers(), (err: Error) => err.message === KEYS_UNREAD_MESSAGE);
    // 키와 상관없는 로컬 기록은 그대로 읽힌다
    assert.deepEqual(await api.listHoldingsStore(), [HOLDING]);
  });
  state.locked = false;
  assert.equal((await api.getCredentialStatus()).kis, true);
  assert.equal((await api.listBrokers()).find((b) => b.id === 'kis')?.configured, true);
});

test('이 기기 데이터 초기화 — 기록 파일은 지우고 증권사 키·시트 연결은 남긴다', async () => {
  const { backend, files } = memoryFiles({
    'holdings.json': JSON.stringify([HOLDING]),
    'trades.json.corrupt-20261222T000000000Z': '{x',
    [SHEETS_STATE_FILE]: JSON.stringify({ spreadsheetId: SHEET_ID, lastImportAt: '2026-12-22T00:00:00.000Z', exportedAt: '2026-12-21T00:00:00.000Z', usdKrwRate: 1400, skipped: [] }),
  });
  const { storage, items } = memorySecureStorage({ 'cred:kis': JSON.stringify(KIS), 'secret-file:kis-token.json': '{}' });
  await boot(deps(backend, storage));
  assert.deepEqual(await api.listHoldingsStore(), [HOLDING]);

  await resetDeviceData();
  assert.deepEqual([...files.keys()], [SHEETS_STATE_FILE]);
  assert.deepEqual(JSON.parse(files.get(SHEETS_STATE_FILE)!), { spreadsheetId: SHEET_ID });
  assert.deepEqual([...items.keys()].sort(), ['cred:kis', 'secret-file:kis-token.json']);
  // 초기화 뒤에 늦게 온 쓰기가 지운 파일을 되살리지 않는다(화면을 다시 불러오기 전)
  platform().store<unknown[]>('holdings.json', []).write([HOLDING]);
  await bootStores()!.flush();
  assert.equal(files.has('holdings.json'), false);

  // 다시 시작하면 기록은 비어 있고 키는 그대로
  await boot(deps(backend, storage));
  assert.deepEqual(await api.listHoldingsStore(), []);
  assert.equal((await api.getCredentialStatus()).kis, true);
});

// 계좌 목록까지는 되는(자격증명만 읽는다) 온전한 가짜 KIS 키 — 보유 조회는 offlineFetch라 실패한다.
const KIS_FULL = { appKey: 'FAKE-APP-KEY', appSecret: 'FAKE-SECRET', accountNumber: '12345678', accountProductCode: '01' };
const LAST_LIVE = {
  version: 1,
  expected: { kis: ['12345678-01'] },
  brokers: {
    kis: {
      '12345678-01': {
        fetchedAt: '2026-12-23T05:00:00.000Z',
        positions: [{ symbol: '005930', name: '삼성전자', market: null, currency: 'KRW', quantity: 3, lastPrice: 100, averagePurchasePrice: 90, purchaseAmount: 270, marketValue: 300, profitLossAmount: 30, profitLossRate: 0.1, commission: null, tax: null }],
      },
    },
  },
};

test('마지막 조회 값: 증권사가 통째로 안 되면 남겨 둔 값으로 채우고, 이 기기 데이터 초기화가 함께 지운다', async () => {
  const { backend, files } = memoryFiles({ [LAST_LIVE_FILE]: JSON.stringify(LAST_LIVE) });
  const { storage } = memorySecureStorage({ 'cred:kis': JSON.stringify(KIS_FULL) });
  await boot(deps(backend, storage));
  resetAllHoldingsCache();
  const all = await quiet(() => loadAllHoldings());
  assert.deepEqual(all.lastLiveBrokers, { kis: '2026-12-23T05:00:00.000Z' });
  assert.deepEqual(all.fallbackBrokers, {});
  assert.deepEqual(all.failedBrokers, []);
  assert.deepEqual(all.lines.map((l) => [l.broker, l.accountId, l.symbol, l.marketValue]), [['kis', '12345678-01', '005930', 300]]);
  // 실패한 조회는 남겨 둔 값을 건드리지 않는다
  await bootStores()!.flush();
  assert.deepEqual(JSON.parse(files.get(LAST_LIVE_FILE)!), LAST_LIVE);

  await resetDeviceData();
  assert.equal(files.has(LAST_LIVE_FILE), false);
  await boot(deps(backend, storage));
  resetAllHoldingsCache();
  const after = await quiet(() => loadAllHoldings());
  assert.deepEqual(after.lastLiveBrokers, {});
  assert.deepEqual(after.lines, []);
});

test('마지막 조회 환율: 시트 없이도 달러 보유가 합계에 들어가고(출처 = 마지막 조회), 이 기기 데이터 초기화가 함께 지운다', async () => {
  const usd = structuredClone(LAST_LIVE);
  usd.brokers.kis['12345678-01'].positions[0].currency = 'USD';
  const rate = { rate: 1390, fetchedAt: '2026-12-23T05:00:00.000Z' };
  const { backend, files } = memoryFiles({ [LAST_LIVE_FILE]: JSON.stringify(usd), [LAST_LIVE_RATE_FILE]: JSON.stringify(rate) });
  const { storage } = memorySecureStorage({ 'cred:kis': JSON.stringify(KIS_FULL) });
  await boot(deps(backend, storage));
  resetAllHoldingsCache();
  const all = await quiet(() => loadAllHoldings());
  assert.equal(all.fxRate, 1390);
  assert.deepEqual(all.fxFallback, { at: rate.fetchedAt, source: 'last-live' });
  await bootStores()!.flush();
  assert.deepEqual(JSON.parse(files.get(LAST_LIVE_RATE_FILE)!), rate, '못 받은 조회는 남겨 둔 값을 건드리지 않는다');

  await resetDeviceData();
  assert.equal(files.has(LAST_LIVE_RATE_FILE), false);
  await boot(deps(backend, storage));
  resetAllHoldingsCache();
  const after = await quiet(() => loadAllHoldings());
  assert.deepEqual([after.fxRate, after.fxFallback], [null, null]);
});

test('마지막 조회 환율: 토스에서 받은 실시간 환율을 파일에 남긴다', async () => {
  const { backend, files } = memoryFiles({});
  const { storage } = memorySecureStorage({ 'cred:toss': JSON.stringify({ clientId: 'FAKE-ID', clientSecret: 'FAKE-SECRET' }) });
  const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  const brokerFetch = (async (url: string | URL) =>
    String(url).includes('/oauth2/token')
      ? reply({ access_token: 'tok', token_type: 'Bearer', expires_in: 86400 })
      : reply({ result: { baseCurrency: 'USD', quoteCurrency: 'KRW', rate: '1400', midRate: '1395' } })) as typeof fetch;
  await boot({ files: backend, secureStorage: storage, brokerFetch });
  assert.equal((await api.getUsdKrwRate({ forceRefresh: true })).midRate, 1395);
  await bootStores()!.flush();
  const saved = JSON.parse(files.get(LAST_LIVE_RATE_FILE)!) as { rate: number; fetchedAt: string };
  assert.equal(saved.rate, 1395);
  assert.ok(!Number.isNaN(Date.parse(saved.fetchedAt)));
});

test('마지막 조회 값: 그 증권사 키를 지우거나 다시 넣으면 남겨 둔 값을 지운다', async () => {
  for (const change of [() => api.clearCredential('kis'), () => api.setCredential('kis', KIS_FULL)]) {
    const { backend, files } = memoryFiles({ [LAST_LIVE_FILE]: JSON.stringify(LAST_LIVE) });
    const { storage } = memorySecureStorage({ 'cred:kis': JSON.stringify(KIS_FULL) });
    await boot(deps(backend, storage));
    await quiet(change);
    await bootStores()!.flush();
    assert.deepEqual(JSON.parse(files.get(LAST_LIVE_FILE)!), { version: 1, expected: {}, brokers: {} });
  }
});

test('저장 폴더를 못 읽어 시작이 실패하면 복구 화면 상태가 되고, [기록만 초기화] 뒤에는 뜬다 — 키는 그대로', async () => {
  const { backend, files, state } = memoryFiles({ 'holdings.json': JSON.stringify([HOLDING]) });
  const { storage, items } = memorySecureStorage({ 'cred:kis': JSON.stringify(KIS) });
  state.failList = true;
  const startup = createStartup({ boot: () => boot(deps(backend, storage)), reset: resetDeviceData });
  await quiet(async () => {
    await startup.start();
    assert.equal(startup.getState().phase, 'failed');
    await startup.retry();
    assert.equal(startup.getState().phase, 'failed');
    await startup.resetAndRetry();
  });
  assert.equal(startup.getState().phase, 'ready');
  assert.equal(files.size, 0);
  assert.equal(items.has('cred:kis'), true);
  assert.equal((await api.getCredentialStatus()).kis, true);
});

test('초기화가 실패하면 아무것도 지우지 않은 채 실패를 알린다', async () => {
  const { backend, files, state } = memoryFiles({ 'holdings.json': JSON.stringify([HOLDING]) });
  const { storage } = memorySecureStorage({});
  state.failList = true;
  state.failClear = true;
  const startup = createStartup({ boot: () => boot(deps(backend, storage)), reset: resetDeviceData });
  await quiet(async () => {
    await startup.start();
    await startup.resetAndRetry();
  });
  assert.deepEqual(startup.getState(), { phase: 'failed', busy: false, resetFailed: true });
  assert.equal(files.has('holdings.json'), true);
});

test('초기화가 일부만 되고 실패하면 시트 ID는 남기고, 저장을 다시 켠다 — 그 뒤 저장이 메모리에만 남지 않는다', async () => {
  const { backend, files } = memoryFiles({
    'holdings.json': JSON.stringify([HOLDING]),
    [SHEETS_STATE_FILE]: JSON.stringify({ spreadsheetId: SHEET_ID }),
  });
  await boot(deps(backend, memorySecureStorage({}).storage));
  let idAtFailure: unknown;
  backend.clear = async () => {
    files.clear();
    files.set('stuck.json', '1');
    throw new Error('not empty');
  };
  const write = backend.write;
  backend.write = async (name, data) => {
    if (name === SHEETS_STATE_FILE) idAtFailure = JSON.parse(data);
    await write(name, data);
  };
  await assert.rejects(resetDeviceData());
  assert.deepEqual(idAtFailure, { spreadsheetId: SHEET_ID });
  assert.equal(JSON.parse(files.get(SHEETS_STATE_FILE)!).spreadsheetId, SHEET_ID);
  // 화면이 보이는 값과 파일이 같다("지우지 못했습니다")
  assert.deepEqual(JSON.parse(files.get('holdings.json')!), [HOLDING]);
  platform().store<unknown[]>('holdings.json', []).write([]);
  await bootStores()!.flush();
  assert.deepEqual(JSON.parse(files.get('holdings.json')!), []);
});

test('시트 연결·가져온 파일의 상태가 깨졌으면 시작하면서 바로 알림에 올린다. PC 값 캐시는 따로', async () => {
  const { backend } = memoryFiles({ [SHEETS_STATE_FILE]: '', 'phoneFile.json': '', 'sheetFallback.json': '', 'sheetFxMonthly.json': '', 'sheetTrades.json': '', 'sheetWatchlist.json': '' });
  await quiet(() => boot(deps(backend, memorySecureStorage({}).storage)));
  assert.deepEqual([...bootStores()!.recovered()].sort(), [SHEETS_STATE_FILE, 'phoneFile.json'].sort());
  assert.deepEqual([...bootStores()!.recoveredCaches()].sort(), ['sheetFallback.json', 'sheetFxMonthly.json', 'sheetTrades.json', 'sheetWatchlist.json']);
});

// ---------- 시작 순서 (BootWiring) ----------
// 시작 순서(boot.ts 머리 주석 "이 순서를 바꾸지 않는다")와 실패 경로 — 바깥 자원(파일·보안 저장소)은 메모리 가짜,
// 코어·화면 연결 지점(BootWiring)은 부른 순서만 적는 가짜. 실제 boot() 본문을 그대로 탄다. 값은 모두 가짜.

function orderFiles(log: string[], opts: { failList?: boolean; failWritesOf?: { name: string; times: number } } = {}): FileBackend {
  const files = new Map<string, string>();
  return {
    list: async () => {
      log.push('files.list');
      if (opts.failList) throw new Error('disk');
      return [...files.keys()];
    },
    read: async (name) => files.get(name) ?? null,
    write: async (name, data) => {
      const failing = opts.failWritesOf;
      if (failing && name.startsWith(failing.name) && failing.times > 0) {
        failing.times -= 1;
        log.push(`files.write-failed ${name}`);
        throw new Error('disk full');
      }
      log.push(`files.write ${name}`);
      files.set(name, data);
    },
    rename: async (from, to) => {
      const v = files.get(from);
      if (v === undefined) throw new Error('no such file');
      files.set(to, v);
      files.delete(from);
    },
    clear: async () => files.clear(),
  };
}

function orderSecureStorage(log: string[], seed: Record<string, string> = {}): SecureStorage {
  const values = new Map(Object.entries(seed));
  return {
    get: async (k) => values.get(k) ?? null,
    set: async (k, v) => {
      values.set(k, v);
    },
    remove: async (k) => {
      values.delete(k);
    },
    keys: async () => {
      log.push('secure.keys');
      return [...values.keys()];
    },
  };
}

const orderFetch: typeof fetch = async () => {
  throw new TypeError('offline');
};

function recordingWiring(log: string[], opts: { pauseFails?: boolean } = {}) {
  const captured: { flush?: () => void; brokers?: Parameters<BootWiring['configureBrokers']>[0] } = {};
  const wiring: BootWiring = {
    setPlatform: () => void log.push('setPlatform'),
    configureBrokers: (config) => {
      captured.brokers = config;
      log.push('configureBrokers');
    },
    setTransport: () => void log.push('setTransport'),
    setHoldingsFallback: () => void log.push('setHoldingsFallback'),
    setUpcomingHoldingsFallback: () => {}, // 화면용 공급자와 같은 PC 행 — 순서 기록에는 넣지 않는다
    setFallbackUsdKrwRate: () => void log.push('setFallbackUsdKrwRate'),
    onPause: async (flush) => {
      log.push('onPause');
      captured.flush = flush;
      if (opts.pauseFails) throw new Error('no plugin');
    },
  };
  return { wiring, captured };
}

function orderDeps(log: string[], over: Partial<BootDeps> = {}): BootDeps {
  return { files: orderFiles(log), secureStorage: orderSecureStorage(log), brokerFetch: orderFetch, ...over };
}

test('시작 순서: 저장 파일 → 보안 저장소 목록 → setPlatform → configureBrokers → setTransport → PC 기준 공급자 → pause 리스너', async () => {
  const log: string[] = [];
  const { wiring } = recordingWiring(log);
  await boot(orderDeps(log), wiring);
  assert.deepEqual(log, [
    'files.list',
    'secure.keys',
    'setPlatform',
    'configureBrokers',
    'setTransport',
    'setHoldingsFallback',
    'setFallbackUsdKrwRate',
    'onPause',
  ]);
});

test('증권사 모듈에는 주입한 fetch(네이티브)가 그대로 들어간다 — 전역 fetch를 쓰지 않는다', async () => {
  const log: string[] = [];
  const { wiring, captured } = recordingWiring(log);
  await boot(orderDeps(log), wiring);
  assert.equal(captured.brokers?.fetch, orderFetch);
});

test('저장 파일 목록을 못 읽으면 시작이 실패하고 아무것도 연결하지 않는다(화면은 짧은 실패 문구만)', async () => {
  const log: string[] = [];
  const { wiring } = recordingWiring(log);
  await assert.rejects(boot(orderDeps(log, { files: orderFiles(log, { failList: true }) }), wiring));
  assert.deepEqual(log, ['files.list']);
});

test('보안 저장소 목록 읽기가 실패해도 시작은 끝난다(자격증명 없이) — 오류 원문은 로그에 남기지 않는다', async () => {
  const log: string[] = [];
  const { wiring } = recordingWiring(log);
  const secureStorage = orderSecureStorage(log);
  secureStorage.keys = async () => {
    throw new Error('SECRET-TEXT-123');
  };
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(' '));
  try {
    await boot(orderDeps(log, { secureStorage }), wiring);
  } finally {
    console.error = original;
  }
  assert.deepEqual(log.slice(-6), ['setPlatform', 'configureBrokers', 'setTransport', 'setHoldingsFallback', 'setFallbackUsdKrwRate', 'onPause']);
  assert.equal(lines.length, 1);
  assert.ok(!lines.join('\n').includes('SECRET-TEXT-123'));
});

test('pause 리스너 등록이 실패해도 시작은 성공한다(오류 종류만 로그)', async () => {
  const log: string[] = [];
  const { wiring } = recordingWiring(log, { pauseFails: true });
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(' '));
  try {
    await boot(orderDeps(log), wiring);
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    console.error = original;
  }
  assert.equal(log.at(-1), 'onPause');
  assert.equal(lines.length, 1);
  assert.ok(!lines[0].includes('no plugin'));
});

test('pause 때 넘긴 함수가 저장소 flush다 — 실패한 채 남은 쓰기를 다시 쓴다', async () => {
  // 쓰기는 큐에 바로 들어가므로 "쓰였다"만 보면 flush 없이도 통과한다. 첫 쓰기를 실패시켜, flush(= 실패한 쓰기 재시도)가 불려야만 파일이 생기게 한다.
  const log: string[] = [];
  const { wiring, captured } = recordingWiring(log);
  const name = 'boot-test-cache.json';
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(' '));
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  try {
    await boot(orderDeps(log, { files: orderFiles(log, { failWritesOf: { name, times: 1 } }) }), wiring);
    const cache = captured.brokers!.cacheStore<{ n: number }>(name, { n: 0 });
    cache.write({ n: 1 });
    await settle();
    assert.ok(log.some((line) => line.startsWith(`files.write-failed ${name}`)));
    assert.ok(!log.some((line) => line.startsWith(`files.write ${name}`)), 'flush 전에는 다시 쓰지 않는다');
    captured.flush!();
    await settle();
  } finally {
    console.error = original;
  }
  assert.ok(log.some((line) => line.startsWith(`files.write ${name}`)), 'pause 때 실패한 쓰기를 다시 썼어야 한다');
  assert.equal(lines.length, 1);
});

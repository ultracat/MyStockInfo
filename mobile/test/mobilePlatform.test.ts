import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { SecureStoragePluginPlugin } from 'capacitor-secure-storage-plugin';
import { configureBrokers, setPlatform, appStore, SecureStorageUnavailableError } from '@mystock/backend/core';
import { loadStores, type FileBackend } from '../src/platform/fileStore';
import { createSecureCredentials, secureStorageFromPlugin, type SecureStorage } from '../src/platform/secureCredentials';
import { createMobilePlatform, STOCK_NAMES_FILE } from '../src/platform/mobilePlatform';

// 모바일 Platform 조립 — 보안 저장(가짜 저장소)·자격증명 포트의 토큰 무효화·저장소/종목명 왕복. 키·계좌는 가짜 값.

const KIS = { appKey: 'FAKE-APP-KEY', appSecret: 'FAKE-SECRET', accountNumber: '12345678', productCode: '01' };

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  const state = { fail: false };
  const guard = () => {
    if (state.fail) throw new Error('keystore locked');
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

/** 증권사 모듈 — 토큰 저장소 remove()가 불린 파일 이름을 모은다(= 접속 토큰 무효화). */
const removedTokenFiles: string[] = [];
beforeEach(() => {
  removedTokenFiles.length = 0;
  configureBrokers({
    credentials: { get: async () => null, has: () => false },
    secretStore: (fileName) => ({
      read: async () => null,
      write: async () => {},
      remove: () => void removedTokenFiles.push(fileName),
    }),
    cacheStore: (_fileName, initial) => ({ read: () => initial, write: () => {} }),
  });
});

async function quietErrors<T>(fn: () => Promise<T>): Promise<{ result: T; lines: string[] }> {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(' '));
  try {
    return { result: await fn(), lines };
  } finally {
    console.error = original;
  }
}

test('set → has·list·get, 저장소에는 cred:<broker>에 JSON, 다시 시작해도 남는다', async () => {
  const { storage, items } = memoryStorage();
  const creds = await createSecureCredentials(storage);
  assert.deepEqual(creds.list(), []);
  assert.deepEqual(await creds.set('kis', KIS), { changed: false });
  assert.equal(creds.has('kis'), true);
  assert.deepEqual(creds.list(), ['kis']);
  assert.deepEqual(await creds.get('kis'), KIS);
  assert.deepEqual(JSON.parse(items.get('cred:kis')!), KIS);

  const again = await createSecureCredentials(storage);
  assert.deepEqual(again.list(), ['kis']);
  assert.deepEqual(await again.get('kis'), KIS);
  assert.equal(await again.get('toss'), null);
});

test('시작 때 보안 저장소 목록을 못 읽으면(기기 잠금 등) 앱은 뜨지만 "키 없음"이 아니라 "모름"이다 — 다시 읽히면 키가 보인다', async () => {
  const { storage, state } = memoryStorage({ 'cred:kis': JSON.stringify(KIS) });
  state.fail = true;
  const { result: creds, lines } = await quietErrors(() => createSecureCredentials(storage));
  assert.deepEqual(creds.list(), []);
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines[0], /keystore locked|FAKE/);
  // 아직 못 읽는 동안: 다시 읽기는 false, get은 "없음"(null)으로 답하지 않고 던진다
  const still = await quietErrors(async () => {
    assert.equal(await creds.ensureListed(), false);
    await assert.rejects(creds.get('kis'));
  });
  assert.doesNotMatch(still.lines.join('\n'), /keystore locked|FAKE/);
  assert.equal(creds.has('kis'), false);

  // 잠금이 풀리면 실행 도중에도 다시 읽는다 — 키를 새로 넣지 않아도 된다
  state.fail = false;
  assert.equal(await creds.ensureListed(), true);
  assert.equal(creds.has('kis'), true);
  assert.deepEqual(creds.list(), ['kis']);
  assert.deepEqual(await creds.get('kis'), KIS);
  assert.equal(await creds.get('toss'), null);
});

test('목록은 못 읽어도 값은 읽히면 get이 찾아 준다 — 목록을 다시 읽을 때 그 사이 지운 키를 되살리지 않는다', async () => {
  const { storage } = memoryStorage({ 'cred:kis': JSON.stringify(KIS), 'cred:toss': JSON.stringify({ clientId: 'FAKE-ID', clientSecret: 'FAKE-SECRET' }) });
  const keys = storage.keys.bind(storage);
  let failKeys = true;
  storage.keys = () => (failKeys ? Promise.reject(new Error('keystore locked')) : keys());
  const { result: creds } = await quietErrors(() => createSecureCredentials(storage));
  await quietErrors(async () => {
    assert.deepEqual(await creds.get('kis'), KIS);
    assert.equal(creds.has('kis'), true);
  });

  // 목록을 읽는 사이에 지운 키는 목록 결과로 되살리지 않는다
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  failKeys = false;
  storage.keys = async () => {
    const listed = await keys();
    await gate;
    return listed;
  };
  const listing = creds.ensureListed();
  await creds.clear('toss');
  release();
  assert.equal(await listing, true);
  assert.equal(creds.has('toss'), false);
  assert.equal(creds.has('kis'), true);
});

test('목록의 다른 키(토큰·모르는 증권사)는 자격증명으로 보지 않는다', async () => {
  const { storage } = memoryStorage({
    'cred:kis': JSON.stringify(KIS),
    'cred:samsung': '{}',
    'secret-file:kis-token.json': '{}',
  });
  assert.deepEqual((await createSecureCredentials(storage)).list(), ['kis']);
});

test('저장 실패는 SecureStorageUnavailableError(설정 라우트가 409로) — 메모리 목록도 바뀌지 않는다', async () => {
  const { storage, state } = memoryStorage();
  const creds = await createSecureCredentials(storage);
  state.fail = true;
  const { lines } = await quietErrors(() =>
    assert.rejects(creds.set('kis', KIS), (err: unknown) => err instanceof SecureStorageUnavailableError),
  );
  assert.equal(creds.has('kis'), false);
  assert.doesNotMatch(lines.join('\n'), /FAKE/);
});

test('토큰 무효화: 같은 값 다시 저장은 그대로, 바뀌면 버린다, 토스는 늘 버린다, 지우면 늘 버린다', async () => {
  const { storage, items } = memoryStorage();
  const creds = await createSecureCredentials(storage);
  await creds.set('kis', KIS); // 처음 저장
  await creds.set('kis', { ...KIS }); // 같은 값
  assert.deepEqual(removedTokenFiles, []);
  assert.deepEqual(await creds.set('kis', { ...KIS, appSecret: 'FAKE-SECRET-2' }), { changed: true });
  assert.equal(removedTokenFiles.length, 1);
  assert.match(removedTokenFiles[0], /^kis/);

  await creds.set('toss', { clientId: 'FAKE-ID', clientSecret: 'FAKE' }); // 처음이어도 토스는 버린다
  assert.equal(removedTokenFiles.length, 2);
  assert.match(removedTokenFiles[1], /^toss/);

  await creds.clear('kis');
  assert.equal(removedTokenFiles.length, 3);
  assert.equal(creds.has('kis'), false);
  assert.equal(items.has('cred:kis'), false);
  assert.equal(await creds.get('kis'), null);
});

test('secureStorageFromPlugin: 플러그인이 없는 키를 거부해도 get은 null, remove는 조용히 — 있는데 못 읽으면 던진다', async () => {
  const items = new Map<string, string>([['present', 'v']]);
  let brokenRead = false;
  const plugin = {
    async get({ key }: { key: string }) {
      if (brokenRead || !items.has(key)) throw new Error('Item with given key does not exist');
      return { value: items.get(key)! };
    },
    async set({ key, value }: { key: string; value: string }) {
      items.set(key, value);
      return { value: true };
    },
    async remove({ key }: { key: string }) {
      if (!items.delete(key)) throw new Error('Item with given key does not exist');
      return { value: true };
    },
    async keys() {
      return { value: [...items.keys()] };
    },
  } as unknown as SecureStoragePluginPlugin;
  const s = secureStorageFromPlugin(plugin);
  assert.equal(await s.get('present'), 'v');
  assert.equal(await s.get('missing'), null);
  await s.remove('missing');
  await s.set('k', '1');
  assert.deepEqual((await s.keys()).sort(), ['k', 'present']);
  brokenRead = true;
  await assert.rejects(s.get('present'));
});

test('secureStorageFromPlugin: 플러그인이 쓰기를 조용히 버리면(오류를 삼키고 성공 응답) set이 던진다 — 자격증명 저장은 SecureStorageUnavailableError', async () => {
  const plugin = {
    async get(): Promise<{ value: string }> {
      throw new Error('Item with given key does not exist');
    },
    async set() {
      return { value: true }; // 저장하지 않고 성공이라고 답한다(Android SDK18 setData가 오류를 삼킬 때)
    },
    async remove() {
      return { value: true };
    },
    async keys() {
      return { value: [] as string[] };
    },
  } as unknown as SecureStoragePluginPlugin;
  const s = secureStorageFromPlugin(plugin);
  await assert.rejects(s.set('k', 'FAKE-VALUE'), (err: unknown) => err instanceof Error && !/FAKE/.test(err.message));
  const creds = await createSecureCredentials(s);
  const { lines } = await quietErrors(() =>
    assert.rejects(creds.set('kis', KIS), (err: unknown) => err instanceof SecureStorageUnavailableError),
  );
  assert.equal(creds.has('kis'), false);
  assert.doesNotMatch(lines.join('\n'), /FAKE/);
});

test('get이 보안 저장소를 읽는 동안 set이 끝나면, 늦게 끝난 get은 옛 값을 캐시에 넣지 않는다', async () => {
  const { storage, items } = memoryStorage({ 'cred:kis': JSON.stringify(KIS) });
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let holdNextGet = true;
  const slow: SecureStorage = {
    ...storage,
    async get(key) {
      const value = items.get(key) ?? null; // 읽기 시작 시점의 값
      if (holdNextGet) {
        holdNextGet = false;
        await gate;
      }
      return value;
    },
  };
  const creds = await createSecureCredentials(slow);
  const pending = creds.get('kis');
  const updated = { ...KIS, appSecret: 'FAKE-SECRET-2' };
  await creds.set('kis', updated);
  release();
  assert.deepEqual(await pending, KIS); // 그 호출은 시작 때 값을 돌려준다
  assert.deepEqual(await creds.get('kis'), updated); // 캐시는 새 값
});

test('get이 읽는 동안 clear 뒤 다시 set해도, 늦게 끝난 get이 목록에서 지우지 않는다', async () => {
  const { storage, items } = memoryStorage({ 'cred:kis': JSON.stringify(KIS) });
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let holdNextGet = true;
  const slow: SecureStorage = {
    ...storage,
    async get(key) {
      if (holdNextGet) {
        holdNextGet = false;
        items.delete(key); // 읽는 사이 지워진 것처럼 null을 돌려준다
        await gate;
        return null;
      }
      return items.get(key) ?? null;
    },
  };
  const creds = await createSecureCredentials(slow);
  const pending = creds.get('kis');
  await creds.set('kis', KIS);
  release();
  assert.equal(await pending, null);
  assert.equal(creds.has('kis'), true);
});

function memoryFiles(): FileBackend {
  const files = new Map<string, string>();
  return {
    list: async () => [...files.keys()],
    read: async (name) => files.get(name) ?? null,
    write: async (name, data) => void files.set(name, data),
    rename: async (from, to) => {
      files.set(to, files.get(from)!);
      files.delete(from);
    },
    clear: async () => files.clear(),
  };
}

test('mobilePlatform: appStore·stockNames 왕복(파일로 남아 다시 시작해도 보인다), 비밀값은 없음', async () => {
  const backend = memoryFiles();
  const { storage } = memoryStorage();
  const stores = await loadStores(backend);
  const p = createMobilePlatform({ stores, credentials: await createSecureCredentials(storage) });
  setPlatform(p);
  appStore<{ v: number }>('planner.json', { v: 0 }).write({ v: 1 });
  assert.deepEqual(appStore('planner.json', { v: 0 }).read(), { v: 1 });

  const entry = { symbol: '000001', name: '가짜종목', market: 'KOSPI', currency: 'KRW', cachedAt: '2026-01-01T00:00:00.000Z' };
  assert.equal(p.stockNames.get('000001'), null);
  assert.equal(p.stockNames.get('constructor'), null);
  p.stockNames.put(entry);
  assert.deepEqual(p.stockNames.get('000001'), entry);
  await stores.flush();

  const reloaded = createMobilePlatform({ stores: await loadStores(backend), credentials: await createSecureCredentials(storage) });
  assert.deepEqual(reloaded.store('planner.json', { v: 0 }).read(), { v: 1 });
  assert.deepEqual(reloaded.stockNames.get('000001'), entry);
  assert.ok(reloaded.store(STOCK_NAMES_FILE, {}).read());

  assert.equal(await p.secrets.get('eximbank-key'), null);
  p.notify('제목', '본문'); // 아무것도 하지 않는다(던지지 않음)
});

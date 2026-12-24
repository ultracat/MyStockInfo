import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capacitorFileBackend, loadStores, type FileBackend } from '../src/platform/fileStore';

// 모바일 저장소(메모리 + 파일, 쓰기 큐) — 파일은 메모리 백엔드(Map)로 흉내 낸다. 계좌·금액은 가짜 값.

const ACCOUNT = '123-45-678901';

/** 메모리 FileBackend — `files`를 직접 보고 고칠 수 있다. `failWrites`가 true면 write가, `failReads`에 든 이름은 read가 던진다. */
function memoryBackend(initial: Record<string, string> = {}) {
  const files = new Map(Object.entries(initial));
  const log: string[] = [];
  const state = { failWrites: false, failReads: new Set<string>() };
  const backend: FileBackend = {
    async list() {
      return [...files.keys()];
    },
    async read(name) {
      if (state.failReads.has(name)) throw new Error(`EIO ${ACCOUNT}`);
      return files.get(name) ?? null;
    },
    async write(name, data) {
      await Promise.resolve();
      if (state.failWrites) throw new Error('disk full');
      log.push(`write ${name}`);
      files.set(name, data);
    },
    async rename(from, to) {
      await Promise.resolve();
      const data = files.get(from);
      if (data === undefined) throw new Error(`no such file: ${from}`);
      log.push(`rename ${from} -> ${to}`);
      files.delete(from);
      files.set(to, data);
    },
    async clear() {
      files.clear();
    },
  };
  return { backend, files, log, state };
}

/** console.error를 잡아 두고 fn이 끝나면 되돌린다 — 테스트 출력을 깨끗하게, 남긴 문구는 검사할 수 있게. */
async function captureErrors(fn: () => Promise<void>): Promise<string[]> {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(' '));
  try {
    await fn();
  } finally {
    console.error = original;
  }
  return lines;
}

test('쓰기 3번 뒤 flush하면 파일 내용이 마지막 값이고, 다시 읽으면 그 값이다', async () => {
  const { backend, files } = memoryBackend();
  const stores = await loadStores(backend);
  const s = stores.store<{ n: number }[]>('planner.json', []);
  s.write([{ n: 1 }]);
  s.write([{ n: 2 }]);
  s.update((v) => [...v, { n: 3 }]);
  assert.deepEqual(s.read(), [{ n: 2 }, { n: 3 }]); // 메모리는 곧바로
  await stores.flush();
  assert.deepEqual(JSON.parse(files.get('planner.json')!), [{ n: 2 }, { n: 3 }]);
  assert.equal(files.has('planner.json.tmp'), false);

  const again = await loadStores(backend);
  assert.deepEqual(again.store('planner.json', []).read(), [{ n: 2 }, { n: 3 }]);
});

test('같은 파일의 쓰기는 임시 파일에 쓴 뒤 이름 바꾸기로, 순서대로 처리된다', async () => {
  const { backend, log } = memoryBackend();
  const stores = await loadStores(backend);
  const s = stores.store<number>('a.json', 0);
  s.write(1);
  await Promise.resolve(); // 첫 쓰기가 시작된 뒤에
  s.write(2);
  s.write(3);
  await stores.flush();
  // 첫 쓰기 + (2·3은 아직 시작 전이라 마지막 값 하나로 합쳐짐)
  assert.deepEqual(log, ['write a.json.tmp', 'rename a.json.tmp -> a.json', 'write a.json.tmp', 'rename a.json.tmp -> a.json']);
});

test('read()는 쓰기 전까지 같은 객체를 돌려준다(store()를 다시 불러도)', async () => {
  const { backend } = memoryBackend({ 'holdings.json': JSON.stringify([{ accountId: ACCOUNT, quantity: 1 }]) });
  const stores = await loadStores(backend);
  const first = stores.store<unknown[]>('holdings.json', []).read();
  assert.equal(stores.store<unknown[]>('holdings.json', []).read(), first);
  const next = [{ accountId: ACCOUNT, quantity: 2 }];
  stores.store<unknown[]>('holdings.json', []).write(next);
  assert.equal(stores.store<unknown[]>('holdings.json', []).read(), next);
});

test('파일이 없으면 초기값의 복사본을 돌려주고 파일은 만들지 않는다', async () => {
  const { backend, files } = memoryBackend();
  const stores = await loadStores(backend);
  const initial = { list: [] as number[] };
  const v = stores.store('x.json', initial).read();
  assert.deepEqual(v, initial);
  assert.notEqual(v, initial);
  await stores.flush();
  assert.equal(files.size, 0);
});

test("손상 파일 + 'reset' → 초기값, 손상본은 격리 파일로 옮겨진다", async () => {
  const { backend, files } = memoryBackend({ 'fx-cache.json': '{not json' });
  const logged = await captureErrors(async () => {
    const stores = await loadStores(backend);
    const s = stores.store('fx-cache.json', { rates: [] as number[] }, { onCorrupt: 'reset' });
    assert.deepEqual(s.read(), { rates: [] });
    s.write({ rates: [1] });
    await stores.flush();
  });
  assert.equal(logged.length, 1);
  assert.doesNotMatch(logged[0], /not json/);
  const quarantined = [...files.keys()].filter((n) => n.startsWith('fx-cache.json.cache-corrupt-'));
  assert.equal(quarantined.length, 1);
  assert.equal(files.get(quarantined[0]), '{not json');
  assert.deepEqual(JSON.parse(files.get('fx-cache.json')!), { rates: [1] });
});

test('손상 파일(기본 저장소) → 그 파일만 격리하고 빈 값으로 시작한다 — 읽기·쓰기가 막히지 않고, 비운 파일을 알린다', async () => {
  const { backend, files } = memoryBackend({ 'trades.json': '[{"broken"', 'holdings.json': '[1]' });
  const stores = await loadStores(backend);
  let notified = 0;
  stores.onRecovered(() => notified++);
  assert.deepEqual(stores.recovered(), []);
  const logged = await captureErrors(async () => {
    const s = stores.store<unknown[]>('trades.json', []);
    assert.deepEqual(s.read(), []);
    s.write([{ ok: true }]);
    await stores.flush();
  });
  assert.equal(logged.length, 1);
  assert.doesNotMatch(logged[0], /broken/);
  const quarantined = [...files.keys()].filter((n) => n.startsWith('trades.json.corrupt-'));
  assert.equal(quarantined.length, 1);
  assert.equal(files.get(quarantined[0]), '[{"broken"');
  assert.deepEqual(JSON.parse(files.get('trades.json')!), [{ ok: true }]);
  // 다른 파일은 그대로, 알림은 비운 파일만
  assert.deepEqual(stores.store('holdings.json', []).read(), [1]);
  assert.deepEqual(stores.recovered(), ['trades.json']);
  assert.equal(notified, 1);
  assert.equal(stores.recovered(), stores.recovered()); // 바뀌기 전까지 같은 배열(useSyncExternalStore)

  // 다시 시작하면 새 파일을 읽고 알림은 없다
  const restarted = await loadStores(backend);
  assert.deepEqual(restarted.store<unknown[]>('trades.json', []).read(), [{ ok: true }]);
  assert.deepEqual(restarted.recovered(), []);
});

test('전원이 꺼져 0바이트로 남은 파일도 다시 켜면 풀린다 — 쓰지 않고 다시 켜도 막히지 않는다', async () => {
  const { backend, files } = memoryBackend({ 'dividends.json': '' });
  await captureErrors(async () => {
    const stores = await loadStores(backend);
    assert.deepEqual(stores.store<unknown[]>('dividends.json', []).read(), []);
    await stores.flush();
  });
  assert.equal(files.has('dividends.json'), false);
  // 격리본만 남은 채 다시 시작 — 예전에는 여기서 영구히 막혔다
  const restarted = await loadStores(backend);
  const s = restarted.store<number[]>('dividends.json', []);
  assert.deepEqual(s.read(), []);
  s.write([1]);
  await restarted.flush();
  assert.equal(files.get('dividends.json'), JSON.stringify([1], null, 2));
  assert.deepEqual(restarted.recovered(), []);
});

test("'reset' 캐시가 손상된 것은 알리지 않는다", async () => {
  const { backend } = memoryBackend({ 'fx-cache.json': '{x' });
  const stores = await loadStores(backend);
  await captureErrors(async () => {
    stores.store('fx-cache.json', {}, { onCorrupt: 'reset' }).read();
    await stores.flush();
  });
  assert.deepEqual(stores.recovered(), []);
});

test('읽을 수 없는 파일 하나가 시작을 막지 않는다 — 그 파일만 격리하고 알린다(오류 원문은 로그에 없다)', async () => {
  const { backend, files, state } = memoryBackend({ 'holdings.json': '[1]', 'trades.json': '[2]' });
  state.failReads.add('holdings.json');
  let stores!: Awaited<ReturnType<typeof loadStores>>;
  const logged = await captureErrors(async () => {
    stores = await loadStores(backend, { readRetryDelayMs: 1 });
    assert.deepEqual(stores.store<number[]>('holdings.json', []).read(), []);
    await stores.flush();
  });
  assert.deepEqual(stores.store<number[]>('trades.json', []).read(), [2]);
  assert.deepEqual(stores.recovered(), ['holdings.json']);
  assert.equal(files.has('holdings.json'), false);
  assert.equal([...files.keys()].filter((n) => n.startsWith('holdings.json.corrupt-')).length, 1);
  assert.doesNotMatch(logged.join('\n'), /EIO|123-45/);
});

test('읽기가 한 번만 실패하면(잠깐의 오류) 다시 읽어 그대로 쓴다', async () => {
  const { backend, state } = memoryBackend({ 'holdings.json': '[1]' });
  const read = backend.read;
  let calls = 0;
  let failedAt = 0;
  let retriedAt = 0;
  backend.read = (name) => {
    if (calls++ === 0) {
      failedAt = Date.now();
      return Promise.reject(new Error('busy'));
    }
    retriedAt = Date.now();
    return read(name);
  };
  const stores = await loadStores(backend, { readRetryDelayMs: 30 });
  assert.ok(retriedAt - failedAt >= 25, '바로 다시 읽지 않고 잠깐 기다린다');
  assert.deepEqual(stores.store<number[]>('holdings.json', []).read(), [1]);
  assert.deepEqual(stores.recovered(), []);
  assert.equal(state.failReads.size, 0);
});

test('freeze() 뒤에는 파일을 쓰지 않는다 — 대기 중이던 쓰기는 끝내고, 그 뒤 쓰기는 메모리만 바꾼다', async () => {
  const { backend, files } = memoryBackend();
  const stores = await loadStores(backend);
  const s = stores.store<number>('a.json', 0);
  s.write(1);
  await stores.freeze();
  assert.equal(files.get('a.json'), '1');
  await backend.clear();
  s.write(2);
  await stores.flush();
  assert.equal(s.read(), 2);
  assert.equal(files.size, 0);
});

test('thaw(): 초기화가 실패하면 다시 쓴다 — 멈춘 동안 바뀐 값과 이미 지워진 파일까지 메모리 값으로 되돌린다', async () => {
  const { backend, files } = memoryBackend({ 'a.json': '1', 'b.json': '2' });
  const stores = await loadStores(backend);
  const a = stores.store<number>('a.json', 0);
  await stores.freeze();
  await backend.clear();
  a.write(5);
  await stores.thaw();
  assert.deepEqual([files.get('a.json'), files.get('b.json')], ['5', '2']);
  a.write(6);
  await stores.flush();
  assert.equal(files.get('a.json'), '6');
});

test('읽지 못해 비운 캐시(reset)는 recovered()가 아니라 recoveredCaches()에 — 바뀌면 알린다', async () => {
  const { backend } = memoryBackend({ 'cache.json': '' });
  const stores = await loadStores(backend);
  let changed = 0;
  stores.onRecovered(() => changed++);
  const original = console.error;
  console.error = () => {};
  try {
    stores.store('cache.json', null, { onCorrupt: 'reset' });
  } finally {
    console.error = original;
  }
  assert.deepEqual(stores.recovered(), []);
  assert.deepEqual(stores.recoveredCaches(), ['cache.json']);
  assert.equal(stores.recoveredCaches(), stores.recoveredCaches());
  assert.equal(changed, 1);
});

test('불러올 때 *.tmp·격리 파일은 저장소로 읽지 않는다', async () => {
  const { backend } = memoryBackend({
    'a.json': '1',
    'a.json.tmp': '{half',
    'b.json.corrupt-20261222T000000000Z': '{x',
    'b.json': '2',
  });
  const stores = await loadStores(backend);
  assert.equal(stores.store('a.json', 0).read(), 1);
  // 격리본이 남아 있어도 원래 파일을 읽는다
  assert.equal(stores.store('b.json', 0).read(), 2);
});

test('이름 바꾸기 사이에 죽어 .tmp만 남으면 되살린다 — 반쯤 쓴 것은 되살리지 않는다, 지난 격리본은 상관없다', async () => {
  const { backend, files } = memoryBackend({
    'a.json.tmp': `{"account":"${ACCOUNT}"}`,
    'b.json.tmp': '{half',
    'c.json.tmp': '[1]',
    'c.json.corrupt-20261222T000000000Z': '{x',
    'd.json.tmp': '[2]',
    'd.json.cache-corrupt-20261222T000000000Z': '{x',
  });
  const stores = await loadStores(backend);
  assert.deepEqual(stores.store('d.json', [], { onCorrupt: 'reset' }).read(), [2]);
  assert.deepEqual(stores.store('a.json', {}).read(), { account: ACCOUNT });
  assert.equal(stores.store('b.json', 0).read(), 0);
  assert.deepEqual(stores.store('c.json', []).read(), [1]);
  await stores.flush();
  assert.equal(files.has('a.json'), true);
  assert.equal(files.has('a.json.tmp'), false);
  assert.equal(files.has('c.json'), true);
});

test('쓰기 실패는 기록만 하고 다음 쓰기를 막지 않는다', async () => {
  const { backend, files, state } = memoryBackend();
  const stores = await loadStores(backend);
  const s = stores.store<number>('a.json', 0);
  const errors = await captureErrors(async () => {
    state.failWrites = true;
    s.write(42);
    await stores.flush();
    state.failWrites = false;
    s.write(43);
    await stores.flush();
  });
  assert.equal(files.get('a.json'), '43');
  assert.equal(errors.length, 1);
  assert.doesNotMatch(errors[0], /42|disk full/);
});

test('실패한 쓰기는 새 쓰기가 없어도 다음 flush()에서 마지막 값으로 다시 쓴다 — flush()는 던지지 않는다', async () => {
  const { backend, files, state } = memoryBackend();
  const stores = await loadStores(backend);
  const s = stores.store<number>('a.json', 0);
  const errors = await captureErrors(async () => {
    state.failWrites = true;
    s.write(41);
    s.write(42);
    await stores.flush(); // 실패 — 기록만
    assert.equal(files.has('a.json'), false);
    await stores.flush(); // 또 실패(다시 시도했지만 아직 디스크가 가득) — 기록만
    state.failWrites = false;
    await stores.flush();
  });
  assert.equal(files.get('a.json'), '42');
  assert.equal(errors.length, 2);
  for (const line of errors) assert.doesNotMatch(line, /41|42|disk full/);
  // 다시 성공한 뒤에는 더 쓰지 않는다
  files.delete('a.json');
  await stores.flush();
  assert.equal(files.has('a.json'), false);
});

test('백엔드가 동기로 던져도(격리 이름 바꾸기) 큐가 멈추지 않고 다음 쓰기가 간다', async () => {
  const { backend, files } = memoryBackend({ 'c.json': '{broken' });
  backend.rename = (from, to) => {
    if (from === 'c.json') throw new Error('sync boom');
    files.set(to, files.get(from)!);
    files.delete(from);
    return Promise.resolve();
  };
  const stores = await loadStores(backend);
  const errors = await captureErrors(async () => {
    const s = stores.store<number>('c.json', 0, { onCorrupt: 'reset' });
    s.write(7);
    await stores.flush();
  });
  assert.equal(files.get('c.json'), '7');
  assert.equal(errors.filter((l) => l.includes('격리 실패')).length, 1);
});

test('원래 파일이 손상됐는데 온전한 .tmp가 있으면 그 값으로 덮어쓴다 — 비우지 않으니 알림도 없다', async () => {
  const { backend, files } = memoryBackend({ 'holdings.json': '', 'holdings.json.tmp': '[7]' });
  const stores = await loadStores(backend);
  assert.deepEqual(stores.store<number[]>('holdings.json', []).read(), [7]);
  await stores.flush();
  assert.equal(files.get('holdings.json'), '[7]');
  assert.equal(files.has('holdings.json.tmp'), false);
  assert.deepEqual(stores.recovered(), []);
  assert.equal([...files.keys()].some((n) => n.includes('.corrupt-')), false);
});

/** 가짜 Filesystem 플러그인 — 폴더 하나. `broken`이면 readdir·mkdir이 던진다(시작이 막히는 상태), rmdir이 폴더째 지우면 풀린다. */
function fakeFilesystem(opts: { broken: boolean; rmdirWorks?: boolean; initial?: string[] }) {
  const state = { broken: opts.broken, exists: true, files: new Set(opts.initial ?? []), calls: [] as string[] };
  const Filesystem = {
    async readdir() {
      state.calls.push('readdir');
      if (state.broken || !state.exists) throw new Error('readdir failed');
      return { files: [...state.files].map((name) => ({ name, type: 'file' })) };
    },
    async mkdir() {
      state.calls.push('mkdir');
      if (state.broken) throw new Error('mkdir failed');
      if (state.exists) throw new Error('Directory exists');
      state.exists = true;
    },
    async rmdir() {
      state.calls.push('rmdir');
      if (opts.rmdirWorks === false) throw new Error('rmdir failed');
      state.exists = false;
      state.broken = false;
      state.files.clear();
    },
  };
  const module = { Filesystem, Directory: { Data: 'DATA' }, Encoding: { UTF8: 'utf8' } };
  return { state, load: async () => module as unknown as Awaited<ReturnType<NonNullable<Parameters<typeof capacitorFileBackend>[0]>>> };
}

test('capacitorFileBackend.clear(): 목록 읽기가 계속 실패하는 상태에서도 폴더째 지우고 다시 만든다(폴더 확인을 거치지 않는다)', async () => {
  const { state, load } = fakeFilesystem({ broken: true, initial: ['holdings.json'] });
  const backend = capacitorFileBackend(load);
  await assert.rejects(backend.list());
  await assert.rejects(backend.list()); // 다시 해도 실패 — 시작이 막힌 상태
  state.calls.length = 0;
  await backend.clear();
  assert.equal(state.calls[0], 'rmdir'); // readdir(폴더 확인)보다 먼저
  assert.deepEqual(await backend.list(), []);
});

test('capacitorFileBackend.clear(): 평소(폴더가 있고 읽힘)에도 비운다 — mkdir이 "이미 있음"으로 거부해도 상관없다', async () => {
  const fake = fakeFilesystem({ broken: false, initial: ['a.json', 'b.json'] });
  const backend = capacitorFileBackend(fake.load);
  assert.deepEqual(await backend.list(), ['a.json', 'b.json']);
  await backend.clear();
  assert.deepEqual(await backend.list(), []);

  // rmdir이 실패해 파일이 남으면 던진다(지웠다고 하지 않는다)
  const stuck = fakeFilesystem({ broken: false, rmdirWorks: false, initial: ['a.json'] });
  await assert.rejects(capacitorFileBackend(stuck.load).clear());
  // 폴더가 아직 없던 기기에서는 비울 것이 없다 — 만들고 끝
  const fresh = fakeFilesystem({ broken: false });
  fresh.state.exists = false;
  await capacitorFileBackend(fresh.load).clear();
  assert.equal(fresh.state.exists, true);
});

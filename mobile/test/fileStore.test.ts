import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadStores, MobileStoreCorruptError, type FileBackend } from '../src/platform/fileStore';

// 모바일 저장소(메모리 + 파일, 쓰기 큐) — 파일은 메모리 백엔드(Map)로 흉내 낸다. 계좌·금액은 가짜 값.

const ACCOUNT = '123-45-678901';

/** 메모리 FileBackend — `files`를 직접 보고 고칠 수 있다. `failWrites`가 true면 write가 던진다. */
function memoryBackend(initial: Record<string, string> = {}) {
  const files = new Map(Object.entries(initial));
  const log: string[] = [];
  const state = { failWrites: false };
  const backend: FileBackend = {
    async list() {
      return [...files.keys()];
    },
    async read(name) {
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

test("손상 파일 + 'block'(기본) → read·write가 던지고, 격리 파일이 생기며, 다시 시작해도 막혀 있다", async () => {
  const { backend, files } = memoryBackend({ 'trades.json': '[{"broken"' });
  const stores = await loadStores(backend);
  let s!: ReturnType<typeof stores.store<unknown[]>>;
  const logged = await captureErrors(async () => {
    s = stores.store<unknown[]>('trades.json', []);
    assert.throws(() => s.read(), MobileStoreCorruptError);
    assert.throws(() => s.write([]), MobileStoreCorruptError);
    assert.throws(() => s.update((v) => v), MobileStoreCorruptError);
    await stores.flush();
  });
  assert.equal(logged.length, 1);
  const quarantined = [...files.keys()].filter((n) => n.startsWith('trades.json.corrupt-'));
  assert.equal(quarantined.length, 1);
  assert.equal(files.get(quarantined[0]), '[{"broken"');
  assert.equal(files.has('trades.json'), false);
  // 데스크톱 JsonStoreCorruptError와 같은 문구
  assert.throws(
    () => s.read(),
    (err: Error) =>
      err.name === 'JsonStoreCorruptError' &&
      err.message ===
        `데이터 파일 trades.json이(가) 손상되어 읽을 수 없습니다. 손상된 파일은 데이터 폴더에 ${quarantined[0]}(으)로 옮겨 두었습니다. ` +
          '설정 → 데이터 백업/복원에서 백업(자동 백업 포함)으로 복원해 주세요 — 복원 전까지는 빈 데이터로 덮어쓰지 않도록 이 데이터의 읽기·쓰기를 멈춥니다. ' +
          `백업 없이 비어 있는 상태로 다시 시작하려면 데이터 폴더의 ${quarantined[0]} 파일을 다른 곳으로 옮기세요.`
  );

  const restarted = await loadStores(backend);
  assert.throws(() => restarted.store<unknown[]>('trades.json', []).read(), MobileStoreCorruptError);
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
  // 원래 파일이 다시 있으면(복원됨) 격리본이 남아 있어도 막지 않는다 — 데스크톱과 같다
  assert.equal(stores.store('b.json', 0).read(), 2);
});

test('이름 바꾸기 사이에 죽어 .tmp만 남으면 되살린다 — 반쯤 쓴 것과 막힌(block) 저장소는 되살리지 않는다, 지난 캐시 격리본은 상관없다', async () => {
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
  assert.throws(() => stores.store('c.json', []).read(), MobileStoreCorruptError);
  await stores.flush();
  assert.equal(files.has('a.json'), true);
  assert.equal(files.has('a.json.tmp'), false);
  assert.equal(files.has('c.json'), false);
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

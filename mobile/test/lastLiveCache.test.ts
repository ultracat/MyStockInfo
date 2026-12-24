import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Transport, TransportResponse } from '@frontend/api';
import { createLastLiveCache, EMPTY_LAST_LIVE, withLastLiveCache, type LastLiveFile } from '../src/lastLive/lastLiveCache';

// 마지막 조회 값 보관 — 저장 규칙(성공한 조회만·증권사+계좌 단위)과 지우는 규칙(키 변경·없어진 계좌·모의투자). 계좌·종목 값은 지어낸 것.

const T1 = '2026-12-23T05:00:00.000Z';
const T2 = '2026-12-24T01:00:00.000Z';
const pos = (symbol: string, marketValue: number) => ({
  symbol,
  name: '가짜',
  market: null,
  currency: 'KRW',
  quantity: 1,
  lastPrice: marketValue,
  averagePurchasePrice: 100,
  purchaseAmount: 100,
  marketValue,
  profitLossAmount: marketValue - 100,
  profitLossRate: 0,
  commission: null,
  tax: null,
});

function memoryStore(initial: LastLiveFile | null = EMPTY_LAST_LIVE) {
  const state = { value: initial, writes: 0 };
  return {
    state,
    store: {
      read: () => state.value,
      write: (v: LastLiveFile) => {
        state.value = JSON.parse(JSON.stringify(v)) as LastLiveFile;
        state.writes++;
      },
    },
  };
}

test('record → read: 계좌 목록의 계좌가 모두 남아 있을 때 행을 모으고, 시각은 가장 오래된 계좌의 것', () => {
  const { store } = memoryStore();
  const cache = createLastLiveCache(store);
  assert.equal(cache.read('toss'), null, '받은 적 없음');
  cache.setAccounts('toss', ['1', '2']);
  cache.setAccounts('kis', ['12345678-01']);
  cache.record('toss', '1', [pos('000010', 300)], T2);
  cache.record('toss', '2', [pos('000020', 400), pos('000030', 50)], T1);
  cache.record('kis', '12345678-01', [pos('000040', 10)], T2);
  const toss = cache.read('toss');
  assert.equal(toss?.fetchedAt, T1);
  assert.deepEqual(toss?.rows.map((r) => [r.broker, r.accountId, r.symbol, r.marketValue, r.updatedAt]), [
    ['toss', '1', '000010', 300, T2],
    ['toss', '2', '000020', 400, T1],
    ['toss', '2', '000030', 50, T1],
  ]);
  assert.equal(cache.read('kis')?.rows.length, 1);
  // 같은 계좌를 다시 받으면 그 계좌만 바뀐다
  cache.record('toss', '2', [], T2);
  assert.deepEqual(cache.read('toss')?.rows.map((r) => r.symbol), ['000010']);
  assert.equal(cache.read('toss')?.fetchedAt, T2);
});

test('계좌 일부만 남아 있으면 증권사 값을 내주지 않는다 — 빠진 계좌가 합계에서 조용히 사라지지 않게', () => {
  const cache = createLastLiveCache(memoryStore().store);
  // 계좌 목록을 모른다(보유만 받음) → 무엇이 빠졌는지 알 수 없다
  cache.record('kis', 'A', [pos('000010', 300)], T1);
  assert.equal(cache.read('kis'), null);
  // 목록은 A·B인데 A만 받았다(B 조회 실패)
  cache.setAccounts('kis', ['A', 'B']);
  assert.equal(cache.read('kis'), null);
  cache.record('kis', 'B', [pos('000020', 400)], T2);
  assert.deepEqual(cache.read('kis')?.rows.map((r) => r.accountId), ['A', 'B']);
  // 계좌가 새로 생겼다(C는 아직 못 받음) → 다시 내주지 않는다
  cache.setAccounts('kis', ['A', 'B', 'C']);
  assert.equal(cache.read('kis'), null);
  // 계좌가 하나도 없는 증권사
  cache.setAccounts('nh', []);
  assert.equal(cache.read('nh'), null);
});

test('보유가 없는 계좌만 있으면 빈 행(받은 적 없음과 다르다)', () => {
  const cache = createLastLiveCache(memoryStore().store);
  cache.setAccounts('toss', ['1']);
  cache.record('toss', '1', [], T1);
  assert.deepEqual(cache.read('toss'), { fetchedAt: T1, rows: [] });
});

test('setAccounts·clearBroker: 목록에 없는 계좌만, 그 증권사만 지운다', () => {
  const { store, state } = memoryStore();
  const cache = createLastLiveCache(store);
  cache.setAccounts('toss', ['1', '2', '3']);
  cache.setAccounts('kis', ['a']);
  cache.record('toss', '1', [pos('000010', 300)], T1);
  cache.record('toss', '2', [pos('000020', 400)], T1);
  cache.record('kis', 'a', [pos('000040', 10)], T1);
  const before = state.writes;
  cache.setAccounts('toss', ['1', '2', '3']);
  assert.equal(state.writes, before, '바뀐 게 없으면 쓰지 않는다');
  cache.setAccounts('toss', ['2']);
  assert.deepEqual(cache.read('toss')?.rows.map((r) => r.accountId), ['2']);
  cache.clearBroker('toss');
  assert.equal(cache.read('toss'), null);
  assert.equal(cache.read('kis')?.rows.length, 1);
  assert.deepEqual(state.value, { version: 1, expected: { kis: ['a'] }, brokers: { kis: { a: { fetchedAt: T1, positions: [pos('000040', 10)] } } } });
  // 지운 뒤에는 계좌 목록도 없다 — 보유만 다시 받아서는 내주지 않는다
  cache.record('toss', '2', [pos('000020', 400)], T2);
  assert.equal(cache.read('toss'), null);
});

test('파일 모양이 틀리면 없는 것으로 — 계좌 하나만 틀려도 그 증권사 전체를 쓰지 않는다', () => {
  const read = (file: unknown) => createLastLiveCache(memoryStore(file as LastLiveFile).store).read('toss');
  const one = { toss: { '1': { fetchedAt: T1, positions: [] } } };
  assert.deepEqual(read({ version: 1, expected: { toss: ['1'] }, brokers: one }), { fetchedAt: T1, rows: [] });
  assert.equal(read(null), null);
  assert.equal(read({ version: 2, expected: { toss: ['1'] }, brokers: one }), null);
  assert.equal(read({ version: 1, brokers: one }), null, '계좌 목록이 없는 옛 모양');
  assert.equal(read({ version: 1, expected: { toss: '1' }, brokers: one }), null);
  assert.equal(read({ version: 1, expected: { toss: ['1'] }, brokers: [] }), null);
  assert.equal(read({ version: 1, expected: { toss: ['1'] }, brokers: { toss: { '1': { fetchedAt: 'x', positions: [] } } } }), null);
  assert.equal(
    read({
      version: 1,
      expected: { toss: ['1', '2'] },
      brokers: { toss: { '1': { fetchedAt: T1, positions: [pos('000010', 1)] }, '2': { fetchedAt: T1, positions: [{ symbol: '000020' }] } } },
    }),
    null,
  );
});

// ── 전송 감싸기 ──

function fakeTransport(replies: Record<string, TransportResponse | (() => Promise<TransportResponse>)>) {
  const calls: string[] = [];
  const inner: Transport = async (method, path) => {
    calls.push(`${method} ${path}`);
    const r = replies[`${method} ${path}`] ?? { status: 404, json: { error: 'x' } };
    return typeof r === 'function' ? r() : r;
  };
  return { inner, calls, replies };
}
const ok = (json: unknown): TransportResponse => ({ status: 200, json });

async function quietWarn<T>(fn: () => Promise<T>): Promise<T> {
  const original = console.warn;
  console.warn = () => {};
  try {
    return await fn();
  } finally {
    console.warn = original;
  }
}

function setup(replies: Parameters<typeof fakeTransport>[0]) {
  const mem = memoryStore();
  const cache = createLastLiveCache(mem.store);
  const t = fakeTransport(replies);
  let clock = new Date(T1).getTime();
  const transport = withLastLiveCache(t.inner, cache, () => clock);
  // 계좌 목록을 받아 둔 상태에서 시작한다(목록을 모르면 read가 값을 내주지 않는다)
  cache.setAccounts('toss', ['1']);
  cache.setAccounts('kis', ['a']);
  mem.state.writes = 0;
  return { ...mem, cache, transport, replies: t.replies, setClock: (iso: string) => (clock = new Date(iso).getTime()) };
}

test('성공한 보유 조회만 남긴다 — 응답은 그대로 돌려주고, 실패는 앞의 값을 건드리지 않는다', async () => {
  const s = setup({ 'GET /holdings/toss/1': ok({ accountId: '1', positions: [pos('000010', 300)] }) });
  const res = await s.transport('GET', '/holdings/toss/1', undefined);
  assert.deepEqual(res, ok({ accountId: '1', positions: [pos('000010', 300)] }));
  assert.deepEqual(s.cache.read('toss'), { fetchedAt: T1, rows: s.cache.read('toss')!.rows });
  assert.equal(s.cache.read('toss')!.rows[0].marketValue, 300);

  // 새로고침 쿼리가 붙어도 같은 계좌
  s.setClock(T2);
  s.replies['GET /holdings/toss/1?refresh=true'] = ok({ accountId: '1', positions: [pos('000010', 350)] });
  await s.transport('GET', '/holdings/toss/1?refresh=true', undefined);
  assert.deepEqual([s.cache.read('toss')!.fetchedAt, s.cache.read('toss')!.rows[0].marketValue], [T2, 350]);

  // 실패(허용 IP 밖 403·밀려남 409·네트워크 502) — 그대로
  for (const status of [403, 409, 502]) {
    s.replies['GET /holdings/toss/1'] = { status, json: { error: 'ip-not-allowed' } };
    assert.equal((await s.transport('GET', '/holdings/toss/1', undefined)).status, status);
  }
  assert.deepEqual([s.cache.read('toss')!.fetchedAt, s.cache.read('toss')!.rows[0].marketValue], [T2, 350]);
});

test('일부 시장만 받은 응답·모양이 틀린 응답·CSV 전용 증권사·다른 경로는 남기지 않는다', async () => {
  const s = setup({
    'GET /holdings/toss/1': ok({ accountId: '1', positions: [pos('000010', 300)], failedMarkets: ['US'] }),
    'GET /holdings/toss/2': ok({ accountId: '2', positions: [{ symbol: '000020' }] }),
    'GET /holdings/kb/1': ok({ accountId: '1', positions: [pos('000010', 300)] }),
    'GET /holdings-store': ok([]),
    'GET /holdings/toss/1/extra': ok({ positions: [] }),
  });
  for (const path of ['/holdings/toss/1', '/holdings/toss/2', '/holdings/kb/1', '/holdings-store', '/holdings/toss/1/extra']) {
    await quietWarn(() => s.transport('GET', path, undefined));
  }
  assert.equal(s.state.writes, 0);
  // 빈 failedMarkets는 온전한 응답
  s.replies['GET /holdings/toss/1'] = ok({ accountId: '1', positions: [pos('000010', 300)], failedMarkets: [] });
  await s.transport('GET', '/holdings/toss/1', undefined);
  assert.equal(s.cache.read('toss')?.rows.length, 1);
});

test('계좌 목록을 받으면 없어진 계좌의 값을 지우고, 모의투자 계좌는 남기지 않는다', async () => {
  const s = setup({
    'GET /holdings/nh/1': ok({ accountId: '1', positions: [pos('000010', 300)] }),
    'GET /holdings/nh/2': ok({ accountId: '2', positions: [pos('000020', 400)] }),
    'GET /holdings/nh/P': ok({ accountId: 'P', positions: [pos('000030', 999)] }),
  });
  s.cache.setAccounts('nh', ['1', '2', 'P']); // 아직 P가 모의투자인지 모른다
  await s.transport('GET', '/holdings/nh/1', undefined);
  await s.transport('GET', '/holdings/nh/2', undefined);
  await s.transport('GET', '/holdings/nh/P', undefined);
  assert.equal(s.cache.read('nh')?.rows.length, 3);

  s.replies['GET /accounts/nh?paper=true'] = ok([{ id: '1' }, { id: 'P', paper: true }]);
  await s.transport('GET', '/accounts/nh?paper=true', undefined);
  assert.deepEqual(s.cache.read('nh')?.rows.map((r) => r.accountId), ['1'], '없어진 계좌 2와 모의투자 P를 지운다');

  await s.transport('GET', '/holdings/nh/P', undefined);
  assert.deepEqual(s.cache.read('nh')?.rows.map((r) => r.accountId), ['1'], '모의투자는 다시 받아도 남기지 않는다');
  // 모의투자를 뺀 목록을 받아도 모의투자였다는 것을 잊지 않는다
  s.replies['GET /accounts/nh'] = ok([{ id: '1' }]);
  await s.transport('GET', '/accounts/nh', undefined);
  await s.transport('GET', '/holdings/nh/P', undefined);
  assert.deepEqual(s.cache.read('nh')?.rows.map((r) => r.accountId), ['1']);

  // 목록 조회가 실패하면 아무것도 지우지 않는다
  s.replies['GET /accounts/nh'] = { status: 502, json: { error: 'x' } };
  await s.transport('GET', '/accounts/nh', undefined);
  assert.equal(s.cache.read('nh')?.rows.length, 1);
});

test('키를 저장·삭제하면 그 증권사 값만 지운다 — 실패한 저장은 그대로 둔다', async () => {
  const s = setup({
    'GET /holdings/toss/1': ok({ accountId: '1', positions: [pos('000010', 300)] }),
    'GET /holdings/kis/a': ok({ accountId: 'a', positions: [pos('000040', 10)] }),
    'POST /settings/credentials/toss': { status: 409, json: { error: '보안 저장소를 쓸 수 없습니다.' } },
    'DELETE /settings/credentials/kis': { status: 204, json: undefined },
  });
  await s.transport('GET', '/holdings/toss/1', undefined);
  await s.transport('GET', '/holdings/kis/a', undefined);
  await s.transport('POST', '/settings/credentials/toss', { fields: {} });
  assert.equal(s.cache.read('toss')?.rows.length, 1, '저장 실패 — 키가 그대로라 값도 그대로');
  await s.transport('DELETE', '/settings/credentials/kis', undefined);
  assert.equal(s.cache.read('kis'), null);
  assert.equal(s.cache.read('toss')?.rows.length, 1);
  s.replies['POST /settings/credentials/toss'] = { status: 204, json: undefined };
  await s.transport('POST', '/settings/credentials/toss', { fields: {} });
  assert.equal(s.cache.read('toss'), null);
});

test('키를 바꾸기 전에 시작한 조회가 늦게 끝나도 옛 키의 값을 다시 남기지 않는다', async () => {
  let release!: (r: TransportResponse) => void;
  const slow = new Promise<TransportResponse>((resolve) => (release = resolve));
  const s = setup({
    'GET /holdings/toss/1': () => slow,
    'POST /settings/credentials/toss': { status: 204, json: undefined },
  });
  const inFlight = s.transport('GET', '/holdings/toss/1', undefined);
  await s.transport('POST', '/settings/credentials/toss', { fields: {} });
  release(ok({ accountId: '1', positions: [pos('000010', 300)] }));
  assert.equal((await inFlight).status, 200);
  assert.equal(s.cache.read('toss'), null);
  // 그 뒤 새 키로 받은 값은 남긴다(계좌 목록도 새로 받아야 내준다)
  s.replies['GET /holdings/toss/1'] = ok({ accountId: '1', positions: [pos('000010', 500)] });
  await s.transport('GET', '/holdings/toss/1', undefined);
  assert.equal(s.cache.read('toss'), null, '키를 바꾼 뒤 계좌 목록을 아직 모른다');
  s.replies['GET /accounts/toss'] = ok([{ id: '1' }]);
  await s.transport('GET', '/accounts/toss', undefined);
  assert.equal(s.cache.read('toss')?.rows[0].marketValue, 500);
});

test('키 저장이 진행되는 동안 옛 키로 시작한 조회가 저장 뒤에 끝나도 다시 남기지 않는다', async () => {
  let finishSave!: (r: TransportResponse) => void;
  let finishFetch!: (r: TransportResponse) => void;
  const saving = new Promise<TransportResponse>((resolve) => (finishSave = resolve));
  const fetching = new Promise<TransportResponse>((resolve) => (finishFetch = resolve));
  const s = setup({
    'GET /holdings/kis/a': () => fetching,
    'POST /settings/credentials/kis': () => saving,
  });
  const save = s.transport('POST', '/settings/credentials/kis', { fields: {} });
  const inFlight = s.transport('GET', '/holdings/kis/a', undefined); // 저장이 끝나기 전 — 아직 옛 키
  finishSave({ status: 204, json: undefined });
  await save;
  s.cache.setAccounts('kis', ['a']); // 새 키의 계좌 목록이 같은 id여도
  finishFetch(ok({ accountId: 'a', positions: [pos('000040', 10)] }));
  await inFlight;
  assert.equal(s.cache.read('kis'), null);
  assert.deepEqual(s.state.value?.brokers, {});
});

test('계좌 하나만 받은 증권사는 통째로 실패해도 값을 내주지 않는다(계좌 A 성공·B 실패 뒤 오프라인)', async () => {
  const s = setup({
    'GET /accounts/kis': ok([{ id: 'A' }, { id: 'B' }]),
    'GET /holdings/kis/A': ok({ accountId: 'A', positions: [pos('000010', 300)] }),
    'GET /holdings/kis/B': { status: 502, json: { error: 'x' } },
  });
  await s.transport('GET', '/accounts/kis', undefined);
  await s.transport('GET', '/holdings/kis/A', undefined);
  await s.transport('GET', '/holdings/kis/B', undefined);
  assert.equal(s.cache.read('kis'), null);
  s.replies['GET /holdings/kis/B'] = ok({ accountId: 'B', positions: [pos('000020', 400)] });
  await s.transport('GET', '/holdings/kis/B', undefined);
  assert.deepEqual(s.cache.read('kis')?.rows.map((r) => r.accountId), ['A', 'B']);
});

test('보관이 실패해도(저장소 오류) 조회 응답은 그대로 돌려준다', async () => {
  const cache = createLastLiveCache({
    read: () => EMPTY_LAST_LIVE,
    write: () => {
      throw new Error('disk full');
    },
  });
  const t = fakeTransport({ 'GET /holdings/toss/1': ok({ accountId: '1', positions: [pos('000010', 300)] }) });
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal((await withLastLiveCache(t.inner, cache)('GET', '/holdings/toss/1', undefined)).status, 200);
  } finally {
    console.error = original;
  }
});

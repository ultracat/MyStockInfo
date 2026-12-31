import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFreshStore, FRESH_MS, keepFresh, type FreshEntry } from '../src/freshStore';
import { warningCheckOf } from '../src/marketInsights';
import { sectorStateOf } from '../src/pages/overview/useSectorWeights';
import { etfStateFor, fetchEtfComponents, type EtfReply } from '../src/etfComponents';
import { setTransport } from '../src/api';

// 열어 둔 화면의 보조 자료 다시 받기 — 시각과 응답은 지어낸 것.
const MIN = 60_000;
function setup(reply: (n: number) => unknown, o: { incomplete?: boolean; poll?: boolean } = {}) {
  const c = { t: new Date(2026, 5, 1, 10).getTime(), calls: 0 };
  const store = createFreshStore<unknown>({
    fetch: async () => {
      const r = reply(++c.calls);
      if (r instanceof Error) throw r;
      return r;
    },
    now: () => c.t,
    today: () => new Date(c.t).toDateString(),
    incomplete: o.incomplete ? (v) => v === 'part' : undefined,
    pollMs: o.poll ? (_, polls) => (polls < 6 ? 30_000 : null) : undefined,
  });
  return { c, store };
}

test('30분이 지나거나 날짜가 바뀌면 다시 받고, 그 전에는 묻지 않는다', async () => {
  const { c, store } = setup((n) => n);
  await Promise.all([store.ensure('A'), store.ensure('A')]); // 같이 물어도 한 번
  c.t += FRESH_MS - 1;
  await store.ensure('A');
  assert.equal(c.calls, 1);
  c.t += 1;
  await store.ensure('A');
  assert.deepEqual([c.calls, store.get('A')!.value], [2, 2]);
  c.t = new Date(2026, 5, 1, 23, 50).getTime();
  await store.ensure('A');
  assert.ok(store.waitMs('A') < 11 * MIN); // 자정에 맞춰 깬다
  c.t += 11 * MIN;
  assert.equal(store.isToday(store.get('A')!), false);
  await store.ensure('A');
  assert.deepEqual([c.calls, store.isToday(store.get('A')!)], [4, true]);
  await store.ensure('');
  assert.equal(c.calls, 4);
});

test('한 번 실패하면 앞 값을 둔 채 1분 뒤 다시 받아 회복하고, 계속 실패하면 간격이 30분까지 늘어난다', async () => {
  const once = setup((n) => (n === 2 ? new Error('끊김') : n));
  await once.store.ensure('A');
  once.c.t += FRESH_MS;
  await once.store.ensure('A');
  assert.deepEqual([once.store.get('A')!.value, once.store.get('A')!.error], [1, '끊김']);
  await once.store.ensure('A');
  assert.equal(once.c.calls, 2); // 바로 되풀이하지 않는다
  once.c.t += MIN;
  await once.store.ensure('A');
  assert.deepEqual([once.store.get('A')!.value, once.store.get('A')!.error, once.store.get('A')!.failures], [3, null, 0]);

  const down = setup(() => new Error('끊김'));
  const waits: number[] = [];
  for (let i = 0; i < 7; i++) {
    await down.store.ensure('A');
    waits.push(down.store.waitMs('A') / MIN);
    down.c.t += down.store.waitMs('A');
  }
  assert.deepEqual(waits, [1, 2, 4, 8, 16, 30, 30]);
});

test('일부만 받으면 다시 받고, 만드는 중이면 30초마다 6번까지, 키가 바뀌면 바로', async () => {
  const part = setup((n) => (n < 3 ? 'part' : 'all'), { incomplete: true });
  await part.store.ensure('A');
  assert.equal(part.store.waitMs('A'), MIN);
  part.c.t += MIN;
  await part.store.ensure('A');
  assert.equal(part.store.waitMs('A'), 2 * MIN);
  part.store.expire();
  await part.store.ensure('A');
  assert.deepEqual([part.store.get('A')!.value, part.store.waitMs('A')], ['all', FRESH_MS]);

  const poll = setup((n) => n, { poll: true });
  const waits: number[] = [];
  for (let i = 0; i < 7; i++) {
    await poll.store.ensure('A');
    waits.push(poll.store.waitMs('A') / 1000);
    poll.c.t += poll.store.waitMs('A');
  }
  assert.deepEqual(waits, [30, 30, 30, 30, 30, 30, 1800]);
});

test('keepFresh: 보이는 동안 스스로 다시 받고, 멈추면 더 묻지 않는다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date(2026, 5, 1, 10).getTime() });
  let calls = 0;
  const store = createFreshStore<number>({ fetch: async () => ++calls });
  const settle = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  const stops = [keepFresh(store, 'A'), keepFresh(store, 'A')]; // 두 화면이 같은 목록을 본다
  await settle();
  assert.equal(calls, 1);
  t.mock.timers.tick(FRESH_MS);
  await settle();
  assert.equal(calls, 2);
  store.expire(); // 키를 넣었다
  await settle();
  assert.equal(calls, 3);
  stops.forEach((stop) => stop());
  t.mock.timers.tick(FRESH_MS * 3);
  await settle();
  assert.equal(calls, 3);
});

const entry = <T>(p: Partial<FreshEntry<T>>): FreshEntry<T> => ({ value: null, day: '2026-06-01', error: null, failures: 0, polls: 0, nextAt: 0, ...p });

test('점검이 믿는 값: 어제 받은 것과 실패는 확인하지 못한 것이고, 까닭을 가른다', () => {
  const reply = { bySymbol: {}, checked: 2, tossKey: true };
  assert.equal(warningCheckOf(undefined, false), null);
  assert.deepEqual(warningCheckOf(entry({ value: reply }), true), { bySymbol: {}, checked: 2, problem: null });
  assert.equal(warningCheckOf(entry({ value: reply }), false), null);
  assert.equal(warningCheckOf(entry({ value: reply, error: '끊김' }), true)!.problem, 'failed');
  assert.equal(warningCheckOf(entry({ value: { ...reply, checked: 0, tossKey: false } }), true)!.problem, 'no-key');

  const sectors = { bySymbol: {}, weights: { A: [{ sector: 'IT', weight: 1 }] }, sources: { A: 'stock' as const }, stockComponents: [], date: '2026-06-01', etfPending: false, tossKey: true, kisKey: false };
  const at = (p: Parameters<typeof entry>[0], today = '2026-06-01') => sectorStateOf(entry(p) as never, today);
  assert.deepEqual([at({ value: sectors }).problem, at({ value: sectors }).oldDate, at({ value: sectors }).kisKey], [null, null, false]);
  assert.equal(at({ value: sectors, error: '끊김' }).problem, null); // 오늘 받은 표는 다시 받기가 실패해도 쓴다
  assert.equal(at({ value: sectors }, '2026-06-02').problem, 'loading');
  assert.equal(at({ value: sectors, error: '끊김' }, '2026-06-02').problem, 'failed');
  assert.deepEqual(at({ value: sectors, error: '끊김' }, '2026-06-02').weights, sectors.weights); // 도넛은 남는다
  assert.equal(at({ value: { ...sectors, date: '2026-05-31' } }).oldDate, '2026-05-31');
  assert.equal(at({ value: { ...sectors, date: null } }).problem, 'failed');
  assert.equal(at({ value: { ...sectors, date: null, tossKey: false } }).problem, 'no-key');
  assert.deepEqual([at({ value: null, error: '끊김' }).problem, at({ value: null, error: '끊김' }).weights], ['failed', {}]);
  assert.deepEqual([sectorStateOf(undefined, '2026-06-01').problem, sectorStateOf(undefined, '2026-06-01').weights], ['loading', null]);
});

test('ETF 구성: 60종목씩 나눠 묻고 실패를 모으며, 점검은 모두 물어본 오늘 결과만 쓴다', async () => {
  const symbols = Array.from({ length: 61 }, (_, i) => String(100000 + i));
  const asked: number[] = [];
  setTransport(async (_m, path) => {
    const list = decodeURIComponent(path.split('symbols=')[1]).split(',');
    asked.push(list.length);
    return { status: 200, json: { etfs: { [list[0]]: [{ symbol: 'X', name: '가짜X', weight: 10 }] }, failed: list.slice(-1) } };
  });
  const r = await fetchEtfComponents(symbols);
  assert.deepEqual([asked, Object.keys(r.etfs), r.failed], [[60, 1], ['100000', '100060'], ['100059', '100060']]);

  const value: EtfReply = { etfs: {}, failed: ['B', 'C'] };
  const state = (list: string[], e: Partial<FreshEntry<EtfReply>>, today = true) => etfStateFor(list, [['A,B,C', entry(e)]], () => today);
  assert.deepEqual(state(['A', 'B'], { value }), { kind: 'loaded', etfs: {}, failed: ['B'] });
  assert.equal(state(['A', 'Z'], { value }).kind, 'not-loaded');
  assert.equal(state(['A'], { value }, false).kind, 'not-loaded');
  assert.equal(state(['A'], { error: '끊김' }).kind, 'failed');
});

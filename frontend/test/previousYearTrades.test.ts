import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearPreviousYearLog,
  fetchPreviousYear,
  kbPreviousYearDone,
  kbPreviousYearKey,
  kbPreviousYearRange,
  needsPreviousYear,
  previousYearComplete,
  previousYearLog,
  previousYearPartial,
  previousYearRun,
  recordPreviousYear,
  type FetchEntry,
  type FetchLog,
  type TradesResult,
} from '../src/pages/trades/previousYear';
import { api } from '../src/api';
import { credentialsChanged } from '../src/brokerSession';
import type { BrokerId } from '../src/types';

const done = (day: string): FetchEntry => ({ day, complete: true, partialDays: 0 });
const memoryLog = (data: Record<string, FetchEntry> = {}): FetchLog & { data: Record<string, FetchEntry> } => ({
  data,
  get: (b, a) => data[`${b}|${a}`] ?? null,
  set: (b, a, e) => void (data[`${b}|${a}`] = e),
  list: (b) => Object.entries(data).flatMap(([k, e]) => (k.startsWith(`${b}|`) ? [e] : [])),
});

test('지난해를 다시 받을 때: 받은 적 없거나 해가 바뀌기 전 기록이면 받고, 1월 8일 전엔 하루 한 번, 그 뒤 받았으면 끝', () => {
  assert.equal(needsPreviousYear(null, '2027-01-02'), true);
  assert.equal(needsPreviousYear(done('2026-01-20'), '2027-01-02'), true);
  assert.equal(needsPreviousYear(done('2027-01-02'), '2027-01-02'), false);
  assert.equal(needsPreviousYear(done('2027-01-02'), '2027-01-03'), true);
  assert.equal(needsPreviousYear(done('2027-01-03'), '2027-05-01'), true);
  assert.equal(needsPreviousYear(done('2027-01-08'), '2027-05-01'), false);
});

test('미국 거래만 계속 못 받는 계좌(해외 거래 미신청 등)는 하루 한 번, 5일까지만 다시 받고 새해엔 다시 센다', () => {
  const log = memoryLog();
  const days = ['2027-01-10', '2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14'];
  for (const day of days) {
    assert.equal(needsPreviousYear(log.get('kis', 'a'), day), true, day);
    recordPreviousYear(log, 'kis', 'a', day, false);
    recordPreviousYear(log, 'kis', 'a', day, false); // 같은 날 연도를 직접 골라 또 받아도 하루로 센다
    assert.equal(needsPreviousYear(log.get('kis', 'a'), day), false);
  }
  assert.equal(log.data['kis|a'].partialDays, 5);
  assert.equal(needsPreviousYear(log.get('kis', 'a'), '2027-01-15'), false);
  assert.equal(needsPreviousYear(log.get('kis', 'a'), '2028-01-02'), true);
  recordPreviousYear(log, 'kis', 'a', '2028-01-08', false);
  assert.equal(log.data['kis|a'].partialDays, 1);
});

test('미국 거래 실패는 1월 8일부터 센다 — 1월 초 내내 실패해도 9일에 풀리면 다시 받아 끝낸다', async () => {
  const run = async (log: FetchLog, day: number, ok: boolean) =>
    (
      await fetchPreviousYear({
        brokers: ['kis'],
        today: `2027-01-${String(day).padStart(2, '0')}`,
        listAccounts: async () => [{ id: 'a' }],
        fetchTrades: async () => (ok ? {} : { failedMarkets: ['US'] }),
        log,
      })
    ).fetched;
  const recovering = memoryLog();
  const fetched: number[] = [];
  for (let d = 1; d <= 11; d++) fetched.push(await run(recovering, d, d >= 9));
  assert.deepEqual(fetched, [1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0]);
  assert.equal(recovering.get('kis', 'a')?.complete, true);
  const failing = memoryLog();
  let days = 0;
  for (let d = 1; d <= 20; d++) days += await run(failing, d, false);
  assert.equal(days, 12); // 1~7일 + 8~12일
  // 더 받지 않아도 안내는 기록에서 나와 남고, 해가 바뀌면 사라진다.
  assert.deepEqual(previousYearPartial(failing, ['kis', 'nh'], '2027-06-01'), ['kis']);
  assert.deepEqual(previousYearPartial(recovering, ['kis'], '2027-06-01'), []);
  assert.deepEqual(previousYearPartial(failing, ['kis'], '2028-01-02'), []);
});

test('도는 사이 키가 바뀌면 옛 로그인의 결과를 기록하지 않고 멈춘다', async () => {
  const log = memoryLog();
  let current = true;
  const calls: string[] = [];
  await fetchPreviousYear({
    brokers: ['toss', 'kis'],
    today: '2027-01-10',
    listAccounts: async () => [{ id: '1' }, { id: '2' }],
    fetchTrades: async (b, a) => {
      calls.push(`${b}|${a}`);
      current = false;
      return {};
    },
    log,
    isCurrent: () => current,
  });
  assert.deepEqual(calls, ['toss|1']);
  assert.deepEqual(log.data, {});
});

test('안내를 지울 때: 그 증권사 계좌를 올해 모두 다 받았어야 한다(미국을 못 받은 계좌가 있으면 아니다)', () => {
  const log = memoryLog({ 'nh|a': done('2027-01-10'), 'nh|b': { day: '2027-01-10', complete: false, partialDays: 1 } });
  assert.equal(previousYearComplete(log, 'nh', ['a'], '2027-01-10'), true);
  assert.equal(previousYearComplete(log, 'nh', ['a', 'b'], '2027-01-10'), false);
  assert.equal(previousYearComplete(log, 'nh', ['a', 'c'], '2027-01-10'), false);
  assert.equal(previousYearComplete(log, 'nh', ['a'], '2028-01-10'), false);
});

test('KB 지난해 기간: 저장된 지난해 마지막 거래 한 달 전~12월 31일, 없으면 그해 전체', () => {
  const at = (...days: string[]) => days.map((executedAt) => ({ executedAt }));
  assert.deepEqual(kbPreviousYearRange(at('2025-12-30', '2026-12-10', '2026-03-02', '2027-01-02'), '2027-01-04'), { from: '2026-11-09', to: '2026-12-31' });
  assert.deepEqual(kbPreviousYearRange(at('2026-01-15'), '2027-01-04'), { from: '2026-01-01', to: '2026-12-31' });
  assert.deepEqual(kbPreviousYearRange(at('2025-05-05'), '2027-01-04'), { from: '2026-01-01', to: '2026-12-31' });
});

test('KB 지난해 키: 1월 8일 전엔 날마다 다르고, 그 뒤엔 앱을 켠 동안 하나, 해가 바뀌면 다르다', () => {
  assert.notEqual(kbPreviousYearKey('1', '2027-01-02'), kbPreviousYearKey('1', '2027-01-03'));
  assert.notEqual(kbPreviousYearKey('1', '2027-01-07'), kbPreviousYearKey('1', '2027-01-08'));
  assert.equal(kbPreviousYearKey('1', '2027-01-08'), kbPreviousYearKey('1', '2027-06-01'));
  assert.notEqual(kbPreviousYearKey('1', '2027-06-01'), kbPreviousYearKey('1', '2028-06-01'));
});

test('API 증권사: 계좌마다 지난해를 차례로 한 번 — 이미 받은 계좌는 건너뛴다', async () => {
  const calls: string[] = [];
  let running = 0;
  const deps = {
    brokers: ['toss', 'kis'] as BrokerId[],
    today: '2027-01-10',
    listAccounts: async (b: BrokerId) => (b === 'toss' ? [{ id: '1' }, { id: '2' }] : [{ id: '123-45-678901' }]),
    fetchTrades: async (b: BrokerId, a: string, from: string, to: string) => {
      assert.equal(++running, 1, '동시에 부르지 않는다');
      await Promise.resolve();
      running--;
      calls.push(`${b}|${a}|${from}~${to}`);
      return {};
    },
    log: memoryLog({ 'toss|2': done('2027-01-09') }),
  };
  assert.deepEqual(await fetchPreviousYear(deps), { fetched: 2, failed: [] });
  assert.deepEqual(calls, ['toss|1|2026-01-01~2026-12-31', 'kis|123-45-678901|2026-01-01~2026-12-31']);
  assert.deepEqual(await fetchPreviousYear(deps), { fetched: 0, failed: [] });
});

test('API 증권사: 실패한 증권사는 남은 계좌를 건너뛰고 다른 증권사는 계속, 실패·저장 실패는 기록하지 않고 미국만 실패는 따로 알린다', async () => {
  const calls: string[] = [];
  const log = memoryLog();
  const r = await fetchPreviousYear({
    brokers: ['toss', 'kis', 'nh'] as BrokerId[],
    today: '2027-01-10',
    listAccounts: async () => [{ id: 'a' }, { id: 'b' }],
    fetchTrades: async (b, a): Promise<TradesResult> => {
      calls.push(`${b}|${a}`);
      if (b === 'toss') throw new Error('호출 초과');
      if (b === 'nh' && a === 'a') return { stored: false };
      return b === 'kis' && a === 'a' ? { failedMarkets: ['US'] } : {};
    },
    log,
  });
  assert.deepEqual(calls, ['toss|a', 'kis|a', 'kis|b', 'nh|a', 'nh|b']);
  assert.deepEqual(r, { fetched: 3, failed: ['toss', 'nh'] });
  assert.deepEqual(previousYearPartial(log, ['toss', 'kis', 'nh'], '2027-01-10'), ['kis']);
  assert.deepEqual(log.data, { 'kis|a': { day: '2027-01-10', complete: false, partialDays: 1 }, 'kis|b': done('2027-01-10'), 'nh|b': done('2027-01-10') });
});

test('받은 날 기록은 백업을 복원하면 지워진다(두 복원 경로 모두, 실패해도) — 옛 거래로 돌아간 저장소를 다시 채우게', async () => {
  const items = new Map<string, string>();
  const g = globalThis as unknown as { window?: unknown; fetch: typeof fetch };
  const saved = { window: g.window, fetch: g.fetch };
  g.window = {
    location: { hash: '' },
    localStorage: { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) },
    dispatchEvent: () => true,
  };
  let status = 200;
  g.fetch = (async () => new Response(JSON.stringify({ restored: [], secrets: 'not-in-backup' }), { status, headers: { 'content-type': 'application/json' } })) as typeof fetch;
  const mark = () => {
    previousYearLog.set('toss', '1', done('2027-01-10'));
    kbPreviousYearDone.add('k');
    previousYearRun.startedAt = 1;
    assert.deepEqual(previousYearLog.get('toss', '1'), done('2027-01-10'));
  };
  try {
    mark();
    await api.restoreAutoBackup('x.zip');
    assert.equal(previousYearLog.get('toss', '1'), null);
    assert.deepEqual([kbPreviousYearDone.size, previousYearRun.startedAt], [0, 0]); // 같은 실행 안에서도 바로 다시 채운다
    mark();
    await api.restoreBackup('AAAA');
    assert.equal(previousYearLog.get('toss', '1'), null);
    mark();
    status = 500;
    await assert.rejects(api.restoreBackup('AAAA'));
    assert.equal(previousYearLog.get('toss', '1'), null);
    items.set('mystock.previousYearTrades', '{broken');
    assert.equal(previousYearLog.get('toss', '1'), null);
    clearPreviousYearLog();

    // 키가 바뀌면 그 증권사의 기록만 버린다 — 다른 로그인의 계좌가 같은 id를 쓸 수 있다(토스). null이면 전부.
    mark();
    previousYearLog.set('kis', '1', done('2027-01-10'));
    const { generation } = previousYearRun;
    previousYearRun.running = true;
    credentialsChanged({ broker: 'toss', configured: true });
    assert.deepEqual(previousYearLog.list('toss'), []);
    assert.deepEqual(previousYearLog.list('kis'), [done('2027-01-10')]);
    assert.deepEqual([previousYearRun.running, previousYearRun.startedAt, previousYearRun.generation], [false, 0, generation + 1]);
    assert.equal(kbPreviousYearDone.size, 1);
    credentialsChanged({ broker: null, configured: true });
    assert.deepEqual(previousYearLog.list('kis'), []);
    assert.equal(kbPreviousYearDone.size, 0);
  } finally {
    Object.assign(g, saved);
  }
});

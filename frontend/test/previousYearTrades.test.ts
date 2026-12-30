import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchPreviousYear, kbPreviousYearRange, needsPreviousYear, type FetchLog } from '../src/pages/trades/previousYear';
import type { BrokerId } from '../src/types';

const memoryLog = (init: Record<string, string> = {}): FetchLog & { data: Record<string, string> } => ({
  data: init,
  get: (b, a) => init[`${b}|${a}`] ?? null,
  set: (b, a, d) => void (init[`${b}|${a}`] = d),
});

test('지난해를 다시 받을 때: 받은 적 없거나 해가 바뀌기 전 기록이면 받고, 1월 8일 전엔 하루 한 번, 그 뒤 받았으면 끝', () => {
  assert.equal(needsPreviousYear(null, '2027-01-02'), true);
  assert.equal(needsPreviousYear('2026-01-20', '2027-01-02'), true);
  assert.equal(needsPreviousYear('2027-01-02', '2027-01-02'), false);
  assert.equal(needsPreviousYear('2027-01-02', '2027-01-03'), true);
  assert.equal(needsPreviousYear('2027-01-03', '2027-05-01'), true);
  assert.equal(needsPreviousYear('2027-01-08', '2027-05-01'), false);
});

test('KB 지난해 기간: 저장된 지난해 마지막 거래 한 달 전~12월 31일, 없으면 그해 전체', () => {
  const at = (...days: string[]) => days.map((executedAt) => ({ executedAt }));
  assert.deepEqual(kbPreviousYearRange(at('2025-12-30', '2026-12-10', '2026-03-02', '2027-01-02'), '2027-01-04'), { from: '2026-11-09', to: '2026-12-31' });
  assert.deepEqual(kbPreviousYearRange(at('2026-01-15'), '2027-01-04'), { from: '2026-01-01', to: '2026-12-31' });
  assert.deepEqual(kbPreviousYearRange(at('2025-05-05'), '2027-01-04'), { from: '2026-01-01', to: '2026-12-31' });
});

test('API 증권사: 계좌마다 지난해를 차례로 한 번 — 이미 받은 계좌는 건너뛴다', async () => {
  const calls: string[] = [];
  let running = 0;
  const log = memoryLog({ 'toss|2': '2027-01-09' });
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
    log,
  };
  assert.deepEqual(await fetchPreviousYear(deps), { fetched: 2, failed: [] });
  assert.deepEqual(calls, ['toss|1|2026-01-01~2026-12-31', 'kis|123-45-678901|2026-01-01~2026-12-31']);
  assert.deepEqual(await fetchPreviousYear(deps), { fetched: 0, failed: [] });
});

test('API 증권사: 실패한 증권사는 남은 계좌를 건너뛰고 다른 증권사는 계속, 실패·일부만 받은 계좌는 기록하지 않는다', async () => {
  const calls: string[] = [];
  const log = memoryLog();
  const r = await fetchPreviousYear({
    brokers: ['toss', 'kis', 'nh'] as BrokerId[],
    today: '2027-01-10',
    listAccounts: async () => [{ id: 'a' }, { id: 'b' }],
    fetchTrades: async (b, a) => {
      calls.push(`${b}|${a}`);
      if (b === 'toss') throw new Error('호출 초과');
      return b === 'kis' && a === 'a' ? { failedMarkets: ['US'] } : {};
    },
    log,
  });
  assert.deepEqual(calls, ['toss|a', 'kis|a', 'kis|b', 'nh|a', 'nh|b']);
  assert.deepEqual(r, { fetched: 4, failed: ['toss', 'kis'] });
  assert.deepEqual(Object.keys(log.data), ['kis|b', 'nh|a', 'nh|b']);
});

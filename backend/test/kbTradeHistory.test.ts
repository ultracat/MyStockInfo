import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KbHasMorePagesError, type TradeRecord } from '@ultracat/korea-broker-api';
import { fetchKbTradesSplitByMonth, monthRanges } from '../src/kbTradeHistory';

const trade = (id: string): TradeRecord => ({ id } as unknown as TradeRecord);

test('monthRanges: 기간을 달 경계로 나눈다(첫·끝 달은 잘린 그대로)', () => {
  assert.deepEqual(monthRanges('2026-01-15', '2026-03-10'), [
    { from: '2026-01-15', to: '2026-01-31' },
    { from: '2026-02-01', to: '2026-02-28' },
    { from: '2026-03-01', to: '2026-03-10' },
  ]);
  assert.deepEqual(monthRanges('2026-05-02', '2026-05-09'), [{ from: '2026-05-02', to: '2026-05-09' }]);
});

test('KB 매매내역: 한 번에 다 오면 한 번만 부른다', async () => {
  const calls: string[] = [];
  const got = await fetchKbTradesSplitByMonth('2026-01-01', '2026-03-31', async (f, t) => {
    calls.push(`${f}~${t}`);
    return [trade('a')];
  });
  assert.deepEqual(calls, ['2026-01-01~2026-03-31']);
  assert.equal(got.length, 1);
});

test('KB 매매내역: 다음 페이지가 있으면 달마다 나눠 다시 받는다 — 연초부터 고정 기간이라 연말까지 계속 실패하지 않게', async () => {
  const calls: string[] = [];
  const got = await fetchKbTradesSplitByMonth('2026-01-01', '2026-03-31', async (f, t) => {
    calls.push(`${f}~${t}`);
    if (f === '2026-01-01' && t === '2026-03-31') throw new KbHasMorePagesError(f, t);
    return [trade(f)];
  });
  assert.deepEqual(calls.slice(1), ['2026-01-01~2026-01-31', '2026-02-01~2026-02-28', '2026-03-01~2026-03-31']);
  assert.deepEqual(got.map((x) => x.id), ['2026-01-01', '2026-02-01', '2026-03-01']);
});

test('KB 매매내역: 한 달도 한 페이지를 넘으면 잘린 목록 대신 그 오류를 그대로 던진다', async () => {
  await assert.rejects(
    fetchKbTradesSplitByMonth('2026-01-01', '2026-02-28', async (f, t) => {
      throw new KbHasMorePagesError(f, t);
    }),
    KbHasMorePagesError
  );
});

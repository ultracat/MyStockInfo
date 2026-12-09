import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KbHasMorePagesError, type TradeRecord } from '@ultracat/korea-broker-api';
import type { AddressInfo } from 'node:net';
import { fetchKbTradesSplitByMonth, monthRanges, validateKbDateRange } from '../src/kbTradeHistory';
import { createApp } from '../src/server';
import { setCredentialFields } from '../src/credentials';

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

test('KB 매매내역: 한 달도 한 페이지를 넘으면 그 달만 하루씩 나눠 다시 받는다', async () => {
  const calls: string[] = [];
  const got = await fetchKbTradesSplitByMonth('2026-01-30', '2026-02-02', async (f, t) => {
    calls.push(`${f}~${t}`);
    if (f !== t && f <= '2026-02-01' && t >= '2026-02-01') throw new KbHasMorePagesError(f, t);
    return [trade(f)];
  });
  assert.deepEqual(calls, ['2026-01-30~2026-02-02', '2026-01-30~2026-01-31', '2026-02-01~2026-02-02', '2026-02-01~2026-02-01', '2026-02-02~2026-02-02']);
  assert.deepEqual(got.map((x) => x.id), ['2026-01-30', '2026-02-01', '2026-02-02']);
});

test('KB 매매내역: 하루치도 한 페이지를 넘으면 잘린 목록 대신 그 오류를 그대로 던진다', async () => {
  await assert.rejects(
    fetchKbTradesSplitByMonth('2026-01-01', '2026-02-28', async (f, t) => {
      throw new KbHasMorePagesError(f, t);
    }),
    KbHasMorePagesError
  );
});

test('validateKbDateRange: 실제 달력 날짜이고 from ≤ to여야 한다', () => {
  assert.equal(validateKbDateRange('2026-01-01', '2026-12-31'), null);
  assert.equal(validateKbDateRange('2024-02-29', '2024-02-29'), null, '윤년 2/29');
  for (const [f, t] of [
    ['2026-02-30', '2026-03-01'],
    ['2026-13-01', '2026-12-31'],
    ['2026-00-10', '2026-01-10'],
    ['2025-02-29', '2025-03-01'],
    ['2026-01-01', '2026-04-31'],
    ['2026-03-01', '2026-02-01'],
    ['2026-1-01', '2026-02-01'],
  ]) {
    assert.ok(validateKbDateRange(f, t), `${f}~${t}는 거절`);
  }
});

test('POST /api/kb/sync-trades: 없는 날짜·거꾸로 된 기간은 증권사를 부르기 전에 400', async () => {
  await setCredentialFields('kb', { appKey: 'kb-app', appSecret: 'kb-secret', accountId: '123-45-678901' });
  const realFetch = globalThis.fetch;
  const token = 'test-token';
  const server = createApp({ apiToken: token }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const post = (body: unknown) =>
      realFetch(`http://127.0.0.1:${port}/api/kb/sync-trades`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    let brokerCalls = 0;
    // 증권사 요청은 밖으로 나가지 않게 가짜로 막고 횟수만 센다(실서버 호출 금지).
    globalThis.fetch = (async () => {
      brokerCalls++;
      return new Response('{}', { status: 500, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    for (const body of [
      { from: '2026-02-30', to: '2026-03-31' },
      { from: '2026-12-01', to: '2026-01-01' },
    ]) {
      const res = await post(body);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    assert.equal(brokerCalls, 0, '증권사 API를 부르지 않는다');
  } finally {
    globalThis.fetch = realFetch;
    server.close();
  }
});

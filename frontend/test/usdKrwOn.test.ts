import { test } from 'node:test';
import assert from 'node:assert/strict';

// 날짜별 환율 캐시 — 다시 묻다가 실패해도 앞서 받은 값을 잃지 않고, 고시 전에 받은 값을 "그날 고시 없음"으로 보지 않는다.
(globalThis as unknown as { window: unknown }).window = { location: { hash: '#token=t&port=1' } };

test('다시 받기에 실패해도 가진 환율을 지우지 않고, 지난 날의 고시 전 값은 확인된 값이 아니다', async () => {
  const { confirmedUsdKrwOn, forgetMissingUsdKrwOn, loadUsdKrwOn, missingUsdKrwOn, usdKrwOn } = await import('../src/usdKrwOn');
  const realNow = Date.now;
  const RealDate = globalThis.Date;
  let now = new RealDate(2026, 5, 10, 9, 0).getTime(); // 6/10 오전 9시 — 고시 전
  globalThis.Date = class extends RealDate {
    constructor(...args: unknown[]) {
      super(...((args.length ? args : [now]) as [number]));
    }
    static now() {
      return now;
    }
  } as DateConstructor;
  let reply: { rate: number; asOf: string } | null = { rate: 1400, asOf: '2026-06-09' };
  globalThis.fetch = (async () => ({ ok: true, status: 200, json: async () => ({ '2026-06-10': reply }) })) as unknown as typeof fetch;
  const load = () => loadUsdKrwOn(['2026-06-10'], () => true, () => {});
  try {
    await load();
    assert.deepEqual([usdKrwOn('2026-06-10')?.rate, confirmedUsdKrwOn('2026-06-10')?.asOf], [1400, '2026-06-09']); // 오늘은 "아직 고시 전"으로 보인다

    now += 24 * 3600_000; // 다음 날, 이번에는 받지 못한다
    reply = null;
    assert.deepEqual(missingUsdKrwOn(['2026-06-10']), ['2026-06-10']);
    await load();
    assert.equal(usdKrwOn('2026-06-10')?.rate, 1400);
    assert.equal(confirmedUsdKrwOn('2026-06-10'), null);
    assert.deepEqual(missingUsdKrwOn(['2026-06-10']), []); // 10분은 다시 묻지 않는다

    forgetMissingUsdKrwOn(['2026-06-10']); // 다시 받기
    reply = { rate: 1450, asOf: '2026-06-10' };
    await load();
    assert.deepEqual(confirmedUsdKrwOn('2026-06-10'), reply);
    now += 24 * 3600_000;
    assert.deepEqual(missingUsdKrwOn(['2026-06-10']), []);
  } finally {
    globalThis.Date = RealDate;
    Date.now = realNow;
  }
});

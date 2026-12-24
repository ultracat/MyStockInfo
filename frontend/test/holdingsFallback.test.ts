import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fallbackChanged, fallbackView, refreshedFallback, stillFallbackNotice, type ActiveFallback } from '../src/calc/holdingsFallback';

// 보유 화면의 대체 보유 상태(useHoldings.ts) — 출처(`source`: 마지막 조회 값 / PC 기준)가 화면까지 가는지. 값은 지어낸 것.
const AT = '2026-12-20T06:05:00.000Z';
const LATER = '2026-12-21T06:05:00.000Z';
const lastLive: ActiveFallback = { broker: 'toss', exportedAt: AT, rows: [], source: 'last-live', reason: 'failed', error: '네트워크 오류' };

test('fallbackView: 화면에 넘기는 값에 출처가 들어 있다, 다른 증권사를 보고 있으면 null', () => {
  assert.deepEqual(fallbackView(lastLive, 'toss'), { exportedAt: AT, source: 'last-live', reason: 'failed', error: '네트워크 오류' });
  assert.equal(fallbackView(lastLive, 'kis'), null);
  assert.equal(fallbackView(null, 'toss'), null);
});

test('refreshedFallback: 시트를 다시 가져온 뒤 출처도 새 값의 것으로 바뀐다(양쪽 방향)', () => {
  const pc = refreshedFallback(lastLive, { exportedAt: LATER, rows: [] });
  assert.deepEqual([pc.source, pc.exportedAt, pc.reason, pc.error], [undefined, LATER, 'failed', '네트워크 오류']);
  assert.equal(refreshedFallback(pc, { exportedAt: LATER, rows: [], source: 'last-live' }).source, 'last-live');
});

test('stillFallbackNotice: 새로고침이 실시간으로 못 돌아갔을 때 문구가 출처마다 다르다', () => {
  assert.equal(stillFallbackNotice('last-live'), '아직 실시간으로 받지 못해 마지막 조회 값을 보여 줍니다.');
  assert.equal(stillFallbackNotice(undefined), '아직 실시간으로 받지 못해 PC 기준 값을 보여 줍니다.');
});

test('fallbackChanged: 시각·출처가 같아도 행이 다르면 바뀐 것(PC 시각은 가장 오래된 계좌의 것)', () => {
  const row = { broker: 'toss', accountId: '1', symbol: '000010', quantity: 1 } as ActiveFallback['rows'][number];
  const pc: ActiveFallback = { ...lastLive, source: 'pc-fetched', rows: [row] };
  assert.equal(fallbackChanged(pc, { exportedAt: AT, source: 'pc-fetched', rows: [{ ...row }] }), false);
  assert.equal(fallbackChanged(pc, { exportedAt: AT, source: 'pc-fetched', rows: [{ ...row, quantity: 2 }] }), true);
  assert.equal(fallbackChanged(pc, { exportedAt: LATER, source: 'pc-fetched', rows: [row] }), true);
  assert.equal(fallbackChanged(pc, { exportedAt: AT, rows: [row] }), true);
});

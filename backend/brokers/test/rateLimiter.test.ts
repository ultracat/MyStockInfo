import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { RateLimiter } from '../src/rateLimiter';

// 피크 시간대(KST) 판정 — 컴퓨터의 시간대와 무관하게 한국 시각으로 본다. 시작은 포함, 끝은 제외.
const limiter = new RateLimiter({ tps: 10, peak: { startHourKst: 8, startMinuteKst: 0, endHourKst: 8, endMinuteKst: 30, tps: 1 } }, 'test');
const intervalAt = (iso: string): number => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse(iso) });
  try {
    return (limiter as unknown as { currentIntervalMs(): number }).currentIntervalMs();
  } finally {
    mock.timers.reset();
  }
};

test('RateLimiter 피크 시간대: 한국 시각 08:00 이상 08:30 미만에만 피크 TPS로 간격을 잡는다', () => {
  assert.equal(intervalAt('2026-03-02T22:59:59Z'), 100, 'KST 07:59 — 평소');
  assert.equal(intervalAt('2026-03-02T23:00:00Z'), 1000, 'KST 08:00 — 피크 시작(포함)');
  assert.equal(intervalAt('2026-03-02T23:29:59Z'), 1000, 'KST 08:29 — 피크');
  assert.equal(intervalAt('2026-03-02T23:30:00Z'), 100, 'KST 08:30 — 피크 끝(제외)');
  assert.equal(intervalAt('2026-03-02T08:10:00Z'), 100, 'UTC 08:10은 KST 17:10 — 평소');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDividendMeta, formatKrwValue, formatRatePct, formatSignedKrw, ratioOf } from '../src/format';

test('비율 표시: 기준 0이면 없음, 부호는 선택', () => {
  assert.equal(ratioOf(50, 0), null);
  assert.equal(formatRatePct(ratioOf(123, 1000)), '+12.30%');
  assert.equal(formatRatePct(ratioOf(-5, 1000)), '-0.50%');
  assert.equal(formatRatePct(ratioOf(31, 1000), false), '3.10%');
  assert.equal(formatRatePct(null), '-');
});

test('원화 표시: 반올림·천 단위·부호', () => {
  assert.equal(formatKrwValue(1234.6), '1,235원');
  assert.equal(formatSignedKrw(1500), '+1,500원');
  assert.equal(formatSignedKrw(-1500), '-1,500원');
  assert.equal(formatSignedKrw(0), '+0원');
});

test('배당 meta: 보유 수량이 없으면 건수만', () => {
  assert.equal(formatDividendMeta(3, 10), '배당 3건 · 보유 10주');
  assert.equal(formatDividendMeta(3, undefined), '배당 3건');
  assert.equal(formatDividendMeta(3, 0), '배당 3건');
});

test('pcBasisText — "PC 기준 · 12월 22일 오후 3:05 내보냄", 7일보다 오래되면 "(오래됨)"', async () => {
  const { formatMonthDayTime, pcBasisText } = await import('../src/format');
  const at = new Date(2026, 11, 22, 15, 5).toISOString(); // 이 기기 시간대의 12월 22일 15:05
  assert.equal(formatMonthDayTime(at), '12월 22일 오후 3:05');
  const now = new Date(2026, 11, 23, 9, 0).getTime();
  assert.equal(pcBasisText(at, now), 'PC 기준 · 12월 22일 오후 3:05 내보냄');
  const day = 24 * 60 * 60_000;
  assert.equal(pcBasisText(at, new Date(at).getTime() + 7 * day), 'PC 기준 · 12월 22일 오후 3:05 내보냄', '딱 7일은 아직');
  assert.equal(pcBasisText(at, new Date(at).getTime() + 7 * day + 1), 'PC 기준 · 12월 22일 오후 3:05 내보냄 (오래됨)');
  assert.equal(pcBasisText('잘못된 값', now), 'PC 기준 · 시각 모름');
  assert.equal(pcBasisText(at, now, 'fetched'), 'PC 기준 · 12월 22일 오후 3:05 조회', 'PC가 증권사에서 받은 시각');
});

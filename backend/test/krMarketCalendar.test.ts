import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isKrMarketClosed, krMarketClosedDays, krYearEndClosing } from '../src/krMarketCalendar';

// 국내 휴장일 표(월력요항 2026·2027 + KRX 근로자의 날·연말 휴장) — 12개월 예상 배당의 추정 날짜가 설·추석에 어긋나지 않게.
test('설·추석·대체공휴일·연말 휴장', () => {
  for (const d of ['2027-02-08', '2027-02-09', '2027-09-15', '2027-05-03', '2027-10-11', '2027-12-27', '2026-12-31', '2027-12-31', '2026-05-01'])
    assert.equal(isKrMarketClosed(d), true, d);
  for (const d of ['2027-02-10', '2027-05-04', '2026-12-30', '2026-11-18']) assert.equal(isKrMarketClosed(d), false, d);
});

test('주말은 늘 휴장, 표가 없는 해는 주말만', () => {
  assert.equal(isKrMarketClosed('2026-11-21'), true); // 토
  assert.equal(isKrMarketClosed('2030-01-01'), false); // 표 없음 → 평일이면 영업일로 본다(예전 동작)
  assert.equal(krYearEndClosing(2030), null);
});

test('기간 휴장일은 평일만 false로 — 미국 달력과 같은 모양', () => {
  const cal = krMarketClosedDays('2027-02-01', '2027-02-28');
  assert.deepEqual(Object.keys(cal).sort(), ['2027-02-08', '2027-02-09']);
  assert.ok(Object.values(cal).every((v) => v === false));
});

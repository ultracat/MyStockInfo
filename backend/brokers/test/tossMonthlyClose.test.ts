import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candleTradingDate, previousCloseFrom } from '../src/toss/tossMonthlyClose';
import { useMemoryBrokers } from './helpers';

useMemoryBrokers();

// 관심종목 등락률의 직전 거래일 종가 — 가격 시각보다 20시간 넘게 앞선 가장 최근 일봉. 값은 지어낸 것.
const candles = [
  { timestamp: '2026-11-18T00:00:00+09:00', closePrice: 105 }, // 오늘(장중)
  { timestamp: '2026-11-17T00:00:00+09:00', closePrice: 100 },
  { timestamp: '2026-11-16T00:00:00+09:00', closePrice: 98 },
];
test('장중: 오늘 봉은 건너뛰고 어제 종가', () => {
  assert.equal(previousCloseFrom(candles, new Date('2026-11-18T13:00:00+09:00')), 100);
});
test('주말: 마지막 거래일(금)의 전 거래일', () => {
  const week = [
    { timestamp: '2026-11-20T00:00:00+09:00', closePrice: 110 },
    { timestamp: '2026-11-19T00:00:00+09:00', closePrice: 108 },
  ];
  assert.equal(previousCloseFrom(week, new Date('2026-11-20T15:30:00+09:00')), 108);
});
test('고를 봉이 없거나 값이 0이면 null', () => {
  assert.equal(previousCloseFrom([{ timestamp: '2026-11-18T00:00:00+09:00', closePrice: 105 }], new Date('2026-11-18T13:00:00+09:00')), null);
  assert.equal(previousCloseFrom([{ timestamp: '2026-11-17T00:00:00+09:00', closePrice: 0 }], new Date('2026-11-18T13:00:00+09:00')), null);
});

// 일봉 timestamp → 거래일(관심종목 상세 차트) — 국내 00:00 KST, 미국 00:00 ET(서머타임 전후)가 모두 그날이어야 한다.
test('일봉 시각을 거래일로', () => {
  assert.equal(candleTradingDate('2026-11-18T00:00:00+09:00'), '2026-11-18');
  assert.equal(candleTradingDate('2026-11-17T15:00:00Z'), '2026-11-18');
  assert.equal(candleTradingDate('2026-11-18T00:00:00-05:00'), '2026-11-18');
  assert.equal(candleTradingDate('2026-07-01T00:00:00-04:00'), '2026-07-01');
  assert.equal(candleTradingDate('bad'), null);
});

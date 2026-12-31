import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLatestSessionTrade, latestOpenedSession, openedToday } from '../src/marketSession';

const kst = (s: string) => new Date(`${s}:00+09:00`);
const est = (s: string) => new Date(`${s}:00-05:00`);
const edt = (s: string) => new Date(`${s}:00-04:00`);

test('국내: 개장(9시) 전에는 앞 거래일, 주말·연휴·연말 휴장은 건너뛴다', () => {
  assert.equal(latestOpenedSession('KR', kst('2026-12-22T08:59')), '2026-12-21');
  assert.equal(latestOpenedSession('KR', kst('2026-12-22T09:00')), '2026-12-22');
  assert.equal(latestOpenedSession('KR', kst('2026-12-22T23:59')), '2026-12-22');
  assert.equal(latestOpenedSession('KR', kst('2026-12-27T12:00')), '2026-12-24'); // 성탄절(금) + 주말
  assert.equal(latestOpenedSession('KR', kst('2027-01-01T12:00')), '2026-12-30'); // 12/31 연말 휴장 + 1/1
  assert.equal(latestOpenedSession('KR', kst('2026-09-28T08:00')), '2026-09-23'); // 추석 연휴 뒤 월요일 개장 전
});

test('미국: 한국 날짜가 아니라 뉴욕 날짜로, 서머타임·휴장일을 반영한다', () => {
  // 한국 12/22(화) 오전 = 뉴욕 12/21(월) 밤
  assert.equal(latestOpenedSession('US', kst('2026-12-22T10:00')), '2026-12-21');
  assert.equal(latestOpenedSession('US', est('2026-12-22T09:29')), '2026-12-21');
  assert.equal(latestOpenedSession('US', est('2026-12-22T09:30')), '2026-12-22');
  assert.equal(latestOpenedSession('US', edt('2026-07-07T09:30')), '2026-07-07');
  assert.equal(latestOpenedSession('US', edt('2026-07-06T09:00')), '2026-07-02'); // 7/3(금) 독립기념일 대체 휴장 + 주말
  assert.equal(openedToday('US', est('2026-12-22T18:00')), true);
  assert.equal(openedToday('US', est('2026-12-22T08:00')), false);
  assert.equal(openedToday('US', est('2026-12-26T12:00')), false);
});

test('국내 체결: 금요일 체결은 주말·월요일 개장 전까지, 어제 체결은 오늘 개장 뒤부터 아니다', () => {
  const friday = kst('2026-12-18T15:30');
  assert.equal(isLatestSessionTrade('KR', friday, kst('2026-12-20T12:00')), true);
  assert.equal(isLatestSessionTrade('KR', friday, kst('2026-12-21T08:30')), true);
  assert.equal(isLatestSessionTrade('KR', friday, kst('2026-12-21T09:01')), false);
  assert.equal(isLatestSessionTrade('KR', kst('2026-12-17T15:30'), kst('2026-12-20T12:00')), false);
  assert.equal(isLatestSessionTrade('KR', kst('2026-12-21T08:10'), kst('2026-12-21T08:30')), true); // 오늘 프리마켓
  assert.equal(isLatestSessionTrade('KR', new Date('없음'), friday), false);
});

test('미국 체결: 현지 20시부터의 주간거래는 다음 거래일', () => {
  const now = est('2026-12-22T10:00');
  assert.equal(isLatestSessionTrade('US', est('2026-12-21T20:30'), now), true);
  assert.equal(isLatestSessionTrade('US', est('2026-12-21T19:30'), now), false);
  assert.equal(isLatestSessionTrade('US', est('2026-12-21T15:59'), kst('2026-12-22T15:00')), true); // 한국 낮
});

test('국내: 그해 첫 거래일은 10시에 연다 — 다음 날부터 9시', () => {
  assert.equal(latestOpenedSession('KR', kst('2027-01-04T09:59')), '2026-12-30');
  assert.equal(latestOpenedSession('KR', kst('2027-01-04T10:00')), '2027-01-04');
  assert.equal(latestOpenedSession('KR', kst('2027-01-05T09:00')), '2027-01-05');
  assert.equal(isLatestSessionTrade('KR', kst('2026-12-30T15:30'), kst('2027-01-04T09:30')), true);
});

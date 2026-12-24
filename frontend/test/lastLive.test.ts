import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agoText, lastLiveText } from '../src/lastLive';

// "마지막 조회" 문구 — 시각은 이 기기 시간대 기준으로 만든다(값은 지어낸 것).
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const at = (y: number, mo: number, d: number, h: number, mi: number) => new Date(y, mo - 1, d, h, mi);

test('agoText: 방금·분·시간·일(내림), 음수는 방금', () => {
  assert.equal(agoText(-5 * MIN), '방금');
  assert.equal(agoText(59_000), '방금');
  assert.equal(agoText(MIN), '1분 전');
  assert.equal(agoText(59 * MIN + 59_000), '59분 전');
  assert.equal(agoText(HOUR), '1시간 전');
  assert.equal(agoText(23 * HOUR + 59 * MIN), '23시간 전');
  assert.equal(agoText(DAY), '1일 전');
  assert.equal(agoText(2 * DAY + 5 * HOUR), '2일 전');
});

test('lastLiveText: 오늘이면 시각만(24시간제), 지난 시간을 괄호에', () => {
  const fetched = at(2026, 12, 24, 14, 5);
  assert.equal(lastLiveText(fetched.toISOString(), at(2026, 12, 24, 17, 20).getTime()), '마지막 조회 14:05 (3시간 전)');
  assert.equal(lastLiveText(fetched.toISOString(), at(2026, 12, 24, 14, 5).getTime() + 20_000), '마지막 조회 14:05 (방금)');
  assert.equal(lastLiveText(at(2026, 12, 24, 9, 3).toISOString(), at(2026, 12, 24, 9, 40).getTime()), '마지막 조회 09:03 (37분 전)');
});

test('lastLiveText: 오늘이 아니면 날짜를 붙인다 — 자정을 넘겼으면 하루가 안 지났어도', () => {
  assert.equal(lastLiveText(at(2026, 12, 23, 23, 50).toISOString(), at(2026, 12, 24, 0, 20).getTime()), '마지막 조회 12월 23일 23:50 (30분 전)');
  assert.equal(lastLiveText(at(2026, 12, 22, 15, 5).toISOString(), at(2026, 12, 24, 16, 0).getTime()), '마지막 조회 12월 22일 15:05 (2일 전)');
});

test('lastLiveText: 7일이 넘으면 오래됨, 딱 7일은 아직 아님, 시각을 못 읽으면 "시각 모름"', () => {
  const fetched = at(2026, 12, 10, 8, 0);
  assert.equal(lastLiveText(fetched.toISOString(), fetched.getTime() + 7 * DAY), '마지막 조회 12월 10일 08:00 (7일 전)');
  assert.equal(lastLiveText(fetched.toISOString(), fetched.getTime() + 8 * DAY + HOUR), '마지막 조회 12월 10일 08:00 (8일 전 · 오래됨)');
  assert.equal(lastLiveText('not-a-date', Date.now()), '마지막 조회 · 시각 모름');
});

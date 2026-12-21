import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearRevoked, markRevoked, parseRevoked, revokedBrokers, subscribeRevoked } from '../src/brokerSession';

test('parseRevoked: 409 + BROKER_TOKEN_REVOKED + 알려진 API 증권사일 때만 그 id', () => {
  assert.equal(parseRevoked(409, { code: 'BROKER_TOKEN_REVOKED', broker: 'toss' }), 'toss');
  assert.equal(parseRevoked(409, { error: 'x' }), null);
  assert.equal(parseRevoked(502, { code: 'BROKER_TOKEN_REVOKED', broker: 'toss' }), null);
  assert.equal(parseRevoked(409, { code: 'BROKER_TOKEN_REVOKED', broker: 'nope' }), null);
  // CSV 전용 증권사 id도 "밀려남"이 아니다 — API 연결이 없다.
  assert.equal(parseRevoked(409, { code: 'BROKER_TOKEN_REVOKED', broker: 'samsung' }), null);
  assert.equal(parseRevoked(409, null), null);
  assert.equal(parseRevoked(409, 'BROKER_TOKEN_REVOKED'), null);
});

test('markRevoked 두 번이어도 한 번만 들어가고 알림도 상태가 바뀐 한 번, clearRevoked로 비운다', () => {
  let calls = 0;
  const unsubscribe = subscribeRevoked(() => calls++);
  markRevoked('toss');
  markRevoked('toss');
  assert.deepEqual(revokedBrokers(), ['toss']);
  assert.equal(calls, 1);
  clearRevoked('toss');
  assert.deepEqual(revokedBrokers(), []);
  assert.equal(calls, 2);
  // 없는 걸 지우면 알리지 않는다.
  clearRevoked('toss');
  assert.equal(calls, 2);
  unsubscribe();
  markRevoked('kis');
  assert.equal(calls, 2);
  clearRevoked('kis');
});

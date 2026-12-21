import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearRevoked,
  markRevoked,
  parseRevoked,
  reconnectFailedBrokers,
  reconnectWith,
  revocationClock,
  revokedBrokers,
  subscribeReconnected,
  subscribeRevoked,
} from '../src/brokerSession';
import type { BrokerId } from '../src/types';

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

test('늦게 온 409: 푼 뒤에 보낸 요청만 다시 표시한다', () => {
  const sentBefore = revocationClock();
  clearRevoked('toss'); // 다시 연결 성공(또는 키 저장)
  markRevoked('toss', sentBefore); // 그 전에 보낸 요청의 409 — 무시
  assert.deepEqual(revokedBrokers(), []);
  const sentAfter = revocationClock();
  markRevoked('toss', sentAfter); // 푼 뒤에 보낸 요청이 또 409 — 진짜로 또 밀려났다
  assert.deepEqual(revokedBrokers(), ['toss']);
  clearRevoked('toss');
});

/** 테스트에서 직접 끝내는 다시 연결 호출 — 증권사마다 부른 횟수를 센다. */
function deferredReconnect() {
  const calls: BrokerId[] = [];
  const pending: { b: BrokerId; resolve: () => void; reject: (e: Error) => void }[] = [];
  const reconnect = (b: BrokerId) =>
    new Promise<void>((resolve, reject) => {
      calls.push(b);
      pending.push({ b, resolve, reject });
    });
  return { calls, pending, reconnect };
}

test('reconnectWith: 겹친 호출은 한 번만, 성공하면 표시를 지우고 beforeSignal 뒤 reconnected 신호', async () => {
  markRevoked('toss');
  const { calls, pending, reconnect } = deferredReconnect();
  const order: string[] = [];
  const unsubscribe = subscribeReconnected((b) => order.push(`signal:${b}`));
  const first = reconnectWith(reconnect, undefined, () => order.push('before'));
  const second = reconnectWith(reconnect, 'toss', () => order.push('before'));
  assert.deepEqual(calls, ['toss']);
  pending[0].resolve();
  assert.equal(await first, true);
  assert.equal(await second, true);
  assert.deepEqual(revokedBrokers(), []);
  assert.deepEqual(order, ['before', 'signal:toss']);
  unsubscribe();
});

test('reconnectWith: 실패하면 표시를 남기고 "다시 연결하지 못했습니다", 다음 시도를 시작하면 빠진다', async () => {
  markRevoked('toss');
  const { pending, reconnect } = deferredReconnect();
  let signals = 0;
  const unsubscribe = subscribeReconnected(() => signals++);
  const failing = reconnectWith(reconnect);
  pending[0].reject(new Error('down'));
  assert.equal(await failing, false);
  assert.deepEqual(revokedBrokers(), ['toss']);
  assert.deepEqual(reconnectFailedBrokers(), ['toss']);
  assert.equal(signals, 0);

  const retry = reconnectWith(reconnect);
  assert.deepEqual(reconnectFailedBrokers(), []); // 다시 시도하는 동안은 실패 문구를 지운다
  pending[1].resolve();
  assert.equal(await retry, true);
  assert.deepEqual(revokedBrokers(), []);
  assert.equal(signals, 1);
  unsubscribe();
});

test('reconnectWith: only면 그 증권사만 다시 연결한다', async () => {
  markRevoked('toss');
  markRevoked('kis');
  const { calls, pending, reconnect } = deferredReconnect();
  const p = reconnectWith(reconnect, 'kis');
  assert.deepEqual(calls, ['kis']);
  pending[0].resolve();
  await p;
  assert.deepEqual(revokedBrokers(), ['toss']);
  clearRevoked('toss');
});

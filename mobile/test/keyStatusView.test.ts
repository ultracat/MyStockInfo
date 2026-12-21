import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_KEY_STATUS, keyGate, keyStatusReducer, type KeyStatus } from '../src/view/keyStatus';

// 키 있는 증권사 조회(useKeyedBrokers)의 상태 전이 — React 없이 순수 함수로.

const keys = { keyed: ['toss' as const], kbKey: false };
const kbOnly = { keyed: ['kb' as const], kbKey: true };

test('keyStatusReducer: 첫 조회 성공 → ready', () => {
  const s = keyStatusReducer(INITIAL_KEY_STATUS, { type: 'loaded', value: keys });
  assert.deepEqual(s, { value: keys, failed: false });
  assert.equal(keyGate(s), 'ready');
});

test('keyStatusReducer: 첫 조회 실패는 "키 없음"이 아니라 failed', () => {
  const s = keyStatusReducer(INITIAL_KEY_STATUS, { type: 'loadFailed' });
  assert.deepEqual(s, { value: null, failed: true });
  assert.equal(keyGate(s), 'failed');
});

test('keyStatusReducer: 다시 시도는 failed를 지우고 loading으로', () => {
  const failed: KeyStatus = { value: null, failed: true };
  const s = keyStatusReducer(failed, { type: 'retry' });
  assert.deepEqual(s, { value: null, failed: false });
  assert.equal(keyGate(s), 'loading');
});

test('keyStatusReducer: 다시 볼 때 성공하면 새 값, 실패하면 이전 값 그대로', () => {
  const ready: KeyStatus = { value: keys, failed: false };
  assert.deepEqual(keyStatusReducer(ready, { type: 'resumed', value: kbOnly }), { value: kbOnly, failed: false });
  assert.equal(keyStatusReducer(ready, { type: 'resumeFailed' }), ready);
  // 첫 조회가 실패한 채로 다시 볼 때 성공하면 오류가 풀린다
  assert.deepEqual(keyStatusReducer({ value: null, failed: true }, { type: 'resumed', value: keys }), { value: keys, failed: false });
  // 첫 조회가 실패한 채로 다시 볼 때도 실패하면 오류 그대로(다시 시도 버튼 유지)
  assert.equal(keyGate(keyStatusReducer({ value: null, failed: true }, { type: 'resumeFailed' })), 'failed');
});

test('keyGate: 값이 있으면 이전 실패와 상관없이 ready', () => {
  assert.equal(keyGate(INITIAL_KEY_STATUS), 'loading');
  assert.equal(keyGate({ value: keys, failed: true }), 'ready');
});

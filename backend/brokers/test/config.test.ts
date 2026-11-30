import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  brokerDeps,
  BrokersNotConfiguredError,
  configureBrokers,
  isBrokersConfigured,
  resetBrokersConfigForTest,
  type BrokerDeps,
} from '../src/config';
import { invalidateBrokerTokens } from '../src/tokenManager';

// 앱 코드(backend/src)를 import하지 않는다 — 메모리 deps로만 확인한다.
afterEach(() => resetBrokersConfigForTest());

function memoryDeps(removed: string[]): BrokerDeps {
  return {
    credentials: { get: async () => null, has: () => false },
    secretStore: (fileName: string) => ({ read: async () => null, write: async () => {}, remove: () => void removed.push(fileName) }),
    cacheStore: <T>(_fileName: string, initial: T) => {
      let v = initial;
      return { read: () => v, write: (x: T) => void (v = x) };
    },
  };
}

test('설정 전에 brokerDeps()는 configureBrokers를 안내하는 BrokersNotConfiguredError를 던진다', () => {
  resetBrokersConfigForTest();
  assert.equal(isBrokersConfigured(), false);
  assert.throws(
    () => brokerDeps(),
    (e: unknown) => e instanceof BrokersNotConfiguredError && e.message.includes('configureBrokers')
  );
});

test('configureBrokers 뒤 invalidateBrokerTokens는 주입한 저장소의 remove를 토큰 파일 이름으로 한 번 부른다', () => {
  const removed: string[] = [];
  configureBrokers(memoryDeps(removed));
  assert.equal(isBrokersConfigured(), true);
  invalidateBrokerTokens('kis');
  assert.deepEqual(removed, ['kis-token.json']);
});

test('다시 configureBrokers하면 마지막 값이 쓰인다', () => {
  const a: string[] = [];
  const b: string[] = [];
  configureBrokers(memoryDeps(a));
  configureBrokers(memoryDeps(b));
  invalidateBrokerTokens('kb');
  assert.deepEqual(a, []);
  assert.deepEqual(b, ['kb-token.json']);
});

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
import { withCache } from '../src/responseCache';

// 패키지 밖의 코드를 import하지 않는다 — 메모리 deps로만 확인한다.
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

test('configureBrokers 뒤 invalidateBrokerTokens는 주입한 저장소의 remove를 토큰 파일 이름으로 한 번 부른다', async () => {
  const removed: string[] = [];
  configureBrokers(memoryDeps(removed));
  assert.equal(isBrokersConfigured(), true);
  await invalidateBrokerTokens('kis');
  assert.deepEqual(removed, ['kis-token.json']);
});

test('다시 configureBrokers하면 마지막 값이 쓰인다', async () => {
  const a: string[] = [];
  const b: string[] = [];
  configureBrokers(memoryDeps(a));
  configureBrokers(memoryDeps(b));
  await invalidateBrokerTokens('kb');
  assert.deepEqual(a, []);
  assert.deepEqual(b, ['kb-token.json']);
});

test('invalidateBrokerTokens는 비동기 remove를 기다린다', async () => {
  let removedAfterTick = false;
  const deps = memoryDeps([]);
  configureBrokers({
    ...deps,
    secretStore: (fileName: string) => ({ ...deps.secretStore(fileName), remove: async () => { await new Promise((r) => setTimeout(r, 5)); removedAfterTick = true; } }),
  });
  await invalidateBrokerTokens('kis');
  assert.equal(removedAfterTick, true);
});

for (const kind of ['동기로 던지는', '거부하는 비동기'] as const) {
  test(`invalidateBrokerTokens: ${kind} remove여도 응답 캐시는 먼저 버리고, 오류는 호출부로 올린다`, async () => {
    const deps = memoryDeps([]);
    const fail = kind === '동기로 던지는' ? () => { throw new Error('remove 실패'); } : async () => { throw new Error('remove 실패'); };
    configureBrokers({ ...deps, secretStore: (fileName: string) => ({ ...deps.secretStore(fileName), remove: fail }) });
    let calls = 0;
    const fetcher = async () => ++calls;
    await withCache(`nh:remove-fail:${kind}`, 30_000, fetcher);
    await assert.rejects(Promise.resolve().then(() => invalidateBrokerTokens('nh')), /remove 실패/);
    assert.equal(await withCache(`nh:remove-fail:${kind}`, 30_000, fetcher), 2, '캐시는 이미 버려졌다');
  });
}

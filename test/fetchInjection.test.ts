import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { configureBrokers, brokerDeps, resetBrokersConfigForTest } from '../src/config';
import { invalidateBrokerTokens } from '../src/tokenManager';
import { fetchWithTimeout } from '../src/util';
import { tossFetch } from '../src/toss/tossClient';
import { resetStores, setTestCredentials, useMemoryBrokers } from './helpers';

useMemoryBrokers();

// BrokerDeps.fetch — 주입하면 라이브러리의 모든 HTTP 요청이 그것을 쓰고, 없으면 전역 fetch를 쓴다.

interface Seen {
  path: string;
  signal: AbortSignal | null | undefined;
}
let globalSeen: Seen[] = [];
let injectedSeen: Seen[] = [];

const respond = (url: string | URL, init: RequestInit | undefined, sink: Seen[]) => {
  const u = new URL(String(url));
  sink.push({ path: u.pathname, signal: init?.signal });
  const body =
    u.pathname === '/oauth2/token' ? { access_token: 'tok', token_type: 'Bearer', expires_in: 3600 } : { result: [] };
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
};

const realFetch = globalThis.fetch;
globalThis.fetch = ((url: string | URL, init?: RequestInit) => respond(url, init, globalSeen)) as typeof fetch;
after(() => {
  globalThis.fetch = realFetch;
});

const injected = ((url: string | URL, init?: RequestInit) => respond(url, init, injectedSeen)) as typeof fetch;

beforeEach(async () => {
  useMemoryBrokers(); // 이전 테스트가 주입한 fetch를 지운다
  resetStores();
  await invalidateBrokerTokens('toss'); // 앞 테스트의 메모리 토큰을 버려 매번 발급부터 본다
  globalSeen = [];
  injectedSeen = [];
  setTestCredentials('toss', { clientId: 'toss-client', clientSecret: 'toss-secret' });
});

test('fetch를 주입하면 토큰 발급·조회가 모두 주입한 함수로 가고 전역 fetch는 안 불린다', async () => {
  configureBrokers({ ...brokerDeps(), fetch: injected });
  await tossFetch('/api/v1/accounts', 'ACCOUNT');
  assert.deepEqual(injectedSeen.map((s) => s.path), ['/oauth2/token', '/api/v1/accounts']);
  assert.deepEqual(globalSeen, []);
});

test('주입하지 않으면 전역 fetch가 불린다', async () => {
  await tossFetch('/api/v1/accounts', 'ACCOUNT');
  assert.deepEqual(globalSeen.map((s) => s.path), ['/oauth2/token', '/api/v1/accounts']);
});

test('주입한 fetch에도 제한 시간 signal이 전달된다', async () => {
  configureBrokers({ ...brokerDeps(), fetch: injected });
  await fetchWithTimeout('https://example.test/x');
  assert.ok(injectedSeen[0]!.signal instanceof AbortSignal);
});

test('configureBrokers 없이도(/util만 쓰는 경우) 전역 fetch로 동작한다', async () => {
  resetBrokersConfigForTest();
  await fetchWithTimeout('https://example.test/x');
  assert.equal(globalSeen.length, 1);
});

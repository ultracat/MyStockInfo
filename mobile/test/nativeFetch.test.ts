import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { HttpOptions, HttpResponse } from '@capacitor/core';
import { createNativeFetch, NATIVE_FETCH_TIMEOUT_MS } from '../src/platform/nativeFetch';

// 네이티브 HTTP fetch — CapacitorHttp.request를 가짜로 바꿔 넘긴 옵션과 돌려준 Response를 본다. 주소·키는 가짜 값.

function fakeRequest(reply: (opts: HttpOptions) => Promise<HttpResponse>) {
  const calls: HttpOptions[] = [];
  const request = (opts: HttpOptions) => {
    calls.push(opts);
    return reply(opts);
  };
  return { request, calls };
}

const ok = (data: unknown, headers: Record<string, string> = {}, status = 200): Promise<HttpResponse> =>
  Promise.resolve({ status, headers, data, url: 'https://broker.example/x' });

test('제한 시간은 네이티브 connectTimeout·readTimeout으로 넘긴다(기본 15초)', async () => {
  const { request, calls } = fakeRequest(() => ok(''));
  await createNativeFetch(request, { timeoutMs: 50 })('https://broker.example/a');
  await createNativeFetch(request)('https://broker.example/b');
  assert.equal(calls[0].connectTimeout, 50);
  assert.equal(calls[0].readTimeout, 50);
  assert.equal(calls[1].connectTimeout, NATIVE_FETCH_TIMEOUT_MS);
  assert.equal(NATIVE_FETCH_TIMEOUT_MS, 15_000);
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].url, 'https://broker.example/a');
});

test('응답 없는 서버 — 도중에 중단되면 AbortError로 거부한다', async () => {
  const { request } = fakeRequest(() => new Promise<HttpResponse>(() => {}));
  const controller = new AbortController();
  const pending = createNativeFetch(request, { timeoutMs: 50 })('https://broker.example/slow', { signal: controller.signal });
  setTimeout(() => controller.abort(), 5);
  await assert.rejects(pending, (err: unknown) => err instanceof DOMException && err.name === 'AbortError');
});

test('이미 중단된 신호면 네이티브 요청을 보내지 않고 거부한다', async () => {
  const { request, calls } = fakeRequest(() => ok(''));
  await assert.rejects(
    createNativeFetch(request)('https://broker.example/a', { signal: AbortSignal.abort() }),
    (err: unknown) => err instanceof DOMException && err.name === 'AbortError',
  );
  assert.equal(calls.length, 0);
});

test('URLSearchParams 본문은 문자열 + application/x-www-form-urlencoded로 간다', async () => {
  const { request, calls } = fakeRequest(() => ok('{}'));
  await createNativeFetch(request)('https://broker.example/token', {
    method: 'post',
    body: new URLSearchParams({ grant_type: 'client_credentials', appkey: 'FAKE-KEY' }),
  });
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].data, 'grant_type=client_credentials&appkey=FAKE-KEY');
  assert.match(calls[0].headers!['content-type'], /^application\/x-www-form-urlencoded/);
});

test('문자열 본문·헤더는 그대로, 본문이 없으면 data 없음, 다른 본문 형식은 던진다', async () => {
  const { request, calls } = fakeRequest(() => ok(''));
  const f = createNativeFetch(request);
  await f('https://broker.example/a', { method: 'POST', body: '{"a":1}', headers: { 'Content-Type': 'application/json', authorization: 'Bearer FAKE' } });
  assert.equal(calls[0].data, '{"a":1}');
  assert.equal(calls[0].headers!['content-type'], 'application/json');
  assert.equal(calls[0].headers!.authorization, 'Bearer FAKE');
  await f('https://broker.example/b');
  assert.equal(calls[1].data, undefined);
  await assert.rejects(f('https://broker.example/c', { method: 'POST', body: new Uint8Array([1]) }), TypeError);
});

test('응답 상태·헤더는 Response에 그대로, 이미 파싱된 JSON은 다시 문자열로', async () => {
  const { request } = fakeRequest(() => ok({ rt_cd: '0', output: [{ n: 1 }] }, { 'content-type': 'application/json', 'x-trace': 't1' }, 201));
  const res = await createNativeFetch(request)('https://broker.example/a');
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('x-trace'), 't1');
  assert.deepEqual(await res.json(), { rt_cd: '0', output: [{ n: 1 }] });
});

test('문자열 응답은 그대로, 오류 상태도 거부하지 않고 Response로(라이브러리가 판단), 204는 본문 없음', async () => {
  let next: HttpResponse = { status: 500, headers: {}, data: 'server error', url: '' };
  const { request } = fakeRequest(() => Promise.resolve(next));
  const f = createNativeFetch(request);
  const res = await f('https://broker.example/a');
  assert.equal(res.status, 500);
  assert.equal(await res.text(), 'server error');
  next = { status: 204, headers: {}, data: '', url: '' };
  const empty = await f('https://broker.example/b');
  assert.equal(empty.status, 204);
  assert.equal(await empty.text(), '');
});

test('네이티브 층 오류(연결 실패 등)는 그대로 거부된다', async () => {
  const { request } = fakeRequest(() => Promise.reject(new Error('connect failed')));
  await assert.rejects(createNativeFetch(request)('https://broker.example/a', { signal: new AbortController().signal }), /connect failed/);
});

test('content-type 없는 문자열 본문은 브라우저 fetch처럼 text/plain;charset=UTF-8', async () => {
  const { request, calls } = fakeRequest(() => ok(''));
  await createNativeFetch(request)('https://broker.example/a', { method: 'POST', body: 'raw' });
  assert.equal(calls[0].headers!['content-type'], 'text/plain;charset=UTF-8');
});

test('Response로 만들 수 없는 상태(0·1xx·600 이상)는 TypeError(network error)', async () => {
  for (const status of [0, 101, 103, 600]) {
    const { request } = fakeRequest(() => Promise.resolve({ status, headers: {}, data: '', url: '' }));
    await assert.rejects(createNativeFetch(request)('https://broker.example/a'), (err: unknown) => err instanceof TypeError && err.message === 'network error');
  }
});

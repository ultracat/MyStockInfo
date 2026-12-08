import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

// test/setup.ts의 가드 — 테스트가 실수로 진짜 서버를 부르지 못하게, 이 PC 밖으로 나가는 fetch는 요청 전에 막는다.
test('setup.ts: 바깥 호스트로의 fetch는 막고, 127.0.0.1 가짜 서버는 통과시킨다', async () => {
  await assert.rejects(fetch('https://example.invalid/'), /바깥 서버 요청 차단/);
  await assert.rejects(fetch(new URL('https://openapi.koreainvestment.com:9443/oauth2/tokenP')), /바깥 서버 요청 차단/);

  const server = http.createServer((_req, res) => res.end('ok')).listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    assert.equal(await (await fetch(`http://127.0.0.1:${port}/`)).text(), 'ok');
  } finally {
    server.close();
  }
});

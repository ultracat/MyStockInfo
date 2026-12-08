import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/server';
import { API_BROKER_IDS } from '@ultracat/korea-broker-api';

// 증권사 모듈이 API 증권사 id만 알게 된 뒤에도(ApiBrokerId), 설정 화면이 받는 응답은 CSV 전용 증권사(삼성·미래에셋)까지 같은 키로 준다.
test('GET /api/settings/credential-fields: API 증권사 키 + samsung·mirae는 빈 목록', async () => {
  const token = 'test-token';
  const server = createApp({ apiToken: token }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/api/settings/credential-fields`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown[]>;
    for (const id of [...API_BROKER_IDS, 'samsung', 'mirae']) assert.ok(id in body, `${id} 키가 있다`);
    assert.deepEqual(Object.keys(body).sort(), ['db', 'kb', 'kis', 'kiwoom', 'ls', 'mirae', 'nh', 'samsung', 'toss']);
    assert.deepEqual(body.samsung, []);
    assert.deepEqual(body.mirae, []);
    assert.ok(body.toss.length > 0);
  } finally {
    server.close();
  }
});

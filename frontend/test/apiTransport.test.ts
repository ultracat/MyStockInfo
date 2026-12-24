import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { api, setTransport, type Transport } from '../src/api';
import { clearRevoked, revokedBrokers } from '../src/brokerSession';

beforeEach(() => clearRevoked('toss'));

test('window가 없어도 api.ts를 불러올 수 있다(해시는 처음 요청할 때 읽는다)', () => {
  assert.equal(typeof (globalThis as { window?: unknown }).window, 'undefined');
  assert.equal(typeof api.listBrokers, 'function');
});

test('setTransport: 요청이 전송을 거쳐 결과를 돌려준다', async () => {
  const calls: unknown[][] = [];
  const fake: Transport = async (method, path, body) => {
    calls.push([method, path, body]);
    return { status: 200, json: [{ id: 'toss' }] };
  };
  setTransport(fake);
  assert.deepEqual(await api.listBrokers(), [{ id: 'toss' }]);
  assert.deepEqual(calls, [['GET', '/accounts', undefined]]);
});

test('POST 본문은 객체로 전송에 넘어간다', async () => {
  const calls: unknown[][] = [];
  setTransport(async (method, path, body) => {
    calls.push([method, path, body]);
    return { status: 200, json: { ok: true } };
  });
  await api.capturePortfolioSnapshot({ date: '2026-01-01' } as never);
  assert.deepEqual(calls, [['POST', '/portfolio-snapshots', { date: '2026-01-01' }]]);
});

test('409 BROKER_TOKEN_REVOKED: 오류 문구는 그대로, revokedBrokers에 기록', async () => {
  setTransport(async () => ({
    status: 409,
    json: { error: '다른 기기에서 사용 중', detail: '재연결 필요', code: 'BROKER_TOKEN_REVOKED', broker: 'toss' },
  }));
  await assert.rejects(api.listBrokers(), { message: '다른 기기에서 사용 중\n\n[상세] 재연결 필요' });
  assert.deepEqual(revokedBrokers(), ['toss']);
});

test('본문 없는 오류는 "요청 실패: 상태"', async () => {
  setTransport(async () => ({ status: 500, json: undefined }));
  await assert.rejects(api.listBrokers(), { message: '요청 실패: 500' });
});

test('204면 undefined', async () => {
  setTransport(async () => ({ status: 204, json: undefined }));
  assert.equal(await api.listBrokers(), undefined);
});

test('전송이 바뀌면 downloadBackup·downloadPhoneFile은 지원하지 않는다', async () => {
  setTransport(async () => ({ status: 200, json: {} }));
  await assert.rejects(api.downloadBackup(), { message: '모바일에서는 지원하지 않는 기능입니다.' });
  await assert.rejects(api.downloadPhoneFile('12345678'), { message: '모바일에서는 지원하지 않는 기능입니다.' });
});

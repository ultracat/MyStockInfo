import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkNotice, credentialStateText, runCredentialCheck } from '../src/pages/settings/credentialCheck';

test('연결 확인: 되면 계좌 수, 안 되면 이유 — 던지지 않고 한 번만 부른다', async () => {
  let calls = 0;
  assert.deepEqual(await runCredentialCheck(async () => (calls++, { accounts: 2 })), { ok: true, accounts: 2 });
  const failed = await runCredentialCheck(async () => {
    calls++;
    throw new Error('허용되지 않은 IP');
  });
  assert.deepEqual(failed, { ok: false, reason: '허용되지 않은 IP' });
  assert.equal(calls, 2);
});

test('상태 글: 확인 전·실패는 "키 저장됨"까지만 말한다', () => {
  assert.equal(credentialStateText(false, undefined), '미설정');
  assert.equal(credentialStateText(false, { ok: true, accounts: 1 }), '미설정');
  assert.equal(credentialStateText(true, undefined), '키 저장됨');
  assert.equal(credentialStateText(true, { ok: false, reason: 'x' }), '키 저장됨');
  assert.equal(credentialStateText(true, { ok: true, accounts: 3 }), '연결 확인됨 · 계좌 3개');
});

test('저장 직후 문구: 실패해도 키를 저장했다고 말하고 이유를 붙인다', () => {
  assert.equal(checkNotice('토스증권', { ok: true, accounts: 1 }), '토스증권 연결 확인됨 · 계좌 1개');
  assert.match(checkNotice('토스증권', { ok: false, reason: '허용되지 않은 IP' }), /키는 저장했지만[\s\S]*\n허용되지 않은 IP$/);
});

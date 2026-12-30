import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkNotice, createCheckTracker, credentialStateText, runCredentialCheck } from '../src/pages/settings/credentialCheck';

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

test('createCheckTracker: 키를 다시 저장하거나 해제하면 옛 결과를 버린다', () => {
  const t = createCheckTracker();
  const opening = t.snapshot(); // 화면을 열 때 시작한 느린 계좌 목록 조회
  const first = t.begin('toss');
  assert.equal(opening('toss'), false, '옛 키로 받은 목록은 버린다');
  assert.equal(opening('nh'), true, '다른 증권사 결과는 쓴다');
  assert.equal(t.isChecking('toss'), true);

  const second = t.begin('toss');
  assert.equal(t.finish('toss', first), false, '먼저 저장한 키의 확인 결과');
  assert.equal(t.isChecking('toss'), true, '새 확인은 아직 진행 중');
  const during = t.snapshot();
  assert.equal(t.finish('toss', second), true);
  assert.equal(t.isChecking('toss'), false);
  assert.equal(during('toss'), true);

  const third = t.begin('toss');
  t.forget('toss');
  assert.equal(t.finish('toss', third), false, '확인하는 사이 연결을 해제했다');
  assert.equal(t.isChecking('toss'), false);
});

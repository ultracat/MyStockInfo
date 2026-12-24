import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_APP_LOCK_SETTINGS,
  authOutcomeFromCode,
  enableFailureText,
  hideScreenLabel,
  lockAfterLabel,
  normalizeLockAfter,
  normalizeSettings,
  shouldLockOnResume,
  unlocksApp,
  LOCK_AFTER_OPTIONS,
  NO_DEVICE_LOCK_TEXT,
} from '../src/view/appLock';

// 앱 잠금의 순수 판단 — 언제 잠그는가, 설정 기본값, 문구.

test('기본값: 앱 잠금 꺼짐 · 30초 · 화면 가리기 켜짐', () => {
  assert.deepEqual(DEFAULT_APP_LOCK_SETTINGS, { lockEnabled: false, lockAfterSeconds: 30, hideScreen: true });
  assert.deepEqual([...LOCK_AFTER_OPTIONS], [0, 30, 300]);
});

test('normalizeSettings: 어긋난 값은 기본값으로(잠금은 true일 때만 켜짐, 가리기는 false일 때만 꺼짐)', () => {
  assert.deepEqual(normalizeSettings({ lockEnabled: true, lockAfterSeconds: 300, hideScreen: false }), {
    lockEnabled: true,
    lockAfterSeconds: 300,
    hideScreen: false,
  });
  assert.deepEqual(normalizeSettings(null), DEFAULT_APP_LOCK_SETTINGS);
  assert.deepEqual(normalizeSettings({ lockEnabled: 'yes', lockAfterSeconds: 45, hideScreen: 0 }), DEFAULT_APP_LOCK_SETTINGS);
  assert.equal(normalizeLockAfter(0), 0);
  assert.equal(normalizeLockAfter('30'), 30);
  assert.equal(normalizeLockAfter(-1), 30);
});

test('shouldLockOnResume: 잠금이 꺼져 있으면 얼마나 있다 와도 잠그지 않는다', () => {
  assert.equal(shouldLockOnResume({ lockEnabled: false, lockAfterSeconds: 0 }, 10 * 60_000), false);
});

test('shouldLockOnResume: 정한 시간 이상 뒤에 있었을 때만 잠근다(경계 포함)', () => {
  const s = { lockEnabled: true, lockAfterSeconds: 30 } as const;
  assert.equal(shouldLockOnResume(s, 0), false);
  assert.equal(shouldLockOnResume(s, 29_999), false);
  assert.equal(shouldLockOnResume(s, 30_000), true);
  assert.equal(shouldLockOnResume(s, 31_000), true);
  const five = { lockEnabled: true, lockAfterSeconds: 300 } as const;
  assert.equal(shouldLockOnResume(five, 299_999), false);
  assert.equal(shouldLockOnResume(five, 300_000), true);
});

test('shouldLockOnResume: "즉시"는 뒤로 갔다 오면 항상 잠그지만, 뒤로 간 적이 없으면(null) 잠그지 않는다', () => {
  const now = { lockEnabled: true, lockAfterSeconds: 0 } as const;
  assert.equal(shouldLockOnResume(now, 0), true);
  assert.equal(shouldLockOnResume(now, 5), true);
  assert.equal(shouldLockOnResume(now, null), false);
  assert.equal(shouldLockOnResume({ lockEnabled: true, lockAfterSeconds: 30 }, null), false);
});

test('shouldLockOnResume: 시간을 알 수 없으면(유한하지 않은 값) 잠근다', () => {
  const s = { lockEnabled: true, lockAfterSeconds: 300 } as const;
  assert.equal(shouldLockOnResume(s, Number.POSITIVE_INFINITY), true);
  assert.equal(shouldLockOnResume(s, Number.NaN), true);
});

test('인증 결과: 코드 → 결과, 모르는 코드는 실패', () => {
  assert.equal(authOutcomeFromCode('CANCELED'), 'canceled');
  assert.equal(authOutcomeFromCode('NO_DEVICE_LOCK'), 'noDeviceLock');
  assert.equal(authOutcomeFromCode('BUSY'), 'busy');
  assert.equal(authOutcomeFromCode('FAILED'), 'failed');
  assert.equal(authOutcomeFromCode(undefined), 'failed');
});

test('잠금 풀기: 성공이거나 기기 잠금이 없어졌을 때만 연다 — 취소·실패·중복은 잠긴 채', () => {
  assert.equal(unlocksApp('ok'), true);
  assert.equal(unlocksApp('noDeviceLock'), true);
  assert.equal(unlocksApp('canceled'), false);
  assert.equal(unlocksApp('failed'), false);
  assert.equal(unlocksApp('busy'), false);
});

test('잠금 켜기 실패 문구: 기기 잠금 없음은 안내, 취소는 문구 없음', () => {
  assert.equal(enableFailureText('noDeviceLock'), NO_DEVICE_LOCK_TEXT);
  assert.equal(enableFailureText('canceled'), null);
  assert.equal(enableFailureText('ok'), null);
  assert.match(enableFailureText('failed') ?? '', /켜지 않았습니다/);
});

test('문구: 잠그기까지 시간, 플랫폼별 화면 가리기 이름', () => {
  assert.deepEqual(LOCK_AFTER_OPTIONS.map(lockAfterLabel), ['즉시', '30초 뒤', '5분 뒤']);
  assert.equal(hideScreenLabel('android'), '화면 캡처·최근 앱 미리보기 막기');
  assert.equal(hideScreenLabel('ios'), '앱 전환 화면에서 내용 가리기');
});

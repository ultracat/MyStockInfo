import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAppLock } from '../src/appLock';
import { appLockNativeFromPlugin, type AppLockNative, type AppLockPlugin } from '../src/platform/appLockPlugin';
import { DEFAULT_APP_LOCK_SETTINGS, UNLOCK_FAILED_TEXT, type AppLockSettings, type AuthOutcome } from '../src/view/appLock';

// 앱 잠금 상태 — 켤 때·돌아올 때 잠그는 흐름. 네이티브는 가짜.

async function quiet<T>(fn: () => Promise<T>): Promise<{ result: T; lines: string[] }> {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(' '));
  try {
    return { result: await fn(), lines };
  } finally {
    console.error = original;
  }
}

function fakeNative(initial: Partial<AppLockSettings> = {}) {
  const stored: AppLockSettings = { ...DEFAULT_APP_LOCK_SETTINGS, ...initial };
  const calls: string[] = [];
  const f = {
    stored,
    calls,
    auth: ['ok'] as AuthOutcome[],
    away: null as number | null,
    settingsFail: false,
    awayFail: false,
    /** 인증 창이 떠 있는 동안 멈춰 두려면 채운다. */
    authGate: null as Promise<void> | null,
  };
  const nextAuth = async (): Promise<AuthOutcome> => {
    if (f.authGate) await f.authGate;
    return f.auth.length > 1 ? f.auth.shift()! : f.auth[0];
  };
  const native: AppLockNative = {
    async getSettings() {
      calls.push('getSettings');
      if (f.settingsFail) throw new Error('prefs unreadable');
      return { ...stored };
    },
    async setHideScreen(enabled) {
      calls.push(`setHideScreen:${enabled}`);
      stored.hideScreen = enabled;
    },
    async enableLock(afterSeconds) {
      calls.push(`enableLock:${afterSeconds}`);
      const outcome = await nextAuth();
      if (outcome === 'ok') stored.lockEnabled = true;
      return outcome;
    },
    async disableLock() {
      calls.push('disableLock');
      stored.lockEnabled = false;
    },
    async setLockAfter(seconds) {
      calls.push(`setLockAfter:${seconds}`);
      stored.lockAfterSeconds = seconds;
    },
    async authenticate() {
      calls.push('authenticate');
      return nextAuth();
    },
    async takeAway() {
      calls.push('takeAway');
      if (f.awayFail) throw new Error('clock');
      const v = f.away;
      f.away = null;
      return v;
    },
  };
  return { f, native };
}

async function started(initial: Partial<AppLockSettings> = {}) {
  const { f, native } = fakeNative(initial);
  const lock = createAppLock(native);
  await lock.start();
  const resumed = { count: 0 };
  lock.onResumed(() => resumed.count++);
  f.calls.length = 0;
  return { f, lock, resumed };
}

test('기기 플러그인이 없으면(브라우저 데모) 처음부터 열려 있고, 재개는 그대로 전달한다', async () => {
  const lock = createAppLock(null);
  assert.equal(lock.getState().phase, 'unlocked');
  assert.equal(lock.getState().supported, false);
  let resumed = 0;
  lock.onResumed(() => resumed++);
  await lock.start();
  lock.onPause();
  await lock.onResume();
  assert.equal(lock.getState().phase, 'unlocked');
  assert.equal(resumed, 1);
  assert.equal(await lock.enable(), 'failed');
});

test('켤 때: 잠금이 꺼져 있으면 인증 없이 연다', async () => {
  const { f, native } = fakeNative();
  const lock = createAppLock(native);
  assert.equal(lock.getState().phase, 'loading');
  await lock.start();
  assert.equal(lock.getState().phase, 'unlocked');
  assert.deepEqual(f.calls, ['getSettings']);
});

test('켤 때: 잠금이 켜져 있으면 잠근 채 인증 창을 띄우고, 성공하면 연다', async () => {
  const { f, native } = fakeNative({ lockEnabled: true });
  let open!: () => void;
  f.authGate = new Promise<void>((r) => (open = r));
  const lock = createAppLock(native);
  const starting = lock.start();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(lock.getState().phase, 'locked');
  assert.equal(lock.getState().busy, true);
  open();
  await starting;
  assert.deepEqual(f.calls, ['getSettings', 'authenticate']);
  assert.equal(lock.getState().phase, 'unlocked');
  assert.equal(lock.getState().busy, false);
});

test('켤 때: 인증을 취소하면 잠긴 채(문구 없음), [잠금 해제]로 다시 시도한다. 실패면 문구', async () => {
  const { f, native } = fakeNative({ lockEnabled: true });
  f.auth = ['canceled', 'failed', 'ok'];
  const lock = createAppLock(native);
  await lock.start();
  assert.deepEqual({ phase: lock.getState().phase, message: lock.getState().message }, { phase: 'locked', message: null });
  await lock.unlock();
  assert.deepEqual({ phase: lock.getState().phase, message: lock.getState().message }, { phase: 'locked', message: UNLOCK_FAILED_TEXT });
  await lock.unlock();
  assert.deepEqual({ phase: lock.getState().phase, message: lock.getState().message }, { phase: 'unlocked', message: null });
});

test('켤 때: 설정을 읽지 못하면 잠근다 — 풀 때 다시 읽어 잠금이 꺼져 있으면 열고, 켜져 있으면 인증한다', async () => {
  const { f, native } = fakeNative();
  f.settingsFail = true;
  const lock = createAppLock(native);
  const { lines } = await quiet(() => lock.start());
  assert.equal(lock.getState().phase, 'locked');
  assert.equal(lock.getState().message, UNLOCK_FAILED_TEXT);
  assert.ok(lines.every((l) => !l.includes('prefs unreadable')), '오류 원문은 로그에 남기지 않는다');
  assert.ok(!f.calls.includes('authenticate'));
  f.settingsFail = false;
  await lock.unlock();
  assert.equal(lock.getState().phase, 'unlocked');
  assert.ok(!f.calls.includes('authenticate'));

  const second = fakeNative({ lockEnabled: true });
  second.f.settingsFail = true;
  const lock2 = createAppLock(second.native);
  await quiet(() => lock2.start());
  second.f.settingsFail = false;
  await lock2.unlock();
  assert.equal(lock2.getState().phase, 'unlocked');
  assert.ok(second.f.calls.includes('authenticate'));
});

test('기기 잠금이 없어졌으면(NO_DEVICE_LOCK) 풀 때 연다', async () => {
  const { f, native } = fakeNative({ lockEnabled: true });
  f.auth = ['noDeviceLock'];
  const lock = createAppLock(native);
  await lock.start();
  assert.equal(lock.getState().phase, 'unlocked');
});

test('잠금이 꺼져 있으면 pause·resume에 가리지도 잠그지도 않고, 재개를 전달한다(뒤에 있던 시간은 꺼내 지운다)', async () => {
  const { f, lock, resumed } = await started();
  lock.onPause();
  assert.equal(lock.getState().phase, 'unlocked');
  f.away = 60 * 60_000;
  await lock.onResume();
  assert.equal(lock.getState().phase, 'unlocked');
  assert.equal(resumed.count, 1);
  assert.deepEqual(f.calls, ['takeAway']);
});

test('잠금 켜짐: 뒤로 가면 바로 가리고(away), 30초 안에 돌아오면 인증 없이 그대로 — 재개 전달', async () => {
  const { f, lock, resumed } = await started({ lockEnabled: true });
  lock.onPause();
  assert.equal(lock.getState().phase, 'away');
  f.away = 29_000;
  await lock.onResume();
  assert.equal(lock.getState().phase, 'unlocked');
  assert.equal(resumed.count, 1);
  assert.deepEqual(f.calls, ['takeAway']);
});

test('잠금 켜짐: 30초 넘게 있다 오면 잠그고 인증 창을 띄운다 — 잠긴 채로는 재개를 전달하지 않는다', async () => {
  const { f, lock, resumed } = await started({ lockEnabled: true });
  f.auth = ['canceled'];
  lock.onPause();
  f.away = 31_000;
  await lock.onResume();
  assert.equal(lock.getState().phase, 'locked');
  assert.equal(resumed.count, 0);
  assert.deepEqual(f.calls, ['takeAway', 'authenticate']);
  f.auth = ['ok'];
  await lock.unlock();
  assert.equal(lock.getState().phase, 'unlocked');
  assert.equal(resumed.count, 0);
});

test('"즉시": 뒤로 갔다 오면 항상 잠그지만, 뒤로 가지 않은 가림(null — 알림 창·기기 인증 창)은 잠그지 않는다', async () => {
  const { f, lock, resumed } = await started({ lockEnabled: true, lockAfterSeconds: 0 });
  lock.onPause();
  f.away = null;
  await lock.onResume();
  assert.equal(lock.getState().phase, 'unlocked');
  assert.equal(resumed.count, 1);
  lock.onPause();
  f.away = 1;
  await lock.onResume();
  assert.equal(lock.getState().phase, 'unlocked'); // 가짜 인증이 바로 성공
  assert.deepEqual(f.calls, ['takeAway', 'takeAway', 'authenticate']);
});

test('pause를 못 받았어도 재개 때 네이티브 시간으로 판단한다(판단이 끝날 때까지 가림)', async () => {
  const { f, lock } = await started({ lockEnabled: true });
  f.auth = ['canceled'];
  f.away = 10 * 60_000;
  const phases: string[] = [];
  lock.subscribe(() => phases.push(lock.getState().phase));
  await lock.onResume();
  assert.equal(phases[0], 'away');
  assert.equal(lock.getState().phase, 'locked');
});

test('뒤에 있던 시간을 읽지 못하면 잠근다', async () => {
  const { f, lock } = await started({ lockEnabled: true, lockAfterSeconds: 300 });
  f.auth = ['canceled'];
  f.awayFail = true;
  lock.onPause();
  await quiet(() => lock.onResume());
  assert.equal(lock.getState().phase, 'locked');
});

test('잠긴 채 다시 돌아오면 인증 창을 다시 띄우되, 뒤로 간 적이 없으면(인증 창을 취소하고 돌아온 재개) 띄우지 않는다', async () => {
  const { f, lock } = await started({ lockEnabled: true, lockAfterSeconds: 0 });
  f.auth = ['canceled'];
  lock.onPause();
  f.away = 5;
  await lock.onResume();
  assert.equal(lock.getState().phase, 'locked');
  f.calls.length = 0;
  // 인증 창(다른 화면)이 닫히며 오는 pause → resume: 뒤로 간 적 없음
  lock.onPause();
  f.away = null;
  await lock.onResume();
  assert.deepEqual(f.calls, ['takeAway']);
  // 홈으로 나갔다 돌아옴
  f.away = 2_000;
  await lock.onResume();
  assert.deepEqual(f.calls, ['takeAway', 'takeAway', 'authenticate']);
  assert.equal(lock.getState().phase, 'locked');
});

test('인증 창이 떠 있는 동안 [잠금 해제]를 또 눌러도 한 번만 묻는다', async () => {
  const { f, native } = fakeNative({ lockEnabled: true });
  let open!: () => void;
  f.authGate = new Promise<void>((r) => (open = r));
  const lock = createAppLock(native);
  const starting = lock.start();
  await new Promise((r) => setTimeout(r, 0));
  await lock.unlock();
  open();
  await starting;
  assert.deepEqual(f.calls.filter((c) => c === 'authenticate'), ['authenticate']);
});

test('잠금 켜기: 인증에 성공해야 켜진다 — 기기 잠금이 없거나 취소하면 꺼진 채', async () => {
  const { f, lock } = await started();
  f.auth = ['noDeviceLock', 'canceled', 'ok'];
  assert.equal(await lock.enable(), 'noDeviceLock');
  assert.equal(lock.getState().settings.lockEnabled, false);
  assert.equal(await lock.enable(), 'canceled');
  assert.equal(lock.getState().settings.lockEnabled, false);
  assert.equal(await lock.enable(), 'ok');
  assert.equal(lock.getState().settings.lockEnabled, true);
  assert.equal(lock.getState().phase, 'unlocked'); // 방금 인증했으니 잠그지 않는다
  assert.deepEqual(f.calls, ['enableLock:30', 'enableLock:30', 'enableLock:30']);
});

test('잠금을 켜는 인증 창 때문에 생긴 pause·resume(뒤로 간 적 없음)은 방금 켠 잠금을 걸지 않는다', async () => {
  const { f, lock } = await started({ lockAfterSeconds: 0 });
  lock.onPause(); // 인증 창이 뜸 — 아직 잠금 꺼짐
  assert.equal(await lock.enable(), 'ok');
  f.away = null;
  await lock.onResume();
  assert.equal(lock.getState().phase, 'unlocked');
  assert.ok(!f.calls.includes('authenticate'));
});

test('설정 바꾸기: 끄기·시간·화면 가리기는 네이티브에 저장한 뒤 상태에 반영한다', async () => {
  const { f, lock } = await started({ lockEnabled: true });
  await lock.setLockAfter(300);
  await lock.setHideScreen(false);
  await lock.disable();
  assert.deepEqual(lock.getState().settings, { lockEnabled: false, lockAfterSeconds: 300, hideScreen: false });
  assert.deepEqual(f.stored, { lockEnabled: false, lockAfterSeconds: 300, hideScreen: false });
  lock.onPause();
  assert.equal(lock.getState().phase, 'unlocked');
});

test('플러그인 층: 거부 코드를 결과로, 설정은 기본값으로 다듬고, awayMs가 숫자가 아니면 null', async () => {
  const reject = (code: string) => Promise.reject(Object.assign(new Error('x'), { code }));
  const plugin: AppLockPlugin = {
    getSettings: async () => ({ lockEnabled: true, lockAfterSeconds: 7 }),
    setHideScreen: async () => {},
    enableLock: () => reject('NO_DEVICE_LOCK'),
    disableLock: async () => {},
    setLockAfter: async () => {},
    authenticate: () => reject('CANCELED'),
    takeAway: async () => ({ awayMs: null }),
  };
  const native = appLockNativeFromPlugin(plugin);
  assert.deepEqual(await native.getSettings(), { lockEnabled: true, lockAfterSeconds: 30, hideScreen: true });
  assert.equal(await native.enableLock(30, 'r'), 'noDeviceLock');
  assert.equal(await native.authenticate('r'), 'canceled');
  assert.equal(await native.takeAway(), null);
  plugin.authenticate = async () => {};
  plugin.takeAway = async () => ({ awayMs: 1234 });
  assert.equal(await native.authenticate('r'), 'ok');
  assert.equal(await native.takeAway(), 1234);
});

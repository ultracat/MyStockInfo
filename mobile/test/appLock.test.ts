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
  // 셸은 숨긴 채 떠 있었다 — 풀린 순간이 셸에게는 재개다(밀려난 증권사 다시 연결·시트 자동 읽기).
  assert.equal(resumed.count, 1);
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

// ---------- 네이티브가 재는 시간과 JS가 어긋나는 때 (2026-12-25 리뷰) ----------

/**
 * 두 네이티브(AppLockPlugin.java·AppLockPlugin.swift)의 "뒤로 간 시각" 규칙을 그대로 옮긴 가짜(가상 시계). 네이티브 코드는 이 테스트가 실행하지 못한다 —
 * 규칙을 바꾸면 여기와 hardening.test.ts의 글자 검사도 바꾼다.
 */
/** 'vendor' = Android 11+인데 제조사가 기기 암호 화면을 다른 액티비티로 띄워 앱이 멈춘다(네이티브는 'overlay'와 같은 길을 탄다). */
type AuthScreen = 'overlay' | 'activity' | 'vendor';
/** AppLockPlugin.java AUTH_RETURN_GRACE_MS. iOS에는 없다(인증 창이 앱을 뒤로 보내지 않는다). */
const AUTH_RETURN_GRACE_MS = 2_000;

function clockNative(settings: Partial<AppLockSettings>, authScreen: AuthScreen = 'overlay') {
  let now = 0;
  let awayStart = -1;
  let stopped = false;
  let authenticating = false;
  let stampedByAuth = false;
  const { f, native } = fakeNative(settings);
  native.takeAway = async () => {
    f.calls.push('takeAway');
    if (d.beforeTake) await d.beforeTake;
    const start = awayStart;
    if (!stopped) awayStart = -1;
    const returning = stampedByAuth && start >= 0 && now - start < AUTH_RETURN_GRACE_MS;
    if (!stopped) stampedByAuth = false;
    const value = start < 0 || returning ? null : now - start;
    if (d.afterTake) await d.afterTake;
    return value;
  };
  // 인증 창: 'overlay' = 앱 위에 뜬다(iOS, Android 11+), 'activity' = 다른 액티비티라 앱이 뒤로 간다(Android 10 이하).
  const during = async (call: () => Promise<AuthOutcome>) => {
    authenticating = true;
    const outcome = await call();
    authenticating = false;
    if (outcome === 'ok') {
      stampedByAuth = stopped && authScreen !== 'activity';
      awayStart = stampedByAuth ? now : -1;
    }
    return outcome;
  };
  const { authenticate, enableLock } = native;
  native.authenticate = (reason) => during(() => authenticate(reason));
  native.enableLock = (after, reason) => during(() => enableLock(after, reason));
  const d = {
    f,
    native,
    /** 꺼내기 호출이 네이티브에 닿기 전 / 답이 JS에 닿기 전에 멈춰 두려면 채운다. */
    beforeTake: null as Promise<void> | null,
    afterTake: null as Promise<void> | null,
    pass: (ms: number) => void (now += ms),
    stop() {
      stopped = true;
      if (authenticating) return;
      stampedByAuth = false;
      if (awayStart < 0) awayStart = now;
    },
    start: () => void (stopped = false),
  };
  return d;
}

async function clockStarted(settings: Partial<AppLockSettings>, authScreen?: AuthScreen) {
  const d = clockNative(settings, authScreen);
  const lock = createAppLock(d.native);
  await lock.start();
  const resumed = { count: 0 };
  lock.onResumed(() => resumed.count++);
  d.f.calls.length = 0;
  const leave = () => {
    lock.onPause();
    d.stop();
  };
  const back = () => {
    d.start();
    return lock.onResume();
  };
  return { d, lock, resumed, leave, back };
}

function gate() {
  let open!: () => void;
  const promise = new Promise<void>((r) => (open = r));
  return { promise, open };
}

for (const lockAfterSeconds of [0, 30, 300] as const) {
  for (const where of ['beforeTake', 'afterTake'] as const) {
    test(`오래 나갔다 와서 답(${where})이 오기 전에 또 나가도 그 시간을 잃지 않는다 — ${lockAfterSeconds}초`, async () => {
      const { d, lock, resumed, leave, back } = await clockStarted({ lockEnabled: true, lockAfterSeconds });
      d.f.auth = ['canceled'];
      leave();
      d.pass(3_600_000);
      const g = gate();
      d[where] = g.promise;
      const first = back();
      await new Promise((r) => setTimeout(r, 0));
      leave();
      d[where] = null;
      g.open();
      await first;
      assert.notEqual(lock.getState().phase, 'unlocked');
      assert.ok(!d.f.calls.includes('authenticate'), '뒤에 있는 동안에는 인증 창을 띄우지 않는다');
      assert.equal(resumed.count, 0, '뒤에 있는 동안에는 재개를 전달하지 않는다');
      d.pass(1_000);
      await back();
      assert.equal(lock.getState().phase, 'locked');
      assert.ok(d.f.calls.includes('authenticate'));
    });
  }
}

test('재개가 잇달아 두 번 와도 먼저 꺼낸(버려진) 답의 시간으로 잠근다', async () => {
  const { d, lock, leave, back } = await clockStarted({ lockEnabled: true, lockAfterSeconds: 300 });
  d.f.auth = ['canceled'];
  leave();
  d.pass(3_600_000);
  const a = back();
  lock.onPause();
  const b = back();
  await Promise.all([a, b]);
  assert.equal(lock.getState().phase, 'locked');
});

test('짧게 다녀온 답이 다시 나간 뒤에 네이티브에 닿아도, 이어진 긴 외출을 놓치지 않는다', async () => {
  const { d, lock, leave, back } = await clockStarted({ lockEnabled: true });
  d.f.auth = ['canceled'];
  leave();
  d.pass(5_000);
  const g = gate();
  d.beforeTake = g.promise;
  const first = back();
  leave(); // 꺼내기 호출이 닿기 전에 다시 나감
  d.beforeTake = null;
  g.open();
  await first;
  d.pass(3_600_000);
  await back();
  assert.equal(lock.getState().phase, 'locked');
});

test('가려지기만 한 재개(알림 창)에는 지난 외출이 남아 있지 않다 — 풀고 난 뒤에도', async () => {
  const { d, lock, resumed, leave, back } = await clockStarted({ lockEnabled: true, lockAfterSeconds: 0 });
  leave();
  d.pass(10_000);
  await back(); // 잠금 → 인증 성공
  assert.equal(lock.getState().phase, 'unlocked');
  d.f.calls.length = 0;
  for (let i = 0; i < 3; i++) {
    lock.onPause();
    d.pass(60_000);
    await lock.onResume();
    assert.equal(lock.getState().phase, 'unlocked');
  }
  assert.ok(!d.f.calls.includes('authenticate'));
  assert.equal(resumed.count, 4);
});

test('버려진 답을 넘겨받은 뒤 인증에 성공하면 그 시간은 끝난 일이다 — "즉시"에서 다시 잠그는 고리가 없다', async () => {
  const { d, lock, leave, back } = await clockStarted({ lockEnabled: true, lockAfterSeconds: 0 });
  leave();
  d.pass(10_000);
  const a = back();
  lock.onPause();
  await Promise.all([a, back()]);
  assert.equal(lock.getState().phase, 'unlocked');
  assert.equal(d.f.calls.filter((c) => c === 'authenticate').length, 1);
  lock.onPause(); // 인증 창이 닫히며 온 pause·resume
  await lock.onResume();
  assert.equal(lock.getState().phase, 'unlocked');
  assert.equal(d.f.calls.filter((c) => c === 'authenticate').length, 1);
});

test('잠금이 꺼져 있던 때·설정을 읽던 때의 외출은 나중에 켠 잠금을 걸지 않는다', async () => {
  // 설정을 읽는 중(loading)에 다녀옴 — 재개는 무시되고 네이티브 값만 남는다
  const d = clockNative({ lockAfterSeconds: 0 });
  const lock = createAppLock(d.native);
  lock.onPause();
  d.stop();
  d.pass(3_600_000);
  d.start();
  await lock.onResume();
  await lock.start();
  assert.equal(lock.getState().phase, 'unlocked');
  assert.equal(await lock.enable(), 'ok');
  lock.onPause(); // 알림 창
  await lock.onResume();
  assert.equal(lock.getState().phase, 'unlocked');

  // 꺼진 채 재개가 겹쳐 버려진 답
  const off = await clockStarted({ lockAfterSeconds: 0 });
  off.leave();
  off.d.pass(3_600_000);
  const a = off.back();
  off.lock.onPause();
  await Promise.all([a, off.back()]);
  assert.equal(await off.lock.enable(), 'ok');
  off.lock.onPause();
  await off.lock.onResume();
  assert.equal(off.lock.getState().phase, 'unlocked');
  assert.ok(!off.d.f.calls.includes('authenticate'));
});

test('shown: 한 번이라도 열린 적이 있으면 참 — 잠긴 채 시작했으면 풀 때까지 거짓(LockGate가 앱을 그릴지 정한다)', async () => {
  const { f, native } = fakeNative({ lockEnabled: true });
  f.auth = ['canceled'];
  const lock = createAppLock(native);
  assert.equal(lock.getState().shown, false);
  await lock.start();
  assert.equal(lock.getState().shown, false);
  f.auth = ['ok'];
  await lock.unlock();
  assert.equal(lock.getState().shown, true);
  f.auth = ['canceled'];
  lock.onPause();
  f.away = 60_000;
  await lock.onResume();
  assert.deepEqual({ phase: lock.getState().phase, shown: lock.getState().shown }, { phase: 'locked', shown: true });
  assert.equal(createAppLock(null).getState().shown, true);
});

test('잠긴 채 시작했다가 풀면 재개를 전달하지 않는다 — 셸은 그때 처음 뜨며 스스로 시작 읽기를 한다', async () => {
  const { f, native } = fakeNative({ lockEnabled: true });
  f.auth = ['canceled', 'ok'];
  const lock = createAppLock(native);
  let resumed = 0;
  lock.onResumed(() => resumed++);
  await lock.start();
  await lock.unlock();
  assert.equal(lock.getState().phase, 'unlocked');
  assert.equal(resumed, 0);
});

// ---------- 인증 성공과 앱 전환이 엇갈릴 때 (PR 리뷰) ----------

const tick = () => new Promise((r) => setTimeout(r, 0));

for (const lockAfterSeconds of [0, 30, 300] as const) {
  test(`인증에 성공한 순간 나가 성공 답이 뒤에서 와도, 한 시간 뒤에는 다시 묻는다 — ${lockAfterSeconds}초`, async () => {
    const d = clockNative({ lockEnabled: true, lockAfterSeconds });
    const g = gate();
    d.f.authGate = g.promise;
    const lock = createAppLock(d.native);
    let resumed = 0;
    lock.onResumed(() => resumed++);
    const starting = lock.start();
    await tick();
    lock.onPause();
    d.stop(); // 인증 중이라 세지 않는다
    g.open();
    await starting;
    assert.equal(lock.getState().phase, 'away', '뒤에 있는 동안에는 열지 않는다');
    assert.equal(resumed, 0);
    d.f.authGate = null;
    d.f.auth = ['canceled'];
    d.f.calls.length = 0;
    d.pass(3_600_000);
    d.start();
    await lock.onResume();
    assert.equal(lock.getState().phase, 'locked');
    assert.deepEqual(d.f.calls, ['takeAway', 'authenticate']);
  });
}

test('잠금을 켜는 인증에 성공한 순간 나가도 한 시간 뒤에는 묻는다', async () => {
  const { d, lock, leave, back } = await clockStarted({});
  const g = gate();
  d.f.authGate = g.promise;
  const enabling = lock.enable();
  await tick();
  leave();
  g.open();
  assert.equal(await enabling, 'ok');
  assert.equal(lock.getState().phase, 'away');
  d.f.authGate = null;
  d.f.auth = ['canceled'];
  d.pass(3_600_000);
  await back();
  assert.equal(lock.getState().phase, 'locked');
});

// "즉시"의 고리: 인증 창 자체가 만드는 pause·stop·resume이 어떤 순서로 와도 인증은 한 번이고 열린다.
for (const screen of ['overlay', 'activity', 'vendor'] as const) {
  for (const stops of [screen !== 'overlay']) {
    for (const okFirst of [true, false]) {
      test(`"즉시" 고리 없음: 인증 창(${screen}, ${stops ? 'stop까지' : 'pause만'}), 성공 답이 재개보다 ${okFirst ? '먼저' : '나중'}`, async () => {
        const { d, lock, leave, back } = await clockStarted({ lockEnabled: true, lockAfterSeconds: 0 }, screen);
        leave();
        d.pass(10_000);
        const g = gate();
        d.f.authGate = g.promise;
        const first = back();
        await tick();
        assert.equal(lock.getState().phase, 'locked');
        lock.onPause();
        if (stops) d.stop();
        d.pass(3_000);
        if (okFirst) {
          g.open();
          await first;
          assert.equal(lock.getState().phase, 'away');
          d.pass(300); // 인증 화면이 닫히고 앱이 다시 앞으로 오는 데 걸리는 시간
          await back();
        } else {
          await back();
          g.open();
          await first;
        }
        assert.equal(lock.getState().phase, 'unlocked');
        assert.equal(d.f.calls.filter((c) => c === 'authenticate').length, 1);
      });
    }
  }
}

/** "즉시"로 잠긴 뒤 인증에 성공하는데, 그 성공 답이 앱이 멈춰 있을 때 온 상태까지. */
async function okWhileStopped() {
  const s = await clockStarted({ lockEnabled: true, lockAfterSeconds: 0 }, 'vendor');
  s.leave();
  s.d.pass(10_000);
  const g = gate();
  s.d.f.authGate = g.promise;
  const first = s.back();
  await tick();
  s.leave();
  g.open();
  await first;
  s.d.f.authGate = null;
  s.d.f.auth = ['canceled'];
  s.d.f.calls.length = 0;
  return s;
}

test('성공한 순간 나가 2초 넘게 있다 오면 "즉시"는 잠근다', async () => {
  const { d, lock, back } = await okWhileStopped();
  d.pass(2_000);
  await back();
  assert.equal(lock.getState().phase, 'locked');
  assert.deepEqual(d.f.calls, ['takeAway', 'authenticate']);
});

test('인증 화면에서 돌아온 것으로 봐주는 2초는 그 뒤의 진짜 외출로 이어지지 않는다', async () => {
  // 꺼내 간 뒤의 외출
  const a = await okWhileStopped();
  a.d.pass(100);
  await a.back();
  assert.equal(a.lock.getState().phase, 'unlocked');
  a.leave();
  a.d.pass(500);
  await a.back();
  assert.equal(a.lock.getState().phase, 'locked');
  // 꺼내 가기 전에 다시 나간 외출
  const b = await okWhileStopped();
  b.d.pass(100);
  const g = gate();
  b.d.beforeTake = g.promise;
  const first = b.back();
  b.leave();
  b.d.beforeTake = null;
  g.open();
  await first;
  b.d.pass(500);
  await b.back();
  assert.equal(b.lock.getState().phase, 'locked');
});

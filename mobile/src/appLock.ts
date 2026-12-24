import type { AppLockNative } from './platform/appLockPlugin';
import {
  DEFAULT_APP_LOCK_SETTINGS,
  ENABLE_REASON,
  LOCK_REASON,
  UNLOCK_FAILED_TEXT,
  shouldLockOnResume,
  unlocksApp,
  type AppLockSettings,
  type AuthOutcome,
  type LockAfterSeconds,
} from './view/appLock';

// 앱 잠금 상태 — 켤 때(잠금이 켜져 있으면 잠긴 채 시작)와 뒤에서 돌아올 때(정한 시간이 지났으면) 기기 인증을 요구한다.
//
//   loading ──설정 읽음──▶ unlocked ──pause──▶ away ──resume(짧게)──▶ unlocked
//      │                                        └──resume(오래)──▶ locked ──인증──▶ unlocked
//      └──잠금 켜짐·설정 못 읽음──▶ locked
//
// - `away`: 뒤로 가는 순간 내용을 가린다(돌아와서 잠글지 정하기 전에 내용이 비치지 않게). 화면은 그대로 두되 비활성(PageActivity).
// - `locked`: LockGate가 앱 화면을 통째로 내린다(unmount) — 폴링·재개 갱신이 사라져 증권사 호출이 없다. 풀면 처음부터 다시 그린다.
// - 뒤에 가 있던 시간은 네이티브의 단조 시계로 잰다(`takeAway`) — 기기 시계를 되돌려 잠금을 피할 수 없게, JS가 pause를 못 받아도 맞게.
//   `null`이면 뒤로 간 적이 없다(알림 창, 기기 인증 창 자체) — 잠그지 않고, 잠긴 상태에서 인증 창을 다시 띄우지도 않는다(취소 → 재개 → 또 띄우는 고리 방지).
// - 셸의 "재개 때 할 일"(밀려난 증권사 다시 연결·시트 자동 읽기)은 `onResumed`로 받는다 — 잠기지 않은 재개에서만 부른다.

export type LockPhase = 'loading' | 'unlocked' | 'away' | 'locked';

export interface AppLockState {
  phase: LockPhase;
  /** 기기 플러그인이 있는가 — 없으면(브라우저 개발 데모) 잠금·가리기 설정을 보이지 않는다. */
  supported: boolean;
  settings: AppLockSettings;
  /** 기기 인증 창이 떠 있다(잠금 해제 중). */
  busy: boolean;
  /** 잠금 화면에 보일 문구(인증 실패). */
  message: string | null;
}

export interface AppLock {
  getState(): AppLockState;
  subscribe(listener: () => void): () => void;
  /** 앱이 켜질 때 한 번 — 설정을 읽고, 잠금이 켜져 있으면 잠근 채 인증 창을 띄운다. */
  start(): Promise<void>;
  onPause(): void;
  onResume(): Promise<void>;
  unlock(): Promise<void>;
  /** 잠기지 않은 채 다시 앞으로 왔을 때. */
  onResumed(listener: () => void): () => void;
  /** 잠금 켜기 — 기기 인증에 성공해야 켜진다. */
  enable(): Promise<AuthOutcome>;
  disable(): Promise<void>;
  setLockAfter(seconds: LockAfterSeconds): Promise<void>;
  setHideScreen(enabled: boolean): Promise<void>;
}

const errorKind = (err: unknown) => (err instanceof Error ? err.name : typeof err);

export function createAppLock(native: AppLockNative | null): AppLock {
  let state: AppLockState = {
    phase: native ? 'loading' : 'unlocked',
    supported: native !== null,
    settings: DEFAULT_APP_LOCK_SETTINGS,
    busy: false,
    message: null,
  };
  /** 설정을 읽지 못했으면 잠금이 켜져 있다고 보고 잠근다 — 풀 때 다시 읽는다. */
  let settingsKnown = native === null;
  let resumeSeq = 0;
  const listeners = new Set<() => void>();
  const resumedListeners = new Set<() => void>();

  const set = (patch: Partial<AppLockState>) => {
    state = { ...state, ...patch };
    for (const l of listeners) l();
  };
  const setSettings = (patch: Partial<AppLockSettings>) => set({ settings: { ...state.settings, ...patch } });
  const emitResumed = () => {
    for (const l of resumedListeners) l();
  };

  async function readSettings(n: AppLockNative): Promise<boolean> {
    try {
      set({ settings: await n.getSettings() });
      settingsKnown = true;
      return true;
    } catch (err) {
      console.error('[mobile] 앱 잠금 설정을 읽지 못했습니다:', errorKind(err));
      return false;
    }
  }

  async function unlock(): Promise<void> {
    if (!native || state.phase !== 'locked' || state.busy) return;
    set({ busy: true, message: null });
    try {
      if (!settingsKnown && !(await readSettings(native))) {
        set({ busy: false, message: UNLOCK_FAILED_TEXT });
        return;
      }
      if (!state.settings.lockEnabled) {
        set({ phase: 'unlocked', busy: false });
        return;
      }
      const outcome = await native.authenticate(LOCK_REASON);
      if (unlocksApp(outcome)) set({ phase: 'unlocked', busy: false, message: null });
      else set({ busy: false, message: outcome === 'failed' ? UNLOCK_FAILED_TEXT : null });
    } catch (err) {
      console.error('[mobile] 기기 인증 실패:', errorKind(err));
      set({ busy: false, message: UNLOCK_FAILED_TEXT });
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onResumed(listener) {
      resumedListeners.add(listener);
      return () => resumedListeners.delete(listener);
    },

    async start() {
      if (!native || state.phase !== 'loading') return;
      if ((await readSettings(native)) && !state.settings.lockEnabled) {
        set({ phase: 'unlocked' });
        return;
      }
      set({ phase: 'locked' });
      await unlock();
    },

    onPause() {
      if (native && state.phase === 'unlocked' && state.settings.lockEnabled) set({ phase: 'away' });
    },

    async onResume() {
      if (!native) {
        emitResumed();
        return;
      }
      if (state.phase === 'loading') return;
      const seq = ++resumeSeq;
      // pause를 못 받았어도(WebView가 먼저 멈춤) 판단이 끝날 때까지는 가린다.
      if (state.phase === 'unlocked' && state.settings.lockEnabled) set({ phase: 'away' });
      // 잠금이 꺼져 있어도 꺼내서 지운다 — 옛 값이 남았다가 나중에 잠금을 켠 뒤 쓰이지 않게.
      let awayMs: number | null;
      try {
        awayMs = await native.takeAway();
      } catch (err) {
        console.error('[mobile] 앱이 뒤에 있던 시간을 읽지 못했습니다:', errorKind(err));
        awayMs = Number.POSITIVE_INFINITY; // 모르면 잠근다
      }
      if (seq !== resumeSeq) return;
      if (state.phase === 'locked') {
        if (awayMs !== null) await unlock();
        return;
      }
      if (state.phase === 'away') {
        if (shouldLockOnResume(state.settings, awayMs)) {
          set({ phase: 'locked', message: null });
          await unlock();
          return;
        }
        set({ phase: 'unlocked' });
      }
      emitResumed();
    },

    unlock,

    async enable() {
      if (!native) return 'failed';
      let outcome: AuthOutcome;
      try {
        outcome = await native.enableLock(state.settings.lockAfterSeconds, ENABLE_REASON);
      } catch (err) {
        console.error('[mobile] 앱 잠금 켜기 실패:', errorKind(err));
        outcome = 'failed';
      }
      if (outcome === 'ok') setSettings({ lockEnabled: true });
      return outcome;
    },

    async disable() {
      if (!native) return;
      await native.disableLock();
      setSettings({ lockEnabled: false });
    },

    async setLockAfter(seconds) {
      if (!native) return;
      await native.setLockAfter(seconds);
      setSettings({ lockAfterSeconds: seconds });
    },

    async setHideScreen(enabled) {
      if (!native) return;
      await native.setHideScreen(enabled);
      setSettings({ hideScreen: enabled });
    },
  };
}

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
// - `shown`: 한 번이라도 열린 적이 있는가 — 앱 화면은 그때부터 그린다(LockGate). 잠긴 채 시작했으면 풀 때까지 그리지 않는다.
// - `away`: 뒤로 가는 순간 내용을 가린다(돌아와서 잠글지 정하기 전에 내용이 비치지 않게). 화면은 그대로 두되 비활성(PageActivity).
// - `locked`: 앱 화면은 `away`와 똑같이 숨긴 채 비활성이다(폴링·재개 갱신·증권사 호출 없음). 내리지 않는 이유: 파일 고르기(Android는 다른 액티비티)에서
//   돌아오며 잠기면 고른 파일이, 다른 앱에서 키를 복사해 오면 입력하던 키가 사라졌다(2026-12-25).
// - 뒤에 가 있던 시간은 네이티브의 단조 시계로 잰다(`takeAway`) — 기기 시계를 되돌려 잠금을 피할 수 없게, JS가 pause를 못 받아도 맞게.
//   `null`이면 뒤로 간 적이 없다(알림 창, 기기 인증 창 자체) — 잠그지 않고, 잠긴 상태에서 인증 창을 다시 띄우지도 않는다(취소 → 재개 → 또 띄우는 고리 방지).
// - 잠글지는 **앞에 있을 때, 마지막 재개의 답으로만** 정한다. 답이 오기 전에 다시 나갔거나 재개가 또 왔으면 그 시간을 `carried`에 두었다가 다음 판단에서 더 긴 쪽을 쓴다
//   (네이티브 값은 꺼내면 지워지므로 답을 버리면 외출이 사라진다). 인증에 성공하면 지난 외출은 끝난 일이라 함께 버린다.
// - 셸의 "재개 때 할 일"(밀려난 증권사 다시 연결·시트 자동 읽기)은 `onResumed`로 받는다 — 잠기지 않은 재개와, 숨겨 둔 화면이 잠금에서 풀릴 때만 부른다.

export type LockPhase = 'loading' | 'unlocked' | 'away' | 'locked';

export interface AppLockState {
  phase: LockPhase;
  /** 이번 실행에서 한 번이라도 열린 적이 있다 — 앱 화면을 그려도 된다(잠기면 숨긴다). */
  shown: boolean;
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
  /** 잠기지 않은 채 다시 앞으로 왔을 때, 또는 돌아오며 걸린 잠금을 풀었을 때. */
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
    shown: native === null,
    supported: native !== null,
    settings: DEFAULT_APP_LOCK_SETTINGS,
    busy: false,
    message: null,
  };
  /** 설정을 읽지 못했으면 잠금이 켜져 있다고 보고 잠근다 — 풀 때 다시 읽는다. */
  let settingsKnown = native === null;
  let resumeSeq = 0;
  /** 앱이 뒤에 있거나 가려져 있다(pause ~ resume). */
  let paused = false;
  /** 판단에 쓰지 못한 답의 시간(ms) — 다음 판단으로 넘긴다. */
  let carried: number | null = null;
  const listeners = new Set<() => void>();
  const resumedListeners = new Set<() => void>();

  const set = (patch: Partial<AppLockState>) => {
    state = { ...state, ...patch };
    for (const l of listeners) l();
  };
  const longer = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));
  const open = () => set({ phase: 'unlocked', shown: true, busy: false, message: null });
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

  /** 잠금을 풀었다. 숨겨 둔 셸에는 재개로 알린다 — 처음 뜨는 셸은 스스로 시작 읽기를 하고, 재개가 정한 뒤 알린다.
   * 앱이 뒤에 있거나 가려져 있으면 아직 열지 않고 `away`로 두어 재개 때 정한다 — 인증에 성공한 순간 나갔다가 한참 뒤 돌아오면 다시 묻게.
   * 인증 창 자체 때문에 생긴 pause면 뒤로 간 시간이 없어 그 재개에서 바로 열린다. */
  function unlocked(): void {
    const wasShown = state.shown;
    carried = null;
    if (paused && state.settings.lockEnabled) {
      set({ phase: 'away', busy: false, message: null });
      return;
    }
    open();
    if (wasShown && !paused) emitResumed();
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
        unlocked();
        return;
      }
      const outcome = await native.authenticate(LOCK_REASON);
      if (unlocksApp(outcome)) unlocked();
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
        open();
        return;
      }
      set({ phase: 'locked' });
      await unlock();
    },

    onPause() {
      paused = true;
      if (native && state.phase === 'unlocked' && state.settings.lockEnabled) set({ phase: 'away' });
    },

    async onResume() {
      paused = false;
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
      // 잠금이 꺼져 있던 때의 외출은 넘기지 않는다 — 나중에 켠 잠금을 걸지 않게.
      if (seq !== resumeSeq || paused) {
        if (state.settings.lockEnabled) carried = longer(carried, awayMs);
        return;
      }
      awayMs = longer(carried, awayMs);
      carried = null;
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
        open();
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
      if (outcome === 'ok') {
        carried = null;
        setSettings({ lockEnabled: true });
        if (paused && state.phase === 'unlocked') set({ phase: 'away' }); // 켜자마자 나갔다 — 재개 때 정한다
      }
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

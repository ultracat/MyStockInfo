// 앱 시작 상태 — 시작(boot)이 실패해도 죽은 화면으로 두지 않는다: "다시 시도"와 "기록만 초기화(키 유지)"를 고를 수 있다(StartupGate.tsx가 그린다).
// React 없이 상태만 다룬다(테스트: test/startup.test.ts). 오류 원문에는 파일 내용·키가 섞일 수 있어 화면·로그에 남기지 않는다(오류 종류만 로그).
// 노트: mobile/notes/모바일-골격.md "복구 출구"

export interface StartupState {
  phase: 'starting' | 'ready' | 'failed';
  /** 실패 화면에서 다시 시도·초기화가 도는 중. */
  busy: boolean;
  /** 초기화(파일 지우기)가 실패했다. */
  resetFailed: boolean;
}

export interface StartupDeps {
  boot(): Promise<void>;
  /** 이 기기의 데이터 파일을 지운다(키는 그대로). */
  reset(): Promise<void>;
}

export interface Startup {
  getState(): StartupState;
  subscribe(fn: () => void): () => void;
  /** 처음 한 번. */
  start(): Promise<void>;
  /** 실패 화면의 [다시 시도]. */
  retry(): Promise<void>;
  /** 실패 화면의 [기록만 초기화(키 유지)] — 지운 뒤 다시 시작한다. 지우지 못하면 실패 화면에 그렇게 알린다. */
  resetAndRetry(): Promise<void>;
}

function errorKind(err: unknown): string {
  return err instanceof Error ? err.name : typeof err;
}

export function createStartup(deps: StartupDeps): Startup {
  let state: StartupState = { phase: 'starting', busy: false, resetFailed: false };
  const listeners = new Set<() => void>();

  function set(next: StartupState): void {
    state = next;
    for (const l of listeners) l();
  }

  async function runBoot(): Promise<void> {
    try {
      await deps.boot();
      set({ phase: 'ready', busy: false, resetFailed: false });
    } catch (err) {
      console.error('[mobile] 시작 실패:', errorKind(err));
      set({ phase: 'failed', busy: false, resetFailed: false });
    }
  }

  const idleFailure = () => state.phase === 'failed' && !state.busy;

  return {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    start: runBoot,
    async retry() {
      if (!idleFailure()) return;
      set({ phase: 'failed', busy: true, resetFailed: false });
      await runBoot();
    },
    async resetAndRetry() {
      if (!idleFailure()) return;
      set({ phase: 'failed', busy: true, resetFailed: false });
      try {
        await deps.reset();
      } catch (err) {
        console.error('[mobile] 기기 데이터 초기화 실패:', errorKind(err));
        set({ phase: 'failed', busy: false, resetFailed: true });
        return;
      }
      await runBoot();
    },
  };
}

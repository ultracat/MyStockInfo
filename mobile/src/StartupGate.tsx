import { useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Startup } from './startup';
import { useMinimizeOnBack } from './useBackButton';
import { BOOT_FAILED_HELP, BOOT_FAILED_TEXT, RESET_CONFIRM_TEXT, RESET_FAILED_TEXT } from './view/recovery';

// 시작이 끝나야 앱을 그린다. 시작이 실패하면 복구 화면 — [다시 시도]와 [기록만 초기화(키 유지)](한 번 더 확인). 상태는 startup.ts.
// 오류 원문은 보이지 않는다(파일 내용·키가 섞일 수 있다).

export function StartupGate({ startup, children }: { startup: Startup; children: ReactNode }) {
  const state = useSyncExternalStore(startup.subscribe, startup.getState);
  const [confirming, setConfirming] = useState(false);
  useMinimizeOnBack(state.phase !== 'ready');

  if (state.phase === 'ready') return <>{children}</>;
  if (state.phase === 'starting') return <p className="m-loading text-muted">불러오는 중…</p>;

  return (
    <section className="m-page m-boot-failed">
      <h1 className="m-page-title">MyStock</h1>
      <p role="alert">{BOOT_FAILED_TEXT}</p>
      <p className="text-muted m-note">{BOOT_FAILED_HELP}</p>
      {state.resetFailed && (
        <p role="alert" className="text-critical">
          {RESET_FAILED_TEXT}
        </p>
      )}
      {state.busy ? (
        <p className="text-muted" role="status">
          시작하는 중…
        </p>
      ) : confirming ? (
        <div className="m-confirm" role="group">
          <span>{RESET_CONFIRM_TEXT}</span>
          <button
            type="button"
            className="danger"
            onClick={() => {
              setConfirming(false);
              void startup.resetAndRetry();
            }}
          >
            지우고 시작
          </button>
          <button type="button" onClick={() => setConfirming(false)}>
            취소
          </button>
        </div>
      ) : (
        <div className="m-actions">
          <button type="button" className="primary" onClick={() => void startup.retry()}>
            다시 시도
          </button>
          <button type="button" className="ghost" onClick={() => setConfirming(true)}>
            기록만 초기화(키 유지)
          </button>
        </div>
      )}
    </section>
  );
}

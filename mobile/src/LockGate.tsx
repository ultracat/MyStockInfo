import { useEffect, type ReactNode } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { PageActivity } from '@frontend/pageActivity';
import type { LockPhase } from './appLock';
import { appLock, useAppLock } from './useAppLock';
import { LOCKED_TEXT, UNLOCK_LABEL } from './view/appLock';

// 앱 잠금 문 — 상태는 appLock.ts.
// - 잠김(`locked`)·설정 읽는 중(`loading`, 아주 짧다 — 빈 바탕): 앱 화면을 그리지 않는다(통째로 내림) — 화면이 없으니 폴링·재개 갱신도 없어 증권사 호출이 없다.
// - 뒤에 가 있는 동안(`away`): 화면은 둔 채 숨기고 비활성으로(PageActivity) — 짧게 다녀오면 보던 자리 그대로 돌아온다.
//   PageActivity는 바깥 값을 곱하므로(frontend/src/pageActivity.tsx) 셸의 탭별 PageActivity도 함께 비활성이 된다 — 돌아오는 순간의
//   `visibilitychange`가 잠글지 정하기 전에 재개 갱신(증권사 조회)을 일으키지 않는다(test/lockGate.test.ts가 고정).
// 감싸는 div는 `display: contents`라 높이 사슬(html·body·#root 100% → .m-shell)에 끼지 않는다.

export function LockGate({ children }: { children: ReactNode }) {
  const { phase, busy, message } = useAppLock();

  // 잠긴 동안에는 셸(뒤로 가기 리스너)이 내려가 있다 — 뒤로 가기로 앱을 내릴 수 있게(Android).
  useEffect(() => {
    if (phase !== 'locked') return;
    const handle = CapacitorApp.addListener('backButton', () => {
      void CapacitorApp.minimizeApp().catch(() => {});
    });
    handle.catch((err: unknown) => {
      console.error('[mobile] backButton 리스너 등록 실패:', err instanceof Error ? err.name : typeof err);
    });
    return () => {
      void handle.then((h) => h.remove()).catch(() => {});
    };
  }, [phase]);

  return (
    <LockGateView phase={phase} busy={busy} message={message} onUnlock={() => void appLock().unlock()}>
      {children}
    </LockGateView>
  );
}

/** 상태만 받아 그린다(테스트용으로 나눔). */
export function LockGateView({
  phase,
  busy,
  message,
  onUnlock,
  children,
}: {
  phase: LockPhase;
  busy: boolean;
  message: string | null;
  onUnlock: () => void;
  children: ReactNode;
}) {
  const mounted = phase === 'unlocked' || phase === 'away';
  return (
    <>
      {(phase === 'locked' || phase === 'away') && (
        <section className="m-page m-lock" aria-live="polite">
          <h1 className="m-page-title">MyStock</h1>
          {phase === 'locked' && (
            <>
              <p>{LOCKED_TEXT}</p>
              {message && (
                <p role="alert" className="text-critical">
                  {message}
                </p>
              )}
              <div className="m-actions">
                <button type="button" className="primary" disabled={busy} onClick={onUnlock}>
                  {UNLOCK_LABEL}
                </button>
              </div>
            </>
          )}
        </section>
      )}
      {mounted && (
        <div style={{ display: phase === 'unlocked' ? 'contents' : 'none' }}>
          <PageActivity active={phase === 'unlocked'}>{children}</PageActivity>
        </div>
      )}
    </>
  );
}

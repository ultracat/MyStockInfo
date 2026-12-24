import type { ReactNode } from 'react';
import { PageActivity } from '@frontend/pageActivity';
import { appLock, useAppLock } from './useAppLock';
import { LOCKED_TEXT, UNLOCK_LABEL } from './view/appLock';

// 앱 잠금 문 — 상태는 appLock.ts.
// - 잠김(`locked`)·설정 읽는 중(`loading`, 아주 짧다 — 빈 바탕): 앱 화면을 그리지 않는다(통째로 내림) — 화면이 없으니 폴링·재개 갱신도 없어 증권사 호출이 없다.
// - 뒤에 가 있는 동안(`away`): 화면은 둔 채 숨기고 비활성으로(PageActivity) — 짧게 다녀오면 보던 자리 그대로 돌아온다.
// 감싸는 div는 `display: contents`라 높이 사슬(html·body·#root 100% → .m-shell)에 끼지 않는다.

export function LockGate({ children }: { children: ReactNode }) {
  const { phase, busy, message } = useAppLock();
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
                <button type="button" className="primary" disabled={busy} onClick={() => void appLock().unlock()}>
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

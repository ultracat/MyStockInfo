import { useEffect, useRef, type ReactNode } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { PageActivity } from '@frontend/pageActivity';
import type { LockPhase } from './appLock';
import { appLock, useAppLock } from './useAppLock';
import { LOCKED_TEXT, UNLOCK_LABEL } from './view/appLock';

// 앱 잠금 문 — 상태는 appLock.ts.
// - 아직 열린 적이 없으면(`shown` 거짓 — 설정 읽는 중, 잠긴 채 시작) 앱 화면을 그리지 않는다.
// - 열린 뒤에는 뒤에 가 있는 동안(`away`)에도 잠겨도(`locked`) 화면을 내리지 않고 숨긴 채 비활성으로 둔다 — 고르던 파일·입력하던 키·보던 자리가 남는다.
//   `display: none` + `inert`라 보이지도, 포커스를 받지도, 화면 낭독기가 읽지도 않는다.
//   PageActivity는 바깥 값을 곱하므로(frontend/src/pageActivity.tsx) 셸의 탭별 PageActivity도 함께 비활성이 된다 — 돌아오는 순간의
//   `visibilitychange`가 잠글지 정하기 전에 재개 갱신(증권사 조회)을 일으키지 않는다(test/lockGate.test.ts가 고정).
// 감싸는 div는 `display: contents`라 높이 사슬(html·body·#root 100% → .m-shell)에 끼지 않는다.

export function LockGate({ children }: { children: ReactNode }) {
  const { phase, shown, busy, message } = useAppLock();

  // 잠긴 동안에는 숨은 화면의 뒤로 가기가 반응하지 않는다(useBackButton.ts) — 여기서 앱을 내린다(Android).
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
    <LockGateView phase={phase} shown={shown} busy={busy} message={message} onUnlock={() => void appLock().unlock()}>
      {children}
    </LockGateView>
  );
}

/** 상태만 받아 그린다(테스트용으로 나눔). */
export function LockGateView({
  phase,
  shown,
  busy,
  message,
  onUnlock,
  children,
}: {
  phase: LockPhase;
  shown: boolean;
  busy: boolean;
  message: string | null;
  onUnlock: () => void;
  children: ReactNode;
}) {
  const open = phase === 'unlocked';
  const app = useRef<HTMLDivElement>(null);
  // 숨길 때 포커스를 뗀다 — 숨은 입력칸에 키보드 입력이 이어지지 않게(WebKit은 숨긴 요소의 포커스를 스스로 떼지 않을 수 있다).
  useEffect(() => {
    const focused = document.activeElement;
    if (!open && focused instanceof HTMLElement && app.current?.contains(focused)) focused.blur();
  }, [open]);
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
      {shown && (
        <div ref={app} inert={!open} style={{ display: open ? 'contents' : 'none' }}>
          <PageActivity active={open}>{children}</PageActivity>
        </div>
      )}
    </>
  );
}

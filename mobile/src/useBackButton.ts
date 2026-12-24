import { useEffect, useRef } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { appLock } from './useAppLock';

// Android 뒤로 가기 — 듣는 화면이 하나도 없으면 Capacitor가 아무 일도 하지 않으므로(라우터가 없어 돌아갈 곳이 없다) 셸이 뜨기 전 화면도 들어야 한다.
// 잠긴 동안에도 앱 화면은 숨긴 채 떠 있다(LockGate.tsx) — 그때는 반응하지 않는다. 잠금 화면의 뒤로 가기는 LockGate가 따로 듣는다.

export function useBackButton(onBack: () => void, enabled = true): void {
  const latest = useRef(onBack);
  latest.current = onBack;
  useEffect(() => {
    if (!enabled) return;
    // 등록은 비동기라 정리는 등록이 끝난 뒤 지운다. 실패하면 오류 종류만 남긴다(boot.ts와 같은 규칙).
    const handle = CapacitorApp.addListener('backButton', () => {
      if (appLock().getState().phase !== 'unlocked') return;
      latest.current();
    });
    handle.catch((err: unknown) => {
      console.error('[mobile] backButton 리스너 등록 실패:', err instanceof Error ? err.name : typeof err);
    });
    return () => {
      void handle.then((h) => h.remove()).catch(() => {});
    };
  }, [enabled]);
}

export function minimizeApp(): void {
  void CapacitorApp.minimizeApp().catch(() => {});
}

/** 돌아갈 화면이 없는 곳(시작 중·시작 실패·첫 실행 안내)의 뒤로 가기 — 앱을 내린다. */
export function useMinimizeOnBack(enabled = true): void {
  useBackButton(minimizeApp, enabled);
}

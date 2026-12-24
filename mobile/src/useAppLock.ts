import { useSyncExternalStore } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { createAppLock, type AppLock, type AppLockState } from './appLock';
import { deviceAppLock } from './platform/appLockPlugin';

// 앱 하나에 하나 — 잠금 화면(LockGate), 설정 카드(AppLockCard), 셸(재개 때 할 일)이 같은 상태를 본다.

let instance: AppLock | null = null;

export function appLock(): AppLock {
  instance ??= createAppLock(deviceAppLock());
  return instance;
}

/** 앱이 켜질 때 한 번(main.tsx) — Capacitor `pause`·`resume`을 잇고 설정을 읽는다. 리스너 등록 실패는 오류 종류만 남긴다. */
export function startAppLock(): void {
  const lock = appLock();
  const failed = (err: unknown) => console.error('[mobile] 앱 잠금 리스너 등록 실패:', err instanceof Error ? err.name : typeof err);
  CapacitorApp.addListener('pause', () => lock.onPause()).catch(failed);
  CapacitorApp.addListener('resume', () => void lock.onResume()).catch(failed);
  void lock.start();
}

export function useAppLock(): AppLockState {
  const lock = appLock();
  return useSyncExternalStore(lock.subscribe, lock.getState);
}

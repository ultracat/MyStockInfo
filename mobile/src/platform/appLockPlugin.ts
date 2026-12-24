import { Capacitor, registerPlugin } from '@capacitor/core';
import { authOutcomeFromCode, normalizeSettings, type AppLockSettings, type AuthOutcome, type LockAfterSeconds } from '../view/appLock';

// 앱 안 플러그인 `MyStockAppLock` — Android `AppLockPlugin.java`, iOS `AppLockPlugin.swift`. 새 의존성 없이 OS 기본 API만 쓴다
// (Android BiometricPrompt·KeyguardManager·FLAG_SECURE, iOS LocalAuthentication). 설정은 네이티브(SharedPreferences·UserDefaults)에 둔다 —
// 웹 화면이 뜨기 전에 화면 가리기를 걸 수 있고, "이 기기 데이터 초기화"가 잠금을 풀지 않는다.

/** 네이티브 플러그인의 모양. 거부 코드: CANCELED · NO_DEVICE_LOCK · BUSY · FAILED · INVALID. */
export interface AppLockPlugin {
  getSettings(): Promise<unknown>;
  setHideScreen(options: { enabled: boolean }): Promise<void>;
  /** 기기 인증에 성공해야 켠다(네이티브가 인증까지 한다). 기기 잠금이 없으면 NO_DEVICE_LOCK. */
  enableLock(options: { afterSeconds: number; reason: string }): Promise<void>;
  disableLock(): Promise<void>;
  setLockAfter(options: { seconds: number }): Promise<void>;
  authenticate(options: { reason: string }): Promise<void>;
  /**
   * 아직 꺼내지 않은 외출 중 **가장 이른 것이 시작된 때부터** 지금까지(ms, 단조 시계)를 꺼내고 지운다. 뒤로 간 적이 없으면 null.
   * 앱이 (다시) 뒤에 있을 때 닿으면 지우지 않는다. 인증에 성공해도 지워진다.
   */
  takeAway(): Promise<{ awayMs: number | null }>;
}

/** 앱 잠금 상태(appLock.ts)가 쓰는 얇은 층 — 거부를 결과 값으로 바꾼다. */
export interface AppLockNative {
  getSettings(): Promise<AppLockSettings>;
  setHideScreen(enabled: boolean): Promise<void>;
  enableLock(afterSeconds: LockAfterSeconds, reason: string): Promise<AuthOutcome>;
  disableLock(): Promise<void>;
  setLockAfter(seconds: LockAfterSeconds): Promise<void>;
  authenticate(reason: string): Promise<AuthOutcome>;
  takeAway(): Promise<number | null>;
}

function errorCode(err: unknown): string | undefined {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

const outcome = (call: Promise<void>): Promise<AuthOutcome> =>
  call.then(
    () => 'ok' as const,
    (err: unknown) => authOutcomeFromCode(errorCode(err)),
  );

export function appLockNativeFromPlugin(plugin: AppLockPlugin): AppLockNative {
  return {
    getSettings: async () => normalizeSettings(await plugin.getSettings()),
    setHideScreen: (enabled) => plugin.setHideScreen({ enabled }),
    enableLock: (afterSeconds, reason) => outcome(plugin.enableLock({ afterSeconds, reason })),
    disableLock: () => plugin.disableLock(),
    setLockAfter: (seconds) => plugin.setLockAfter({ seconds }),
    authenticate: (reason) => outcome(plugin.authenticate({ reason })),
    takeAway: async () => {
      const { awayMs } = await plugin.takeAway();
      return typeof awayMs === 'number' ? awayMs : null;
    },
  };
}

/** 기기(Android·iOS)에서만 — 브라우저(개발 데모)에는 플러그인이 없어 잠금·가리기 설정을 보이지 않는다. */
export function deviceAppLock(): AppLockNative | null {
  if (!Capacitor.isNativePlatform()) return null;
  return appLockNativeFromPlugin(registerPlugin<AppLockPlugin>('MyStockAppLock'));
}

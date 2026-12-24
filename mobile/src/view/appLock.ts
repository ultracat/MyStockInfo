// 앱 잠금·화면 가리기의 판단과 문구 — 순수(테스트). 네이티브 호출은 platform/appLockPlugin.ts, 상태는 appLock.ts.

/** 나갔다 돌아왔을 때 잠그기까지의 시간(초) — 0은 "즉시". */
export const LOCK_AFTER_OPTIONS = [0, 30, 300] as const;
export type LockAfterSeconds = (typeof LOCK_AFTER_OPTIONS)[number];
export const DEFAULT_LOCK_AFTER: LockAfterSeconds = 30;

export interface AppLockSettings {
  /** 앱 잠금 — 기본 꺼짐. */
  lockEnabled: boolean;
  lockAfterSeconds: LockAfterSeconds;
  /** 화면 캡처·최근 앱 미리보기 막기(Android FLAG_SECURE) / 앱 전환 화면 가리기(iOS) — 기본 켜짐. */
  hideScreen: boolean;
}

export const DEFAULT_APP_LOCK_SETTINGS: AppLockSettings = { lockEnabled: false, lockAfterSeconds: DEFAULT_LOCK_AFTER, hideScreen: true };

/** 목록에 없는 값은 기본값(30초)으로. */
export function normalizeLockAfter(value: unknown): LockAfterSeconds {
  return LOCK_AFTER_OPTIONS.find((s) => s === value) ?? DEFAULT_LOCK_AFTER;
}

/** 네이티브가 돌려준 설정 — 모양이 어긋난 칸은 기본값(잠금 꺼짐·가리기 켜짐)으로. */
export function normalizeSettings(raw: unknown): AppLockSettings {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    lockEnabled: r.lockEnabled === true,
    lockAfterSeconds: normalizeLockAfter(r.lockAfterSeconds),
    hideScreen: r.hideScreen !== false,
  };
}

/**
 * 앱이 다시 앞으로 왔을 때 잠글지. `awayMs`는 네이티브가 잰 "뒤에 가 있던 시간" —
 * `null`은 뒤로 간 적이 없다는 뜻(알림 창·기기 인증 창처럼 잠깐 가려졌을 뿐)이라 잠그지 않는다.
 * "즉시"(0초)는 뒤로 갔다 오면 항상 잠근다.
 */
export function shouldLockOnResume(settings: Pick<AppLockSettings, 'lockEnabled' | 'lockAfterSeconds'>, awayMs: number | null): boolean {
  if (!settings.lockEnabled || awayMs === null) return false;
  if (!Number.isFinite(awayMs)) return true; // 시간을 못 읽었으면 잠근다
  return awayMs >= settings.lockAfterSeconds * 1000;
}

export function lockAfterLabel(seconds: LockAfterSeconds): string {
  if (seconds === 0) return '즉시';
  return seconds < 60 ? `${seconds}초 뒤` : `${seconds / 60}분 뒤`;
}

/** 기기 인증 결과. `noDeviceLock` = 기기에 화면 잠금(PIN·패턴·암호)이 없다. */
export type AuthOutcome = 'ok' | 'canceled' | 'noDeviceLock' | 'busy' | 'failed';

/** 네이티브 거부 코드 → 결과. 모르는 코드는 실패. */
export function authOutcomeFromCode(code: string | undefined): AuthOutcome {
  switch (code) {
    case 'CANCELED':
      return 'canceled';
    case 'NO_DEVICE_LOCK':
      return 'noDeviceLock';
    case 'BUSY':
      return 'busy';
    default:
      return 'failed';
  }
}

/**
 * 잠금을 풀 때: 기기 잠금이 없어졌으면(잠금을 켠 뒤 사용자가 기기 화면 잠금을 없앰) 확인할 수단이 없으므로 연다 —
 * 기기 잠금을 없애려면 그 암호를 알아야 한다. 막아 두면 앱을 다시 열 방법이 없다.
 */
export function unlocksApp(outcome: AuthOutcome): boolean {
  return outcome === 'ok' || outcome === 'noDeviceLock';
}

export const LOCK_REASON = 'MyStock 잠금 해제';
export const ENABLE_REASON = 'MyStock 앱 잠금 켜기';
export const LOCKED_TEXT = '잠겨 있습니다.';
export const UNLOCK_LABEL = '잠금 해제';
export const UNLOCK_FAILED_TEXT = '기기 인증을 하지 못했습니다. 다시 시도해 주세요.';
export const NO_DEVICE_LOCK_TEXT = '기기에 화면 잠금(PIN·패턴·암호)이 없어 앱 잠금을 켤 수 없습니다. 기기 설정에서 화면 잠금을 먼저 설정해 주세요.';
export const ENABLE_FAILED_TEXT = '기기 인증을 하지 못해 앱 잠금을 켜지 않았습니다.';
export const SETTING_FAILED_TEXT = '설정을 바꾸지 못했습니다. 다시 시도해 주세요.';
export const APP_LOCK_LABEL = '앱 잠금';
export const APP_LOCK_HELP = '앱을 켤 때와 나갔다 돌아올 때 기기 인증(지문·얼굴·PIN 등 기기 잠금)으로 확인합니다.';
export const LOCK_AFTER_LABEL = '나갔다 돌아오면 잠그기';

/** 잠금을 켜려다 실패했을 때의 문구 — 취소는 문구 없음. */
export function enableFailureText(outcome: AuthOutcome): string | null {
  if (outcome === 'noDeviceLock') return NO_DEVICE_LOCK_TEXT;
  if (outcome === 'failed') return ENABLE_FAILED_TEXT;
  return null;
}

/** 화면 가리기 설정 이름 — Android는 캡처도 막고(FLAG_SECURE), iOS는 앱 전환 화면만 가린다(캡처는 막을 수 없다). */
export function hideScreenLabel(platform: string): string {
  return platform === 'ios' ? '앱 전환 화면에서 내용 가리기' : '화면 캡처·최근 앱 미리보기 막기';
}

export function hideScreenHelp(platform: string): string {
  return platform === 'ios'
    ? '다른 앱으로 넘어갈 때 앱 전환 화면에 금액이 보이지 않게 가립니다. iOS에서는 화면 캡처·녹화를 막지 못합니다.'
    : '최근 앱 목록의 미리보기를 가리고 화면 캡처·녹화·화면 공유에 앱 내용이 나오지 않게 합니다. 캡처가 필요하면 잠시 끄세요.';
}

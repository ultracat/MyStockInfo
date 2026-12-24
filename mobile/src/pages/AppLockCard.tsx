import { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { appLock, useAppLock } from '../useAppLock';
import {
  APP_LOCK_HELP,
  APP_LOCK_LABEL,
  LOCK_AFTER_LABEL,
  LOCK_AFTER_OPTIONS,
  SETTING_FAILED_TEXT,
  enableFailureText,
  hideScreenHelp,
  hideScreenLabel,
  lockAfterLabel,
  normalizeLockAfter,
} from '../view/appLock';

// 설정의 "화면 보호" — 앱 잠금(기기 인증)과 화면 캡처·최근 앱 미리보기 막기. 상태·네이티브 호출은 appLock.ts.
// 브라우저(개발 데모)에는 기기 플러그인이 없어 아무것도 그리지 않는다.

export function AppLockCard() {
  const { supported, settings } = useAppLock();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const platform = Capacitor.getPlatform();

  if (!supported) return null;

  async function run(action: () => Promise<string | null>) {
    setError(null);
    setBusy(true);
    try {
      setError(await action());
    } catch (err) {
      console.error('[mobile] 화면 보호 설정 실패:', err instanceof Error ? err.name : typeof err);
      setError(SETTING_FAILED_TEXT);
    } finally {
      setBusy(false);
    }
  }

  const lock = appLock();
  const nothing = () => null;

  return (
    <>
      <h2 className="m-section-title">화면 보호</h2>
      {error && (
        <p role="alert" className="text-critical">
          {error}
        </p>
      )}
      <label className="m-check">
        <input
          type="checkbox"
          checked={settings.lockEnabled}
          disabled={busy}
          onChange={(e) => void run(e.target.checked ? () => lock.enable().then(enableFailureText) : () => lock.disable().then(nothing))}
        />
        <span>{APP_LOCK_LABEL}</span>
      </label>
      <p className="text-muted m-note">{APP_LOCK_HELP}</p>
      {settings.lockEnabled && (
        <label className="m-field">
          <span>{LOCK_AFTER_LABEL}</span>
          <select
            value={settings.lockAfterSeconds}
            disabled={busy}
            onChange={(e) => void run(() => lock.setLockAfter(normalizeLockAfter(Number(e.target.value))).then(nothing))}
          >
            {LOCK_AFTER_OPTIONS.map((seconds) => (
              <option key={seconds} value={seconds}>
                {lockAfterLabel(seconds)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="m-check">
        <input
          type="checkbox"
          checked={settings.hideScreen}
          disabled={busy}
          onChange={(e) => void run(() => lock.setHideScreen(e.target.checked).then(nothing))}
        />
        <span>{hideScreenLabel(platform)}</span>
      </label>
      <p className="text-muted m-note">{hideScreenHelp(platform)}</p>
    </>
  );
}

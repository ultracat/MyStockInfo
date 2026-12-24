import { useEffect, useState } from 'react';
import { api } from '../../api';
import Hint from '../../components/Hint';
import type { DesktopSettings } from '../../types';
import { errorText } from './notify';

/**
 * 앱 동작 — 창을 닫아도 트레이(mac은 메뉴 막대)에서 계속 실행, 로그인할 때 자동 실행.
 * 실제 일(트레이 아이콘·OS 로그인 항목)은 Electron 메인이 한다(백엔드 routes/desktopSettings.ts가 전달). 응답의 값이 진짜 상태라
 * 저장 뒤에는 응답으로 화면을 맞춘다 — OS가 로그인 항목을 거절하면 체크가 다시 풀려 보인다.
 */
export function AppBehaviorCard() {
  const [settings, setSettings] = useState<DesktopSettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getDesktopSettings()
      .then(setSettings)
      .catch((e) => setError(errorText(e)));
  }, []);

  function save(patch: { closeToTray?: boolean; openAtLogin?: boolean }) {
    setError(null);
    api
      .updateDesktopSettings(patch)
      .then((next) => {
        setSettings(next);
        if (patch.openAtLogin && !next.openAtLogin) setError('운영체제가 로그인 항목 등록을 받아들이지 않았습니다. 시스템 설정의 로그인 항목에서 직접 추가해 주세요.');
      })
      .catch((e) => setError(errorText(e)));
  }

  const mac = settings?.platform === 'darwin';
  const trayName = mac ? '메뉴 막대' : '트레이';
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>앱 동작</h3>
      {error && <p className="text-critical">{error}</p>}
      {settings && !settings.available && (
        <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: 0 }}>이 실행 환경에서는 바꿀 수 없습니다(MyStock 앱으로 실행했을 때만).</p>
      )}
      {settings?.available && (
        <>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 8 }}>
            <input type="checkbox" checked={settings.closeToTray} onChange={(e) => save({ closeToTray: e.target.checked })} />
            <span>
              창을 닫아도 {trayName}에서 계속 실행
              <span style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)' }}>
                {mac
                  ? '메뉴 막대에 MyStock 아이콘을 둡니다. macOS에서는 이 설정과 상관없이 창을 닫아도 앱이 Dock에 남아 알림을 확인하고, ⌘Q로 끝냅니다.'
                  : '창을 닫아도 앱이 트레이에 남아 배당 입금·목표가·주간 요약을 확인해 알립니다. 끝내려면 트레이 아이콘 메뉴에서 "종료"를 누릅니다. 끄면 창을 닫을 때 앱도 끝납니다.'}
              </span>
            </span>
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={settings.openAtLogin}
              disabled={!settings.autoStartAvailable}
              onChange={(e) => save({ openAtLogin: e.target.checked })}
            />
            <span>
              로그인할 때 자동 실행
              <span style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)' }}>
                {settings.autoStartAvailable
                  ? mac
                    ? '컴퓨터에 로그인하면 MyStock을 엽니다. 시스템 설정의 로그인 항목에서도 끌 수 있습니다.'
                    : '컴퓨터에 로그인하면 MyStock을 엽니다. "트레이에서 계속 실행"이 켜져 있으면 창 없이 트레이에서 시작합니다.'
                  : settings.platform === 'linux'
                    ? 'Linux에서는 앱이 설정해 주지 못합니다. 데스크톱 환경의 "시작 프로그램"에 MyStock을 직접 추가해 주세요.'
                    : '설치본에서만 설정할 수 있습니다(소스에서 실행한 개발 화면에서는 꺼져 있습니다).'}
              </span>
            </span>
          </label>
          <Hint>
            창을 닫은 뒤에는 화면이 증권사를 조회하지 않고, 알림에 필요한 확인(목표가 시세·배당 동기화 등)만 정해진 간격으로 합니다.
            {' 토스증권이 다른 기기에서 연결돼 끊기면 "연결 끊김"을 한 번 알리고, 창에서 다시 연결할 때까지 토스증권이 필요한 알림은 멈춥니다.'}
            {!mac && ' Linux는 데스크톱 환경에 따라 트레이가 보이지 않을 수 있어 기본으로 꺼져 있습니다 — 트레이 아이콘을 만들지 못하면 켜 두어도 창을 닫을 때 앱이 끝납니다. 아이콘이 안 보이는데 앱이 남아 있으면 MyStock을 다시 실행해 창을 열고, 이 항목을 끈 뒤 창을 닫으면 끝납니다.'}
            {' 이 카드의 설정은 이 컴퓨터의 것이라 데이터 백업에 들어가지 않습니다.'}
          </Hint>
        </>
      )}
    </div>
  );
}

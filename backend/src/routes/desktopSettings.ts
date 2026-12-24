import { Router } from 'express';
import { dismissWelcome, getCloseToTray, getHideAmounts, setCloseToTray, setHideAmounts, welcomeStatus, type DesktopShell } from '../desktopSettings';

/**
 * 데스크톱 앱 동작 설정 — 트레이 상주·로그인 시 자동 실행(설정 화면 "앱 동작" 카드), 첫 실행 안내.
 * `hideAmounts`는 설정 카드에 없다 — 화면의 금액 가리기(렌더러 localStorage)를 시작할 때와 켜고 끌 때 알려 오는 값이고, OS 알림이 따른다(alerts.ts).
 * `shell`은 Electron 메인이 넘긴다. 없으면(백엔드 단독 실행·테스트) `available: false`로 답해 화면이 카드를 숨긴다.
 */
export function createDesktopSettingsRouter(options: { shell?: DesktopShell }): Router {
  const router = Router();
  const { shell } = options;

  const state = () => ({
    available: shell !== undefined,
    platform: process.platform,
    closeToTray: getCloseToTray(),
    autoStartAvailable: shell?.autoStartAvailable ?? false,
    openAtLogin: shell?.autoStartAvailable ? shell.getOpenAtLogin() : false,
    hideAmounts: getHideAmounts(),
  });

  router.get('/', (_req, res) => {
    res.json(state());
  });

  router.put('/', (req, res) => {
    const { closeToTray, openAtLogin, hideAmounts } = (req.body ?? {}) as Record<string, unknown>;
    if (closeToTray !== undefined && typeof closeToTray !== 'boolean') {
      return res.status(400).json({ error: 'closeToTray는 true/false여야 합니다.' });
    }
    if (openAtLogin !== undefined && typeof openAtLogin !== 'boolean') {
      return res.status(400).json({ error: 'openAtLogin은 true/false여야 합니다.' });
    }
    if (hideAmounts !== undefined && typeof hideAmounts !== 'boolean') {
      return res.status(400).json({ error: 'hideAmounts는 true/false여야 합니다.' });
    }
    if (openAtLogin !== undefined && !shell?.autoStartAvailable) {
      return res.status(409).json({ error: '이 실행 환경에서는 로그인할 때 자동 실행을 설정할 수 없습니다.' });
    }
    if (closeToTray !== undefined) {
      setCloseToTray(closeToTray);
      shell?.onCloseToTrayChanged(closeToTray);
    }
    if (openAtLogin !== undefined) shell?.setOpenAtLogin(openAtLogin);
    if (hideAmounts !== undefined) setHideAmounts(hideAmounts);
    // openAtLogin은 OS에 다시 물어 본 값이다 — OS가 거절했으면 화면이 꺼진 그대로 보인다.
    res.json(state());
  });

  router.get('/welcome', (_req, res) => {
    res.json(welcomeStatus());
  });

  router.post('/welcome/dismiss', (_req, res) => {
    dismissWelcome();
    res.json({ show: false });
  });

  return router;
}

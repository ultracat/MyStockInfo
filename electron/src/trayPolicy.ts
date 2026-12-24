// 트레이 상주·자동 실행의 판단만 모은 순수 함수 — electron을 import하지 않아 테스트할 수 있다(test/trayPolicy.test.ts).
// 실제 동작(Tray·로그인 항목)은 main.ts.

/** 로그인할 때 자동으로 띄울 때 붙이는 인자(Windows) — 창 없이 트레이에서 시작한다. */
export const HIDDEN_ARG = '--hidden';

/**
 * 창이 전부 닫혔을 때 앱을 끝낼지.
 * - macOS는 설정과 무관하게 끝내지 않는다(표준 동작: Dock에 남고 ⌘Q로 끝낸다).
 * - Windows·Linux는 "트레이에서 계속 실행"이 켜져 있고 **트레이 아이콘이 실제로 만들어졌을 때만** 남는다 —
 *   아이콘 없이 남으면 다시 열 길도 끝낼 길도 안 보인다.
 */
export function shouldQuitWhenAllWindowsClosed(input: { platform: string; closeToTray: boolean; trayReady: boolean }): boolean {
  if (input.platform === 'darwin') return false;
  return !(input.closeToTray && input.trayReady);
}

/** 창 없이 트레이에서 시작할지 — 로그인 항목이 붙인 인자가 있고, 트레이로 다시 열 수 있을 때만. */
export function shouldStartHidden(input: { argv: readonly string[]; closeToTray: boolean; trayReady: boolean }): boolean {
  return input.argv.includes(HIDDEN_ARG) && input.closeToTray && input.trayReady;
}

/**
 * 앱이 스스로 다시 뜰 때(백업 복원 직후) 넘길 인자 — 지금 인자에서 실행 파일(argv[0])과 `--hidden`을 뺀다.
 * `app.relaunch()`는 인자를 안 주면 지금 인자를 그대로 물려줘서, 로그인 항목으로 떠 있던 앱이 복원 뒤 창 없이 트레이로만 다시 떴다
 * (사용자에겐 복원하다 앱이 사라진 것처럼 보인다).
 */
export function relaunchArgs(argv: readonly string[]): string[] {
  return argv.slice(1).filter((a) => a !== HIDDEN_ARG);
}

/**
 * "로그인할 때 자동 실행"을 앱이 설정할 수 있는가. Electron의 로그인 항목 API는 macOS·Windows만 지원하고,
 * 개발 실행은 등록 대상이 MyStock이 아니라 개발용 Electron 실행 파일이라 막는다.
 */
export function autoStartAvailable(input: { platform: string; isPackaged: boolean }): boolean {
  return input.isPackaged && (input.platform === 'darwin' || input.platform === 'win32');
}

/** 로그인 항목 설정값. Windows는 등록할 때와 읽을 때 인자가 같아야 같은 항목으로 본다. */
export function loginItemSettings(platform: string, openAtLogin: boolean): { openAtLogin: boolean; args?: string[] } {
  return platform === 'win32' ? { openAtLogin, args: [HIDDEN_ARG] } : { openAtLogin };
}

/** 트레이 아이콘 파일(electron/assets). macOS 메뉴 막대는 단색 템플릿 이미지(이름이 Template으로 끝나야 한다), 나머지는 색 아이콘. */
export function trayIconFile(platform: string): string {
  return platform === 'darwin' ? 'trayTemplate.png' : 'tray.png';
}

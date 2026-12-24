// 데스크톱 앱 동작 설정(2026-12-24) — 트레이 상주, 첫 실행 안내를 닫았는지, 화면의 금액 가리기가 켜져 있는지(OS 알림용). 화면은 routes/desktopSettings.ts로,
// Electron 메인(electron/src/main.ts)은 이 모듈을 직접 읽는다(같은 프로세스).
//
// - "로그인할 때 자동 실행"은 여기 저장하지 않는다 — 진짜 상태는 OS의 로그인 항목이라 메인이 그때그때 읽고 쓴다(DesktopShell).
// - 파일은 데이터 폴더의 `desktop-settings.json`. **이 PC의 설정이라 데이터 백업에 넣지 않고 복원으로 덮어쓰지도 않는다**(backup.ts) —
//   Windows에서 켠 트레이 상주가 Linux로 건너가면 "Linux 기본 끔"이 무력해진다.
import { getDataDir } from './paths';
import { JsonStore } from './jsonStore';
import { listConfiguredBrokers } from './credentials';
import { listHoldings } from './db/holdingsStore';
import { listTrades } from './db/tradesStore';
import { listDividends } from './db/dividends';

export interface StoredDesktopSettings {
  /** 창을 닫아도 트레이에서 계속 실행. 없으면(한 번도 안 바꿈) OS별 기본값 — `effectiveCloseToTray`. */
  closeToTray?: boolean;
  /** 첫 실행 안내를 닫았거나, 키·데이터가 생긴 것을 본 적이 있다 — 다시 띄우지 않는다. */
  welcomeDismissed?: boolean;
  /** "트레이에서 계속 실행 중" 안내를 한 번 띄웠다. */
  trayHintShown?: boolean;
  /** 화면의 금액 가리기(렌더러 localStorage)가 켜져 있다고 마지막으로 들은 값 — OS 알림이 금액을 빼는 데 쓴다(alerts.ts).
   *  파일에 두는 이유: 창을 닫고 트레이에만 남았거나 창이 뜨기 전에 오는 알림도 마지막 상태를 따라야 한다. */
  hideAmounts?: boolean;
}

/** Electron 메인이 넘기는 OS 쪽 손잡이(index.ts `startServer`의 `desktop`). 없으면(단독 실행·테스트) 화면이 설정을 숨긴다. */
export interface DesktopShell {
  /** 로그인 항목을 이 앱이 바꿀 수 있는가(배포본의 macOS·Windows). */
  autoStartAvailable: boolean;
  getOpenAtLogin(): boolean;
  setOpenAtLogin(on: boolean): void;
  /** 트레이 상주 설정이 바뀌었다 — 메인이 트레이 아이콘을 만들거나 없앤다. */
  onCloseToTrayChanged(on: boolean): void;
  /** 창을 앞으로(닫혀 있으면 새로 연다) — 알림을 눌렀을 때. */
  showWindow(): void;
}

export const DESKTOP_SETTINGS_FILE = 'desktop-settings.json';

function store() {
  // 손상되면 기본값으로 — 잃어도 되는 설정이다(jsonStore.ts).
  return new JsonStore<StoredDesktopSettings>(DESKTOP_SETTINGS_FILE, getDataDir(), {}, { onCorrupt: 'reset' });
}

/**
 * 트레이 상주 기본값: **Windows만 켬.**
 * - macOS는 끔 — 원래 창을 닫아도 앱이 Dock에 남아 알림이 오므로, 묻지 않고 메뉴 막대 아이콘을 늘릴 이유가 없다.
 * - Linux는 끔 — 데스크톱 환경에 따라 트레이가 아예 안 보여서(GNOME 기본 등), 기본으로 켜면 창을 닫은 뒤 앱이 보이지 않는 채로 남는다.
 */
export function effectiveCloseToTray(stored: boolean | undefined, platform: string): boolean {
  return stored ?? platform === 'win32';
}

export function getStoredDesktopSettings(): StoredDesktopSettings {
  return store().read();
}

export function getCloseToTray(platform: string = process.platform): boolean {
  return effectiveCloseToTray(store().read().closeToTray, platform);
}

export function setCloseToTray(on: boolean): void {
  store().update((s) => ({ ...s, closeToTray: on }));
}

/** 화면이 금액 가리기 중이라고 마지막으로 알린 값(없으면 꺼짐). */
export function getHideAmounts(): boolean {
  return store().read().hideAmounts === true;
}

export function setHideAmounts(on: boolean): void {
  if (getHideAmounts() === on) return;
  store().update((s) => ({ ...s, hideAmounts: on }));
}

/** 처음 한 번만 true를 돌려준다(그리고 기록한다) — "트레이에서 계속 실행 중" 안내용. */
export function claimTrayHint(): boolean {
  if (store().read().trayHintShown) return false;
  store().update((s) => ({ ...s, trayHintShown: true }));
  return true;
}

/** 첫 실행 안내를 보여 줄지 — 닫은 적이 없고, 증권사 키도 기록(보유·매매·배당)도 없을 때만. */
export function shouldShowWelcome(input: { dismissed: boolean; hasCredentials: boolean; hasData: boolean }): boolean {
  return !input.dismissed && !input.hasCredentials && !input.hasData;
}

export function dismissWelcome(): void {
  if (store().read().welcomeDismissed) return;
  store().update((s) => ({ ...s, welcomeDismissed: true }));
}

/**
 * 지금 첫 실행 안내를 보여 줄지. 키나 기록이 한 번이라도 보이면 닫은 것으로 적어 둔다 — 나중에 전부 지워도 다시 뜨지 않는다.
 */
export function welcomeStatus(): { show: boolean } {
  if (store().read().welcomeDismissed) return { show: false };
  const hasCredentials = listConfiguredBrokers().length > 0;
  const hasData = listHoldings().length > 0 || listTrades().length > 0 || listDividends().length > 0;
  const show = shouldShowWelcome({ dismissed: false, hasCredentials, hasData });
  if (!show) dismissWelcome();
  return { show };
}

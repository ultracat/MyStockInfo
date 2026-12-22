import type { CredentialStatus } from '@frontend/types';

// 모바일 앱 셸 계산 — 하단 탭(라우터 없이 상태로 전환, 데스크톱 App.tsx와 같음)·첫 탭·Android 뒤로 가기 결정.

export type MobileTab = 'overview' | 'holdings' | 'dividends' | 'settings';

/** 하단 탭 순서(왼쪽부터). */
export const TAB_ORDER: readonly MobileTab[] = ['overview', 'holdings', 'dividends', 'settings'];

export const TAB_LABELS: Record<MobileTab, string> = { overview: '대시보드', holdings: '보유', dividends: '배당', settings: '설정' };

/** 키를 넣은(연결됨) 증권사 수 — 상태를 못 받았으면 0. */
export function configuredCount(status: CredentialStatus | null): number {
  return status ? Object.values(status).filter(Boolean).length : 0;
}

/** 첫 실행(키 하나도 없음)은 설정부터, 아니면 대시보드. */
export function initialTab(configured: number): MobileTab {
  return configured === 0 ? 'settings' : 'overview';
}

export type BackAction = 'closeForm' | 'toOverview' | 'minimize';

/**
 * Android 뒤로 가기 — 보이는 설정 화면의 키 입력 폼이 열려 있으면 닫고, 대시보드가 아니면 대시보드로, 대시보드면 앱 최소화.
 * `settingsFormOpen`은 설정 탭이 숨어 있어도 참일 수 있다(한 번 연 탭은 숨겨 둔다) — 그땐 보이지 않는 폼을 닫지 않는다.
 */
export function backAction(tab: MobileTab, settingsFormOpen: boolean): BackAction {
  if (tab === 'settings' && settingsFormOpen) return 'closeForm';
  return tab === 'overview' ? 'minimize' : 'toOverview';
}

/**
 * 소프트 키보드가 열렸는지 — Android WebView는 키보드가 열리면 창 높이를 줄인다(adjustResize, 실기기에서 832 → 473).
 * 기준은 같은 폭에서 가장 컸던 높이. 3/4 아래로 줄면 열린 것으로 본다(키보드가 열리면 하단 탭을 숨긴다 — 2026-12-22 실기기에서
 * 탭 막대가 키보드 바로 위로 올라와 입력 화면을 좁혔다).
 */
export function keyboardOpen(height: number, baseline: number): boolean {
  return baseline > 0 && height < baseline * 0.75;
}

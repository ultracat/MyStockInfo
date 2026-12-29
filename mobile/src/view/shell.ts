import type { CredentialStatus } from '@frontend/types';

// 모바일 앱 셸 계산 — 하단 탭(라우터 없이 상태로 전환, 데스크톱 App.tsx와 같음)·첫 탭·Android 뒤로 가기 결정.

export type MobileTab = 'overview' | 'holdings' | 'dividends' | 'settings';

/** 하단 탭 순서(왼쪽부터). */
export const TAB_ORDER: readonly MobileTab[] = ['overview', 'holdings', 'dividends', 'settings'];

export const TAB_LABELS: Record<MobileTab, string> = { overview: '대시보드', holdings: '보유', dividends: '배당', settings: '설정' };

/** 보유 탭 안의 칸 — 매매내역·관심종목은 하단 탭을 늘리지 않고 여기에 둔다(작은 폰에서 여섯 탭은 좁다). */
export type HoldingsSegment = 'holdings' | 'trades' | 'watchlist';

export const SEGMENT_ORDER: readonly HoldingsSegment[] = ['holdings', 'trades', 'watchlist'];

export const SEGMENT_LABELS: Record<HoldingsSegment, string> = { holdings: '보유종목', trades: '매매내역', watchlist: '관심종목' };

/** 스크롤 위치를 적어 두는 단위 — 보유 탭은 칸마다 따로. */
export function scrollKey(tab: MobileTab, segment: HoldingsSegment): string {
  return tab === 'holdings' ? `holdings:${segment}` : tab;
}

/** 키를 넣은(연결됨) 증권사 수 — 상태를 못 받았으면 0. */
export function configuredCount(status: CredentialStatus | null): number {
  return status ? Object.values(status).filter(Boolean).length : 0;
}

/**
 * 첫 탭 — 키를 넣은 증권사가 있거나, 키가 없어도 시트에서 받아 둔 데이터로 대시보드에 보일 증권사가 있으면(`shownBrokers` — 바깥
 * `useKeyedBrokers`와 같은 `keyedBrokers` 결과: 키 없는 API 증권사의 PC 행, 로컬 행이 있는 CSV 전용) 대시보드. 보일 증권사는 없지만 받은 배당
 * 기록이 있으면 배당(대시보드는 "키를 넣어 주세요"만 보인다). 정말 보일 것이 없을 때만 설정(2026-12-22 에뮬레이터: 키 없이 시트만 연결한 폰이 설정부터 열렸다).
 */
export function initialTab(configured: number, sheet: { shownBrokers: number; records: number } = { shownBrokers: 0, records: 0 }): MobileTab {
  if (configured > 0 || sheet.shownBrokers > 0) return 'overview';
  return sheet.records > 0 ? 'dividends' : 'settings';
}

export type BackAction = 'closeForm' | 'toHoldingsList' | 'toOverview' | 'minimize';

/**
 * Android 뒤로 가기 — 보이는 설정 화면의 키 입력 폼이 열려 있으면 닫고, 보유 탭의 매매내역·관심종목이면 보유종목으로, 대시보드가 아니면 대시보드로, 대시보드면 앱 최소화.
 * `settingsFormOpen`은 설정 탭이 숨어 있어도 참일 수 있다(한 번 연 탭은 숨겨 둔다) — 그땐 보이지 않는 폼을 닫지 않는다.
 */
export function backAction(tab: MobileTab, settingsFormOpen: boolean, segment: HoldingsSegment = 'holdings'): BackAction {
  if (tab === 'settings' && settingsFormOpen) return 'closeForm';
  if (tab === 'holdings' && segment !== 'holdings') return 'toHoldingsList';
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

/** 눌러도 글자 입력(키보드)이 뜨지 않는 input 종류. `select`는 iOS에서 키보드 대신 메뉴가 뜬다. */
const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);

/**
 * 글자를 입력 중인 요소인지(iOS). iOS WKWebView는 키보드가 떠도 창 높이를 줄이지 않고, 하드웨어 키보드면 입력 보조 막대만 떠서
 * 높이 변화로는 알 수 없다 — 그래서 포커스로 판단한다.
 */
export function isTextEntry(tagName: string, type = '', blocked = false): boolean {
  if (blocked) return false;
  const tag = tagName.toLowerCase();
  return tag === 'textarea' || (tag === 'input' && !NON_TEXT_INPUTS.has(type.toLowerCase()));
}

/** 키보드·보조 막대가 화면 아래를 가린 높이(px) — 배치 높이와 보이는 높이(`visualViewport.height`)의 차. */
export function keyboardInset(layoutHeight: number, visibleHeight: number): number {
  return Math.max(0, Math.round(layoutHeight - visibleHeight));
}

type Span = { top: number; bottom: number };

/** 입력칸을 보이는 영역 가운데로 옮기려면 더할 scrollTop. 가운데에 두어야 바로 아래 저장 버튼도 보인다. */
export function centerScrollDelta(field: Span, visible: Span): number {
  return Math.round((field.top + field.bottom) / 2 - (visible.top + visible.bottom) / 2);
}

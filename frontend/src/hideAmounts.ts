import { useSyncExternalStore } from 'react';
import { isHidingAmounts, setHideAmounts, subscribeHideAmounts } from './format';

// 금액 가리기 — 켜짐/꺼짐 상태의 저장·복원과 React 연결. 가리는 일 자체는 format.ts의 포맷터가 한다.
//
// 저장은 localStorage(줌 배율 useZoom.ts와 같은 곳 — 데스크톱은 Electron userData, 휴대폰은 앱 데이터 안 WebView 저장소).
// 동기라서 첫 화면을 그리기 전에 복원된다 — 비동기 저장소였다면 가려 둔 금액이 시작할 때 잠깐 보인다.
//
// ⚠ 화면은 포맷터를 훅 없이 부르고 결과 글자를 useMemo에 넣어 두기도 한다 — 상태만 바꿔서는 이미 그린 글자가 남는다.
// 그래서 셸(데스크톱 App.tsx · 모바일 Shell.tsx)이 `key`에 이 값을 넣어 **화면을 통째로 다시 만든다**(그 화면은 데이터를 다시 받는다).

export const HIDE_AMOUNTS_KEY = 'mystock.hideAmounts';

/** 저장 값 읽기 — '1'만 켜짐. 없거나 다른 값이면 꺼짐. */
export function parseHideAmounts(raw: string | null): boolean {
  return raw === '1';
}

type MinimalStorage = Pick<Storage, 'getItem' | 'setItem'>;

function storage(): MinimalStorage | null {
  // localStorage는 접근 자체가 throw할 수 있다(스토리지가 막힌 환경) — 못 쓰면 저장만 안 되고 토글은 동작한다.
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function reflectToDocument(hide: boolean): void {
  // 입력칸은 포맷터를 거치지 않는다 — CSS가 이 클래스를 보고 숫자 입력칸을 점으로 가린다(styles.css · mobile.css `.hide-amounts`).
  if (typeof document !== 'undefined') document.documentElement.classList.toggle('hide-amounts', hide);
}

/** 앱을 그리기 전에 한 번 — 저장해 둔 상태를 포맷터에 적용한다. */
export function restoreHideAmounts(store: MinimalStorage | null = storage()): boolean {
  let hide = false;
  try {
    hide = parseHideAmounts(store?.getItem(HIDE_AMOUNTS_KEY) ?? null);
  } catch {
    hide = false;
  }
  setHideAmounts(hide);
  reflectToDocument(hide);
  return hide;
}

/** 켜고 끄기 — 포맷터에 적용하고 저장한다. 바뀐 값을 돌려준다. */
export function toggleHideAmounts(store: MinimalStorage | null = storage()): boolean {
  const next = !isHidingAmounts();
  setHideAmounts(next);
  reflectToDocument(next);
  try {
    store?.setItem(HIDE_AMOUNTS_KEY, next ? '1' : '0');
  } catch {
    // 저장 실패는 조용히 — 이번 실행 동안은 그대로 동작한다.
  }
  return next;
}

/** 단축키 — ⌘⇧H(macOS) / Ctrl+Shift+H. ⌘H(앱 숨기기)·⌘K(종목 검색)와 겹치지 않는다. */
export function isHideAmountsShortcut(e: { metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; key: string }): boolean {
  return (e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'h';
}

/** 지금 가리는 중인지 — 바뀌면 다시 그린다. */
export function useHideAmounts(): boolean {
  return useSyncExternalStore(subscribeHideAmounts, isHidingAmounts, isHidingAmounts);
}

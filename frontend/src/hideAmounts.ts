import { useMemo, useState, useSyncExternalStore, type DependencyList } from 'react';
import { AMOUNT_MASK, isHidingAmounts, setHideAmounts, subscribeHideAmounts } from './format';

// 금액 가리기 — 켜짐/꺼짐 상태의 저장·복원과 React 연결. 가리는 일 자체는 format.ts의 포맷터가 한다.
//
// 저장은 localStorage(줌 배율 useZoom.ts와 같은 곳 — 데스크톱은 Electron userData, 휴대폰은 앱 데이터 안 WebView 저장소).
// 동기라서 첫 화면을 그리기 전에 복원된다 — 비동기 저장소였다면 가려 둔 금액이 시작할 때 잠깐 보인다.
//
// ⚠ 포맷터는 훅 없이 불리므로 상태가 바뀌어도 저절로 다시 그려지지 않는다. 셸(데스크톱 App.tsx · 모바일 Shell.tsx)이 `useHideAmounts()`로
// 다시 그려 아래로 내려 보내고(화면을 다시 만들지 않는다 — 다시 만들면 증권사를 다시 조회한다), **가려지는 글자를 만들어 넣어 두는 곳은
// `useMemo` 대신 `useAmountMemo`를 쓴다**(켜고 끌 때 다시 만든다). 빠뜨리면 `frontend/test/hideAmounts.test.ts`의 소스 검사가 막는다.
// React.memo로 감싼 부품이 금액을 그리면 그 부품도 `useHideAmounts()`를 불러야 한다(지금은 App의 PageSlot뿐 — prop으로 넘긴다).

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

/**
 * 저장된 금액을 불러와 고치는 입력칸 — 가리는 중이면 고치는 동안(포커스)에만 값이 보인다. CSS(`.hide-amounts input`)가 이미 점으로 가리지만
 * 자릿수는 남으므로 글자까지 바꾼다. `text`는 실제 값이라 저장에는 그것을 쓴다.
 */
export function useMaskedInput(text: string): { value: string; onFocus: () => void; onBlur: () => void } {
  const hiding = useHideAmounts();
  const [focused, setFocused] = useState(false);
  return { value: hiding && !focused && text ? AMOUNT_MASK : text, onFocus: () => setFocused(true), onBlur: () => setFocused(false) };
}

/**
 * 금액·수량 글자를 만들어 넣어 두는 `useMemo` — 금액 가리기를 켜고 끌 때도 다시 만든다.
 * 의존성 검사는 ESLint가 `useMemo`처럼 한다(eslint.config.mjs `additionalHooks`).
 */
export function useAmountMemo<T>(factory: () => T, deps: DependencyList): T {
  const hiding = useHideAmounts();
  // 부르는 쪽 의존성에 켜짐/꺼짐을 덧붙인다 — 부르는 쪽 배열은 ESLint가 검사한다.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(factory, [...deps, hiding]);
}

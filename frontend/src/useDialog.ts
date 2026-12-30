import { useEffect, useRef } from 'react';

// 창(role="dialog") 공용 키보드 동작 — 열면 창 안으로 포커스, Tab은 창 안에서만, Esc로 닫기, 닫으면 연 자리로 포커스를 돌려준다.
// QuickSearch에만 있던 것을 DonutDetailModal과 함께 쓰게 뺐다(2026-12-31).

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])';

/** Tab을 눌렀을 때 갈 칸 — 끝에서 처음으로 돈다. 지금 포커스가 목록 밖(-1)이면 앞으로는 첫 칸, 뒤로는 마지막 칸. */
export function nextFocusIndex(count: number, current: number, backwards: boolean): number {
  if (backwards) return current <= 0 ? count - 1 : current - 1;
  return current < 0 || current === count - 1 ? 0 : current + 1;
}

/**
 * `dialogRef`는 창 상자(`tabIndex={-1}`도 준다 — 창 안 빈 곳을 눌러도 키 입력이 창에 남게), `onKeyDown`은 창을 감싼 요소에.
 * `initialFocus`가 없으면 창 안 첫 칸으로 포커스한다. 키를 처리했으면(한글 조합 중이라 무시할 때도) `onKeyDown`이 true.
 */
export function useDialog({ open, onEscape, initialFocus }: { open: boolean; onEscape: () => void; initialFocus?: React.RefObject<HTMLElement | null> }) {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const returnTo = document.activeElement as HTMLElement | null;
    const timer = setTimeout(() => (initialFocus?.current ?? dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE) ?? dialogRef.current)?.focus(), 0);
    return () => {
      clearTimeout(timer);
      returnTo?.focus?.({ preventScroll: true });
    };
  }, [open, initialFocus]);

  // 포커스가 있던 칸이 사라지면(검색 결과를 눌러 목록이 요약으로 바뀜 등) 포커스가 body로 빠져 Esc가 창에 닿지 않는다 — 창으로 되돌린다.
  useEffect(() => {
    if (open && document.activeElement === document.body) dialogRef.current?.focus({ preventScroll: true });
  });

  const onKeyDown = (e: React.KeyboardEvent): boolean => {
    if (e.nativeEvent.isComposing) return true; // 한글 조합 중의 Esc·Enter·Tab은 입력기의 것이다
    if (e.key === 'Escape') {
      e.preventDefault();
      onEscape();
      return true;
    }
    if (e.key !== 'Tab' || !dialogRef.current) return false;
    // tabIndex -1(검색 결과 줄)은 화살표로 옮기는 칸이라 Tab 순서에서 뺀다.
    const items = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0);
    e.preventDefault();
    if (items.length > 0) items[nextFocusIndex(items.length, items.indexOf(document.activeElement as HTMLElement), e.shiftKey)].focus();
    return true;
  };

  return { dialogRef, onKeyDown };
}

import { useState } from 'react';

/**
 * 접은 사이드바의 메뉴 이름 — 마우스를 올리거나 포커스하면 아이콘 오른쪽에 바로 띄운다(`title`은 Electron에서 안 보인다). 사이드바가 가로 넘침을
 * 자르므로 `position: fixed`로 `.app-shell` 바로 아래에 그린다. 사이드바는 화면 줌 밖이라 `getBoundingClientRect()`를 그대로 써도 맞다.
 */
export function useSidebarTip(enabled: boolean) {
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null);
  const show = (e: React.SyntheticEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
    if (!el) return setTip(null);
    const r = el.getBoundingClientRect();
    setTip({ text: el.dataset.tip!, top: r.top + r.height / 2, left: r.right + 8 });
  };
  const hide = () => setTip(null);
  return {
    navProps: enabled ? { onMouseOver: show, onMouseLeave: hide, onFocus: show, onBlur: hide, onClick: hide, onScroll: hide } : {},
    tip:
      enabled && tip ? (
        <div className="sidebar-tip" aria-hidden="true" style={{ top: tip.top, left: tip.left }}>
          {tip.text}
        </div>
      ) : null,
  };
}

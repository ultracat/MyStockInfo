import { useEffect, useRef, useState, type RefObject } from 'react';
import { usePageActive } from '@frontend/pageActivity';
import { pullDistance, shouldRefreshOnRelease } from './view/dashboard';

// 끌어서 새로고침 — 스크롤은 셸의 `.m-content` 하나가 맡으므로(Shell.tsx) 그 요소에 터치 리스너를 단다. 화면들이 같은 스크롤 요소를 쓰므로
// **보이는 화면일 때만** 단다(숨은 대시보드가 보유 탭에서 당긴 손짓에 반응하면 안 된다 — usePageActive). 판단은 view/dashboard.ts.
// 맨 위에서 시작한 손짓만 센다(목록 중간에서 위로 스크롤하다 맨 위에 닿은 손짓은 아니다).

export function usePullToRefresh(anchor: RefObject<HTMLElement | null>, onRefresh: () => void, refreshing: boolean): number {
  const active = usePageActive();
  const [distance, setDistance] = useState(0);
  const latest = useRef({ onRefresh, refreshing });
  latest.current = { onRefresh, refreshing };

  useEffect(() => {
    const scroller = anchor.current?.closest<HTMLElement>('.m-content');
    if (!active || !scroller) return;
    let startY: number | null = null;
    let dist = 0;
    const onStart = (e: TouchEvent) => {
      startY = scroller.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null;
      dist = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null) return;
      const dy = e.touches[0].clientY - startY;
      if (dy <= 0 || scroller.scrollTop > 0) {
        if (dist !== 0) setDistance((dist = 0));
        return;
      }
      if (e.cancelable) e.preventDefault(); // 당기는 동안 WebView의 끝 넘침 효과·스크롤을 막는다
      dist = pullDistance(dy);
      setDistance(dist);
    };
    const onEnd = () => {
      if (shouldRefreshOnRelease(dist, startY !== null, latest.current.refreshing)) latest.current.onRefresh();
      startY = null;
      dist = 0;
      setDistance(0);
    };
    scroller.addEventListener('touchstart', onStart, { passive: true });
    scroller.addEventListener('touchmove', onMove, { passive: false });
    scroller.addEventListener('touchend', onEnd);
    scroller.addEventListener('touchcancel', onEnd);
    return () => {
      scroller.removeEventListener('touchstart', onStart);
      scroller.removeEventListener('touchmove', onMove);
      scroller.removeEventListener('touchend', onEnd);
      scroller.removeEventListener('touchcancel', onEnd);
    };
  }, [anchor, active]);

  return distance;
}

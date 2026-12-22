import { useEffect, useRef, useState, type RefObject } from 'react';
import { usePageActive } from '@frontend/pageActivity';
import { pullDistance, pullPhase, shouldRefreshOnRelease, type PullPhase } from './view/dashboard';

// 끌어서 새로고침 — 스크롤은 셸의 `.m-content` 하나가 맡으므로(Shell.tsx) 그 요소에 터치 리스너를 단다. 화면들이 같은 스크롤 요소를 쓰므로
// **보이는 화면일 때만** 단다(숨은 대시보드가 보유 탭에서 당긴 손짓에 반응하면 안 된다 — usePageActive). 판단은 view/dashboard.ts.
// 맨 위에서 시작한 손짓만 센다. 받는 중(`busy` — 첫 불러오기·새로고침)에는 손짓을 받지 않는다("놓으면 새로고침"이 뜨면 안 된다).
// 성능: 당긴 거리는 React 상태가 아니라 표시기 요소의 높이를 직접 바꾼다 — 손가락이 움직일 때마다 대시보드 전체를 다시 그리지 않게.
// 상태는 단계(pulling·ready)가 바뀔 때만, 그리고 표시기를 쓰는 작은 컴포넌트(PullIndicator) 안에서만 바뀐다.

export function usePullToRefresh(
  indicator: RefObject<HTMLElement | null>,
  onRefresh: () => void,
  busy: boolean,
): { phase: PullPhase; pulledRefresh: boolean } {
  const active = usePageActive();
  const [phase, setPhase] = useState<PullPhase>('idle');
  /** 이번 새로고침이 끌어서 시작됐는지 — [새로고침] 버튼으로 시작한 것은 표시기를 펼치지 않는다. */
  const [pulledRefresh, setPulledRefresh] = useState(false);
  const latest = useRef({ onRefresh, busy });
  latest.current = { onRefresh, busy };

  useEffect(() => {
    if (!busy) setPulledRefresh(false);
  }, [busy]);

  useEffect(() => {
    const el = indicator.current;
    const scroller = el?.closest<HTMLElement>('.m-content');
    if (!active || !el || !scroller) return;
    let startY: number | null = null;
    let dist = 0;
    let shown: PullPhase = 'idle';
    const show = (d: number) => {
      dist = d;
      el.style.height = `${d}px`;
      const next = pullPhase(d, false);
      if (next !== shown) setPhase((shown = next));
    };
    const onStart = (e: TouchEvent) => {
      startY = !latest.current.busy && scroller.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null;
      dist = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null) return;
      const dy = e.touches[0].clientY - startY;
      if (dy <= 0 || scroller.scrollTop > 0) {
        if (dist !== 0) show(0);
        return;
      }
      if (e.cancelable) e.preventDefault(); // 당기는 동안 WebView의 끝 넘침 효과·스크롤을 막는다
      show(pullDistance(dy));
    };
    const onEnd = () => {
      if (shouldRefreshOnRelease(dist, startY !== null, latest.current.busy)) {
        setPulledRefresh(true);
        latest.current.onRefresh();
      }
      startY = null;
      el.style.height = '';
      dist = 0;
      if (shown !== 'idle') setPhase((shown = 'idle'));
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
      // 끌던 중 화면이 숨으면 touchend를 못 받는다 — 돌아왔을 때 반쯤 열린 표시기가 남지 않게 접는다.
      el.style.height = '';
      if (shown !== 'idle') setPhase('idle');
    };
  }, [indicator, active]);

  return { phase: pulledRefresh && busy ? 'refreshing' : phase, pulledRefresh };
}

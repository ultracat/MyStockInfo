import { useRef } from 'react';
import { usePullToRefresh } from '../usePullToRefresh';

/**
 * 끌어서 새로고침 표시기 — 당기는 상태는 이 작은 컴포넌트 안에만 둔다(손가락이 움직일 때마다 화면 전체를 다시 그리지 않게; 높이는
 * usePullToRefresh가 요소에 직접 쓴다). [새로고침] 버튼으로 시작한 새로고침에는 펼치지 않는다.
 */
export function PullIndicator({ onRefresh, busy }: { onRefresh: () => Promise<void>; busy: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const { phase } = usePullToRefresh(ref, () => void onRefresh(), busy);
  return (
    <div ref={ref} className={`m-pull m-pull-${phase}`} aria-live="polite">
      {phase === 'pulling' && '당겨서 새로고침'}
      {phase === 'ready' && '놓으면 새로고침'}
      {phase === 'refreshing' && '새로고침 중…'}
    </div>
  );
}

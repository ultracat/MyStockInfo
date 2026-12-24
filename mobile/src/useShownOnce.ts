import { useRef } from 'react';
import { usePageActive } from '@frontend/pageActivity';

/**
 * `ready`가 된 뒤 한 번이라도 보였는가 — 증권사를 조회하는 화면을 **처음** 띄울 때 쓴다. 화면은 띄우는 순간 조회하므로, 불러오는 사이 앱이 뒤로 가거나
 * 잠겼으면(숨은 채 떠 있다 — LockGate.tsx) 다시 보일 때까지 미룬다. 한 번 참이면 계속 참이라 떠 있는 화면을 내리지 않는다.
 */
export function useShownOnce(ready: boolean): boolean {
  const active = usePageActive();
  const shown = useRef(false);
  if (active && ready) shown.current = true;
  return shown.current;
}

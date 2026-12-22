import { useEffect, useRef } from 'react';
import { usePageActive } from '@frontend/pageActivity';
import { onSheetApplied } from './sheets/sheetEvents';

/** 시트 반영이 끝나면 `fn` — 보이는 화면일 때만(숨은 화면은 markDataChanged로 다음에 보일 때 갱신한다). */
export function useSheetApplied(fn: () => void): void {
  const active = usePageActive();
  const ref = useRef({ fn, active });
  ref.current = { fn, active };
  useEffect(
    () =>
      onSheetApplied(() => {
        if (ref.current.active) ref.current.fn();
      }),
    [],
  );
}

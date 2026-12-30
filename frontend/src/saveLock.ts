import { useCallback, useRef, useState } from 'react';

/** 한 번에 하나만 돈다 — 도는 중에 다시 부르면 아무것도 하지 않는다(버튼이 잠기기 전에 들어온 두 번째 클릭까지 막는다). */
export function createLock(): (fn: () => Promise<void>) => Promise<void> {
  let busy = false;
  return async (fn) => {
    if (busy) return;
    busy = true;
    try {
      await fn();
    } finally {
      busy = false;
    }
  };
}

/** 추가·저장 폼용 — `saving`으로 버튼을 잠그고 `run`으로 저장을 감싼다. 두 번 누르면 두 건이 되는 저장에 쓴다. */
export function useSaveLock(): { saving: boolean; run: (fn: () => Promise<void>) => Promise<void> } {
  const [saving, setSaving] = useState(false);
  const lock = useRef(createLock());
  const run = useCallback(
    (fn: () => Promise<void>) =>
      lock.current(async () => {
        setSaving(true);
        try {
          await fn();
        } finally {
          setSaving(false);
        }
      }),
    []
  );
  return { saving, run };
}

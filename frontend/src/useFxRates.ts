import { useCallback, useEffect, useRef, useState } from 'react';
import { effectiveRate } from './fx';
import { loadUsdKrwRates } from './fxLoader';
import { RESUME_REFRESH_MS, useResumeRefresh } from './pageActivity';

/**
 * 화면이 쓰는 달러 환율(배당금·매매내역·실현손익 공용) — 처음 한 번 받고 다시 보일 때 또 받는다.
 * 그래야 설정에서 수동 환율을 바꾼 뒤 열려 있던 화면도 모두 같은 환율로 계산한다(예전엔 처음 받은 값을 계속 썼다).
 */
export function useFxRates(): number | null {
  return useFxRatesState().rate;
}

/** `settled`는 첫 조회가 끝났는지 — 받는 중인 null과 못 받은 null을 가른다. */
export function useFxRatesState(): { rate: number | null; settled: boolean } {
  const [manual, setManual] = useState<number | null>(null);
  const [live, setLive] = useState<number | null>(null);
  const [settled, setSettled] = useState(false);
  const last = useRef(0);
  const load = useCallback(async () => {
    const id = ++last.current;
    // 수동·실시간을 동시에 받는다(fxLoader.ts) — 실패해도 던지지 않고 null. 규칙은 fx.ts의 effectiveRate.
    const rates = await loadUsdKrwRates();
    if (id !== last.current) return; // 더 나중에 시작한 받기가 있다
    setManual(rates.manual);
    if (rates.live !== null) setLive(rates.live);
    setSettled(true);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useResumeRefresh(load, RESUME_REFRESH_MS);
  return { rate: effectiveRate(manual, live), settled };
}

import { useEffect, useState } from 'react';
import { api } from '../../api';
import type { FlatHolding, SectorWeights } from '../../calc/overview';
import type { useWhenActive } from '../../pageActivity';

/**
 * 보유 종목의 섹터 배분 — 대시보드 "섹터 비중"과 분석 "포트폴리오 점검"이 쓴다.
 * 종목 → 토스 대분류 섹터는 백엔드가 하루 한 번 만들어 둔다(첫 호출은 수십 초 — 화면을 막지 않고 따로 받는다).
 * 백엔드가 종목마다 섹터 배분(weights, 합 1)을 준다: 보통주는 토스 섹터(여러 섹터면 균등), 우선주는 보통주 섹터,
 * 국내 ETF는 한투 구성종목(상위 30)으로 쪼개고, 그게 안 되면 토스 ETF 섹터 분류. 못 나눈 몫은 "분류 안 됨".
 */
export function useSectorWeights(holdings: FlatHolding[], whenActive: ReturnType<typeof useWhenActive>) {
  /** null = 받는 중. 분류표를 받지 못했으면 빈 객체이고 `available`이 false다. */
  const [weights, setWeights] = useState<SectorWeights | null>(null);
  const [available, setAvailable] = useState(false);
  const [sources, setSources] = useState<Record<string, string>>({});
  const [etfPending, setEtfPending] = useState(false);
  const symbolsKey = [...new Set(holdings.map((h) => h.symbol))].sort().join(',');
  useEffect(() => {
    if (!symbolsKey) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setWeights(null);
    setAvailable(false);
    // 토스 ETF 분류표는 백엔드가 백그라운드로 만든다(첫 생성 약 2분) — 만드는 중이면 30초마다 최대 6번 다시 받는다.
    const load = (attempt: number) =>
      api
        .getSectors(symbolsKey.split(','))
        .then((r) => {
          if (cancelled) return;
          setWeights(r.date ? (r.weights ?? {}) : {});
          setAvailable(!!r.date);
          setSources(r.sources ?? {});
          setEtfPending(!!r.etfPending && attempt < 6);
          if (r.etfPending && attempt < 6)
            timer = setTimeout(() => whenActive('sectors', () => !cancelled && void load(attempt + 1)), 30_000); // 숨겨진 동안은 미룸
        })
        .catch(() => {
          if (cancelled) return;
          setWeights((prev) => prev ?? {});
          setEtfPending(false);
        });
    void load(0);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbolsKey]);
  return { weights, available, sources, etfPending };
}

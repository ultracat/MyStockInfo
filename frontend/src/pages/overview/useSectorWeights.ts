import { useMemo } from 'react';
import { api } from '../../api';
import type { FlatHolding, SectorWeights } from '../../calc/overview';
import { localToday } from '../../format';
import { createFreshStore, expireOnCredentialChange, symbolsKey, useFresh, type FreshEntry } from '../../freshStore';

type SectorReply = Awaited<ReturnType<typeof api.getSectors>>;
/** loading = 받는 중(어제 받은 표만 있는 때 포함). */
export type SectorProblem = 'loading' | 'no-key' | 'failed';

/** 토스 ETF 분류표는 백엔드가 백그라운드로 만든다(첫 생성 약 2분) — 만드는 중이면 30초마다 최대 6번 다시 받는다. */
const MAX_POLLS = 6;
export const sectorStore = createFreshStore<SectorReply>({
  fetch: (key) => api.getSectors(key.split(',')),
  incomplete: (r) => r.tossKey && !r.date,
  pollMs: (r, polls) => (r.etfPending && polls < MAX_POLLS ? 30_000 : null),
});
expireOnCredentialChange(sectorStore);

export interface SectorState {
  /** null = 받는 중. 분류표를 받지 못했으면 빈 객체다. */
  weights: SectorWeights | null;
  sources: Record<string, string>;
  /** 국내 ETF의 구성 종목 중 주식으로 확인된 코드. */
  stockComponents: string[];
  etfPending: boolean;
  /** 오늘 받은 분류표가 없는 까닭 — 있으면 null. 도넛은 앞서 받은 표를 그대로 그리지만 점검은 "확인할 수 없음"으로 둔다. */
  problem: SectorProblem | null;
  /** 백엔드가 오늘 표를 만들지 못해 예전 표를 줬으면 그 표의 날짜. */
  oldDate: string | null;
  /** 한국투자증권 키가 있는가 — 아직 모르면 null. */
  kisKey: boolean | null;
}

export function sectorStateOf(entry: FreshEntry<SectorReply> | undefined, today: string): SectorState {
  const r = entry?.value;
  const isToday = entry?.day === today;
  if (!r) return { weights: entry?.error ? {} : null, sources: {}, stockComponents: [], etfPending: false, problem: entry?.error ? 'failed' : 'loading', oldDate: null, kisKey: null };
  return {
    weights: r.date ? (r.weights ?? {}) : {},
    sources: r.sources ?? {},
    stockComponents: r.stockComponents ?? [],
    etfPending: !!r.etfPending && !entry!.error && entry!.polls > 0,
    problem: !isToday ? (entry!.error ? 'failed' : 'loading') : !r.tossKey ? 'no-key' : !r.date ? 'failed' : null,
    oldDate: r.date && r.date !== today ? r.date : null,
    kisKey: r.kisKey,
  };
}

/**
 * 보유 종목의 섹터 배분 — 대시보드 "섹터 비중"과 분석 "포트폴리오 점검"이 쓴다(freshStore로 나눠 쓰고 30분마다 다시 받는다).
 * 종목 → 토스 대분류 섹터는 백엔드가 하루 한 번 만들어 둔다(첫 호출은 수십 초 — 화면을 막지 않고 따로 받는다).
 * 백엔드가 종목마다 섹터 배분(weights, 합 1)을 준다: 보통주는 토스 섹터(여러 섹터면 균등), 우선주는 보통주 섹터,
 * 국내 ETF는 한투 구성종목(상위 30)으로 쪼개고, 그게 안 되면 토스 ETF 섹터 분류. 못 나눈 몫은 "분류 안 됨".
 */
export function useSectorWeights(holdings: FlatHolding[]): SectorState {
  const entry = useFresh(sectorStore, symbolsKey(holdings.map((h) => h.symbol)));
  const today = localToday();
  return useMemo(() => sectorStateOf(entry, today), [entry, today]);
}

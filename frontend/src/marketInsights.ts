import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { createFreshStore, expireOnCredentialChange, symbolsKey, useFresh, type FreshEntry } from './freshStore';
import { usePageActive, useResumeRefresh } from './pageActivity';
import type { WarningCheck } from './calc/portfolioCheck';
import type { ActiveWarning, MarketSession, MarketStatus } from './types';

// 토스 시장 정보 보조 기능의 화면 쪽 공용 훅(백엔드 src/marketInsights.ts와 짝). 토스 미연동·실패면 빈 값이라
// 쓰는 화면은 이 정보가 없을 때도 예전처럼 동작해야 한다.

type WarningReply = Awaited<ReturnType<typeof api.getStockWarnings>>;

export const warningStore = createFreshStore<WarningReply>({
  fetch: (key) => api.getStockWarnings(key.split(',')),
  incomplete: (r, key) => r.tossKey && r.checked < key.split(',').length,
});
expireOnCredentialChange(warningStore);

const NO_WARNINGS: Record<string, ActiveWarning[]> = {};

/** 종목들의 활성 매수 유의사항(정리매매·투자경고·VI 등) 배지 — 실패하거나 새 목록을 받는 동안은 앞서 받은 것을 그대로 보인다. */
export function useStockWarnings(symbols: string[]): Record<string, ActiveWarning[]> {
  const key = symbolsKey(symbols);
  const value = useFresh(warningStore, key)?.value?.bySymbol;
  const last = useRef(NO_WARNINGS);
  if (value) last.current = value;
  return key ? (value ?? last.current) : NO_WARNINGS;
}

/** 점검용 — 오늘 받은 것만 믿는다. 받는 중이면 null. */
export function warningCheckOf(entry: FreshEntry<WarningReply> | undefined, isToday: boolean): WarningCheck | null {
  if (!entry) return null;
  if (entry.error) return { bySymbol: {}, checked: 0, problem: 'failed' };
  if (!entry.value || !isToday) return null;
  const { bySymbol, checked, tossKey } = entry.value;
  return { bySymbol, checked, problem: tossKey ? null : 'no-key' };
}

export function useWarningCheck(symbols: string[]): WarningCheck | null {
  const entry = useFresh(warningStore, symbolsKey(symbols));
  const isToday = !!entry && warningStore.isToday(entry);
  return useMemo(() => warningCheckOf(entry, isToday), [entry, isToday]);
}

/** 국내·미국 장 상태 — 10분마다 다시 묻는다(세션 경계를 놓치지 않게). */
export function useMarketStatus(): { kr: MarketStatus | null; us: MarketStatus | null } {
  const [status, setStatus] = useState<{ kr: MarketStatus | null; us: MarketStatus | null }>({ kr: null, us: null });
  const active = usePageActive();
  const activeRef = useRef(active);
  activeRef.current = active;
  useResumeRefresh(() => api.getMarketStatus().then(setStatus).catch(() => {}), 60_000);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .getMarketStatus()
        .then((s) => !cancelled && setStatus(s))
        .catch(() => {});
    void load();
    // 숨겨진 화면(pageActivity.tsx)에서는 건너뛴다 — 다시 보일 때 아래 effect가 한 번 받는다.
    const t = setInterval(() => activeRef.current && load(), 10 * 60_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);
  return status;
}

const SESSION_LABEL: Record<MarketSession, string> = {
  day: '데이마켓',
  pre: '프리마켓',
  regular: '정규장',
  after: '애프터마켓',
  closed: '장 마감',
};

export function describeMarket(name: string, s: MarketStatus | null): string | null {
  if (!s) return null;
  if (s.session === 'closed' && s.holidayToday) return `${name} 휴장`;
  return `${name} ${SESSION_LABEL[s.session]}`;
}

/** 시세가 움직일 수 있는 세션이 하나라도 열려 있나 — 둘 다 모르면(토스 미연동) true로 둬서 예전처럼 새로고침한다. */
export function anyMarketOpen(status: { kr: MarketStatus | null; us: MarketStatus | null }): boolean {
  if (!status.kr && !status.us) return true;
  return [status.kr, status.us].some((s) => s && s.session !== 'closed');
}

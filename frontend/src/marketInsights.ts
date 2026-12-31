import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { usePageActive, useResumeRefresh } from './pageActivity';
import type { ActiveWarning, MarketSession, MarketStatus } from './types';

// 토스 시장 정보 보조 기능의 화면 쪽 공용 훅(백엔드 src/marketInsights.ts와 짝). 토스 미연동·실패면 빈 값이라
// 쓰는 화면은 이 정보가 없을 때도 예전처럼 동작해야 한다.

export interface WarningCheck {
  bySymbol: Record<string, ActiveWarning[]>;
  /** 확인한 종목 수 — 물은 수보다 적으면 나머지는 "없음"이 아니라 모르는 것이다(토스 미연동이면 0). */
  checked: number;
}
const NOTHING_CHECKED: WarningCheck = { bySymbol: {}, checked: 0 };

/** 종목 목록이 바뀔 때만 다시 묻는다(백엔드가 30분 캐시). `value`는 `forKey` 목록으로 받은 것 — 새 목록을 받는 동안은 앞 목록의 것이다. */
function useWarnings(symbols: string[]): { key: string; forKey: string | null; value: WarningCheck } {
  const [check, setCheck] = useState<{ key: string; value: WarningCheck } | null>(null);
  const key = [...new Set(symbols)].sort().join(',');
  useEffect(() => {
    if (!key) {
      setCheck(null);
      return;
    }
    let cancelled = false;
    api
      .getStockWarnings(key.split(','))
      .then((r) => !cancelled && setCheck({ key, value: r }))
      // 실패하면 앞서 받은 배지는 두고 '확인 못 함'으로
      .catch(() => !cancelled && setCheck((prev) => ({ key, value: { bySymbol: prev?.value.bySymbol ?? {}, checked: 0 } })));
    return () => {
      cancelled = true;
    };
  }, [key]);
  return { key, forKey: check?.key ?? null, value: check?.value ?? NOTHING_CHECKED };
}

/** 종목들의 활성 매수 유의사항(정리매매·투자경고·VI 등). */
export function useStockWarnings(symbols: string[]): Record<string, ActiveWarning[]> {
  return useWarnings(symbols).value.bySymbol;
}

/** 위와 같되 확인한 종목 수까지 — 이 목록을 다 받기 전에는 null. */
export function useWarningCheck(symbols: string[]): WarningCheck | null {
  const { key, forKey, value } = useWarnings(symbols);
  return forKey === key ? value : null;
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

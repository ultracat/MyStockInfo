// 관심종목 목록 표 정렬(순수 함수, 테스트: frontend/test/sort.test.ts) — 2026-11-20.
import { formatPriceIn, formatRatePct } from '../format';
import { sortByText, sortByValue } from './sort';

export type WatchSortKey = 'added' | 'name' | 'change' | 'target';

interface WatchRow {
  symbol: string;
  name: string;
  lastPrice: number | null;
  changeRate?: number | null;
}
interface Target {
  above: number | null;
  below: number | null;
}

/** 가장 가까운 목표가와 거기까지 남은 비율(0 이하 = 이미 닿음). 목표가 없거나 가격을 모르면 null. */
export function nearestTarget(price: number | null, t: Target | undefined): { target: number; gap: number } | null {
  if (price === null || price <= 0 || !t) return null;
  const above = t.above !== null ? { target: t.above, gap: (t.above - price) / price } : null;
  const below = t.below !== null ? { target: t.below, gap: (price - t.below) / price } : null;
  return above && below ? (below.gap < above.gap ? below : above) : (above ?? below);
}

export function targetGap(price: number | null, t: Target | undefined): number | null {
  return nearestTarget(price, t)?.gap ?? null;
}

/** "8.47% 남음" — 목표가 둘이면 어느 쪽까지인지 "200,000원까지 8.47% 남음". 목표가 없거나 가격을 모르면 null. */
export function targetGapText(price: number | null, t: Target | undefined, currency: string | null): string | null {
  const n = nearestTarget(price, t);
  if (!n || !t) return null;
  const which = t.above !== null && t.below !== null ? `${formatPriceIn(n.target, currency)}까지 ` : '';
  return `${which}${formatRatePct(n.gap, false)} 남음`;
}

/** 'added'는 등록 순서 그대로(기본). 목표가는 "가장 가까운 목표까지 남은 %"가 작은 순서가 기본이라 asc로 부른다. */
export function sortWatchRows<T extends WatchRow>(rows: T[], key: WatchSortKey, asc: boolean, targetOf: (symbol: string) => Target | undefined): T[] {
  switch (key) {
    case 'name':
      return sortByText(rows, (r) => r.name || r.symbol, asc);
    case 'change':
      return sortByValue(rows, (r) => r.changeRate ?? null, asc);
    case 'target':
      return sortByValue(rows, (r) => targetGap(r.lastPrice, targetOf(r.symbol)), asc);
    case 'added':
    default:
      return rows;
  }
}

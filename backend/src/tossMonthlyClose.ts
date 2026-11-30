import {
  fetchTossLatestMonthlyCloses,
  fetchTossMonthlyClosesBack,
  monthsAgo,
  toMonthlyList,
  type MonthlyClosePrice,
  type MonthlyCloseMap,
} from '../brokers/src/toss/tossMonthlyClose';
import { isTossConfigured } from '../brokers/src/toss/tossAccount';
import type { FetchOpts } from '../brokers/src/types';
import { getCachedCloses, setCachedCloses, type CachedSymbolCloses } from './db/monthlyCloseCache';

export type { MonthlyClosePrice };

/**
 * 종목 하나의 최근 `months`개월치 "월별 종가"(그 달의 마지막 거래일 종가). 실패해도(토스 미연동,
 * 상장폐지/오타 등으로 종목을 못 찾음, 네트워크 오류) 예외를 던지지 않고 빈
 * 배열을 준다 — 호출부(Overview.tsx)가 그 종목/그 달은 오늘 현재가로 대체하는
 * fallback을 이미 갖고 있어서, 여기서 막을 이유가 없다.
 *
 * 일봉 조회·월말 고르기는 증권사 모듈(brokers/src/toss/tossMonthlyClose.ts)이 하고, 여기는 **확정된 달을 디스크에 영구 캐시**한다
 * (`db/monthlyCloseCache.ts`) — 캐시가 요청 범위를 이미 덮고 있으면 최신 일봉 한 페이지(이번 달·지난달 포함, 약
 * 9개월치)만 받아 합친다. "확정"은 지난달보다 이전 달만 친다 — 지난달 마지막
 * 거래일 종가는 한국 시간 1일 새벽(미국장 마감)까지 아직 안 나왔을 수 있어서,
 * 한 달 여유를 둬도 최신 페이지 하나에 항상 들어가므로 추가 비용이 없다.
 */
export async function fetchTossMonthlyClosePrices(
  symbol: string,
  months: number,
  opts: FetchOpts = {}
): Promise<MonthlyClosePrice[]> {
  if (!isTossConfigured()) return [];

  const finalizedBefore = monthsAgo(1); // 이 달 "미만"만 확정으로 취급
  const requiredFrom = monthsAgo(months);
  let cached: CachedSymbolCloses | null = null;
  try {
    cached = getCachedCloses(symbol);
  } catch (err) {
    console.error(`[toss] 월별 종가 캐시 읽기 실패 (${symbol}):`, err);
  }

  try {
    if (cached && cached.coveredFrom <= requiredFrom) {
      const latest = await fetchTossLatestMonthlyCloses(symbol, opts);
      const merged = new Map<string, { closePrice: number; currency: string }>(Object.entries(cached.months));
      for (const [month, c] of latest) merged.set(month, c);
      return toMonthlyList(merged);
    }

    const { byMonth, reachedStart }: { byMonth: MonthlyCloseMap; reachedStart: boolean } = await fetchTossMonthlyClosesBack(symbol, months, opts);

    if (byMonth.size > 0) {
      const finalized: CachedSymbolCloses['months'] = { ...(cached?.months ?? {}) };
      for (const [month, c] of byMonth) {
        if (month < finalizedBefore) finalized[month] = { closePrice: c.closePrice, currency: c.currency };
      }
      const earliestFetched = [...byMonth.keys()].sort()[0];
      const coveredFrom = reachedStart ? '0000-00' : earliestFetched;
      try {
        setCachedCloses(symbol, { coveredFrom, months: finalized });
      } catch (err) {
        console.error(`[toss] 월별 종가 캐시 저장 실패 (${symbol}):`, err);
      }
    }

    return toMonthlyList(byMonth);
  } catch (err) {
    console.error(`[toss] 월별 종가 조회 실패 (${symbol}):`, err);
    // 최신 페이지 조회만 실패했으면 확정된 달이라도 돌려준다 — 그 달들은 어차피
    // 다시 안 바뀌는 값이라 프론트의 "오늘 현재가로 대체"보다 정확하다.
    return cached ? toMonthlyList(new Map(Object.entries(cached.months))) : [];
  }
}

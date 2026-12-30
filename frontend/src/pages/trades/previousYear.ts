import { formatLocalDate } from '../../format';
import type { BrokerId } from '../../types';

/**
 * 해가 바뀐 뒤 지난해 마지막 거래를 채우는 규칙 — 매매내역은 고른 연도(기본 올해)만 받으므로, 12월에 마지막으로 본 뒤 생긴 거래는
 * 새해에 아무도 받지 않아 "전체" 보기·실현손익·세금에서 조용히 빠졌다(2026-12-31 검토). 부르는 곳은 useTradesData.ts.
 */

/** 이 날(1월 8일) 뒤에 받은 지난해는 더 바뀌지 않는다고 본다 — 미국 12월 31일 체결은 한국 1월 1일 새벽이고, 연휴 뒤에야 올라오는 거래도 있다. */
const SETTLED_MONTH_DAY = '01-08';

export const previousYearOf = (today: string) => Number(today.slice(0, 4)) - 1;

/** 지난해를 다시 받아야 하나 — `lastFetched`는 그 계좌의 **지난해**를 마지막으로 끝까지 받은 날(YYYY-MM-DD, 없으면 null).
 *  1월 8일 전에는 하루 한 번, 그 뒤엔 한 번만. */
export function needsPreviousYear(lastFetched: string | null, today: string): boolean {
  if (lastFetched === null) return true;
  return lastFetched < `${today.slice(0, 4)}-${SETTLED_MONTH_DAY}` && lastFetched !== today;
}

const minusDays = (ymd: string, days: number) =>
  formatLocalDate(new Date(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10) - days));

/** KB 연동 계좌의 지난해 조회 기간 — 저장된 지난해 마지막 거래의 한 달 전부터 연말까지(늦게 올라온 거래 몫의 여유), 없으면 그해 전체.
 *  1년 전체를 매번 받지 않는 이유: KB는 한 페이지만 줘서 넘치면 달마다 나눠 다시 불러야 한다(backend/src/kbTradeHistory.ts). */
export function kbPreviousYearRange(stored: { executedAt: string }[], today: string): { from: string; to: string } {
  const year = previousYearOf(today);
  const start = `${year}-01-01`;
  let last = '';
  for (const t of stored) {
    const day = t.executedAt.slice(0, 10);
    if (day.startsWith(`${year}-`) && day > last) last = day;
  }
  const from = last ? minusDays(last, 31) : start;
  return { from: from < start ? start : from, to: `${year}-12-31` };
}

export interface FetchLog {
  get(broker: BrokerId, accountId: string): string | null;
  set(broker: BrokerId, accountId: string, day: string): void;
}

const STORAGE_KEY = 'mystock.previousYearTrades';

/** 받은 날 기록(localStorage) — 못 쓰는 환경이면 기록만 안 되고, 그만큼 다시 받을 뿐이다. */
export const previousYearLog: FetchLog = {
  get(broker, accountId) {
    const day = readLog()[`${broker}|${accountId}`];
    return typeof day === 'string' ? day : null;
  },
  set(broker, accountId, day) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readLog(), [`${broker}|${accountId}`]: day }));
    } catch {
      // 무시
    }
  },
};

function readLog(): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** API 증권사 계좌마다 지난해를 한 번 받는다 — 호출 제한에 걸리지 않게 **한 계좌씩 차례로**, 한 계좌가 실패한 증권사는 나머지 계좌도
 *  건너뛴다(토큰 무효·호출 초과면 이어 불러도 같다). 실패하거나 일부 시장만 받은 계좌는 기록하지 않아 다음에 다시 받는다. */
export async function fetchPreviousYear(deps: {
  brokers: BrokerId[];
  today: string;
  listAccounts: (broker: BrokerId) => Promise<{ id: string }[]>;
  fetchTrades: (broker: BrokerId, accountId: string, from: string, to: string) => Promise<{ failedMarkets?: string[] }>;
  log: FetchLog;
}): Promise<{ fetched: number; failed: BrokerId[] }> {
  const { brokers, today, log } = deps;
  const year = previousYearOf(today);
  const failed: BrokerId[] = [];
  let fetched = 0;
  for (const broker of brokers) {
    try {
      for (const { id } of await deps.listAccounts(broker)) {
        if (!needsPreviousYear(log.get(broker, id), today)) continue;
        const res = await deps.fetchTrades(broker, id, `${year}-01-01`, `${year}-12-31`);
        fetched += 1;
        if (res.failedMarkets?.length) failed.push(broker);
        else log.set(broker, id, today);
      }
    } catch {
      failed.push(broker);
    }
  }
  return { fetched, failed: [...new Set(failed)] };
}

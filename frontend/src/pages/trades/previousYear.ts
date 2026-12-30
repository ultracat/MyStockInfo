import { subscribeCredentialChange } from '../../brokerSession';
import { formatLocalDate } from '../../format';
import type { BrokerId } from '../../types';

/**
 * 해가 바뀐 뒤 지난해 마지막 거래를 채우는 규칙 — 매매내역은 고른 연도(기본 올해)만 받으므로, 12월에 마지막으로 본 뒤 생긴 거래는
 * 새해에 아무도 받지 않아 "전체" 보기·실현손익·세금에서 조용히 빠졌다(2026-12-31 검토). 부르는 곳은 useTradesData.ts.
 */

/** 이 날(1월 8일)부터 받은 지난해는 더 바뀌지 않는다고 본다 — 미국 12월 31일 체결은 한국 1월 1일 새벽이고, 연휴 뒤에야 올라오는 거래도 있다. */
const SETTLED_MONTH_DAY = '01-08';

export const previousYearOf = (today: string) => Number(today.slice(0, 4)) - 1;

/** 계좌 하나의 지난해를 마지막으로 받은 기록. `complete`가 아니면 일부 시장(미국)만 못 받은 것이고 `partialDays`는 1월 8일부터 센 그런 날의 수다. */
export interface FetchEntry {
  day: string;
  complete: boolean;
  partialDays: number;
}

/** 미국 거래만 계속 못 받는 계좌를 다시 받아 보는 날 수 — 해외 거래를 신청하지 않은 계좌는 늘 실패할 수 있어 끝을 둔다. */
const MAX_PARTIAL_DAYS = 5;

const beforeSettled = (day: string, today: string) => day < `${today.slice(0, 4)}-${SETTLED_MONTH_DAY}`;

/** 지난해를 다시 받아야 하나 — 하루에 한 번을 넘지 않는다. 다 받았으면 1월 8일 뒤 한 번으로 끝, 미국만 못 받았으면 1월 8일부터 5일까지
 *  (그 전엔 어차피 날마다 받으므로 세지 않는다 — 세면 1월 초 장애가 풀려도 다시 받지 않는다). */
export function needsPreviousYear(last: FetchEntry | null, today: string): boolean {
  if (last === null || last.day.slice(0, 4) !== today.slice(0, 4)) return true;
  if (last.day === today) return false;
  return beforeSettled(last.day, today) || (!last.complete && last.partialDays < MAX_PARTIAL_DAYS);
}

/** 지난해를 받아 **저장까지 된** 계좌를 기록한다(직접 연도를 골라 받은 것도). 실패나 저장 실패는 부르지 않는다. */
export function recordPreviousYear(log: FetchLog, broker: BrokerId, accountId: string, today: string, complete: boolean): void {
  const last = log.get(broker, accountId);
  const before = last && last.day.slice(0, 4) === today.slice(0, 4) ? last : null;
  const partialDays = (before?.partialDays ?? 0) + (complete || beforeSettled(today, today) || (before?.day === today && !before.complete) ? 0 : 1);
  log.set(broker, accountId, { day: today, complete, partialDays });
}

/** 이 계좌들의 지난해를 모두 다 받았나 — 안내를 지울 때 쓴다. */
export const previousYearComplete = (log: FetchLog, broker: BrokerId, accountIds: string[], today: string) =>
  accountIds.every((id) => {
    const last = log.get(broker, id);
    return !!last?.complete && last.day.slice(0, 4) === today.slice(0, 4);
  });

/** 미국 거래를 못 받은 채인 증권사 — 마지막 실행 결과가 아니라 기록에서 만든다(같은 날 다시 돌거나 5일을 다 쓰면 받지 않아 결과엔 없다). */
export const previousYearPartial = (log: FetchLog, brokers: BrokerId[], today: string) =>
  brokers.filter((b) => log.list(b).some((e) => !e.complete && e.day.slice(0, 4) === today.slice(0, 4)));

/** KB 지난해 동기화를 이미 했는지 세는 키 — 앱을 켤 때마다 한 번, 1월 8일 전엔 켜 둔 채로도 날마다 한 번. */
export const kbPreviousYearKey = (accountId: string, today: string) =>
  [accountId, previousYearOf(today), ...(beforeSettled(today, today) ? [today] : [])].join('|');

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
  get(broker: BrokerId, accountId: string): FetchEntry | null;
  set(broker: BrokerId, accountId: string, entry: FetchEntry): void;
  list(broker: BrokerId): FetchEntry[];
}

const STORAGE_KEY = 'mystock.previousYearTrades';

/** 받은 날 기록(localStorage) — 못 쓰는 환경이면 기록만 안 되고, 그만큼 다시 받을 뿐이다. */
export const previousYearLog: FetchLog = {
  get(broker, accountId) {
    return toEntry(readLog()[`${broker}|${accountId}`]);
  },
  list(broker) {
    return Object.entries(readLog()).flatMap(([key, value]) => (key.startsWith(`${broker}|`) ? (toEntry(value) ?? []) : []));
  },
  set(broker, accountId, entry) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readLog(), [`${broker}|${accountId}`]: entry }));
    } catch {
      // 무시
    }
  },
};

function toEntry(value: unknown): FetchEntry | null {
  const e = value as Partial<FetchEntry> | null | undefined;
  return e && typeof e.day === 'string' ? { day: e.day, complete: e.complete === true, partialDays: Number(e.partialDays) || 0 } : null;
}

/** 지난해 채우기의 세션 상태 — 화면을 다시 만들어도 되풀이하지 않게 모듈에 둔다. KB는 성공한 `kbPreviousYearKey`(localStorage에 두지 않는
 *  이유: 연동 계좌는 CSV로도, 연도를 골라서도 못 채우니 앱을 켤 때마다 확인한다). API 증권사는 같은 증권사 구성이면 한 시간에 한 번까지만 시작한다.
 *  `generation`은 기록을 버릴 때마다 오른다 — 그 전에 보낸 요청의 결과(다른 로그인의 것일 수 있다)를 기록하지 않게. */
export const kbPreviousYearDone = new Set<string>();
export const previousYearRun = { running: false, startedAt: 0, targets: '', generation: 0 };

/** "받았다"는 기록을 버려 다시 채우게 한다 — 백업을 복원하면(전부, api.ts) 저장된 거래가 옛것으로 돌아가고, 키가 바뀌면(그 증권사, 아래 구독)
 *  다른 로그인의 계좌가 같은 id를 쓸 수 있다(토스 accountSeq). 돌고 있던 채우기는 멈춘다. */
export function clearPreviousYearLog(broker: BrokerId | null = null): void {
  if (broker === null || broker === 'kb') kbPreviousYearDone.clear();
  Object.assign(previousYearRun, { running: false, startedAt: 0, generation: previousYearRun.generation + 1 });
  try {
    const rest = broker === null ? [] : Object.entries(readLog()).filter(([key]) => !key.startsWith(`${broker}|`));
    if (rest.length > 0) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(rest)));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 무시
  }
}
subscribeCredentialChange((c) => clearPreviousYearLog(c.broker));

function readLog(): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** 매매내역 조회 결과 가운데 기록에 필요한 것 — `stored: false`는 받았지만 이 PC에 저장하지 못한 것(routes/trades.ts). */
export interface TradesResult {
  failedMarkets?: string[];
  stored?: false;
}

/** API 증권사 계좌마다 지난해를 받는다 — 호출 제한에 걸리지 않게 **한 계좌씩 차례로**, 조회가 실패한 증권사는 나머지 계좌도
 *  건너뛴다(토큰 무효·호출 초과면 이어 불러도 같다). `failed`는 못 받았거나 저장 못 한 증권사(기록하지 않아 다시 받는다).
 *  미국만 못 받은 증권사는 기록에서 본다(previousYearPartial). `isCurrent`가 거짓이 되면(키 변경·복원) 기록하지 않고 멈춘다. */
export async function fetchPreviousYear(deps: {
  brokers: BrokerId[];
  today: string;
  listAccounts: (broker: BrokerId) => Promise<{ id: string }[]>;
  fetchTrades: (broker: BrokerId, accountId: string, from: string, to: string) => Promise<TradesResult>;
  log: FetchLog;
  isCurrent?: () => boolean;
}): Promise<{ fetched: number; failed: BrokerId[] }> {
  const { brokers, today, log, isCurrent = () => true } = deps;
  const year = previousYearOf(today);
  const failed = new Set<BrokerId>();
  let fetched = 0;
  for (const broker of brokers) {
    try {
      const accounts = await deps.listAccounts(broker);
      for (const { id } of accounts) {
        if (!isCurrent()) return { fetched, failed: [...failed] };
        if (!needsPreviousYear(log.get(broker, id), today)) continue;
        const res = await deps.fetchTrades(broker, id, `${year}-01-01`, `${year}-12-31`);
        if (!isCurrent()) return { fetched, failed: [...failed] };
        if (res.stored === false) {
          failed.add(broker);
          continue;
        }
        fetched += 1;
        recordPreviousYear(log, broker, id, today, !res.failedMarkets?.length);
      }
    } catch {
      failed.add(broker);
    }
    if (!isCurrent()) break;
  }
  return { fetched, failed: [...failed] };
}

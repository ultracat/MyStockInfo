import { addDays, kstMinuteOfDay, kstToday, kstWeekday } from '@ultracat/korea-broker-api/util';
import { getDataDir } from '../paths';
import { JsonStore } from '../jsonStore';
import { listWatchlist } from '../db/watchlist';
import { listCurrentHoldings } from '../upcomingDividends';
import { classifyDisclosure } from './dartClassify';
import { DartApiError, fetchDartPage, type DartErrorKind, type DartListItem } from './dartClient';
import { getDartKey } from './dartKey';

// 내 종목(보유 + 관심)의 새 공시 찾기 — 그날 공시 목록을 통째로 받아 **이 PC에서** 종목코드로 거른다. 알림은 alerts.ts가 띄운다.
// - 평일 7~20시(KST)에 10분마다. 새 공시는 앞쪽에 있으므로 **지난번보다 늘어난 건수만큼 새것을 찾았고** 이미 본 것이 나오면 멈춘다 — 보통 한 쪽.
//   본 번호의 개수와 전체 건수를 견주면 안 된다 — 목록에 중복이 있으면 매번 끝까지 가고, 지워진 것이 있으면 뒤쪽의 새것을 놓친다.
//   접수번호는 접수처(금감원·거래소)마다 번호대가 달라 크기 비교로는 새것을 가릴 수 없어 본 번호를 그대로 적어 둔다(확인하는 날 것만).
//   하나가 지워지고 뒤쪽에 하나가 더해지면 건수가 그대로라 놓친다 → **날이 바뀌면 지난 날을 한 번 끝까지** 읽고 그날은 끝낸다.
// - 앱이 꺼져 있던 날은 최대 4일 전까지 이어서 본다. 처음 켠 날의 공시는 목록에만 넣고 알리지 않는다.
// - 키 오류·한도 초과·점검·연결 실패면 쉬었다 다시 한다(`pausedUntil`). 하루 요청은 DART 한도(보통 2만 건)보다 훨씬 낮은 상한을 따로 둔다.

export const DART_FILINGS_FILE = 'dart-filings.json';
const MAX_DAILY_REQUESTS = 3000;
const CATCH_UP_DAYS = 4;
const MAX_IMPORTANT = 200;
const MAX_OTHER = 100;

export interface DartFiling {
  receiptNo: string;
  /** 내 종목코드(우선주를 가졌으면 우선주 코드). */
  symbol: string;
  corpName: string;
  reportName: string;
  receivedOn: string;
  /** 중요 공시의 종류, 아니면 null. */
  category: string | null;
}

interface DartState {
  initialized: boolean;
  /** 다음에 확인을 시작할 날(KST) — 오늘이면 확인하는 중, 지난 날은 끝까지 읽고 나면 그다음 날로 넘어간다. */
  lastDay: string | null;
  /** 날짜 → 이미 본 접수번호. */
  seen: Record<string, string[]>;
  /** 날짜 → 끝까지 확인했을 때의 전체 건수. */
  totals: Record<string, number>;
  filings: DartFiling[];
  lastCheckedAt: string | null;
  pausedUntil: string | null;
  error: DartErrorKind | null;
  failures: number;
  requests: { day: string; count: number };
}

const EMPTY: DartState = {
  initialized: false, lastDay: null, seen: {}, totals: {}, filings: [], lastCheckedAt: null, pausedUntil: null, error: null, failures: 0,
  requests: { day: '', count: 0 },
};

function stateStore() {
  return new JsonStore<DartState>(DART_FILINGS_FILE, getDataDir(), EMPTY, { onCorrupt: 'reset' }); // 다시 받으면 되는 값
}

/** 화면용 — 최근 접수부터. */
export function dartFilingsStatus(): { filings: DartFiling[]; lastCheckedAt: string | null; error: string | null } {
  const s = stateStore().read();
  return { filings: s.filings, lastCheckedAt: s.lastCheckedAt, error: s.error ? new DartApiError(s.error).message : null };
}

/** 키를 새로 넣었을 때 — 예전 키의 오류로 쉬던 것을 푼다. */
export function resetDartBackoff(): void {
  stateStore().update((s) => ({ ...s, pausedUntil: null, error: null, failures: 0 }));
}

/** 국내 종목코드 → DART의 종목코드. DART는 회사 단위라 보통주 코드만 준다 — 우선주(끝자리가 0이 아님)는 보통주로 바꿔 찾는다. */
export function dartStockCode(symbol: string): string | null {
  if (!/^[0-9][0-9A-Z]{5}$/.test(symbol)) return null;
  return symbol.endsWith('0') ? symbol : `${symbol.slice(0, 5)}0`;
}

/** DART 종목코드 → 내 종목코드. */
async function mySymbols(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const s of [...(await listCurrentHoldings()).filter((h) => h.quantity > 0).map((h) => h.symbol), ...listWatchlist().map((w) => w.symbol)]) {
    const code = dartStockCode(s.toUpperCase());
    if (code && (!out.has(code) || s === code)) out.set(code, s.toUpperCase());
  }
  return out;
}

export function dartPollingTime(now: number): boolean {
  const day = kstWeekday(now);
  const min = kstMinuteOfDay(now);
  return day >= 1 && day <= 5 && min >= 7 * 60 && min < 20 * 60;
}

/** 오류 뒤 다시 확인할 때. */
function resumeAt(kind: DartErrorKind, failures: number, now: number): number {
  if (kind === 'key') return now + 12 * 3600_000; // 키를 다시 저장하면 바로 풀린다
  if (kind === 'limit' || kind === 'budget') return Date.parse(`${addDays(kstToday(now), 1)}T07:00:00+09:00`);
  if (kind === 'maintenance') return now + 3600_000;
  return now + Math.min(60, 10 * 2 ** Math.min(failures, 3)) * 60_000;
}

function trimFilings(filings: DartFiling[]): DartFiling[] {
  const sorted = [...filings].sort((a, b) => (a.receivedOn === b.receivedOn ? (a.receiptNo < b.receiptNo ? 1 : -1) : a.receivedOn < b.receivedOn ? 1 : -1));
  let important = 0;
  let other = 0;
  return sorted.filter((f) => (f.category ? ++important <= MAX_IMPORTANT : ++other <= MAX_OTHER));
}

let running: Promise<DartFiling[]> | null = null;

/** 새 공시를 확인해 **알릴 중요 공시**를 돌려준다. 시간이 아니거나 쉬는 중이거나 키·국내 종목이 없으면 빈 배열. */
export function checkDartFilings(now = Date.now()): Promise<DartFiling[]> {
  running ??= run(now).finally(() => {
    running = null;
  });
  return running;
}

async function run(now: number): Promise<DartFiling[]> {
  if (!dartPollingTime(now)) return [];
  const mine = await mySymbols();
  if (mine.size === 0) return [];
  const state = stateStore().read();
  if (state.pausedUntil && now < Date.parse(state.pausedUntil)) return [];
  const authKey = await getDartKey();
  if (!authKey) return [];

  const today = kstToday(now);
  const oldest = addDays(today, -CATCH_UP_DAYS);
  const from = !state.initialized || !state.lastDay || state.lastDay > today ? today : state.lastDay < oldest ? oldest : state.lastDay;
  let requests = state.requests.day === today ? state.requests.count : 0;
  let lastDay = state.lastDay;
  let error: DartErrorKind | null = null;
  const seen: Record<string, string[]> = {};
  const totals: Record<string, number> = {};
  const fresh: DartListItem[] = [];

  try {
    for (let day = from; day <= today; day = addDays(day, 1)) {
      const known = new Set(state.seen[day] ?? []);
      const lastTotal = state.totals?.[day];
      let firstTotal = 0;
      let found = 0;
      try {
        for (let page = 1; ; page++) {
          if (requests >= MAX_DAILY_REQUESTS) throw new DartApiError('budget');
          requests++;
          const r = await fetchDartPage(authKey, day, page);
          if (page === 1) firstTotal = r.totalCount;
          let hadKnown = false;
          for (const it of r.items) {
            if (known.has(it.receiptNo)) hadKnown = true;
            else {
              known.add(it.receiptNo);
              found++;
              fresh.push(it);
            }
          }
          if (r.items.length === 0 || page >= r.totalPage || (day === today && hadKnown && lastTotal !== undefined && found === r.totalCount - lastTotal)) break;
        }
        totals[day] = firstTotal; // 확인하는 사이 늘어난 것은 다음에 "늘어난 건수"로 잡힌다
      } finally {
        seen[day] = [...known]; // 중간에 실패해도 본 것은 남긴다
      }
      lastDay = day < today ? addDays(day, 1) : day;
    }
  } catch (err) {
    error = err instanceof DartApiError ? err.kind : 'other';
  }

  const have = new Set(state.filings.map((f) => f.receiptNo));
  const matched = fresh.flatMap((it): DartFiling[] => {
    const symbol = mine.get(it.stockCode);
    if (!symbol || have.has(it.receiptNo)) return [];
    return [{ receiptNo: it.receiptNo, symbol, corpName: it.corpName, reportName: it.reportName, receivedOn: it.receivedOn, category: classifyDisclosure(it.reportName) }];
  });
  const failures = error ? state.failures + 1 : 0;
  stateStore().update((cur) => ({
    ...cur,
    initialized: cur.initialized || !error,
    lastDay,
    // 다음 확인은 lastDay부터다 — 그 전 날짜의 번호는 버린다
    seen: Object.fromEntries(Object.entries({ ...cur.seen, ...seen }).filter(([d]) => d >= (lastDay ?? from))),
    totals: Object.fromEntries(Object.entries({ ...cur.totals, ...totals }).filter(([d]) => d >= (lastDay ?? from))),
    filings: matched.length ? trimFilings([...matched, ...cur.filings]) : cur.filings,
    lastCheckedAt: error ? cur.lastCheckedAt : new Date(now).toISOString(),
    error,
    failures,
    pausedUntil: error ? new Date(resumeAt(error, failures - 1, now)).toISOString() : null,
    requests: { day: today, count: requests },
  }));
  if (error) console.warn(`[dart] 공시 확인 실패(${error})`);
  return state.initialized ? matched.filter((f) => f.category !== null) : [];
}

import { fetchKisDividendSchedule, fetchKisOverseasDividendRights, isKisConfigured, type KisOverseasPeriodRight } from '@ultracat/korea-broker-api';
import { kstToday, redactText } from '@ultracat/korea-broker-api/util';
import { appStore } from './core/platform';
import { forgetHistoryRetries, historyRetryDue, historyRetryGeneration, markHistoryFailed } from './dividendHistoryRetry';
import { KR_SYMBOL, listCurrentHoldings, parseKsdDate } from './upcomingDividends';

// 보유 종목의 **여러 해 주당 배당**(배당금 화면 "배당 성장", 2026-12-31). 원본은 다가오는 배당과 같다 — 국내 예탁원 배당일정, 미국 해외 기간별권리.
// 다가오는 배당 저장본(`upcoming-dividends.json`)은 지난 400일뿐이라 끝난 해를 둘 이상 비교할 수 없어, 더 긴 기간을 따로 받아 저장한다.
// 카드를 펼쳤을 때만 부르고, 종목마다 7일(금액 미정인 지난 배당이 있으면 하루)에 한 번만 다시 받는다. 계산은 화면(frontend/src/calc/dividendGrowth.ts).

/** 끝난 해 6개(5년 연평균에 필요한 만큼) + 올해. */
const COMPLETED_YEARS = 6;
const REFRESH_DAYS = 7;

export interface DividendHistoryEvent {
  /** 기준일. */
  recordDate: string;
  /** 주당 세전 금액(그 종목 통화) — 미정이면 null. */
  perShare: number | null;
  /** 증권사가 특별배당으로 나눠 적은 것(미국 `75`). */
  special?: true;
  /** 같은 기준일에 다른 금액이 또 있다 — 어느 쪽이 맞는지 알 수 없다. */
  conflict?: true;
}

export interface DividendHistory {
  events: DividendHistoryEvent[];
  /** 주식 수가 바뀐 날(분할·병합·무상증자) — 앞뒤의 주당 금액을 그대로 비교할 수 없다. */
  splits: string[];
}

export interface StoredDividendHistory extends DividendHistory {
  fetchedOn: string;
  /** 이 날부터 받았다 — 해가 바뀌면 달라져 다시 받는다. */
  from: string;
  /** 새 응답에서 끝난 해의 배당이 빠지기 시작한 날 — 그동안은 이 이력을 그대로 쓴다. */
  lostSince?: string;
}

export interface HeldStock {
  symbol: string;
  name: string;
  currency: 'KRW' | 'USD';
}

export interface DividendHistoryResult {
  /** 한국투자증권 키가 없으면 false. */
  available: boolean;
  stocks: Array<HeldStock & StoredDividendHistory>;
  /** 받지 못했고 예전에 받아 둔 것도 없는 보유 종목. */
  failed: HeldStock[];
  /** 주당 배당을 조회할 수 없는 종목코드(펀드 등). */
  unsupported: HeldStock[];
}

const amountOf = (v: string | undefined) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);

/** 같은 기준일(특별배당은 따로)의 줄을 하나로 — 금액 있는 쪽, 금액이 서로 다르면 `conflict`. */
function mergeEvents(rows: DividendHistoryEvent[]): DividendHistoryEvent[] {
  const byKey = new Map<string, DividendHistoryEvent>();
  for (const e of rows) {
    const key = `${e.recordDate}${e.special ? ':s' : ''}`;
    const prev = byKey.get(key);
    if (!prev || (prev.perShare === null && e.perShare !== null)) byKey.set(key, e);
    else if (e.perShare !== null && e.perShare !== prev.perShare) byKey.set(key, { ...prev, conflict: true });
  }
  return [...byKey.values()].sort((a, b) => (a.recordDate < b.recordDate ? -1 : 1));
}

type KrRow = { record_date: string; per_sto_divi_amt: string; face_val?: string; stk_divi_rate?: string };

/** 예탁원 배당일정 → 주당 배당. 액면가가 바뀐 기준일은 액면분할·병합으로 본다(액면가 0 = 무액면·ETF는 알 수 없다). */
export function krDividendHistory(rows: KrRow[]): DividendHistory {
  const events: DividendHistoryEvent[] = [];
  const faces: Array<{ date: string; face: number }> = [];
  for (const r of rows) {
    const recordDate = parseKsdDate(r.record_date);
    if (!recordDate) continue;
    const face = amountOf(r.face_val);
    if (face !== null) faces.push({ date: recordDate, face });
    const perShare = amountOf(r.per_sto_divi_amt);
    if (perShare === null && amountOf(r.stk_divi_rate) !== null) continue; // 주식배당만 — 현금 금액이 정해지길 기다리는 줄이 아니다
    events.push({ recordDate, perShare });
  }
  faces.sort((a, b) => (a.date < b.date ? -1 : 1));
  const splits = faces.filter((f, i) => i > 0 && f.face !== faces[i - 1].face).map((f) => f.date);
  return { events: mergeEvents(events), splits: [...new Set(splits)] };
}

/** 02 무상 · 14 액면분할 · 15 액면병합(한국투자증권 공식 예제의 권리유형코드). */
const SHARE_CHANGE = new Set(['02', '14', '15']);

/** 해외 기간별권리 → 주당 배당(03 배당, 75 특별배당)과 주식 수가 바뀐 날. 예정(`dfnt_yn` N)과 확정이 같이 있으면 확정만. */
export function usDividendHistory(rights: KisOverseasPeriodRight[]): DividendHistory {
  const splits = new Set<string>();
  const dividends: Array<DividendHistoryEvent & { final: boolean }> = [];
  for (const r of rights) {
    const recordDate = parseKsdDate(r.acpl_bass_dt);
    if (!recordDate) continue;
    if (SHARE_CHANGE.has(r.rght_type_cd ?? '')) splits.add(recordDate);
    if (r.rght_type_cd !== '03' && r.rght_type_cd !== '75') continue;
    if (r.crcy_cd && r.crcy_cd !== 'USD') continue;
    dividends.push({ recordDate, perShare: amountOf(r.alct_frcr_unpr), ...(r.rght_type_cd === '75' ? { special: true as const } : {}), final: r.dfnt_yn !== 'N' });
  }
  const settled = new Set(dividends.filter((d) => d.final && d.perShare !== null).map((d) => `${d.recordDate}${d.special ?? ''}`));
  const events = dividends.filter((d) => d.final || !settled.has(`${d.recordDate}${d.special ?? ''}`)).map(({ final: _final, ...e }) => e);
  return { events: mergeEvents(events), splits: [...splits].sort() };
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/** 저장한 이력을 다시 받을 때가 됐는가 — 지난 200일 안에 금액 미정인 배당이 있거나 배당이 하나도 없으면(빈 응답을 잘못 받은 것일 수 있다) 하루, 아니면 7일. */
export function historyStale(h: StoredDividendHistory, from: string, today: string): boolean {
  if (h.from !== from) return true;
  const waiting = !h.events.length || h.events.some((e) => e.perShare === null && daysBetween(e.recordDate, today) <= 200);
  return daysBetween(h.fetchedOn, today) >= (waiting ? 1 : REFRESH_DAYS);
}

/** 저장본에 있던 끝난 해의 배당(금액을 아는 것)이 새 응답에서 빠졌는가 — 덜 온 응답으로 멀쩡한 이력을 덮지 않게. `from` 앞은 이제 받지 않으니 보지 않는다. */
export function losesHistory(saved: DividendHistory, next: DividendHistory, from: string, today: string): boolean {
  const known = new Set(next.events.filter((e) => e.perShare !== null).map((e) => e.recordDate));
  const thisYear = `${today.slice(0, 4)}-01-01`;
  return saved.events.some((e) => e.perShare !== null && e.recordDate >= from && e.recordDate < thisYear && !known.has(e.recordDate));
}

/** 저장 형식 — 내용이 바뀌면 올린다. 다르면 버리고 다시 받는다. */
const FORMAT_VERSION = 1;
interface HistoryFile {
  version: number;
  stocks: Record<string, StoredDividendHistory>;
}
const store = () => appStore<HistoryFile | null>('dividend-history.json', null, { onCorrupt: 'reset' }); // 다시 받으면 되는 캐시

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isEvent = (v: unknown) => isObject(v) && isDate(v.recordDate) && (v.perShare === null || (typeof v.perShare === 'number' && Number.isFinite(v.perShare) && v.perShare > 0));
const isHistory = (v: unknown): v is StoredDividendHistory =>
  isObject(v) && isDate(v.fetchedOn) && isDate(v.from) && Array.isArray(v.events) && v.events.every(isEvent) && Array.isArray(v.splits) && v.splits.every(isDate);

/** 저장본에서 모양이 맞는 종목만 — 틀린 것은 없는 것으로 보고 다시 받는다. */
function savedStocks(file: unknown): Record<string, StoredDividendHistory> {
  if (!isObject(file) || file.version !== FORMAT_VERSION || !isObject(file.stocks)) return {};
  return Object.fromEntries(Object.entries(file.stocks).filter((e): e is [string, StoredDividendHistory] => isHistory(e[1])));
}

const keyOf = (s: HeldStock) => `${s.currency}:${s.symbol}`;
/** 끝난 해의 배당이 빠진 응답이 이만큼 이어지면(빈 응답은 빼고) 증권사가 자료를 고친 것으로 보고 받아들인다. */
const ACCEPT_LOSS_DAYS = 3;
let job: Promise<void> | null = null;

async function fetchHistory(s: HeldStock, from: string, today: string): Promise<DividendHistory> {
  return s.currency === 'USD'
    ? usDividendHistory(await fetchKisOverseasDividendRights(s.symbol, from, today))
    : krDividendHistory(await fetchKisDividendSchedule(from, today, s.symbol));
}

async function refreshStale(stocks: HeldStock[], from: string, today: string): Promise<void> {
  const saved = savedStocks(store().read());
  const due = stocks.filter((s) => {
    const h = saved[keyOf(s)];
    return (!h || historyStale(h, from, today)) && historyRetryDue(keyOf(s));
  });
  if (!due.length) return;
  const started = historyRetryGeneration();
  const got: Record<string, StoredDividendHistory> = {};
  // 요청 간격은 패키지의 한국투자증권 리미터가 지킨다(다가오는 배당과 같음)
  await Promise.all(
    due.map(async (s) => {
      const key = keyOf(s);
      try {
        const next = await fetchHistory(s, from, today);
        const old = saved[key];
        if (old && losesHistory(old, next, from, today)) {
          const lostSince = old.lostSince ?? today;
          if (!next.events.length || daysBetween(lostSince, today) < ACCEPT_LOSS_DAYS) {
            if (next.events.length) got[key] = { ...old, lostSince };
            throw new Error('받아 둔 지난 배당이 응답에서 빠졌습니다 — 예전 이력을 그대로 둡니다');
          }
        }
        got[key] = { ...next, fetchedOn: today, from };
      } catch (e) {
        markHistoryFailed(key, started);
        console.warn(`[dividend-history] ${s.symbol} 주당 배당 이력 조회 실패: ${redactText((e as Error).message)}`);
      }
    })
  );
  const held = new Set(stocks.map(keyOf));
  store().update((cur) => ({ version: FORMAT_VERSION, stocks: Object.fromEntries(Object.entries({ ...savedStocks(cur), ...got }).filter(([k]) => held.has(k))) }));
}

/** 지금 보유한 종목(증권사·계좌가 달라도 한 번)의 주당 배당 이력. `retry`면 실패한 종목을 기다리지 않고 다시 받는다. */
export async function getDividendHistory(opts: { retry?: boolean } = {}): Promise<DividendHistoryResult> {
  if (!isKisConfigured()) return { available: false, stocks: [], failed: [], unsupported: [] };
  const today = kstToday();
  const from = `${Number(today.slice(0, 4)) - COMPLETED_YEARS}-01-01`;
  const held = new Map<string, HeldStock>();
  for (const h of await listCurrentHoldings()) {
    if (h.quantity <= 0) continue;
    const s: HeldStock = { symbol: h.symbol, name: h.name || h.symbol, currency: h.currency === 'USD' ? 'USD' : 'KRW' };
    if (!held.has(keyOf(s))) held.set(keyOf(s), s);
  }
  const all = [...held.values()];
  const supported = all.filter((s) => KR_SYMBOL.test(s.symbol) === (s.currency === 'KRW'));
  while (job) await job;
  if (opts.retry) forgetHistoryRetries();
  job = refreshStale(supported, from, today).finally(() => {
    job = null;
  });
  await job;

  const saved = savedStocks(store().read());
  return {
    available: true,
    stocks: supported.flatMap((s) => (saved[keyOf(s)] ? [{ ...s, ...saved[keyOf(s)] }] : [])),
    failed: supported.filter((s) => !saved[keyOf(s)]),
    unsupported: all.filter((s) => !supported.includes(s)),
  };
}

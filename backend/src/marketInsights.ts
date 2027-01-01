import { fetchTossIndicatorDailyCandles, fetchTossMarketCalendar, fetchTossSectorEtfs, fetchTossSectorStocks, fetchTossSectors, fetchTossStockWarnings, isTossConfigured, fetchKisEtfComponents, isKisConfigured } from '@ultracat/korea-broker-api';
import { kstToday } from '@ultracat/korea-broker-api/util';
import { notifyIfTokenRevoked } from './core/errors';
import { appStore } from './core/platform';

// 토스 시장 정보(계좌 무관)로 만드는 보조 기능 — 장 운영 상태, 보유 종목 경고, 지수 월말 종가, 섹터 분류.
// 전부 토스 API 키만 있으면 되고, **어느 증권사 보유 종목에든** 적용된다(종목 코드 기준).
// 토스 미연동이면 각 함수가 빈 결과를 돌려주고, 화면은 이 기능 없이 예전처럼 동작한다.

// ---------------------------------------------------------------- 장 운영 상태

export type MarketSession = 'day' | 'pre' | 'regular' | 'after' | 'closed';

export interface MarketStatus {
  /** 지금 열려 있는 세션(없으면 closed). */
  session: MarketSession;
  /** 오늘(그 시장 기준 영업일 날짜)이 휴장인가 — 모든 세션이 null. */
  holidayToday: boolean;
  /** 다음 영업일(YYYY-MM-DD, 그 시장 기준). */
  nextBusinessDay: string | null;
}

type SessionWindow = { startTime: string; endTime: string } | null | undefined;

/** 세션 목록 중 `now`가 [start, end)에 드는 것을 찾는다. 미국 세션은 KST로 자정을 넘긴다(정규장 23:30~06:00). */
export function sessionAt(sessions: Array<[MarketSession, SessionWindow]>, now: number): MarketSession {
  for (const [name, w] of sessions) {
    if (!w) continue;
    const start = Date.parse(w.startTime);
    const end = Date.parse(w.endTime);
    if (Number.isFinite(start) && Number.isFinite(end) && now >= start && now < end) return name;
  }
  return 'closed';
}

function daySessions(country: 'KR' | 'US', day: any): Array<[MarketSession, SessionWindow]> {
  if (!day) return [];
  if (country === 'KR') {
    const s = day.integrated;
    return s ? [['pre', s.preMarket], ['regular', s.regularMarket], ['after', s.afterMarket]] : [];
  }
  return [['day', day.dayMarket], ['pre', day.preMarket], ['regular', day.regularMarket], ['after', day.afterMarket]];
}

/** 캘린더 응답(전일/당일/익일) → 지금 상태. 미국 애프터마켓처럼 전일 세션이 오늘 아침까지 이어지는 경우가 있어
 *  세 날짜의 세션을 모두 본다. */
export function marketStatusFrom(country: 'KR' | 'US', cal: any, now: number): MarketStatus {
  const sessions = [
    ...daySessions(country, cal?.previousBusinessDay),
    ...daySessions(country, cal?.today),
    ...daySessions(country, cal?.nextBusinessDay),
  ];
  const today = daySessions(country, cal?.today);
  return {
    session: sessionAt(sessions, now),
    holidayToday: today.length === 0 || today.every(([, w]) => !w),
    nextBusinessDay: cal?.nextBusinessDay?.date ?? null,
  };
}

export async function getMarketStatus(): Promise<{ kr: MarketStatus | null; us: MarketStatus | null }> {
  if (!isTossConfigured()) return { kr: null, us: null };
  const now = Date.now();
  const [kr, us] = await Promise.all(
    (['KR', 'US'] as const).map((c) =>
      fetchTossMarketCalendar(c)
        .then((cal) => marketStatusFrom(c, cal, now))
        .catch(() => null)
    )
  );
  return { kr, us };
}

// ---------------------------------------------------------------- 보유 종목 경고

const WARNING_LABELS: Record<string, string> = {
  LIQUIDATION_TRADING: '정리매매',
  OVERHEATED: '단기과열',
  INVESTMENT_WARNING: '투자경고',
  INVESTMENT_RISK: '투자위험',
  VI_STATIC_AND_DYNAMIC: 'VI 발동',
  VI_STATIC: 'VI 발동',
  VI_DYNAMIC: 'VI 발동',
  STOCK_WARRANTS: '신주인수권',
};

export interface ActiveWarning {
  type: string;
  label: string;
  startDate: string | null;
  endDate: string | null;
}

/** 오늘(KST) 기준 활성인 경고만 — `startDate <= 오늘 <= endDate`(endDate null = 진행 중). 문서대로 모르는
 *  유형도 버리지 않고 코드 그대로 라벨로 쓴다. */
export function activeWarnings(
  list: Array<{ warningType: string; startDate: string | null; endDate: string | null }>,
  today: string
): ActiveWarning[] {
  const out: ActiveWarning[] = [];
  for (const w of list) {
    if (w.startDate && w.startDate > today) continue;
    if (w.endDate && w.endDate < today) continue;
    out.push({ type: w.warningType, label: WARNING_LABELS[w.warningType] ?? w.warningType, startDate: w.startDate, endDate: w.endDate });
  }
  return out;
}

const SYMBOL_RE = /^[A-Za-z0-9.-]{1,20}$/;


/** 여러 종목의 활성 경고 — 경고가 있는 종목만 키로 넣는다. 종목 하나의 실패가 나머지를 막지 않는다. */
export async function getActiveWarnings(symbols: string[]): Promise<Record<string, ActiveWarning[]>> {
  return (await getActiveWarningsDetailed(symbols)).active;
}

/** 위와 같되 조회에 성공한 종목 수(`checked`)와 실패한 종목도 돌려준다 — 알림(alerts.ts)이 "실패 = 경고 없음"으로 오해해 다음에 같은 경고를 또 알리지 않게. */
export async function getActiveWarningsDetailed(symbols: string[]): Promise<{ active: Record<string, ActiveWarning[]>; failed: string[]; checked: number }> {
  if (!isTossConfigured()) return { active: {}, failed: [], checked: 0 };
  const today = kstToday();
  const active: Record<string, ActiveWarning[]> = {};
  const failed: string[] = [];
  const unique = [...new Set(symbols.filter((s) => SYMBOL_RE.test(s)))];
  await Promise.all(
    unique.map(async (s) => {
      const list = await fetchTossStockWarnings(s).catch((err: unknown) => {
        notifyIfTokenRevoked(err); // 백그라운드 확인(alerts.ts)에서도 "연결 끊김"을 알린다
        return null;
      });
      if (list === null) return void failed.push(s);
      const act = activeWarnings(list, today);
      if (act.length > 0) active[s] = act;
    })
  );
  return { active, failed, checked: unique.length - failed.length };
}

// ---------------------------------------------------------------- 지수 월말 종가

export const INDEX_SYMBOLS = ['KOSPI', 'KOSDAQ'] as const;

/** 일봉(최신순) → 달마다 마지막 거래일 종가(오래된 달부터). */
export function monthEndCloses(candles: Array<{ timestamp: string; closePrice: string }>): Array<{ month: string; close: number }> {
  const byMonth = new Map<string, { ts: string; close: number }>();
  for (const c of candles) {
    const close = Number(c.closePrice);
    if (!Number.isFinite(close)) continue;
    const month = c.timestamp.slice(0, 7);
    const prev = byMonth.get(month);
    if (!prev || c.timestamp > prev.ts) byMonth.set(month, { ts: c.timestamp, close });
  }
  return [...byMonth.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([month, v]) => ({ month, close: v.close }));
}

/** 지수별 월말 종가 — months개월(+기준이 될 직전 달)을 덮도록 일봉 페이지 수를 정한다(200봉 ≈ 9개월). */
export async function getIndexMonthlyCloses(months: number): Promise<Record<string, Array<{ month: string; close: number }>>> {
  if (!isTossConfigured()) return {};
  const pages = Math.min(10, Math.ceil(((months + 1) * 21) / 200) + 1);
  const out: Record<string, Array<{ month: string; close: number }>> = {};
  for (const s of INDEX_SYMBOLS) {
    const candles = await fetchTossIndicatorDailyCandles(s, pages).catch(() => []);
    out[s] = monthEndCloses(candles).slice(-(months + 1));
  }
  return out;
}

// ---------------------------------------------------------------- 섹터 분류

interface SectorCache {
  /** KST 날짜 — 하루 한 번만 다시 만든다(토스 문서 권장: 섹터는 자주 바뀌지 않음). */
  date: string;
  /** 보통주 심볼 → 속한 대분류 섹터 이름들(한 종목이 여러 섹터일 수 있다). */
  bySymbol: Record<string, string[]>;
  /** 오늘 일부 호출이 실패한 횟수 — 있으면 `MAX_PARTIAL_BUILDS`번까지 다시 만든다. */
  partial?: number;
}

/** ETF 심볼 → 토스가 분류한 대분류 섹터 이름들(중·소분류에 들어간 ETF는 대분류로 올렸다). 따로 저장·백그라운드 생성. */
interface EtfSectorCache {
  date: string;
  etfBySymbol: Record<string, string[]>;
  partial?: number;
}

const sectorStore = () => appStore<SectorCache | null>('toss-sector-cache.json', null, { onCorrupt: 'reset' }); /* 다시 받으면 되는 캐시 — 손상되면 격리 후 비운 채로(jsonStore.ts) */
const etfSectorStore = () => appStore<EtfSectorCache | null>('toss-sector-etf-cache.json', null, { onCorrupt: 'reset' }); /* 다시 받으면 되는 캐시 — 손상되면 격리 후 비운 채로(jsonStore.ts) */
// 일부 호출이 실패한 날 — 받은 만큼 저장해 쓰면서 이 시각 뒤에 다시 만든다(하루 몇 번까지 — 늘 실패하는 섹터가 있어도 끝나게). 화면이 30초마다 물어도 호출 수십~수백 건을 되풀이하지 않게 띄운다.
const SECTOR_RETRY_MS = 10 * 60_000;
const ETF_SECTOR_RETRY_MS = 60 * 60_000;
const MAX_PARTIAL_BUILDS = 3;
let sectorRetryAt = 0;
let etfSectorRetryAt = 0;
let sectorBuild: Promise<SectorCache> | null = null;
let etfSectorBuild: Promise<EtfSectorCache> | null = null;

/** 오늘 더 만들 필요가 없는 표인가. */
const isComplete = (c: { date: string; partial?: number } | null) => !!c && c.date === kstToday() && (!c.partial || c.partial >= MAX_PARTIAL_BUILDS);
/** 저장할 날짜와 실패 횟수 — 오늘 것이 이미 일부 실패였으면 이어서 센다. */
const stamp = (prev: { date: string; partial?: number } | null, failed: number) => ({
  date: kstToday(),
  ...(failed > 0 ? { partial: (prev?.date === kstToday() ? (prev.partial ?? 0) : 0) + 1 } : {}),
});

function addTo(map: Record<string, string[]>, sym: string, name: string) {
  const list = (map[sym] ??= []);
  if (!list.includes(name)) list.push(name);
}

/** 섹터별 결과 → "종목 → 대분류" 표. 실패한 섹터(null)는 이전 표에서 그 대분류를 이어받는다 — 빈 목록으로 치면 종목이 섹터를 잃는다. */
function sectorTable(results: Array<string[] | null>, names: string[], prev: Record<string, string[]>): { table: Record<string, string[]>; failed: number } {
  const table: Record<string, string[]> = {};
  const failedNames = new Set<string>();
  results.forEach((symbols, k) => (symbols ? symbols.forEach((sym) => addTo(table, sym, names[k])) : failedNames.add(names[k])));
  for (const [sym, list] of Object.entries(prev)) for (const name of list) if (failedNames.has(name)) addTo(table, sym, name);
  return { table, failed: results.filter((r) => r === null).length };
}

/** 대분류(depth 0) 섹터마다 국내·미국 구성 주식(하위 섹터 포함)으로 "종목 → 대분류" 표 — 약 80회 호출. 호출은 한꺼번에
 *  던지고 페이싱은 SECTOR 리미터(5tps)에 맡긴다(하나씩 await하면 지연 때문에 한도의 절반도 못 쓴다 — 실측). */
async function buildSectorMap(): Promise<SectorCache> {
  const sectors = await fetchTossSectors();
  const jobs = sectors
    .filter((s) => s.depth === 0)
    .flatMap((sector) => (['KR', 'US'] as const).map((c) => ({ sector, c })));
  const results = await Promise.all(jobs.map(({ sector, c }) => fetchTossSectorStocks(sector.sectorId, c).catch(() => null)));
  const prev = sectorStore().read();
  const { table, failed } = sectorTable(results, jobs.map((j) => j.sector.name), prev?.bySymbol ?? {});
  if (failed > 0) sectorRetryAt = Date.now() + SECTOR_RETRY_MS;
  const cache = { ...stamp(prev, failed), bySymbol: table };
  sectorStore().write(cache);
  return cache;
}

/** **모든 섹터**(대 39·중 158·소 103, 2026-11-09 실측) × 국내·미국의 관련 ETF로 "ETF → 대분류" 표 — ETF API가 하위 섹터를
 *  포함하지 않아 전부 돌아야 해서 약 600회(5tps에 2분 남짓). 화면을 막지 않게 백그라운드로 만든다. */
async function buildEtfSectorMap(): Promise<EtfSectorCache> {
  const sectors = await fetchTossSectors();
  const byId = new Map(sectors.map((s) => [s.sectorId, s]));
  const topNameOf = (id: string): string | null => {
    let cur = byId.get(id);
    for (let guard = 0; cur && cur.depth > 0 && guard < 5; guard++) cur = cur.parentSectorId ? byId.get(cur.parentSectorId) : undefined;
    return cur && cur.depth === 0 ? cur.name : null;
  };
  const jobs = sectors
    .map((s) => ({ s, top: topNameOf(s.sectorId) }))
    .filter((x): x is { s: (typeof sectors)[number]; top: string } => x.top !== null)
    .flatMap((x) => (['KR', 'US'] as const).map((c) => ({ ...x, c })));
  const results = await Promise.all(jobs.map(({ s, c }) => fetchTossSectorEtfs(s.sectorId, c).catch(() => null)));
  const prev = etfSectorStore().read();
  const { table, failed } = sectorTable(results, jobs.map((j) => j.top), prev?.etfBySymbol ?? {});
  if (failed > 0) etfSectorRetryAt = Date.now() + ETF_SECTOR_RETRY_MS;
  const cache = { ...stamp(prev, failed), etfBySymbol: table };
  etfSectorStore().write(cache);
  return cache;
}

export type SectorSource = 'stock' | 'preferred' | 'etf-components' | 'etf-sector';

/** 종목 하나의 섹터 배분 — weight 합은 1. `sector: null`은 분류 못 한 몫(ETF의 상위 30종목 밖·채권·현금 등). */
export interface SectorWeight {
  sector: string | null;
  weight: number;
  /** 여러 섹터에 속한 종목을 똑같이 나눈 몫이 `weight`에 들어 있을 때만 — 그 종목을 이 섹터로 전혀 세지 않을 때와 다 셀 때의 몫.
   *  균등 분할은 어림이라, 기준과 견주는 화면(포트폴리오 점검)이 이 범위로 판단한다. */
  min?: number;
  max?: number;
}

const evenSplit = (sectors: string[]): SectorWeight[] =>
  sectors.map((s) => (sectors.length > 1 ? { sector: s, weight: 1 / sectors.length, min: 0, max: 1 } : { sector: s, weight: 1 }));

/** 국내 ETF 구성종목(한국투자증권, 비중 상위 30개)을 종목 섹터 표로 쪼갠다. 구성종목이 없거나 하나도 분류되지 않으면
 *  null(→ 토스 ETF 분류로 넘어감). 표에 없는 구성종목과 상위 30개 밖 나머지 비중은 `sector: null`. */
export function lookThroughEtf(
  components: Array<{ symbol: string; weightPct: number }>,
  stockSectors: (symbol: string) => string[] | undefined
): SectorWeight[] | null {
  const acc = new Map<string | null, { weight: number; min: number; max: number }>();
  const add = (sector: string | null, w: number, parts = 1) => {
    const a = acc.get(sector) ?? { weight: 0, min: 0, max: 0 };
    acc.set(sector, { weight: a.weight + w / parts, min: a.min + (parts > 1 ? 0 : w), max: a.max + w });
  };
  let mapped = 0;
  let total = 0;
  for (const c of components) {
    const w = c.weightPct / 100;
    if (!(w > 0)) continue;
    total += w;
    const sectors = stockSectors(c.symbol);
    if (!sectors || sectors.length === 0) {
      add(null, w);
      continue;
    }
    mapped += w;
    for (const s of sectors) add(s, w, sectors.length);
  }
  if (mapped <= 0) return null;
  // 비중 합이 100%를 넘게 오면(반올림·레버리지 등) 그 합으로 정규화한다.
  const denom = Math.max(1, total);
  const out = [...acc.entries()].map(([sector, a]): SectorWeight => {
    const x = { sector, weight: a.weight / denom };
    return a.max > a.min ? { ...x, min: a.min / denom, max: a.max / denom } : x;
  });
  const rest = 1 - out.reduce((s, x) => s + x.weight, 0);
  if (rest > 1e-6) {
    const unk = out.find((x) => x.sector === null);
    if (unk) unk.weight += rest;
    else out.push({ sector: null, weight: rest });
  }
  return out;
}

/** 국내 6자리 코드는 앞 5자리가 같으면 같은 회사의 보통주/우선주다(우선주는 섹터 표에 없어서 보통주 섹터를 쓴다). */
function commonShareOf(symbol: string): string | null {
  return /^\d{5}[1-9]$/.test(symbol) ? `${symbol.slice(0, 5)}0` : null;
}

export async function getSectorsFor(symbols: string[]): Promise<{
  bySymbol: Record<string, string[]>;
  weights: Record<string, SectorWeight[]>;
  sources: Record<string, SectorSource>;
  /** 물은 국내 ETF의 구성 종목 중 종목 표에 있는(주식으로 확인된) 코드 — 나머지는 ETF 속 ETF, 다른 코드로 적힌 해외 주식, 현금 등일 수 있다. */
  stockComponents: string[];
  date: string | null;
  /** 토스 ETF 분류표를 아직(오늘 것으로) 만드는 중 — 화면이 잠시 뒤 다시 부른다. */
  etfPending: boolean;
  /** 키가 있는가 — 화면이 "키가 없음"과 "받지 못함"을 가려 적는다. */
  tossKey: boolean;
  kisKey: boolean;
}> {
  const kis = isKisConfigured();
  const none = { bySymbol: {}, weights: {}, sources: {}, stockComponents: [], date: null, etfPending: false, kisKey: kis };
  if (!isTossConfigured()) return { ...none, tossKey: false };

  let cache = sectorStore().read();
  if (!cache || (!isComplete(cache) && Date.now() >= sectorRetryAt)) {
    sectorBuild ??= buildSectorMap().finally(() => {
      sectorBuild = null;
    });
    try {
      cache = await sectorBuild;
    } catch {
      // 새로 못 만들면 어제 표라도 쓴다(섹터는 거의 안 바뀐다).
      if (!cache) return { ...none, tossKey: true };
    }
  }
  // ETF 분류표: 오늘 것이 없으면 백그라운드로 만들기 시작하고, 있던 표(어제 것이라도)로 먼저 답한다. **종목 표를 다 받은
  // 뒤에** 시작한다 — 같은 SECTOR 리미터를 쓰므로 먼저 시작하면 ETF 600건 뒤에 종목 80건이 줄 서서 첫 화면이 2분 넘게
  // 걸렸다(실측).
  const etfCache = etfSectorStore().read();
  const etfFresh = isComplete(etfCache);
  if (!etfFresh && !etfSectorBuild && Date.now() >= etfSectorRetryAt) {
    etfSectorBuild = buildEtfSectorMap()
      .catch((err) => {
        console.warn('[sectors] ETF 섹터 분류표 생성 실패:', (err as Error).message);
        return etfCache ?? { date: '', etfBySymbol: {} };
      })
      .finally(() => {
        etfSectorBuild = null;
      });
  }

  const stockMap = cache.bySymbol;
  const etfMap = etfCache?.etfBySymbol ?? {};
  const sectorsOf = (sym: string): string[] | undefined => stockMap[sym] ?? stockMap[commonShareOf(sym) ?? ''];
  const stockComponents = new Set<string>();
  const bySymbol: Record<string, string[]> = {};
  const weights: Record<string, SectorWeight[]> = {};
  const sources: Record<string, SectorSource> = {};

  for (const s of [...new Set(symbols)]) {
    if (stockMap[s]) {
      bySymbol[s] = stockMap[s];
      weights[s] = evenSplit(stockMap[s]);
      sources[s] = 'stock';
      continue;
    }
    const common = commonShareOf(s);
    if (common && stockMap[common]) {
      weights[s] = evenSplit(stockMap[common]);
      sources[s] = 'preferred';
      continue;
    }
    // 국내 ETF → 구성종목으로 쪼개기(한국투자증권 키가 있을 때). 주식 코드면 구성종목이 0개로 와서 건너뛴다.
    if (kis && /^[0-9A-Z]{6}$/.test(s)) {
      const comp = await fetchKisEtfComponents(s).catch(() => null);
      for (const c of comp?.components ?? []) {
        const code = (c.stck_shrn_iscd ?? '').trim();
        if (sectorsOf(code)) stockComponents.add(code);
      }
      const look = comp
        ? lookThroughEtf(
            comp.components.map((c) => ({ symbol: c.stck_shrn_iscd, weightPct: Number(c.etf_cnfg_issu_rlim) })),
            sectorsOf
          )
        : null;
      if (look) {
        weights[s] = look;
        sources[s] = 'etf-components';
        continue;
      }
    }
    if (etfMap[s]) {
      weights[s] = evenSplit(etfMap[s]);
      sources[s] = 'etf-sector';
    }
  }
  return { bySymbol, weights, sources, stockComponents: [...stockComponents].sort(), date: cache.date, etfPending: !etfFresh && etfSectorBuild !== null, tossKey: true, kisKey: kis };
}

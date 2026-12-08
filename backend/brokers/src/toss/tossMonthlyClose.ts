// 토스증권 일봉 조회(월말 종가용 페이지 모으기·직전 거래일 종가·일봉 차트). 공통부는 tossCore.ts.
// 확정된 달의 종가를 **디스크에 캐시**하는 일은 쓰는 쪽이 한다 — 이 패키지는 로컬 저장소를 모른다.
import { shapeForLog } from '../util/logRedact';
import { addDays, kstToday } from '../util/kstDate';
import { withCache } from '../responseCache';
import type { FetchOpts } from '../types';
import { toNum, tossFetch } from './tossCore';
import type { components } from './tossSpec.gen';
import { isTossConfigured } from './tossAccount';

type RawTossCandlesResponse = components['schemas']['CandlePageResponse'];

export interface TossCandle {
  timestamp: string;
  closePrice: number;
  currency: string;
  openPrice: number;
  highPrice: number;
  lowPrice: number;
  volume: number;
}

/**
 * 일봉 한 페이지 조회 (`GET /api/v1/candles`, `MARKET_DATA_CHART` group, 공식
 * 스펙 openapi.tossinvest.com/openapi-docs/latest/openapi.json 확인, checked
 * 2026-08-17) — `/api/v1/prices`처럼 계좌 무관, KR/US 심볼 공통. 한 번에 최대
 * 200봉까지만 주므로(`count`), 여러 달치가 필요하면 `before`(직전 응답의
 * `nextBefore`)로 과거로 페이지네이션한다. `interval`은 `1d`(일봉)만 쓴다 —
 * 월봉 자체는 API에 없어서, 일봉을 모아 `fetchTossMonthlyClosePrices`가
 * 달마다 마지막 거래일 종가를 직접 뽑는다.
 */
// 이미 지나간 달의 종가는 다시 바뀌지 않는다(오늘이 속한 달의 봉만 장중에
// 계속 움직임) — 다른 broker 응답처럼 5초짜리 DEFAULT_TTL_MS를 쓰면 화면을
// 새로고침할 때마다(또는 여러 종목이 겹칠 때마다) 매번 다시 받아오게 되고,
// 종목 수만큼 호출이 늘어나는 이 엔드포인트 특성상(화면 진입·새로고침마다
// 부르기 쉽다) 그 비용이 특히 크다. 몇 시간 단위로 넉넉히 캐싱해도
// "오늘 달의 종가가 몇 시간 묵을 수 있다"는 정도의 오차만 생기고, 그마저도
// 이미 fallback(오늘 현재가)이 있는 값이라 감수할 만하다.
const CANDLE_CACHE_TTL_MS = 4 * 60 * 60 * 1000; // 4시간

export async function fetchTossDailyCandlesPage(
  symbol: string,
  before: string | undefined,
  opts: FetchOpts = {},
  /** 수정주가 여부 — 안 주면 토스 기본(**수정주가**, 2026-11-19 실측: 분배금 많은 국내 ETF는 과거 종가가 분배금만큼 낮게 온다. SPY·삼성전자는 같음).
   *  `false`는 실제 체결 가격(매매가·52주 범위와 맞춰야 할 때). */
  adjusted?: boolean
): Promise<{ candles: TossCandle[]; nextBefore: string | null }> {
  const params = new URLSearchParams({ symbol, interval: '1d', count: '200' });
  if (before) params.set('before', before);
  if (adjusted !== undefined) params.set('adjusted', String(adjusted));
  return withCache(
    `toss:candles:${symbol}:${before ?? 'latest'}${adjusted === undefined ? '' : `:adj=${adjusted}`}`,
    CANDLE_CACHE_TTL_MS,
    async () => {
      const raw = await tossFetch<any>(`/api/v1/candles?${params}`, 'MARKET_DATA_CHART');
      const data = (raw?.result ?? raw) as RawTossCandlesResponse;

      if (!data || !Array.isArray(data.candles)) {
        console.error('[toss] Unexpected /api/v1/candles response shape:', shapeForLog(raw));
        throw new Error('토스증권 일봉 조회 응답 형식이 예상과 다릅니다.');
      }

      return {
        candles: data.candles.map((c) => ({
          timestamp: c.timestamp,
          closePrice: toNum(c.closePrice),
          currency: c.currency,
          openPrice: toNum(c.openPrice),
          highPrice: toNum(c.highPrice),
          lowPrice: toNum(c.lowPrice),
          volume: toNum(c.volume),
        })),
        nextBefore: data.nextBefore ?? null,
      };
    },
    opts
  );
}

/**
 * Closing price of a month: the close of that month's last trading day.
 *
 * 한 달의 종가 — 그 달 마지막 거래일 종가.
 */
export interface MonthlyClosePrice {
  /** Month, "YYYY-MM". / 월. */
  month: string;
  /** Close of the month's last trading day, in `currency`. / 그 달 마지막 거래일 종가. */
  closePrice: number;
  /** Price currency, e.g. "KRW" or "USD". / 가격 통화. */
  currency: string;
}

/**
 * Converts a month → close map into a list sorted by month ascending. Pure function.
 *
 * 월 → 종가 맵을 월 오름차순 목록으로.
 */
export function tossMonthlyCloseList(byMonth: Map<string, { closePrice: number; currency: string }>): MonthlyClosePrice[] {
  return Array.from(byMonth.entries())
    .map(([month, c]) => ({ month, closePrice: c.closePrice, currency: c.currency }))
    .sort((a, b) => (a.month < b.month ? -1 : 1));
}

/**
 * Map from month ("YYYY-MM") to the close of that month's last trading-day candle; `timestamp` is that candle's time (the latest one within the month wins).
 *
 * 월 → 그 달 마지막 거래일 봉의 종가(`timestamp`는 그 봉의 시각 — 같은 달 안에서 가장 늦은 것을 고른다).
 */
export type MonthlyCloseMap = Map<string, { closePrice: number; currency: string; timestamp: string }>;

function mergeCandles(byMonth: MonthlyCloseMap, candles: TossCandle[]): void {
  for (const c of candles) {
    const month = c.timestamp.slice(0, 7);
    const existing = byMonth.get(month);
    if (!existing || c.timestamp > existing.timestamp) {
      byMonth.set(month, { closePrice: c.closePrice, currency: c.currency, timestamp: c.timestamp });
    }
  }
}

/**
 * Builds month-end closes from the latest page of daily candles (200 candles, about 9 months, including the current month), using actual traded prices
 * (`adjusted=false`). The page is cached 4 hours. Throws on failure, so your code can fall back to its own cache.
 *
 * 최신 일봉 한 페이지(이번 달·지난달 포함, 약 9개월치)에서 달마다 마지막 거래일 종가를 뽑는다. 실패하면 던진다(호출부가 캐시로 대체).
 */
export async function fetchTossLatestMonthlyCloses(symbol: string, opts: FetchOpts = {}): Promise<MonthlyCloseMap> {
  const byMonth: MonthlyCloseMap = new Map();
  const { candles } = await fetchTossDailyCandlesPage(symbol, undefined, opts, false);
  mergeCandles(byMonth, candles);
  return byMonth;
}

/**
 * Pages back through daily candles (actual prices, 200 per page, each page cached 4 hours) to collect month-end closes for the last `months` months,
 * using each month's last trading day, so holidays don't matter. `reachedStart` is true when the listing start was reached (no older data).
 * The page count is capped (5–80 depending on `months`). Throws on failure.
 *
 * 일봉을 과거로 페이지네이션하며 최근 `months`개월치 월말 종가를 모은다 — 달마다 가장 최근(=timestamp가 가장 큰) 봉의 종가를 고른다.
 * 달력상 마지막 날이 아니라 "그 달 마지막 거래일" 기준이라 휴장일/공휴일과 무관하게 항상 값이 나온다. `reachedStart`는 상장 시작
 * 까지 내려갔는지(더 과거 데이터가 없다는 뜻 — 쓰는 쪽 캐시라면 `coveredFrom='0000-00'`처럼 기록할 수 있다). 실패하면 던진다.
 */
export async function fetchTossMonthlyClosesBack(
  symbol: string,
  months: number,
  opts: FetchOpts = {}
): Promise<{ byMonth: MonthlyCloseMap; reachedStart: boolean }> {
  const byMonth: MonthlyCloseMap = new Map();
  let before: string | undefined;
  let reachedStart = false;
  // 하루 평균 거래일 ~21일 기준 200봉 ≈ 9~10개월치라, 대부분 1~2페이지면
  // 충분하다. 상장 시작이 얼마 안 된 종목처럼 nextBefore가 일찍 null이 되는
  // 경우를 대비해 페이지 수 상한은 요청 기간에 맞춰 넉넉히 둔다(최소 5) —
  // "전체 기간"(months=600) 조회는 상장 초기까지 내려가야 해서 수십
  // 페이지가 필요할 수 있다(AAPL 1980년~ ≈ 60페이지, MARKET_DATA_CHART 20tps라
  // 몇 초). 한 번 끝까지 받으면 coveredFrom='0000-00'으로 캐시돼 이후엔
  // 캐시 경로(최신 1페이지)만 탄다.
  const maxPages = Math.min(80, Math.max(5, Math.ceil(months / 9) + 2));
  for (let page = 0; page < maxPages; page++) {
    const { candles, nextBefore } = await fetchTossDailyCandlesPage(symbol, before, opts, false);
    if (candles.length === 0) {
      reachedStart = page > 0;
      break;
    }
    mergeCandles(byMonth, candles);
    if (!nextBefore) {
      reachedStart = true;
      break;
    }
    if (byMonth.size >= months + 2) break;
    before = nextBefore;
  }
  return { byMonth, reachedStart };
}

/**
 * 직전 거래일 종가 고르기(순수 함수, 테스트 있음) — 등락률 계산용(2026-11-18). 토스 현재가 API엔 전일 종가가 없어서 일봉으로 구한다.
 * 일봉 `timestamp`는 그 거래일의 시작 시각이라, 가격 시각보다 **20시간 넘게 앞선** 봉 중 가장 최근 것을 직전 거래일로 본다 —
 * 오늘 봉은 장 시작(국내 9시·미국 프리마켓 포함)부터 가격 시각까지 길어야 16~17시간이고, 어제 봉은 24시간 이상 앞선다.
 * 주말·휴장일엔 가격 시각이 마지막 거래일이라 그 전 거래일이 고른다(그날의 등락). 못 고르면 null.
 */
export function previousCloseFrom(
  candles: Array<{ timestamp: string; closePrice: number }>,
  priceTime: Date
): number | null {
  const limit = priceTime.getTime() - 20 * 60 * 60 * 1000;
  let best: { t: number; close: number } | null = null;
  for (const c of candles) {
    const t = Date.parse(c.timestamp);
    if (!Number.isFinite(t) || t > limit || !(c.closePrice > 0)) continue;
    if (!best || t > best.t) best = { t, close: c.closePrice };
  }
  return best ? best.close : null;
}

/**
 * Returns the previous trading day's close for a symbol, for computing a daily change rate (Toss's price API has no previous close).
 * `priceTimeIso` is the time of the current price (now if null). Uses the latest daily-candle page (actual prices, cached 4 hours).
 * Returns null when Toss is not configured or on any failure — never throws.
 *
 * 직전 거래일 종가 — 최신 일봉 한 페이지(4시간 캐시)를 쓴다. 토스 미연동·실패면 null.
 */
export async function fetchTossPreviousClose(symbol: string, priceTimeIso: string | null): Promise<number | null> {
  if (!isTossConfigured()) return null;
  try {
    const { candles } = await fetchTossDailyCandlesPage(symbol, undefined, {}, false);
    return previousCloseFrom(candles, priceTimeIso ? new Date(priceTimeIso) : new Date());
  } catch {
    return null;
  }
}

/**
 * One daily candle with actual (unadjusted) prices as numbers; `date` is the trading day (YYYY-MM-DD).
 *
 * 일봉 하나 — 실제 거래 가격(수정주가 아님)을 숫자로. `date`는 그 거래일(YYYY-MM-DD).
 */
export interface DailyCandle {
  /** Trading day, YYYY-MM-DD. / 거래일. */
  date: string;
  /** Open price. / 시가. */
  open: number;
  /** High price. / 고가. */
  high: number;
  /** Low price. / 저가. */
  low: number;
  /** Close price. / 종가. */
  close: number;
  /** Traded volume (shares). / 거래량. */
  volume: number;
  /** Price currency, e.g. "KRW" or "USD". / 가격 통화. */
  currency: string;
}

/**
 * 일봉 `timestamp` → 거래일. 봉 시각은 국내 00:00 KST(= 전날 15:00 UTC), 미국 00:00 ET(= 04~05:00 UTC)라(2026-11-18 실측)
 * 12시간을 더한 UTC 날짜가 두 시장 모두 그 거래일이다(순수 함수, 테스트 있음).
 */
export function candleTradingDate(timestamp: string): string | null {
  const t = Date.parse(timestamp);
  if (!Number.isFinite(t)) return null;
  return new Date(t + 12 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Fetches daily candles for the last `days` calendar days (counted from today in KST), using actual traded prices (`adjusted=false`).
 * Pages back 200 candles at a time, at most 3 pages (about 2.5 years); each page is cached 4 hours. Sorted by date ascending; zero-close candles are dropped.
 * Throws when Toss is not configured or the request fails.
 *
 * 최근 `days`일(달력 기준)의 일봉 — 한 페이지 200봉(약 9개월)씩 과거로 넘긴다(최대 3페이지 ≈ 2년 반). 페이지마다 4시간 캐시.
 * **실제 거래 가격(`adjusted=false`)** — 토스 기본은 수정주가라, 분배금이 많은 ETF는 과거 가격이 실제 체결가와 크게 다르다.
 * 날짜 오름차순, 종가 0인 봉은 뺀다. 토스 자격증명이 없거나 조회가 실패하면 예외를 던진다.
 */
export async function fetchTossDailyCandles(symbol: string, days: number): Promise<DailyCandle[]> {
  const since = addDays(kstToday(), -days); // 한국 날짜 기준(UTC로 자르면 한국 0~9시에 하루 이른 날이 된다)
  const byDate = new Map<string, DailyCandle>();
  let before: string | undefined;
  for (let page = 0; page < 3; page++) {
    const { candles, nextBefore } = await fetchTossDailyCandlesPage(symbol, before, {}, false);
    let oldest: string | null = null;
    for (const c of candles) {
      const date = candleTradingDate(c.timestamp);
      if (!date || !(c.closePrice > 0)) continue;
      if (!oldest || date < oldest) oldest = date;
      if (date < since) continue;
      byDate.set(date, { date, open: c.openPrice, high: c.highPrice, low: c.lowPrice, close: c.closePrice, volume: c.volume, currency: c.currency });
    }
    if (!nextBefore || !oldest || oldest < since) break;
    before = nextBefore;
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

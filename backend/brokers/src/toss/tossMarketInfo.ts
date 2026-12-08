// 토스증권 시장 정보(계좌 무관, 토큰만 필요) — 장 달력·매수 유의사항·지수 일봉·섹터. 공통부는 tossCore.ts.
import { withCache } from '../responseCache';
import { shapeForLog } from '../util/logRedact';
import { tossFetch } from './tossCore';

/** 모양이 다른 응답을 빈 결과(=없음)로 읽지 않는다 — 값 없이 모양만 남기고 던진다(빈 배열을 캐시하지 않게). */
function unexpectedShape(path: string, what: string, raw: unknown): never {
  console.error(`[toss] Unexpected ${path} response shape:`, shapeForLog(raw));
  throw new Error(`토스증권 ${what} 응답 형식이 예상과 다릅니다. 응답 모양(값 제외)을 콘솔 로그에 남겼습니다.`);
}
// ---- 시장 정보(계좌 무관, 토큰만 필요) — 공식 스펙 v1.2.28 확인 2026-11-09. 응답은 문자열 그대로 두고
//      쓰는 쪽이 필요한 것만 숫자로 바꾼다.

/**
 * Fetches the market calendar for `KR` or `US` (`GET /api/v1/market-calendar/{country}`): the previous, current and next business day with
 * session start/end times as KST ISO strings (null for closed sessions); KR sessions are under `integrated` (KRX+NXT). Returned as the raw object; cached 10 minutes.
 *
 * 장 운영 정보(`GET /api/v1/market-calendar/{KR|US}`, `MARKET_INFO`) — 전일/당일/익일 3영업일, 세션별
 *  시작·종료 시각(KST ISO). 휴장 세션은 null. KR은 `integrated`(KRX+NXT 통합) 아래에 세션이 있다. */
export async function fetchTossMarketCalendar(country: 'KR' | 'US'): Promise<Record<string, unknown>> {
  return withCache(`toss:calendar:${country}`, 10 * 60_000, async () => {
    const raw = await tossFetch<any>(`/api/v1/market-calendar/${country}`, 'MARKET_INFO');
    return (raw?.result ?? raw) as Record<string, unknown>;
  });
}

/**
 * A buy warning on a stock (e.g. liquidation trading, short-term overheating, investment warning/risk, VI), as returned by Toss.
 *
 * 종목의 매수 유의사항 한 건(정리매매·단기과열·투자경고·투자위험·VI 등).
 */
export interface TossStockWarning {
  /** Warning type code, as given by Toss. / 유의사항 종류 코드. */
  warningType: string;
  /** Exchange the warning applies to, or null. / 해당 거래소(없으면 null). */
  exchange: string | null;
  /** Start date as given by Toss, or null. / 시작일. */
  startDate: string | null;
  /** End date as given by Toss, or null. / 종료일. */
  endDate: string | null;
}

/**
 * Fetches the buy warnings for one symbol (`GET /api/v1/stocks/{symbol}/warnings`). Returns an empty array when there are none.
 * Cached 30 minutes per symbol, since it has to be called once per stock.
 *
 * @throws Error when the response is not an array (the shape, without values, is logged; nothing is cached).
 *
 * 매수 유의사항(`GET /api/v1/stocks/{symbol}/warnings`, `STOCK`) — 정리매매·단기과열·투자경고·투자위험·VI 등.
 *  종목당 한 번씩 불러야 해서 30분 캐시한다. */
export async function fetchTossStockWarnings(symbol: string): Promise<TossStockWarning[]> {
  return withCache(`toss:warnings:${symbol}`, 30 * 60_000, async () => {
    const raw = await tossFetch<any>(`/api/v1/stocks/${encodeURIComponent(symbol)}/warnings`, 'STOCK');
    const list = raw?.result ?? raw;
    if (!Array.isArray(list)) unexpectedShape('/api/v1/stocks/{symbol}/warnings', '매수 유의사항', raw);
    return list as TossStockWarning[];
  });
}

/**
 * One daily candle of a market indicator (index or bond yield). Values are kept as Toss returns them (strings).
 *
 * 시장 지표 일봉 한 개 — 값은 토스 응답 그대로(문자열).
 */
export interface TossIndicatorCandle {
  /** Candle time (ISO string). / 봉 시각(ISO). */
  timestamp: string;
  /** Closing value as a decimal string. / 종가(소수 문자열). */
  closePrice: string;
}

/**
 * Fetches daily candles of a market indicator (`GET /api/v1/market-indicators/{symbol}/candles`) — supported symbols are KOSPI, KOSDAQ and the KR_BOND_* series
 * only (no US indices). Newest first, up to 200 candles per page, following `nextBefore` for at most `pages` pages. Cached 4 hours.
 *
 * @throws Error when a page has no `candles` array (the shape, without values, is logged; nothing is cached).
 *
 * 시장 지표 일봉(`GET /api/v1/market-indicators/{symbol}/candles`, `MARKET_INDICATOR_CHART`) — 지원 심볼은
 *  KOSPI·KOSDAQ·KR_BOND_* 8종뿐(미국 지수 없음). 최신순, 한 번에 최대 200봉, `nextBefore`로 과거 페이지. */
export async function fetchTossIndicatorDailyCandles(symbol: string, pages: number): Promise<TossIndicatorCandle[]> {
  return withCache(`toss:indicator-candles:${symbol}:${pages}`, 4 * 3600_000, async () => {
    const out: TossIndicatorCandle[] = [];
    let before: string | null = null;
    for (let page = 0; page < pages; page++) {
      const params = new URLSearchParams({ interval: '1d', count: '200' });
      if (before) params.set('before', before);
      const raw = await tossFetch<any>(`/api/v1/market-indicators/${encodeURIComponent(symbol)}/candles?${params}`, 'MARKET_INDICATOR_CHART');
      const data = raw?.result ?? raw;
      if (!Array.isArray(data?.candles)) unexpectedShape('/api/v1/market-indicators/{symbol}/candles', '시장 지표 일봉', raw);
      const candles = data.candles as TossIndicatorCandle[];
      out.push(...candles);
      before = data?.nextBefore ?? null;
      if (!before || candles.length === 0) break;
    }
    return out;
  });
}

/**
 * A sector in Toss's own industry classification.
 *
 * 토스 자체 산업 분류의 섹터 하나.
 */
export interface TossSector {
  /** Sector ID. / 섹터 ID. */
  sectorId: string;
  /** Sector name (Korean). / 섹터 이름. */
  name: string;
  /** Level: 0 = top, 1 = middle, 2 = bottom. / 계층(0 대·1 중·2 소분류). */
  depth: number;
  /** Parent sector ID, or null at the top level. / 상위 섹터 ID(대분류는 null). */
  parentSectorId: string | null;
}

/**
 * Fetches the full sector list (`GET /api/v1/sectors`) — Toss's own industry classification in three levels (depth 0/1/2). Not cached.
 *
 * @throws Error when the response has no `sectors` array (the shape, without values, is logged).
 *
 * 섹터 목록(`GET /api/v1/sectors`, `SECTOR`) — 토스 자체 산업 분류, 대(0)·중(1)·소(2)분류 계층.
 */
export async function fetchTossSectors(): Promise<TossSector[]> {
  const raw = await tossFetch<any>('/api/v1/sectors', 'SECTOR');
  const data = raw?.result ?? raw;
  if (!Array.isArray(data?.sectors)) unexpectedShape('/api/v1/sectors', '섹터 목록', raw);
  return data.sectors as TossSector[];
}

/**
 * Fetches the symbols of the stocks in a sector for `KR` or `US` (`GET /api/v1/sectors/{sectorId}/stocks`). Includes sub-sectors; common stocks only (no ETFs). Not cached.
 *
 * @throws Error when the response has no `stocks` array (the shape, without values, is logged).
 *
 * 섹터 구성 주식(`GET /api/v1/sectors/{sectorId}/stocks`, `SECTOR`) — 하위 섹터 포함, **보통주만**(ETF 없음).
 */
export async function fetchTossSectorStocks(sectorId: string, marketCountry: 'KR' | 'US'): Promise<string[]> {
  const raw = await tossFetch<any>(
    `/api/v1/sectors/${encodeURIComponent(sectorId)}/stocks?marketCountry=${marketCountry}`,
    'SECTOR'
  );
  const data = raw?.result ?? raw;
  if (!Array.isArray(data?.stocks)) unexpectedShape('/api/v1/sectors/{sectorId}/stocks', '섹터 구성 주식', raw);
  return (data.stocks as Array<{ symbol: string }>).map((s) => s.symbol);
}

/**
 * Fetches the symbols of ETFs classified under a sector for `KR` or `US` (`GET /api/v1/sectors/{sectorId}/etfs`). Sub-sectors are not included,
 * so querying only a top-level sector misses ETFs filed under its middle or bottom levels. Not cached.
 *
 * @throws Error when the response has no `etfs` array (the shape, without values, is logged).
 *
 * 섹터 관련 ETF(`GET /api/v1/sectors/{sectorId}/etfs`, `SECTOR`) — 그 섹터로 분류된 ETF. **하위 섹터 미포함**이라
 *  대분류만 부르면 중·소분류에 들어간 ETF를 놓친다(공식 스펙 v1.2.28). */
export async function fetchTossSectorEtfs(sectorId: string, marketCountry: 'KR' | 'US'): Promise<string[]> {
  const raw = await tossFetch<any>(
    `/api/v1/sectors/${encodeURIComponent(sectorId)}/etfs?marketCountry=${marketCountry}`,
    'SECTOR'
  );
  const data = raw?.result ?? raw;
  if (!Array.isArray(data?.etfs)) unexpectedShape('/api/v1/sectors/{sectorId}/etfs', '섹터 관련 ETF', raw);
  return (data.etfs as Array<{ symbol: string }>).map((s) => s.symbol);
}

/** `from`/`to` are inclusive YYYY-MM-DD (`orderedAt`-based, per docs). */

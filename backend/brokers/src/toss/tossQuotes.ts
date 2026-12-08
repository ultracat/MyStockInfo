// 토스증권 시세 — 환율·종목 정보·현재가. 공통부는 tossCore.ts.
import { shapeForLog } from '../util/logRedact';
import { DEFAULT_TTL_MS, PORTFOLIO_TTL_MS, withCache } from '../responseCache';
import type { FetchOpts } from '../types';
import type { components } from './tossSpec.gen';
import { RawTossExchangeRateResponse, TossExchangeRateResponse, toNum, tossFetch } from './tossCore';
/**
 * Fetches the Toss exchange rate for a currency pair (`GET /api/v1/exchange-rate`, e.g. `USD`→`KRW`). Rates are converted from strings to numbers.
 * Cached 30 seconds per pair; pass `forceRefresh` to bypass.
 *
 * 토스증권 환율 조회(`GET /api/v1/exchange-rate`) — 문자열 환율을 숫자로 바꿔 돌려준다. 통화쌍마다 30초 캐시.
 *
 * @throws Error when the response does not have the expected shape (the shape, without values, is logged).
 */
export async function fetchTossExchangeRate(
  baseCurrency: string,
  quoteCurrency: string,
  opts: FetchOpts = {}
): Promise<TossExchangeRateResponse> {
  return withCache(
    `toss:fx:${baseCurrency}:${quoteCurrency}`,
    PORTFOLIO_TTL_MS,
    async () => {
      const params = new URLSearchParams({ baseCurrency, quoteCurrency });
      const raw = await tossFetch<any>(`/api/v1/exchange-rate?${params}`, 'MARKET_INFO');
      const data = raw?.result ?? raw;

      // rate is a decimal-formatted STRING per the schema ("1380.5"), not a
      // JSON number — checking `typeof data.rate !== 'number'` here always
      // failed against a real response, so this call silently threw on
      // every live use. The caller swallowed that failure (live rate was
      // a nice-to-have with a manual fallback), which is why it went
      // unnoticed rather than surfacing as an error.
      if (!data || typeof data !== 'object' || typeof data.rate !== 'string') {
        console.error('[toss] Unexpected /api/v1/exchange-rate response shape:', shapeForLog(raw));
        throw new Error(
          '토스증권 환율 조회 응답 형식이 예상과 다릅니다. 응답 모양(값 제외)을 콘솔 로그에 남겼습니다.'
        );
      }

      const rawRate = data as RawTossExchangeRateResponse;
      return {
        baseCurrency: rawRate.baseCurrency,
        quoteCurrency: rawRate.quoteCurrency,
        rate: toNum(rawRate.rate),
        midRate: rawRate.midRate === null || rawRate.midRate === undefined ? null : toNum(rawRate.midRate),
        basisPoint:
          rawRate.basisPoint === null || rawRate.basisPoint === undefined ? null : toNum(rawRate.basisPoint),
        rateChangeType: rawRate.rateChangeType ?? null,
        validFrom: rawRate.validFrom ?? null,
        validUntil: rawRate.validUntil ?? null,
      };
    },
    opts
  );
}

type RawTossStockInfo = components['schemas']['StockInfo'];

/**
 * Fetches basic stock information (`GET /api/v1/stocks`, `STOCK` group) — not
 * account-scoped, works for both KR (e.g. "005930") and US (e.g. "AAPL")
 * symbols in the same call, up to 200 comma-separated per request per docs.
 * Useful for filling in a stock name from its code instead of asking the user
 * to type it. Returned as Toss sends it; cached 5 seconds per symbol set.
 *
 * 종목 기본 정보 조회(`GET /api/v1/stocks`, `STOCK` 그룹) — 계좌와 무관하고 국내·미국 종목을 한 번에(최대 200개) 조회한다.
 * 종목코드로 종목명을 채울 때 쓸 수 있다. 응답 그대로 돌려주며 종목 묶음마다 5초 캐시.
 */
export async function fetchTossStockInfo(symbols: string[], opts: FetchOpts = {}): Promise<RawTossStockInfo[]> {
  const key = [...symbols].sort().join(',');
  return withCache(
    `toss:stockinfo:${key}`,
    DEFAULT_TTL_MS,
    async () => {
      const params = new URLSearchParams({ symbols: symbols.join(',') });
      const raw = await tossFetch<any>(`/api/v1/stocks?${params}`, 'STOCK');
      const data = raw?.result ?? raw;

      if (!Array.isArray(data)) {
        console.error('[toss] Unexpected /api/v1/stocks response shape:', shapeForLog(raw));
        throw new Error(
          '토스증권 종목정보 조회 응답 형식이 예상과 다릅니다. 응답 모양(값 제외)을 콘솔 로그에 남겼습니다.'
        );
      }

      return data as RawTossStockInfo[];
    },
    opts
  );
}

type RawTossPriceItem = components['schemas']['PriceResponse'];

/**
 * Current price of one symbol, with the price converted from Toss's decimal string to a number.
 *
 * 종목 하나의 현재가 — 토스의 문자열 가격을 숫자로 바꾼 것.
 */
export interface TossPriceItem {
  /** Symbol, e.g. "005930" or "AAPL". / 종목 코드. */
  symbol: string;
  /** Last traded price, in `currency`. / 현재가(`currency` 단위). */
  lastPrice: number;
  /** Price currency, e.g. "KRW" or "USD". / 가격 통화. */
  currency: string;
  /**
   * Time of this price (ISO), optional in the spec, else null — used to pick the previous trading day when computing a change rate.
   *
   * 이 가격의 시각(ISO) — 명세상 선택 필드. 등락률 계산에서 "직전 거래일"을 고르는 데 쓴다(tossMonthlyClose.ts `previousCloseFrom`).
   */
  timestamp: string | null;
}

/**
 * Fetches current prices (`GET /api/v1/prices`) for KR and US symbols in one call (not account-scoped; up to 200 symbols per request per the docs).
 * `lastPrice` is converted from a decimal string to a number. Cached 5 seconds per symbol set; pass `forceRefresh` to bypass.
 *
 * 현재가 조회 (`GET /api/v1/prices`, `MARKET_DATA` group, 공식 스펙
 * openapi.tossinvest.com/openapi-docs/latest/openapi.json 확인, checked
 * 2026-08-17) — `/api/v1/stocks`처럼 계좌와 무관하고 KR/US 심볼을 한 API로
 * 커버하며 최대 200개 콤마 동시조회. `lastPrice`는 다른 토스 금액 필드와
 * 마찬가지로 문자열(`format: decimal`)로 내려와서 여기서 number로 변환해
 * 넘긴다. 계좌 밖 종목의 현재가를 채울 때 쓸 수 있다.
 *
 * @throws Error when the response is not an array (the shape, without values, is logged).
 */
export async function fetchTossPrices(symbols: string[], opts: FetchOpts = {}): Promise<TossPriceItem[]> {
  const key = [...symbols].sort().join(',');
  return withCache(
    `toss:prices:${key}`,
    DEFAULT_TTL_MS,
    async () => {
      const params = new URLSearchParams({ symbols: symbols.join(',') });
      const raw = await tossFetch<any>(`/api/v1/prices?${params}`, 'MARKET_DATA');
      const data = raw?.result ?? raw;

      if (!Array.isArray(data)) {
        console.error('[toss] Unexpected /api/v1/prices response shape:', shapeForLog(raw));
        throw new Error(
          '토스증권 현재가 조회 응답 형식이 예상과 다릅니다. 응답 모양(값 제외)을 콘솔 로그에 남겼습니다.'
        );
      }

      return (data as RawTossPriceItem[]).map((item) => ({
        symbol: item.symbol,
        lastPrice: toNum(item.lastPrice),
        currency: item.currency,
        timestamp: item.timestamp ?? null,
      }));
    },
    opts
  );
}

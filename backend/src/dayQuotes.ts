import {
  fetchKisOverseasPriceDetail,
  fetchKisStockValuation,
  fetchTossPreviousClose,
  fetchTossPrices,
  hasUsableTossToken,
  isBrokerApiError,
  isKisConfigured,
  isTossConfigured,
  type TossPriceItem,
} from '@ultracat/korea-broker-api';
import { toErrorReply } from './core/errors';
import { isLatestSessionTrade, openedToday, type Market } from './marketSession';
import { isKisSymbolError, KR_SYMBOL_RE } from './stockNameResolver';

// 대시보드 "오늘 손익"의 빈칸 채우기 — 증권사가 전일 종가를 주지 않는 보유(CSV 증권사·NH·키움·LS·DB·KB·KIS 해외)의 현재가와 전일 종가를
// **한 출처에서 함께** 받는다. 어느 보유에 쓸지·믿을 만한지는 화면 계산(frontend/src/calc/todayPnl.ts)이 정한다.

/** 해외 종목코드(티커) — 영문으로 시작. 펀드 코드 같은 긴 코드를 토스에 보내지 않게 짧게 제한한다. */
export const US_SYMBOL_RE = /^[A-Z][A-Z0-9.-]{0,9}$/;
/** 한 번에 받는 종목 수 상한(라우트가 400으로 거절). */
export const MAX_DAY_QUOTE_SYMBOLS = 300;
export const TOSS_CHUNK = 200;
/** 묶음이 통째로 거절됐을 때 나눠 다시 묻는 최대 횟수. */
const MAX_RETRY_GROUPS = 10;

export interface DayQuote {
  symbol: string;
  price: number;
  /** 직전 거래일 종가 — 국내 KIS는 기준가(권리락·액면분할 당일은 조정된 값), 토스는 일봉의 실제 종가. */
  previousClose: number;
  currency: 'KRW' | 'USD';
  source: 'toss' | 'kis';
}

export interface DayQuotesResult {
  quotes: DayQuote[];
  /** 가장 최근 거래일에 거래가 없던 종목(거래 정지 등) — 시세의 등락이 며칠 전 것이라 주지 않는다. 다른 증권사에 다시 묻지도 않는다. */
  untraded: string[];
  /** 토스 현재가가 실패했으면 다른 라우트의 오류 본문과 같은 모양(밀려남이면 code `BROKER_TOKEN_REVOKED`) — 관심종목 `?quotes=1`과 같다. */
  tossError: unknown;
}

/**
 * KIS 시세에는 체결 시각이 없다 — 오늘 장이 열렸는데 거래량이 0이면서 등락이 있으면 오늘의 등락이 아니다(정지 중 기준가만 바뀐 종목 등).
 * 거래량 0이고 현재가가 기준가와 같으면 변동 0이 맞다. 거래량을 모르면(빈 값) 판단하지 않는다.
 */
function isUntradedMove(market: Market, volume: string | undefined, price: number, base: number, now: Date): boolean {
  return volume !== undefined && volume.trim() !== '' && Number(volume) === 0 && price !== base && openedToday(market, now);
}

/** 인증·허용 IP·호출 한도가 아닌 4xx — 모르는 종목 하나 때문에 묶음 전체가 거절됐을 수 있다. */
function isBatchRejection(err: unknown): boolean {
  return isBrokerApiError(err) && err.status >= 400 && err.status < 500 && ![401, 403, 429].includes(err.status);
}

/** 토스 현재가 한 묶음 — 거절되면 더 작은 묶음으로 **한 번만** 나눠 묻고, 그래도 거절된 묶음은 뺀다. 전부 거절이면 처음 오류를 던진다. */
export async function tossPrices(symbols: string[]): Promise<TossPriceItem[]> {
  try {
    return await fetchTossPrices(symbols);
  } catch (err) {
    // 토큰 발급 실패도 4xx로 올 수 있다 — 쓸 토큰이 있을 때만 나눈다(묶음마다 발급을 되풀이하지 않게)
    if (symbols.length === 1 || !isBatchRejection(err) || !(await hasUsableTossToken())) throw err;
    const size = Math.ceil(symbols.length / MAX_RETRY_GROUPS);
    const got: TossPriceItem[] = [];
    let accepted = false;
    for (let i = 0; i < symbols.length; i += size) {
      try {
        got.push(...(await fetchTossPrices(symbols.slice(i, i + size))));
        accepted = true;
      } catch (e) {
        if (!isBatchRejection(e)) throw e;
      }
    }
    if (!accepted) throw err;
    return got;
  }
}

export const positive = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * 순서: 국내는 KIS 먼저(현재가와 KRX 기준가가 한 응답에 온다 — 토스 일봉 종가는 NXT 시간외 가격이라 기준가와 다르다), 없으면 토스.
 * 해외는 토스 먼저, 없으면 KIS 현재가상세. 토스는 관심종목과 같은 함수만 부른다: 밀려났으면 다시 발급하지 않고 그 회차에는 더 부르지 않는다.
 * KIS는 한 종목씩 — 종목과 상관없는 오류(토큰·네트워크)면 거기서 멈춘다(종목마다 토큰 발급을 되풀이하지 않게).
 */
export async function fetchDayQuotes(symbols: string[], now: Date = new Date()): Promise<DayQuotesResult> {
  const unique = [...new Set(symbols.map((s) => s.trim().toUpperCase()))];
  const kr = unique.filter((s) => KR_SYMBOL_RE.test(s));
  const us = unique.filter((s) => US_SYMBOL_RE.test(s));
  const found = new Map<string, DayQuote>();
  const untraded = new Set<string>();
  const missing = (list: string[]) => list.filter((s) => !found.has(s) && !untraded.has(s));
  let tossError: unknown;
  const hasKis = isKisConfigured();
  let kisDown = !hasKis;

  const fromToss = async (list: string[]): Promise<void> => {
    if (!isTossConfigured()) return;
    for (let i = 0; i < list.length && tossError === undefined; i += TOSS_CHUNK) {
      try {
        const prices = await tossPrices(list.slice(i, i + TOSS_CHUNK));
        await Promise.all(
          prices.map(async (p) => {
            const symbol = p.symbol.toUpperCase();
            const price = positive(p.lastPrice);
            const { currency, timestamp } = p;
            // 체결 시각을 모르면 어느 날의 등락인지 알 수 없다
            if (!price || !timestamp || (currency !== 'KRW' && currency !== 'USD')) return;
            if (!isLatestSessionTrade(currency === 'KRW' ? 'KR' : 'US', new Date(timestamp), now)) return void untraded.add(symbol);
            const previousClose = positive(await fetchTossPreviousClose(symbol, timestamp));
            if (previousClose) found.set(symbol, { symbol, price, previousClose, currency, source: 'toss' });
          }),
        );
        // 일봉 함수는 오류를 삼킨다 — 그 사이 밀려났으면(쓸 토큰이 사라짐) 한 번 더 불러 그 오류를 받는다. 밀려난 상태에선 네트워크도 재발급도 없이 던진다.
        if (!(await hasUsableTossToken())) await fetchTossPrices(list.slice(i, i + 1), { forceRefresh: true });
      } catch (err) {
        tossError = err; // 밀려남이면 아래 toErrorReply가 알린다(다시 연결 전까지 한 번)
      }
    }
  };

  const fromKis = async (list: string[], fetchOne: (symbol: string, now: Date) => Promise<DayQuote | 'untraded' | null>): Promise<void> => {
    for (const symbol of list) {
      if (kisDown) return;
      try {
        const quote = await fetchOne(symbol, now);
        if (quote === 'untraded') untraded.add(symbol);
        else if (quote) found.set(symbol, quote);
      } catch (err) {
        if (!isKisSymbolError(err)) kisDown = true;
      }
    }
  };

  await Promise.all([fromKis(kr, kisDomestic), fromToss(hasKis ? us : [...us, ...kr])]);
  if (hasKis) await fromToss(missing(kr)); // KIS 키가 없으면 국내도 이미 토스에 물었다
  await fromKis(missing(us), kisOverseas);

  return { quotes: [...found.values()], untraded: [...untraded], tossError: tossError === undefined ? null : toErrorReply(tossError).json };
}

async function kisDomestic(symbol: string, now: Date): Promise<DayQuote | 'untraded' | null> {
  const row = await fetchKisStockValuation(symbol);
  const price = positive(row?.stck_prpr);
  const previousClose = positive(row?.stck_sdpr);
  if (!price || !previousClose) return null;
  if (isUntradedMove('KR', row?.acml_vol, price, previousClose, now)) return 'untraded';
  return { symbol, price, previousClose, currency: 'KRW', source: 'kis' };
}

async function kisOverseas(symbol: string, now: Date): Promise<DayQuote | 'untraded' | null> {
  const row = await fetchKisOverseasPriceDetail(symbol);
  const price = positive(row?.last);
  const previousClose = positive(row?.base);
  if (!price || !previousClose || row?.curr !== 'USD') return null;
  if (isUntradedMove('US', row.tvol, price, previousClose, now)) return 'untraded';
  return { symbol, price, previousClose, currency: 'USD', source: 'kis' };
}

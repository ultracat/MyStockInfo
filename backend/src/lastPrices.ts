import { fetchKisDomesticPrice, fetchKisOverseasPriceDetail, isKisConfigured, isTossConfigured } from '@ultracat/korea-broker-api';
import { toErrorReply } from './core/errors';
import { positive, TOSS_CHUNK, tossPrices, US_SYMBOL_RE } from './dayQuotes';
import { isKisSymbolError, KR_SYMBOL_RE } from './stockNameResolver';

// 실현손익 "판 뒤 주가"의 현재가(GET /api/quotes/last) — 이미 판 종목이라 보유에도 관심종목에도 없을 수 있다.
// 오늘 손익용(dayQuotes.ts)과 다른 점: 전일 종가가 필요 없어 종목별 일봉을 부르지 않고(토스는 200종목에 한 번), 거래가 멈춘 종목도
// 빼지 않고 마지막 체결 시각을 함께 준다 — 오래됐는지는 화면 계산(frontend/src/calc/afterSale.ts)이 정한다.

export interface LastPrice {
  symbol: string;
  price: number;
  currency: 'KRW' | 'USD';
  /** 마지막 체결 시각 — 토스만 준다. */
  tradedAt: string | null;
  source: 'toss' | 'kis';
}

export interface LastPricesResult {
  quotes: LastPrice[];
  hasToss: boolean;
  hasKis: boolean;
  /** 토스 현재가가 실패했으면 다른 라우트의 오류 본문과 같은 모양(밀려남이면 code `BROKER_TOKEN_REVOKED`). */
  tossError: unknown;
}

/**
 * 토스 먼저(묶음 조회), 못 받은 종목만 KIS로 한 종목씩. 토스는 밀려났으면 다시 발급하지 않고 그 회차에는 더 부르지 않는다.
 * KIS는 종목과 상관없는 오류(토큰·네트워크)면 거기서 멈춘다(종목마다 토큰 발급을 되풀이하지 않게).
 */
export async function fetchLastPrices(symbols: string[]): Promise<LastPricesResult> {
  const unique = [...new Set(symbols.map((s) => s.trim().toUpperCase()))].filter((s) => KR_SYMBOL_RE.test(s) || US_SYMBOL_RE.test(s));
  const found = new Map<string, LastPrice>();
  const hasToss = isTossConfigured();
  const hasKis = isKisConfigured();
  let tossError: unknown;

  for (let i = 0; hasToss && tossError === undefined && i < unique.length; i += TOSS_CHUNK) {
    try {
      for (const p of await tossPrices(unique.slice(i, i + TOSS_CHUNK))) {
        const symbol = p.symbol.toUpperCase();
        const price = positive(p.lastPrice);
        if (price && (p.currency === 'KRW' || p.currency === 'USD')) found.set(symbol, { symbol, price, currency: p.currency, tradedAt: p.timestamp, source: 'toss' });
      }
    } catch (err) {
      tossError = err;
    }
  }

  for (const symbol of hasKis ? unique.filter((s) => !found.has(s)) : []) {
    try {
      const quote = KR_SYMBOL_RE.test(symbol) ? { price: await fetchKisDomesticPrice(symbol), currency: 'KRW' as const } : await kisOverseas(symbol);
      const price = positive(quote?.price);
      if (quote && price) found.set(symbol, { symbol, price, currency: quote.currency, tradedAt: null, source: 'kis' });
    } catch (err) {
      if (!isKisSymbolError(err)) break;
    }
  }

  return { quotes: [...found.values()], hasToss, hasKis, tossError: tossError === undefined ? null : toErrorReply(tossError).json };
}

async function kisOverseas(symbol: string): Promise<{ price: string | undefined; currency: 'USD' } | null> {
  const row = await fetchKisOverseasPriceDetail(symbol);
  return row?.curr === 'USD' ? { price: row.last, currency: 'USD' } : null;
}

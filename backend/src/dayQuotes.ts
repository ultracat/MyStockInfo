import {
  fetchKisOverseasPriceDetail,
  fetchKisStockValuation,
  fetchTossPreviousClose,
  fetchTossPrices,
  isKisConfigured,
  isTossConfigured,
} from '@ultracat/korea-broker-api';
import { toErrorReply } from './core/errors';
import { isKisSymbolError, KR_SYMBOL_RE } from './stockNameResolver';

// 대시보드 "오늘 손익"의 빈칸 채우기 — 증권사가 전일 종가를 주지 않는 보유(CSV 증권사·NH·키움·LS·DB·KB·KIS 해외)의 현재가와 전일 종가를
// **한 출처에서 함께** 받는다. 어느 보유에 쓸지·믿을 만한지는 화면 계산(frontend/src/calc/todayPnl.ts)이 정한다.

/** 해외 종목코드(티커) — 영문으로 시작. 펀드 코드 같은 긴 코드를 토스에 보내지 않게 짧게 제한한다. */
const US_SYMBOL_RE = /^[A-Z][A-Z0-9.-]{0,9}$/;
/** 한 번에 받는 종목 수 상한(라우트가 400으로 거절). */
export const MAX_DAY_QUOTE_SYMBOLS = 300;
const TOSS_CHUNK = 200;
/** 마지막 체결이 이보다 오래됐으면(거래 정지 등) 그날의 등락은 "오늘"이 아니다 — 가장 긴 연휴보다 길게. */
const STALE_TRADE_MS = 11 * 24 * 60 * 60 * 1000;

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
  /** 토스 현재가가 실패했으면 다른 라우트의 오류 본문과 같은 모양(밀려남이면 code `BROKER_TOKEN_REVOKED`) — 관심종목 `?quotes=1`과 같다. */
  tossError: unknown;
}

const positive = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * 순서: 국내는 KIS 먼저(현재가와 KRX 기준가가 한 응답에 온다 — 토스 일봉 종가는 NXT 시간외 가격이라 기준가와 다르다), 없으면 토스.
 * 해외는 토스 먼저, 없으면 KIS 현재가상세. 토스는 관심종목과 같은 함수만 부른다: 밀려났으면 다시 발급하지 않고 그 회차에는 더 부르지 않는다.
 * KIS는 한 종목씩 — 종목과 상관없는 오류(토큰·네트워크)면 거기서 멈춘다(종목마다 토큰 발급을 되풀이하지 않게).
 */
export async function fetchDayQuotes(symbols: string[]): Promise<DayQuotesResult> {
  const unique = [...new Set(symbols.map((s) => s.trim().toUpperCase()))];
  const kr = unique.filter((s) => KR_SYMBOL_RE.test(s));
  const us = unique.filter((s) => US_SYMBOL_RE.test(s));
  const found = new Map<string, DayQuote>();
  const missing = (list: string[]) => list.filter((s) => !found.has(s));
  let tossError: unknown;
  const hasKis = isKisConfigured();
  let kisDown = !hasKis;

  const fromToss = async (list: string[]): Promise<void> => {
    if (!isTossConfigured()) return;
    for (let i = 0; i < list.length && tossError === undefined; i += TOSS_CHUNK) {
      try {
        const prices = await fetchTossPrices(list.slice(i, i + TOSS_CHUNK));
        await Promise.all(
          prices.map(async (p) => {
            const symbol = p.symbol.toUpperCase();
            const price = positive(p.lastPrice);
            const { currency, timestamp } = p;
            if (!price || (currency !== 'KRW' && currency !== 'USD')) return;
            if (timestamp && Date.now() - Date.parse(timestamp) > STALE_TRADE_MS) return;
            const previousClose = positive(await fetchTossPreviousClose(symbol, timestamp));
            if (previousClose) found.set(symbol, { symbol, price, previousClose, currency, source: 'toss' });
          }),
        );
      } catch (err) {
        tossError = err; // 밀려남이면 아래 toErrorReply가 알린다(다시 연결 전까지 한 번)
      }
    }
  };

  const fromKis = async (list: string[], fetchOne: (symbol: string) => Promise<DayQuote | null>): Promise<void> => {
    for (const symbol of list) {
      if (kisDown) return;
      try {
        const quote = await fetchOne(symbol);
        if (quote) found.set(symbol, quote);
      } catch (err) {
        if (!isKisSymbolError(err)) kisDown = true;
      }
    }
  };

  await Promise.all([fromKis(kr, kisDomestic), fromToss(hasKis ? us : [...us, ...kr])]);
  if (hasKis) await fromToss(missing(kr)); // KIS 키가 없으면 국내도 이미 토스에 물었다
  await fromKis(missing(us), kisOverseas);

  return { quotes: [...found.values()], tossError: tossError === undefined ? null : toErrorReply(tossError).json };
}

async function kisDomestic(symbol: string): Promise<DayQuote | null> {
  const row = await fetchKisStockValuation(symbol);
  const price = positive(row?.stck_prpr);
  const previousClose = positive(row?.stck_sdpr);
  return price && previousClose ? { symbol, price, previousClose, currency: 'KRW', source: 'kis' } : null;
}

async function kisOverseas(symbol: string): Promise<DayQuote | null> {
  const row = await fetchKisOverseasPriceDetail(symbol);
  const price = positive(row?.last);
  const previousClose = positive(row?.base);
  return price && previousClose && row?.curr === 'USD' ? { symbol, price, previousClose, currency: 'USD', source: 'kis' } : null;
}

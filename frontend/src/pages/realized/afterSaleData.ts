import type { SaleGroup } from '../../calc/afterSale';
import { isQuotable } from '../../calc/afterSale';
import type { DailyCandle, LastPrice, LastPrices } from '../../types';

// "판 뒤 주가"가 받는 시세(테스트: frontend/test/afterSaleData.test.ts) — 현재가는 한 번에, 분할 확인용 일봉은 종목마다 받아 이 창에 잠시 둔다.
// 카드를 접었다 펴거나 연도를 오가도 다시 묻지 않는다. api는 `window`를 읽어 테스트에서 못 부르므로 넘겨받는다.

const QUOTE_TTL_MS = 5 * 60_000;
/** 백엔드의 일봉 캐시와 같게. */
const CANDLE_TTL_MS = 4 * 60 * 60_000;
/** 백엔드 상한(MAX_DAY_QUOTE_SYMBOLS)과 같게. */
const MAX_SYMBOLS = 300;
/** 일봉을 동시에 받는 종목 수 — 다른 화면의 토스 요청을 밀어내지 않게 적게. */
const CANDLE_WORKERS = 3;
/** 일봉이 잇달아 이만큼 실패하면 종목 탓이 아니라고 보고 멈춘다. */
const MAX_CANDLE_FAILURES = 3;

export interface AfterSaleApi {
  getLastPrices: (symbols: string[]) => Promise<LastPrices>;
  getDailyCandles: (symbol: string, days: number) => Promise<{ candles: DailyCandle[] }>;
}

export interface AfterSaleData extends Omit<LastPrices, 'quotes'> {
  quotes: Map<string, LastPrice>;
  candles: Map<string, DailyCandle[]>;
}

const quoteCache = new Map<string, { quote: LastPrice | null; at: number }>();
const candleCache = new Map<string, { candles: DailyCandle[]; since: string; at: number }>();
let status: Omit<LastPrices, 'quotes'> = { hasToss: false, hasKis: false, tossError: null };

export function clearAfterSaleData(): void {
  quoteCache.clear();
  candleCache.clear();
}

const daysSince = (date: string, now: number) => Math.ceil((now - Date.parse(`${date}T00:00:00Z`)) / 86400_000) + 10;

/**
 * 묶음들의 현재가와 일봉. `isCurrent`가 거짓이 되면(연도를 바꿈·카드를 접음) 더 묻지 않고 null. `force`면 현재가를 다시 받는다.
 * 일봉은 토스만 준다 — 토스 키가 없거나 현재가에서 실패했으면 부르지 않는다.
 */
export async function loadAfterSaleData(
  groups: SaleGroup[],
  api: AfterSaleApi,
  opts: { isCurrent: () => boolean; onProgress?: (done: number, total: number) => void; force?: boolean; now?: () => number }
): Promise<AfterSaleData | null> {
  const now = opts.now ?? Date.now;
  const targets = groups.filter(isQuotable);
  const symbols = [...new Set(targets.map((g) => g.symbol))].slice(0, MAX_SYMBOLS);
  const wanted = symbols.filter((s) => {
    const c = quoteCache.get(s);
    return opts.force || !c || now() - c.at > QUOTE_TTL_MS;
  });
  if (wanted.length > 0) {
    const { quotes, ...rest } = await api.getLastPrices(wanted);
    status = rest;
    const got = new Map(quotes.map((q) => [q.symbol.toUpperCase(), q]));
    // 실패·키 없음 때의 빈 값은 두지 않는다 — 키를 넣거나 다시 연결한 뒤 바로 다시 묻게
    const complete = !rest.tossError && (rest.hasToss || rest.hasKis);
    for (const s of wanted) {
      const quote = got.get(s) ?? null;
      if (quote || complete) quoteCache.set(s, { quote, at: now() });
      else quoteCache.delete(s);
    }
  }
  if (!opts.isCurrent()) return null;

  const quotes = new Map<string, LastPrice>();
  for (const s of symbols) {
    const q = quoteCache.get(s)?.quote;
    if (q) quotes.set(s, q);
  }
  const candles = new Map<string, DailyCandle[]>();
  const queue: { symbol: string; since: string }[] = [];
  if (status.hasToss && !status.tossError) {
    for (const s of quotes.keys()) {
      const since = targets.filter((g) => g.symbol === s).reduce((min, g) => (g.firstDate < min ? g.firstDate : min), '9999');
      const c = candleCache.get(s);
      if (c && c.since <= since && now() - c.at < CANDLE_TTL_MS) candles.set(s, c.candles);
      else queue.push({ symbol: s, since });
    }
  }
  const total = queue.length;
  let done = 0;
  let failures = 0;
  const worker = async () => {
    while (queue.length > 0 && failures < MAX_CANDLE_FAILURES && opts.isCurrent()) {
      const { symbol, since } = queue.shift()!;
      try {
        const res = await api.getDailyCandles(symbol, daysSince(since, now()));
        candleCache.set(symbol, { candles: res.candles, since, at: now() });
        candles.set(symbol, res.candles);
        failures = 0;
      } catch {
        failures++; // 이 종목은 "분할 확인 못 함"이 된다
      }
      if (opts.isCurrent()) opts.onProgress?.(++done, total);
    }
  };
  if (total > 0) opts.onProgress?.(0, total);
  await Promise.all(Array.from({ length: Math.min(CANDLE_WORKERS, total) }, worker));
  return opts.isCurrent() ? { ...status, quotes, candles } : null;
}

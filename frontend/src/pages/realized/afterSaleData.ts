import type { SaleGroup } from '../../calc/afterSale';
import { isQuotable } from '../../calc/afterSale';
import type { DailyCandle, LastPrice, LastPrices } from '../../types';

// "판 뒤 주가"가 받는 시세(테스트: frontend/test/afterSaleData.test.ts) — 현재가는 한 번에, 분할 확인용 일봉은 종목마다 받아 이 창에 잠시 둔다.
// 카드를 접었다 펴거나 연도를 오가도 다시 묻지 않는다. api는 `window`를 읽어 테스트에서 못 부르므로 넘겨받는다.

export const QUOTE_TTL_MS = 5 * 60_000;
/** 백엔드의 일봉 캐시와 같게. */
const CANDLE_TTL_MS = 4 * 60 * 60_000;
/** 한 번에 묻는 종목 수 — 백엔드 상한(MAX_DAY_QUOTE_SYMBOLS)과 같게. 넘으면 나눠 묻는다. */
const MAX_SYMBOLS = 300;
/** 일봉을 동시에 받는 종목 수 — 다른 화면의 토스 요청을 밀어내지 않게 적게. */
const CANDLE_WORKERS = 3;
/** 일봉이 잇달아 이만큼 실패하면 종목 탓이 아니라고 보고 멈춘다. */
const MAX_CANDLE_FAILURES = 3;

export interface AfterSaleApi {
  getLastPrices: (symbols: string[]) => Promise<LastPrices>;
  getDailyCandles: (symbol: string, days: number) => Promise<{ candles: DailyCandle[] }>;
}

export interface AfterSaleData {
  quotes: Map<string, LastPrice>;
  candles: Map<string, DailyCandle[]>;
  /** 키 등록 여부 — 한 번도 물은 적이 없으면 null(원화·달러 종목이 없는 해). */
  hasToss: boolean | null;
  hasKis: boolean | null;
  /** 조회가 중간에 멈춰 시세가 있는지 모르는 종목. */
  incomplete: Set<string>;
  /** **이번 조회**의 실패 — 다른 해를 받다 난 실패는 섞이지 않는다. */
  tossError: LastPrices['tossError'];
  kisError: LastPrices['kisError'];
  /** 보이는 시세 가운데 가장 먼저 받은 때. */
  fetchedAt: number | null;
}

const quoteCache = new Map<string, { quote: LastPrice | null; at: number }>();
const candleCache = new Map<string, { candles: DailyCandle[]; since: string; at: number }>();
let keys: Pick<AfterSaleData, 'hasToss' | 'hasKis'> = { hasToss: null, hasKis: null };

export function clearAfterSaleData(): void {
  quoteCache.clear();
  candleCache.clear();
  keys = { hasToss: null, hasKis: null };
}

const failed = (d: Pick<AfterSaleData, 'tossError' | 'kisError'>) => d.tossError !== null || d.kisError !== null;
/** 다시 보일 때 뒤에서 받다 실패했으면 잘 받았던 앞의 값(받은 때가 적혀 있다)을 그대로 둔다. */
export const keepsPrevious = (prev: Pick<AfterSaleData, 'tossError' | 'kisError'>, next: Pick<AfterSaleData, 'tossError' | 'kisError'>) => !failed(prev) && failed(next);

const daysSince = (date: string, now: number) => Math.ceil((now - Date.parse(`${date}T00:00:00Z`)) / 86400_000) + 10;

/**
 * 묶음들의 현재가와 일봉. `isCurrent`가 거짓이 되면(연도를 바꿈·카드를 접음) 더 묻지 않고 null. `force`면 현재가를 다시 받는다.
 * 일봉은 토스만 준다 — 이번에 토스가 실패했으면 새로 묻지 않지만, 받아 둔 일봉은 늘 쓴다(이미 찾은 분할을 잊지 않게).
 */
export async function loadAfterSaleData(
  groups: SaleGroup[],
  api: AfterSaleApi,
  opts: { isCurrent: () => boolean; onProgress?: (done: number, total: number) => void; force?: boolean; now?: () => number }
): Promise<AfterSaleData | null> {
  const now = opts.now ?? Date.now;
  const targets = groups.filter(isQuotable);
  const symbols = [...new Set(targets.map((g) => g.symbol))];
  const wanted = symbols.filter((s) => {
    const c = quoteCache.get(s);
    return opts.force || !c || now() - c.at > QUOTE_TTL_MS;
  });
  const received = new Map<string, { quote: LastPrice; at: number }>();
  const incomplete = new Set<string>();
  let tossError: LastPrices['tossError'] = null;
  let kisError: LastPrices['kisError'] = null;
  for (let i = 0; i < wanted.length; i += MAX_SYMBOLS) {
    const batch = wanted.slice(i, i + MAX_SYMBOLS);
    if (tossError || kisError) {
      for (const s of batch) incomplete.add(s); // 앞 묶음에서 막혔다 — 같은 실패를 되풀이하지 않는다
      continue;
    }
    const res = await api.getLastPrices(batch);
    keys = { hasToss: res.hasToss, hasKis: res.hasKis };
    ({ tossError, kisError } = res);
    for (const s of res.incomplete) incomplete.add(s.toUpperCase());
    const got = new Map(res.quotes.map((q) => [q.symbol.toUpperCase(), q]));
    for (const s of batch) {
      const quote = got.get(s) ?? null;
      if (quote) received.set(s, { quote, at: now() });
      // 실패가 섞인 답은 기억하지 않는다 — 키를 넣거나 토스를 다시 연결한 뒤 펼치면 바로 다시 묻게.
      // 토스가 실패해 KIS로 채운 값도 같다(토스여야 체결 시각과 분할 확인이 있다).
      const settled = quote ? quote.source === 'toss' || !tossError : !tossError && !kisError && !incomplete.has(s) && (res.hasToss || res.hasKis);
      if (settled) quoteCache.set(s, { quote, at: now() });
      else quoteCache.delete(s);
    }
    if (!opts.isCurrent()) return null;
  }
  if (!opts.isCurrent()) return null;

  const quotes = new Map<string, LastPrice>();
  let fetchedAt: number | null = null;
  for (const s of symbols) {
    const c = received.get(s) ?? quoteCache.get(s);
    if (!c?.quote) continue;
    quotes.set(s, c.quote);
    fetchedAt = fetchedAt === null ? c.at : Math.min(fetchedAt, c.at);
  }
  const candles = new Map<string, DailyCandle[]>();
  const queue: { symbol: string; since: string }[] = [];
  for (const s of quotes.keys()) {
    const since = targets.filter((g) => g.symbol === s).reduce((min, g) => (g.firstDate < min ? g.firstDate : min), '9999');
    const c = candleCache.get(s);
    if (c) candles.set(s, c.candles); // 오래됐어도 새로 받기 전까지는 쓴다
    if (c && c.since <= since && now() - c.at < CANDLE_TTL_MS) continue;
    if (keys.hasToss && !tossError) queue.push({ symbol: s, since });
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
  return opts.isCurrent() ? { ...keys, quotes, candles, incomplete, tossError, kisError, fetchedAt } : null;
}

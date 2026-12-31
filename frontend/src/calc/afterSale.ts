import type { BrokerId, DailyCandle, LastPrice, StoredTrade } from '../types';
import { sortByText, sortByValue } from './sort';

// 실현손익 "판 뒤 주가"(순수 함수, 테스트: frontend/test/afterSale.test.ts) — 그해 판 종목의 판 가격과 지금 주가를 견준다.
// 앱의 가격은 수정주가가 아니라 실제 거래 가격이라, 판 뒤 액면분할·병합이 있으면 그대로 견주면 틀린다. 그래서 일봉으로 확인하고
// 의심되면 숫자를 내지 않는다(splitCheck).

export interface SaleGroup {
  /** `종목코드|통화`. */
  key: string;
  symbol: string;
  name: string | null;
  currency: string;
  /** 판 매매 하나하나(날짜·주당 가격) — 분할 확인은 평균이 아니라 이 값으로 한다. */
  sells: { date: string; price: number }[];
  firstDate: string;
  lastDate: string;
  quantity: number;
  /** 수량 × 가격의 합(수수료·세금을 빼기 전). */
  sellAmount: number;
  /** 첫 매도 다음 날부터 같은 종목을 다시 샀는가(모든 계좌). */
  boughtAgain: boolean;
}

/**
 * 고른 해·증권사의 매도를 종목마다 묶는다. 매수 기록이 없는 매도도 넣는다(원가를 쓰지 않는다).
 * 모의투자 매매는 저장소에 들어오지 않는다(backend routes/trades.ts). 수량이나 금액이 0인 매도는 판 가격을 몰라 뺀다.
 */
export function saleGroups(trades: StoredTrade[], year: number, broker: 'ALL' | BrokerId): SaleGroup[] {
  const groups = new Map<string, SaleGroup>();
  const keyOf = (t: StoredTrade) => `${t.symbol.toUpperCase()}|${t.currency}`;
  const inOrder = [...trades].sort((a, b) => (a.executedAt < b.executedAt ? -1 : a.executedAt > b.executedAt ? 1 : 0));
  for (const t of inOrder) {
    if (t.side !== 'SELL' || t.executedAt.slice(0, 4) !== String(year) || (broker !== 'ALL' && t.broker !== broker)) continue;
    if (!(t.quantity > 0) || !(t.amount > 0)) continue;
    const date = t.executedAt.slice(0, 10);
    const key = keyOf(t);
    let g = groups.get(key);
    if (!g) {
      g = { key, symbol: t.symbol.toUpperCase(), name: null, currency: t.currency, sells: [], firstDate: date, lastDate: date, quantity: 0, sellAmount: 0, boughtAgain: false };
      groups.set(key, g);
    }
    g.name = t.name || g.name;
    g.sells.push({ date, price: t.amount / t.quantity });
    g.lastDate = date;
    g.quantity += t.quantity;
    g.sellAmount += t.amount;
  }
  for (const t of inOrder) {
    const g = groups.get(keyOf(t));
    if (g && t.side === 'BUY' && t.executedAt.slice(0, 10) > g.firstDate) g.boughtAgain = true;
  }
  return [...groups.values()];
}

/** 시세를 물을 수 있는 묶음 — 원화·달러만. */
export const isQuotable = (g: SaleGroup): boolean => g.currency === 'KRW' || g.currency === 'USD';

/**
 * 하루 사이 이만큼 넘게 달라지면 분할·병합을 의심한다. 국내는 하루 가격 제한이 ±30%라 넘을 수 없고(레버리지 ETF·정리매매는 예외),
 * 미국은 제한이 없어 넓게 잡는다 — 2대 1 분할(0.5배)은 걸리고 3대 2(0.67배)는 놓친다.
 */
const DAY_JUMP: Record<string, readonly [number, number]> = { KRW: [0.69, 1.31], USD: [0.6, 1.7] };
/** 판 가격이 그날 저가~고가를 이만큼 넘게 벗어나면 같은 종목의 같은 단위 가격이 아니다(종목코드 재사용 등). 시간외 거래 몫의 여유. */
const RANGE_SLACK = 1.25;
/** 일봉이 없을 때 — 판 가격 대비 지금 주가가 이 밖이면 확인하지 못한 채 숫자를 내지 않는다. */
const UNCHECKED_RATIO = [0.55, 1.8] as const;

const outside = (v: number, [lo, hi]: readonly [number, number]) => v < lo || v > hi;
/** 가격이 [저가, 고가]에서 떨어진 배수(안이면 1). 저가·고가가 없는 봉은 종가로 잰다. */
function distance(price: number, c: DailyCandle): number {
  const low = c.low > 0 ? c.low : c.close;
  const high = c.high > 0 ? c.high : c.close;
  return Math.max(1, low / price, price / high);
}

/** `from`번째 봉부터 마지막 봉, 지금 주가까지 하루에 크게 뛴 곳이 있는가. */
function breaksAfter(from: number, candles: DailyCandle[], price: number, jump: readonly [number, number]): boolean {
  if (candles.length === 0) return false;
  for (let i = from + 1; i < candles.length; i++) if (outside(candles[i].close / candles[i - 1].close, jump)) return true;
  return outside(price / candles[candles.length - 1].close, jump);
}

/**
 * 판 날부터 지금까지 가격이 이어지는가. `candles`는 날짜 오름차순의 실제 가격 일봉(없으면 null).
 * - `ok` — 판 가격이 그날 가격대 안이고, 그 뒤로 하루에 크게 뛴 날이 없다.
 * - `suspect` — 이어지지 않는다. 숫자를 내지 않는다.
 * - `unchecked` — 일봉이 판 날까지 닿지 않아 다 확인하지 못했지만, 있는 일봉에 뛴 날이 없고 비율은 있을 법하다.
 *
 * 매매 날짜가 한국 날짜인 미국 매도는 그 전날 거래일의 것일 수 있어, 그날 봉과 바로 앞 봉 중 판 가격에 가까운 쪽부터 본다.
 */
export function splitCheck(sells: { date: string; price: number }[], price: number, currency: string, candles: DailyCandle[] | null): 'ok' | 'suspect' | 'unchecked' {
  const jump = DAY_JUMP[currency] ?? DAY_JUMP.USD;
  let unchecked = false;
  for (const s of sells) {
    const next = candles ? candles.findIndex((c) => c.date >= s.date) : -1;
    const same = candles && next >= 0 && candles[next].date === s.date ? next : -1;
    const before = candles ? (next < 0 ? candles.length : next) - 1 : -1;
    if (!candles || (same < 0 && before < 0)) {
      // 일봉이 판 날까지 닿지 않아도 있는 만큼은 본다 — 그 안의 분할은 확실히 판 뒤의 일이다
      if (candles && breaksAfter(0, candles, price, jump)) return 'suspect';
      if (outside(price / s.price, UNCHECKED_RATIO)) return 'suspect';
      unchecked = true;
      continue;
    }
    const from = same >= 0 && (before < 0 || distance(s.price, candles[same]) <= distance(s.price, candles[before])) ? same : before;
    if (distance(s.price, candles[from]) > RANGE_SLACK) return 'suspect';
    if (breaksAfter(from, candles, price, jump)) return 'suspect';
  }
  return unchecked ? 'unchecked' : 'ok';
}

export type AfterSaleExcludeReason = 'currency' | 'no-quote' | 'failed' | 'stale' | 'split';

export const AFTER_SALE_EXCLUDE_TEXT: Record<AfterSaleExcludeReason, string> = {
  split: '액면분할이 있었는지 확인',
  'no-quote': '현재가를 받지 못함',
  failed: '이번에 조회하지 못함',
  stale: '최근 2주 동안 거래 없음',
  currency: '원화·달러가 아닌 통화',
};

export interface AfterSaleRow {
  group: SaleGroup;
  quote: LastPrice;
  /** (지금 주가 − 판 평균가) ÷ 판 평균가. */
  changeRate: number;
  /** (지금 주가 − 판 평균가) × 판 수량, 종목 통화. */
  diff: number;
  /** `diff`를 적용 환율로 — 환율이 없으면 null. */
  diffKrw: number | null;
  splitChecked: boolean;
}

export interface AfterSaleExcluded {
  group: SaleGroup;
  reason: AfterSaleExcludeReason;
  /** 분할이 의심될 때만 — 두 가격을 나란히 보이되 견주지 않는다. */
  quote: LastPrice | null;
}

export interface AfterSale {
  rows: AfterSaleRow[];
  excluded: AfterSaleExcluded[];
  /** 견준 종목의 원화 차이 합 — 하나라도 환율이 없으면 null. */
  totalDiffKrw: number | null;
  /** 합계 차이 ÷ 판 금액 합(같은 적용 환율로 환산). */
  totalRate: number | null;
}

const STALE_MS = 14 * 86400_000;

/**
 * `usdRate`는 적용 환율(설정의 수동 환율, 없으면 실시간) — 판 금액과 지금 금액을 같은 환율로 바꾸므로 원화 차이에는 판 뒤 환율 변동이 들어가지 않는다.
 * `incomplete`는 조회가 중간에 멈춰 시세가 있는지 모르는 종목 — 상장폐지 등으로 시세가 없는 종목과 가른다.
 */
export function afterSale(
  groups: SaleGroup[],
  quotes: ReadonlyMap<string, LastPrice>,
  candles: ReadonlyMap<string, DailyCandle[]>,
  usdRate: number | null,
  now: number,
  incomplete: ReadonlySet<string> = new Set()
): AfterSale {
  const rows: AfterSaleRow[] = [];
  const excluded: AfterSaleExcluded[] = [];
  let sellKrw = 0;
  let totalDiffKrw: number | null = 0;
  for (const group of groups) {
    const drop = (reason: AfterSaleExcludeReason, quote: LastPrice | null = null) => void excluded.push({ group, reason, quote });
    const quote = quotes.get(group.symbol);
    if (!isQuotable(group)) drop('currency');
    // 같은 코드가 다른 시장의 종목일 수 있다
    else if (!quote && incomplete.has(group.symbol)) drop('failed');
    else if (!quote || quote.currency !== group.currency) drop('no-quote');
    else if (quote.tradedAt && now - Date.parse(quote.tradedAt) > STALE_MS) drop('stale');
    else {
      const check = splitCheck(group.sells, quote.price, group.currency, candles.get(group.symbol) ?? null);
      if (check === 'suspect') {
        drop('split', quote);
        continue;
      }
      const diff = quote.price * group.quantity - group.sellAmount;
      const rate = group.currency === 'KRW' ? 1 : usdRate;
      const diffKrw = rate === null ? null : diff * rate;
      rows.push({ group, quote, changeRate: diff / group.sellAmount, diff, diffKrw, splitChecked: check === 'ok' });
      totalDiffKrw = totalDiffKrw === null || diffKrw === null ? null : totalDiffKrw + diffKrw;
      if (rate !== null) sellKrw += group.sellAmount * rate;
    }
  }
  if (rows.length === 0) totalDiffKrw = null;
  return { rows, excluded, totalDiffKrw, totalRate: totalDiffKrw !== null && sellKrw > 0 ? totalDiffKrw / sellKrw : null };
}

/** 요약 한 줄 — 몇 종목을 견줬고 나머지는 왜 뺐는지. 금액이 없어 가릴 것도 없다. */
export function afterSaleSummary({ rows, excluded }: AfterSale): string {
  const up = rows.filter((r) => r.changeRate > 0).length;
  const down = rows.filter((r) => r.changeRate < 0).length;
  const same = rows.length - up - down;
  const parts = [`판 종목 ${rows.length + excluded.length}개 중 ${rows.length}개를 비교했습니다.`];
  if (rows.length > 0) parts.push(`판 뒤 오른 종목 ${up}개, 내린 종목 ${down}개${same ? `, 그대로인 종목 ${same}개` : ''}입니다.`);
  const reasons = (Object.keys(AFTER_SALE_EXCLUDE_TEXT) as AfterSaleExcludeReason[])
    .map((r) => ({ r, n: excluded.filter((e) => e.reason === r).length }))
    .filter((x) => x.n > 0);
  if (reasons.length > 0) parts.push(`뺀 종목: ${reasons.map((x) => `${AFTER_SALE_EXCLUDE_TEXT[x.r]} ${x.n}개`).join(', ')}.`);
  return parts.join(' ');
}

export type AfterSaleSortKey = 'name' | 'date' | 'rate' | 'diff';

/** 표 정렬 — 차이는 원화로(통화가 섞여 있다), 환율이 없는 줄은 맨 뒤. */
export function sortAfterSale(rows: AfterSaleRow[], key: AfterSaleSortKey, asc: boolean): AfterSaleRow[] {
  switch (key) {
    case 'name':
      return sortByText(rows, (r) => r.group.name || r.group.symbol, asc);
    case 'rate':
      return sortByValue(rows, (r) => r.changeRate, asc);
    case 'diff':
      return sortByValue(rows, (r) => r.diffKrw, asc);
    default:
      return sortByText(rows, (r) => r.group.lastDate, asc);
  }
}

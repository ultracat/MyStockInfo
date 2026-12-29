// 시간가중 수익률(추정 일별 연결) — 분석 화면. 다 판 종목까지 넣는다. 순수 함수, 테스트 frontend/test/timeWeighted.test.ts.
//
// 계산 단위는 (증권사, 계좌, 종목) 하나 = unit. 매매내역을 처음부터 훑어 수량을 만들고, **지금 보유 수량과 맞는 unit만** 쓴다.
// 액면분할·무상증자·입고·빠진 매매내역은 모두 수량이 어긋나는 것으로 드러난다(앱에는 분할을 따로 다루는 곳이 없다) — 짐작해 고치지 않고 뺀다.
//
// 아는 가격(월말 실제 종가, 매매한 날의 체결 평균가)을 원화로 바꿔 그 사이 날들은 일정한 비율로 변했다고 보고 채운 뒤, 날마다 수익률을 내서 곱한다.
// 하루는 둘로 나눈다: ① 어제 갖고 있던 것이 오늘 체결가까지 변한 비율 ② 매매 뒤부터 하루 끝까지. 그래서 큰돈이 오가도 그 전의 등락이 묽어지지 않는다.
// 사이 날의 가격은 추정이라 진짜 일별 시간가중 수익률의 근사다(월말 값과 매매 금액은 실제 값이라 달 전체 손익은 맞는다).
//
// 가격은 실제 종가(수정주가 아님). 월말 종가나 환율을 못 구한 값은 0이나 오늘 값으로 대신하지 않는다.
import { resolveDividendAccountId } from '../accountLabels';
import { dividendKey, groupDividendsByAccountSymbol } from '../dividendMatch';
import type { AccountLabel, BrokerId, DividendRecord, StoredTrade } from '../types';
import { holdingValue, type FlatHolding, type MonthlyCloses, type ToKrw } from './overview';

export type TwrPeriod = '12m' | 'ytd' | '3y' | 'all';
/** 날짜(YYYY-MM-DD) → 원/달러. 없거나 null이면 모르는 것. */
export type RatesByDate = Record<string, number | null | undefined>;

export type TwrExcludeReason =
  | 'holdings-unknown'
  | 'no-trades'
  | 'quantity'
  | 'oversold'
  | 'currency'
  | 'price'
  | 'price-mismatch'
  | 'fx';

export interface TwrUnit {
  key: string;
  broker: BrokerId;
  accountId: string;
  symbol: string;
  name: string;
  currency: string;
  /** 날짜순, 같은 날은 매수 먼저(하루 안의 순서는 알 수 없다). */
  trades: StoredTrade[];
  dividends: DividendRecord[];
  /** 매매내역으로 계산한 수량 / 지금 보유 수량(보유를 못 받았으면 null). */
  computedQty: number;
  heldQty: number | null;
  lastPrice: number | null;
  /** 지금 평가금액(원화). 들고 있지 않으면 0, 환율이 없으면 null. */
  heldValueKrw: number | null;
  /** 수량 단계에서 이미 빠진 이유(기간과 상관없음). */
  reason: TwrExcludeReason | null;
}

/** 보유를 다 받지 못한 증권사·계좌 — 그 계좌는 수량을 맞춰 볼 수 없다. */
export interface HoldingGaps {
  failedBrokers: BrokerId[];
  failedAccounts: { broker: BrokerId; accountId: string }[];
  partialAccounts: { broker: BrokerId; accountId: string }[];
}

export interface TwrUnits {
  units: TwrUnit[];
  /** 매매내역에서 계좌·종목을 찾지 못한 배당. */
  unmatchedDividends: DividendRecord[];
}

const sameQty = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-5, 1e-6 * Math.max(Math.abs(a), Math.abs(b)));
const dayOf = (t: StoredTrade) => t.executedAt.slice(0, 10);

export function buildTwrUnits(
  holdings: FlatHolding[],
  trades: StoredTrade[],
  dividends: DividendRecord[],
  labels: AccountLabel[],
  gaps: HoldingGaps,
  toKrw: ToKrw
): TwrUnits {
  const account = (broker: BrokerId, id: string) => resolveDividendAccountId(labels, broker, id) ?? '';
  const heldBy = new Map<string, FlatHolding[]>();
  const tradesBy = new Map<string, StoredTrade[]>();
  const accountsBy = new Map<BrokerId, Set<string>>();
  const push = <T extends { broker: BrokerId; accountId: string; symbol: string }>(m: Map<string, T[]>, row: T) => {
    const id = account(row.broker, row.accountId);
    const key = dividendKey(row.broker, id, row.symbol);
    m.set(key, [...(m.get(key) ?? []), row]);
    accountsBy.set(row.broker, (accountsBy.get(row.broker) ?? new Set()).add(id));
  };
  for (const h of holdings) if (h.quantity > 0) push(heldBy, h);
  for (const t of trades) push(tradesBy, t);
  const divsBy = groupDividendsByAccountSymbol(dividends, labels, (b) => {
    const set = accountsBy.get(b);
    return set?.size === 1 ? [...set][0] : null;
  });

  const unknownAccounts = new Set([...gaps.failedAccounts, ...gaps.partialAccounts].map((a) => `${a.broker}|${account(a.broker, a.accountId)}`));
  const units: TwrUnit[] = [];
  for (const key of new Set([...heldBy.keys(), ...tradesBy.keys()])) {
    const held = heldBy.get(key) ?? [];
    const list = [...(tradesBy.get(key) ?? [])].sort((a, b) =>
      dayOf(a) !== dayOf(b) ? (dayOf(a) < dayOf(b) ? -1 : 1) : a.side === b.side ? 0 : a.side === 'BUY' ? -1 : 1
    );
    const first = held[0] ?? list[0];
    const accountId = account(first.broker, first.accountId);
    let qty = 0;
    let oversold = false;
    for (const t of list) {
      qty += t.side === 'BUY' ? t.quantity : -t.quantity;
      if (qty < 0 && !sameQty(qty, 0)) oversold = true;
      if (sameQty(qty, 0)) qty = 0;
    }
    const heldQty = held.reduce((s, h) => s + h.quantity, 0);
    const unknown = gaps.failedBrokers.includes(first.broker) || unknownAccounts.has(`${first.broker}|${accountId}`);
    const currency = list[0]?.currency ?? held[0]?.currency ?? 'KRW';
    const mixed = list.some((t) => t.currency !== currency) || held.some((h) => h.currency !== null && h.currency !== currency);
    let value: number | null = 0;
    for (const h of held) {
      const v = toKrw(holdingValue(h), h.currency);
      value = v === null || value === null ? null : value + v;
    }
    units.push({
      key,
      broker: first.broker,
      accountId,
      symbol: first.symbol,
      name: held.find((h) => h.name)?.name ?? [...list].reverse().find((t) => t.name)?.name ?? first.symbol,
      currency,
      trades: list,
      dividends: divsBy.get(key) ?? [],
      computedQty: qty,
      heldQty: unknown ? null : heldQty,
      lastPrice: held.find((h) => h.lastPrice > 0)?.lastPrice ?? null,
      heldValueKrw: value,
      reason: unknown
        ? 'holdings-unknown'
        : list.length === 0
          ? 'no-trades'
          : oversold
            ? 'oversold'
            : !sameQty(qty, heldQty)
              ? 'quantity'
              : mixed || (currency !== 'KRW' && currency !== 'USD')
                ? 'currency'
                : null,
    });
  }
  const matched = new Set(units.flatMap((u) => u.dividends));
  return { units, unmatchedDividends: dividends.filter((d) => !matched.has(d)) };
}

// ---- 달·기간 ---------------------------------------------------------------------------------------------------------------

export function addMonths(month: string, n: number): string {
  const i = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}
const daysIn = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
/** 그 달을 평가하는 날 — 말일, 이번 달은 오늘. */
export const valuationDate = (month: string, today: string) => (month === today.slice(0, 7) ? today : `${month}-${String(daysIn(month)).padStart(2, '0')}`);
const dayCount = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

/** 고른 기간의 달들 — 쓸 수 있는 매매내역이 그보다 늦게 시작하면 첫 매수 달부터. 쓸 unit이 없으면 빈 배열. */
export function twrMonths(units: TwrUnit[], period: TwrPeriod, today: string): string[] {
  const last = today.slice(0, 7);
  const firstTrade = units
    .filter((u) => !u.reason)
    .map((u) => dayOf(u.trades[0]).slice(0, 7))
    .sort()[0];
  if (!firstTrade) return [];
  const from = { '12m': addMonths(last, -11), ytd: `${last.slice(0, 4)}-01`, '3y': addMonths(last, -35), all: firstTrade }[period];
  return monthsBetween(from > firstTrade ? from : firstTrade, last);
}

/** unit의 월말 수량 — `months` 각 달과 그 직전 달(월초 수량). */
function monthEndQty(u: TwrUnit, months: string[]): number[] {
  let i = 0;
  let q = 0;
  return [addMonths(months[0], -1), ...months].map((m) => {
    for (; i < u.trades.length && dayOf(u.trades[i]).slice(0, 7) <= m; i++) {
      q += u.trades[i].side === 'BUY' ? u.trades[i].quantity : -u.trades[i].quantity;
      if (sameQty(q, 0)) q = 0;
    }
    return q;
  });
}
const inMonths = (date: string, months: string[]) => date.slice(0, 7) >= months[0] && date.slice(0, 7) <= months[months.length - 1];
const activeIn = (u: TwrUnit, months: string[]) => u.trades.some((t) => inMonths(dayOf(t), months)) || monthEndQty(u, months).some((q) => q > 0);

export interface TwrNeeds {
  /** 월말 종가가 필요한 종목(그 기간 월말에 한 번이라도 들고 있던 것). */
  symbols: string[];
  /** 종목마다 종가가 꼭 있어야 하는 달(그 달 말에 들고 있던 지난 달들) — 덜 받은 종목을 다시 받을지 가른다. */
  closeMonths: Record<string, string[]>;
  /** 가장 이른 종가 달(기간 직전 달). */
  fromMonth: string;
  /** 원/달러가 필요한 날짜 — 월말(지수 환산에도 쓴다)·달러 매매일·달러 배당일. */
  fxDates: string[];
}

export function twrNeeds(units: TwrUnit[], months: string[], today: string): TwrNeeds | null {
  if (!months.length) return null;
  const all = [addMonths(months[0], -1), ...months];
  const closeMonths: Record<string, string[]> = {};
  const dates = new Set(all.map((m) => valuationDate(m, today)));
  for (const u of units) {
    if (u.reason || !activeIn(u, months)) continue;
    monthEndQty(u, months).forEach((q, i) => {
      if (!(q > 0)) return;
      const list = (closeMonths[u.symbol] ??= []);
      if (all[i] < today.slice(0, 7) && !list.includes(all[i])) list.push(all[i]);
    });
    if (u.currency === 'USD') for (const t of u.trades) if (inMonths(dayOf(t), months)) dates.add(dayOf(t));
    for (const d of u.dividends) if (d.currency === 'USD' && inMonths(d.paidDate, months)) dates.add(d.paidDate.slice(0, 10));
  }
  return { symbols: Object.keys(closeMonths).sort(), closeMonths, fromMonth: all[0], fxDates: [...dates].filter((d) => d <= today).sort() };
}

// ---- 계산 ------------------------------------------------------------------------------------------------------------------

export interface TwrMonth {
  month: string;
  /** 'blank' = 환율이 없어 계산하지 못한 달, 'empty' = 들고 있던 종목이 없던 달(0%로 잇는다). */
  status: 'ok' | 'blank' | 'empty';
  r: number | null;
  startKrw: number | null;
  endKrw: number | null;
  buyKrw: number | null;
  sellKrw: number | null;
  dividendKrw: number | null;
  /** 큰돈이 들고 난 날에 다른 종목의 가격이 추정값이던 달 — 오차가 클 수 있다. */
  largeFlow: boolean;
}

export interface TwrExcluded {
  unit: TwrUnit;
  reason: TwrExcludeReason;
  /** 종가가 없는 달('price'). */
  months?: string[];
}

export interface TwrResult {
  months: TwrMonth[];
  from: string | null;
  to: string | null;
  days: number;
  /** 계산하지 못한 달이 하나라도 있으면 null(건너뛰고 잇지 않는다). */
  cumulative: number | null;
  /** 1년(365일) 이상일 때만. */
  annualised: number | null;
  blankMonths: string[];
  emptyMonths: string[];
  largeFlowMonths: string[];
  /** 체결가와 월말 종가가 크게 다르지만 분할 증거가 없어 실제 등락으로 보고 넣은 종목. */
  bigMoves: TwrUnit[];
  includedCount: number;
  /** 그중 지금은 다 판 것. */
  closedCount: number;
  excluded: TwrExcluded[];
  /** 지금 평가금액 / 기간 매매금액 중 계산에 든 비율(0~1). 나눌 값이 없거나 원화로 못 바꾸는 것이 있으면 null. */
  heldCoverage: number | null;
  tradeCoverage: number | null;
  /** 수수료·세금이 기록되지 않아 비용 0으로 센 거래. */
  unknownFeeTrades: number;
  /** 넣지 못한 배당 — 계좌·종목을 못 찾았거나, 기간 전에 판 종목의 것이거나, 다룰 수 없는 통화. */
  skippedDividends: number;
}

/** 체결가가 앞뒤 월말 종가와 이 배수 넘게 다르면 들여다본다. */
const BIG_MOVE = 1.8;
const SPLIT_FACTORS = [2, 3, 4, 5, 8, 10, 15, 20, 25, 30, 40, 50, 100];
const within = (a: number, b: number, times: number) => a <= b * times && b <= a * times;

/**
 * 다 판 **뒤에** 분할돼 종가만 분할 비율로 어긋난 증거가 있는가. 들고 있는 동안의 분할은 수량이 어긋나 이미 빠졌으므로 다 판 구간만 본다.
 * 그 구간 체결가와 앞뒤 월말 종가의 비율이 **모두** 같은 분할 비율 근처여야 한다 — 상장 첫날 급등처럼 일부만 어긋나면 실제 등락이다.
 */
function looksSplit(u: TwrUnit, closeOf: (month: string) => number | null): boolean {
  let qty = 0;
  let ratios: number[] = [];
  let months = new Set<string>();
  for (const t of u.trades) {
    const month = dayOf(t).slice(0, 7);
    months.add(month);
    if (t.price > 0)
      for (const c of [closeOf(addMonths(month, -1)), closeOf(month)]) if (c !== null) ratios.push(t.price / c);
    qty += t.side === 'BUY' ? t.quantity : -t.quantity;
    if (!sameQty(qty, 0)) continue;
    // 한 달 안에 사고판 구간은 월말 종가를 쓰지 않으니 상관없다
    if (months.size > 1 && ratios.length >= 2) {
      const mean = Math.exp(ratios.reduce((s, r) => s + Math.log(r), 0) / ratios.length);
      const k = Math.max(mean, 1 / mean);
      if (ratios.every((r) => within(r, mean, 1.35)) && SPLIT_FACTORS.some((f) => within(k, f, 1.2))) return true;
    }
    qty = 0;
    ratios = [];
    months = new Set();
  }
  return false;
}

/** unit 하나의 한 달 — 배열 첨자는 날짜(0 = 월초, 곧 전달 말). 금액은 원화. */
interface UnitMonth {
  qty: number[];
  /** 하루 끝 평가 / 어제 수량을 오늘 체결가(매매가 없으면 하루 끝 가격)로 평가한 값. */
  end: number[];
  mid: number[];
  buy: number[];
  sell: number[];
  /** 판 돈 중 어제부터 갖고 있던 주식 몫 — 같은 날 산 돈에 쓰인 것으로 본다. */
  sellPrior: number[];
  /** 그날 체결가나 월말 종가가 있는가(없으면 추정 가격). */
  known: boolean[];
}

/** `p0`·`p1`은 월초·월말 원화 가격(안 들고 있으면 null), `rateOf`는 매매일 환율. 같은 날의 매매 순서는 결과에 영향을 주지 않는다. */
function buildUnitMonth(trades: StoredTrade[], days: number, q0: number, p0: number | null, p1: number | null, rateOf: (t: StoredTrade) => number): UnitMonth {
  const zeros = () => new Array<number>(days + 1).fill(0);
  const [qty, end, mid, buy, sell, sellPrior] = [zeros(), zeros(), zeros(), zeros(), zeros(), zeros()];
  const free = zeros(); // 단가 0 매수(분할·무상증자로 늘어난 주식)
  const bought = zeros();
  const sold = zeros();
  const soldPaid = zeros();
  const paid = zeros();
  const paidQty = zeros();
  for (const t of trades) {
    const d = Math.min(days, Number(dayOf(t).slice(8, 10)));
    const rate = rateOf(t);
    const fee = ((t.commission ?? 0) + (t.tax ?? 0)) * rate;
    const amount = t.amount * rate;
    if (t.side === 'BUY') {
      buy[d] += amount + fee;
      if (amount > 0) bought[d] += t.quantity;
      else free[d] += t.quantity;
    } else {
      sell[d] += amount - fee;
      sold[d] += t.quantity;
      soldPaid[d] += amount;
    }
    if (amount > 0) {
      paid[d] += amount;
      paidQty[d] += t.quantity;
    }
  }
  // 분할: 그날 이후 기준으로 예전 가격을 나눠 이어 준다. after[d] = d일 뒤에 있을 분할 비율의 곱
  const ratio = new Array<number>(days + 1).fill(1);
  qty[0] = q0;
  for (let d = 1; d <= days; d++) {
    if (free[d] > 0 && qty[d - 1] > 0) ratio[d] = (qty[d - 1] + free[d]) / qty[d - 1];
    const q = qty[d - 1] + free[d] + bought[d] - sold[d];
    qty[d] = sameQty(q, 0) ? 0 : q;
  }
  const after = new Array<number>(days + 1).fill(1);
  for (let d = days - 1; d >= 0; d--) after[d] = after[d + 1] * ratio[d + 1];

  const marks: Array<[number, number]> = [];
  const known = new Array<boolean>(days + 1).fill(false);
  const mark = (d: number, price: number) => {
    if (!(price > 0)) return;
    marks.push([d, price / after[d]]);
    known[d] = true;
  };
  if (p0 !== null) mark(0, p0);
  for (let d = 1; d <= days; d++) {
    if (d === days && p1 !== null) mark(d, p1); // 말일에 매매가 있어도 하루 끝은 종가
    // 어제 없던 주식을 사서 그날 일부를 팔았으면 판 가격이 나중 가격이다(상장 첫날 급등). 그 밖에는 순서를 모르니 평균
    else if (qty[d - 1] === 0 && bought[d] > 0 && soldPaid[d] > 0) mark(d, soldPaid[d] / sold[d]);
    else if (paidQty[d] > 0) mark(d, paid[d] / paidQty[d]);
  }
  let k = 0;
  const price = zeros();
  for (let d = 0; d <= days && marks.length; d++) {
    while (k < marks.length - 1 && marks[k + 1][0] <= d) k++;
    const [a, pa] = marks[k];
    const next = marks[k + 1];
    price[d] = d <= a || !next ? pa : pa * (next[1] / pa) ** ((d - a) / (next[0] - a));
  }
  for (let d = 0; d <= days; d++) {
    end[d] = qty[d] * price[d] * after[d];
    if (d === 0) continue;
    const trade = paidQty[d] > 0 ? paid[d] / paidQty[d] / after[d] : price[d];
    mid[d] = qty[d - 1] * trade * after[d - 1];
    if (free[d] > 0 && qty[d - 1] === 0) buy[d] += free[d] * trade * after[d]; // 처음부터 공짜로 받은 주식은 수익이 아니라 그 값만큼 들어온 돈
    if (sold[d] > 0) sellPrior[d] = Math.max(0, sell[d]) * Math.min(1, (qty[d - 1] * ratio[d]) / sold[d]);
  }
  return { qty, end, mid, buy, sell, sellPrior, known };
}

/** 받은 날 들고 있던 값의 이 비율을 넘는 배당은 판 주식에서 나온 것으로 본다. */
const LATE_DIVIDEND_RATIO = 0.1;
const LATE_DIVIDEND_DAYS = 180;

export function computeTwr(
  { units, unmatchedDividends }: TwrUnits,
  months: string[],
  today: string,
  closes: MonthlyCloses,
  rates: RatesByDate,
  toKrw: ToKrw,
  includeDividends = true
): TwrResult {
  const excluded: TwrExcluded[] = [];
  const included: TwrUnit[] = [];
  const bigMoves: TwrUnit[] = [];
  const thisMonth = today.slice(0, 7);
  const rateOn = (currency: string, date: string): number | null => (currency === 'KRW' ? 1 : (rates[date] ?? null));

  const closeMaps = new Map<string, Map<string, { closePrice: number; currency: string }>>();
  const priceOf = (u: TwrUnit, month: string): number | null => {
    let m = closeMaps.get(u.symbol);
    if (!m) closeMaps.set(u.symbol, (m = new Map((closes[u.symbol] ?? []).map((c) => [c.month, c]))));
    const c = m.get(month);
    if (c && c.closePrice > 0 && c.currency === u.currency) return c.closePrice;
    return month === thisMonth ? u.lastPrice : null; // 이번 달 봉이 아직 없으면(월초) 보유의 현재가
  };

  const relevant = months.length ? units.filter((u) => activeIn(u, months) || (u.heldQty ?? 0) > 0 || (u.reason !== null && u.computedQty > 0)) : units.filter((u) => u.reason);
  const usable = relevant.filter((u) => !u.reason);
  const usdDates = twrNeeds(usable.filter((u) => u.currency === 'USD'), months, today)?.fxDates ?? [];
  const noFx = !usdDates.some((d) => rates[d]);
  const all = months.length ? [addMonths(months[0], -1), ...months] : [];
  for (const u of relevant) {
    if (u.reason) {
      excluded.push({ unit: u, reason: u.reason });
      continue;
    }
    const q = monthEndQty(u, months);
    const missing = all.filter((m, i) => q[i] > 0 && priceOf(u, m) === null);
    const closeOf = (m: string) => (m < all[0] ? null : priceOf(u, m));
    if (missing.length) excluded.push({ unit: u, reason: 'price', months: missing });
    else if (looksSplit(u, closeOf)) excluded.push({ unit: u, reason: 'price-mismatch' });
    else if (u.currency === 'USD' && noFx) excluded.push({ unit: u, reason: 'fx' });
    else {
      included.push(u);
      // 월말에 들고 있던 달의 종가와 견준다(판 뒤의 종가는 계산에 쓰지 않는다)
      const far = u.trades.some((t) => {
        const i = all.indexOf(dayOf(t).slice(0, 7));
        if (i < 1 || !(t.price > 0)) return false;
        const near = [q[i - 1] > 0 ? closeOf(all[i - 1]) : null, q[i] > 0 ? closeOf(all[i]) : null].filter((c): c is number => c !== null);
        return near.length > 0 && near.every((c) => !within(t.price, c, BIG_MOVE));
      });
      if (far) bigMoves.push(u);
    }
  }

  const inPeriod = (d: DividendRecord) => months.length > 0 && inMonths(d.paidDate, months);
  let skippedDividends = 0;
  if (includeDividends) {
    // 기간 전에 다 판 종목의 배당은 기간 전 수익이다 — 넣지 않고 센다(어느 기간이든 같은 규칙)
    const idle = units.filter((u) => !u.reason && !relevant.includes(u)).flatMap((u) => u.dividends);
    skippedDividends = [...unmatchedDividends, ...idle].filter(inPeriod).length;
  }
  const qtys = new Map(included.map((u) => [u.key, monthEndQty(u, months)]));

  const blank = months.map(() => false);
  const need = (mi: number, rate: number | null): number => {
    if (rate === null) blank[mi] = true;
    return rate ?? 0;
  };
  const lastDays = months.map((m) => Number(valuationDate(m, today).slice(8, 10)));
  const byUnit = included.map((u) =>
    months.map((month, mi) => {
      const [q0, q1] = [qtys.get(u.key)![mi], qtys.get(u.key)![mi + 1]];
      const priceAt = (m: string) => priceOf(u, m)! * need(mi, rateOn(u.currency, valuationDate(m, today)));
      const list = u.trades.filter((t) => dayOf(t).slice(0, 7) === month);
      if (q0 === 0 && !list.length) return null;
      return buildUnitMonth(list, lastDays[mi], q0, q0 > 0 ? priceAt(all[mi]) : null, q1 > 0 ? priceAt(month) : null, (t) => need(mi, rateOn(u.currency, dayOf(t))));
    })
  );

  // 배당은 받은 날의 수익. 단 그날 이미 팔았거나 거의 판 종목이면(배당이 남은 값의 10% 초과) 마지막으로 판 날로 옮긴다 —
  // 배당은 판 주식에서 나왔는데 받은 날 남은 보유로 나누면 수익률이 부푼다. 그날이 기간 전이면 넣지 않고 센다.
  const dividendOn = lastDays.map((n) => new Array<number>(n + 1).fill(0));
  if (includeDividends)
    included.forEach((u, ui) => {
      for (const d of u.dividends.filter(inPeriod)) {
        const paidMonth = months.indexOf(d.paidDate.slice(0, 7));
        const paid = d.paidDate.slice(0, 10) > today ? today : d.paidDate.slice(0, 10);
        const day = Math.min(lastDays[paidMonth], Number(paid.slice(8, 10)));
        const rate = d.currency === 'KRW' || d.currency === 'USD' ? rateOn(d.currency, paid) : undefined;
        const um = byUnit[ui][paidMonth];
        const held = !!um && (um.qty[day] > 0 || um.qty[day - 1] > 0);
        const value = um ? Math.max(um.end[day], um.mid[day]) : 0;
        const lastSell = [...u.trades].reverse().find((t) => t.side === 'SELL' && dayOf(t) <= paid);
        let at: [number, number] | null = held ? [paidMonth, day] : null;
        if (lastSell && (!held || (!blank[paidMonth] && d.amount * (rate ?? 0) > value * LATE_DIVIDEND_RATIO && dayCount(dayOf(lastSell), paid) <= LATE_DIVIDEND_DAYS))) {
          const mi = months.indexOf(dayOf(lastSell).slice(0, 7));
          at = mi < 0 ? null : [mi, Math.min(lastDays[mi], Number(dayOf(lastSell).slice(8, 10)))];
        }
        if (!at || rate === undefined) skippedDividends++;
        else dividendOn[at[0]][at[1]] += d.amount * need(at[0], rate);
      }
    });

  let rows: TwrMonth[] = months.map((month, mi) => {
    const parts = byUnit.flatMap((u) => u[mi] ?? []);
    const sum = (f: (p: UnitMonth) => number) => parts.reduce((s, p) => s + f(p), 0);
    let growth = 1;
    let active = false;
    let largeFlow = false;
    let buy = 0;
    let sell = 0;
    for (let d = 1; d <= lastDays[mi]; d++) {
      const [b, s, before, mid, end] = [sum((p) => p.buy[d]), sum((p) => p.sell[d]), sum((p) => p.end[d - 1]), sum((p) => p.mid[d]), sum((p) => p.end[d])];
      buy += b;
      sell += s;
      if (parts.some((p) => p.qty[d - 1] > 0) || parts.some((p) => p.qty[d] > 0) || b > 0) active = true;
      if (before > 0) growth *= mid / before;
      const reused = Math.min(b, sum((p) => p.sellPrior[d])); // 판 돈으로 산 만큼은 새 돈이 아니다
      const base = mid + b - reused;
      if (base > 0) growth *= (end + s + dividendOn[mi][d] - reused) / base;
      const guessed = sum((p) => (p.known[d] ? 0 : p.mid[d]));
      const left = mid + b - s; // 매매 뒤 남은 돈 — 많이 팔고 조금 남겼으면 그 조금의 추정 오차가 크게 보인다
      if (mid > 0 && Math.abs(b - s) > mid / 2 && guessed > Math.min(mid, left) / 10) largeFlow = true;
    }
    if (blank[mi]) return { month, status: 'blank', r: null, startKrw: null, endKrw: null, buyKrw: null, sellKrw: null, dividendKrw: null, largeFlow: false };
    const base = { month, startKrw: sum((p) => p.end[0]), endKrw: sum((p) => p.end[lastDays[mi]]), buyKrw: buy, sellKrw: sell, dividendKrw: dividendOn[mi].reduce((a, x) => a + x, 0) };
    return active ? { ...base, status: 'ok', r: growth - 1, largeFlow } : { ...base, status: 'empty', r: 0, largeFlow: false };
  });

  // 앞뒤의 빈 달은 기간에서 뺀다(가운데 빈 달만 0%로 잇는다)
  const firstIdx = rows.findIndex((r) => r.status !== 'empty');
  const lastIdx = rows.length - 1 - [...rows].reverse().findIndex((r) => r.status !== 'empty');
  rows = firstIdx < 0 ? [] : rows.slice(firstIdx, lastIdx + 1);

  let from: string | null = null;
  let to: string | null = null;
  if (rows.length) {
    const m = rows[0].month;
    const heldAtStart = included.some((u) => qtys.get(u.key)![months.indexOf(m)] > 0);
    const buys = included.flatMap((u) => u.trades.filter((t) => dayOf(t).slice(0, 7) === m).map(dayOf)).sort();
    from = heldAtStart ? `${m}-01` : buys[0];
    to = valuationDate(rows[rows.length - 1].month, today);
  }
  const days = from && to ? dayCount(from, to) : 0;
  const blankMonths = rows.filter((r) => r.status === 'blank').map((r) => r.month);
  const cumulative = rows.length && !blankMonths.length ? rows.reduce((acc, r) => acc * (1 + r.r!), 1) - 1 : null;

  const share = (value: (u: TwrUnit) => number | null): number | null => {
    let part = 0;
    let total = 0;
    const ok = new Set(included);
    for (const u of units) {
      const v = value(u);
      if (v === null) return null;
      total += v;
      if (ok.has(u)) part += v;
    }
    return total > 0 ? part / total : null;
  };
  const periodTrades = (u: TwrUnit) => (months.length ? u.trades.filter((t) => inMonths(dayOf(t), months)) : []);

  return {
    months: rows,
    from,
    to,
    days,
    cumulative,
    annualised: cumulative !== null && days >= 365 && cumulative > -1 ? (1 + cumulative) ** (365 / days) - 1 : null,
    blankMonths,
    emptyMonths: rows.filter((r) => r.status === 'empty').map((r) => r.month),
    largeFlowMonths: rows.filter((r) => r.largeFlow).map((r) => r.month),
    bigMoves,
    includedCount: included.length,
    closedCount: included.filter((u) => u.computedQty === 0).length,
    excluded: excluded.sort((a, b) => (b.unit.heldValueKrw ?? 0) - (a.unit.heldValueKrw ?? 0)),
    // 보유를 못 받은 계좌가 있으면 전체 평가금액을 모른다
    heldCoverage: units.some((u) => u.heldQty === null) ? null : share((u) => u.heldValueKrw),
    // 비율을 내는 데만 쓰므로 오늘 환율로 바꾼다
    tradeCoverage: share((u) => periodTrades(u).reduce<number | null>((s, t) => {
      const v = toKrw(t.amount, t.currency);
      return s === null || v === null ? null : s + v;
    }, 0)),
    unknownFeeTrades: included.reduce((n, u) => n + periodTrades(u).filter((t) => t.commission === null && t.tax === null).length, 0),
    skippedDividends,
  };
}

/** 지수의 달별·누적 수익률을 내 달들에 맞춘다 — 달 하나라도 종가(달러면 그날 환율)가 없으면 누적은 null. */
export function benchmarkFor(
  list: Array<{ month: string; close: number }>,
  months: string[],
  rateAt: (month: string) => number | null = () => 1
): { monthly: Array<number | null>; cumulative: number | null } {
  const by = new Map(list.map((c) => [c.month, c.close]));
  const at = (m: string) => {
    const c = by.get(m);
    const rate = rateAt(m);
    return c && c > 0 && rate ? c * rate : null;
  };
  const monthly = months.map((m) => {
    const a = at(addMonths(m, -1));
    const b = at(m);
    return a !== null && b !== null ? b / a - 1 : null;
  });
  return {
    monthly,
    cumulative: monthly.length && monthly.every((r) => r !== null) ? monthly.reduce<number>((acc, r) => acc * (1 + r!), 1) - 1 : null,
  };
}

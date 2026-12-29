// 시간가중 수익률(월 단위 연결) — 분석 화면. 다 판 종목까지 넣는다. 순수 함수, 테스트 frontend/test/timeWeighted.test.ts.
//
// 계산 단위는 (증권사, 계좌, 종목) 하나 = unit. 매매내역을 처음부터 훑어 수량을 만들고, **지금 보유 수량과 맞는 unit만** 쓴다.
// 액면분할·무상증자·입고·빠진 매매내역은 모두 수량이 어긋나는 것으로 드러난다(앱에는 분할을 따로 다루는 곳이 없다) — 짐작해 고치지 않고 뺀다.
//
// 한 달 수익률 = (월말 평가 − 월초 평가 − 산 돈 + 판 돈 + 배당) ÷ 그 달 평균 투입액. 달을 곱해 잇는다.
//   평균 투입액 = 날마다 들고 있던 원금(월초 평가 + 산 돈, 판 만큼은 비율로 줄임)의 평균 — 매매일로 가중하는 수정 Dietz와 같은 생각인데,
//   다르게 한 것 둘: ① 아무것도 들고 있지 않은 날은 평균에서 뺀다(월말에 처음 사거나 월초에 다 판 달의 수익률이 몇십 배로 부풀지 않게)
//   ② 판 돈이 아니라 판 비율로 원금을 줄인다(크게 오른 종목을 팔면 분모가 0이나 음수가 되던 것).
// 산 날은 그날부터, 판 날은 그날까지 들고 있던 것으로 센다. 하루마다 평가하지 않으므로 진짜 시간가중 수익률의 근사다.
//
// 가격은 실제 종가(수정주가 아님). 못 구한 값은 0이나 오늘 값으로 대신하지 않는다.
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
  /** 가장 이른 종가 달(기간 직전 달). */
  fromMonth: string;
  /** 원/달러가 필요한 날짜 — 월말(지수 환산에도 쓴다)·달러 매매일·달러 배당일. */
  fxDates: string[];
}

export function twrNeeds(units: TwrUnit[], months: string[], today: string): TwrNeeds | null {
  if (!months.length) return null;
  const all = [addMonths(months[0], -1), ...months];
  const symbols = new Set<string>();
  const dates = new Set(all.map((m) => valuationDate(m, today)));
  for (const u of units) {
    if (u.reason || !activeIn(u, months)) continue;
    if (monthEndQty(u, months).some((q) => q > 0)) symbols.add(u.symbol);
    if (u.currency === 'USD') for (const t of u.trades) if (inMonths(dayOf(t), months)) dates.add(dayOf(t));
    for (const d of u.dividends) if (d.currency === 'USD' && inMonths(d.paidDate, months)) dates.add(d.paidDate.slice(0, 10));
  }
  return { symbols: [...symbols].sort(), fromMonth: all[0], fxDates: [...dates].filter((d) => d <= today).sort() };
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
  /** 산 돈이나 판 돈이 월초 평가보다 큰 달 — 근사 오차가 클 수 있다. */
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
  includedCount: number;
  /** 그중 지금은 다 판 것. */
  closedCount: number;
  excluded: TwrExcluded[];
  /** 지금 평가금액 / 기간 매매금액 중 계산에 든 비율(0~1). 나눌 값이 없거나 원화로 못 바꾸는 것이 있으면 null. */
  heldCoverage: number | null;
  tradeCoverage: number | null;
  /** 수수료·세금이 기록되지 않아 비용 0으로 센 거래. */
  unknownFeeTrades: number;
  /** 넣지 못한 배당 — 계좌·종목을 못 찾았거나, 들고 있던 종목이 없는 달에 들어왔거나, 다룰 수 없는 통화. */
  skippedDividends: number;
}

/** 매매 단가가 앞뒤 월말 종가 범위를 이 배수 넘게 벗어나면 분할·코드 재사용으로 보고 뺀다(국내 일일 등락 한도는 30%). */
const PRICE_MISMATCH = 1.8;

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
    const mismatch = u.trades.some((t) => {
      const month = dayOf(t).slice(0, 7);
      if (!(t.price > 0) || !inMonths(month, months)) return false;
      const near = [priceOf(u, addMonths(month, -1)), priceOf(u, month)].filter((p): p is number => p !== null);
      return near.length > 0 && (t.price > Math.max(...near) * PRICE_MISMATCH || t.price < Math.min(...near) / PRICE_MISMATCH);
    });
    if (missing.length) excluded.push({ unit: u, reason: 'price', months: missing });
    else if (mismatch) excluded.push({ unit: u, reason: 'price-mismatch' });
    else if (u.currency === 'USD' && noFx) excluded.push({ unit: u, reason: 'fx' });
    else included.push(u);
  }

  let skippedDividends = includeDividends ? unmatchedDividends.filter((d) => months.length && inMonths(d.paidDate, months)).length : 0;
  const qtys = new Map(included.map((u) => [u.key, monthEndQty(u, months)]));

  let rows: TwrMonth[] = months.map((month, mi) => {
    const endDate = valuationDate(month, today);
    const startDate = valuationDate(all[mi], today);
    const lastDay = Number(endDate.slice(8, 10));
    const capital = new Array<number>(lastDay + 1).fill(0);
    const invested = new Array<boolean>(lastDay + 1).fill(false);
    let start = 0;
    let end = 0;
    let buy = 0;
    let sell = 0;
    let dividend = 0;
    let dividendCount = 0;
    let blank = false;
    for (const u of included) {
      const q0 = qtys.get(u.key)![mi];
      const q1 = qtys.get(u.key)![mi + 1];
      const monthTrades = u.trades.filter((t) => dayOf(t).slice(0, 7) === month);
      const need = (rate: number | null): number => {
        if (rate === null) blank = true;
        return rate ?? 0;
      };
      const v0 = q0 > 0 ? q0 * priceOf(u, all[mi])! * need(rateOn(u.currency, startDate)) : 0;
      const v1 = q1 > 0 ? q1 * priceOf(u, month)! * need(rateOn(u.currency, endDate)) : 0;
      start += v0;
      end += v1;
      let cap = v0;
      let q = q0;
      let i = 0;
      for (let day = 1; day <= lastDay; day++) {
        let soldQty = 0;
        for (; i < monthTrades.length && (Number(dayOf(monthTrades[i]).slice(8, 10)) <= day || day === lastDay); i++) {
          const t = monthTrades[i];
          const rate = need(rateOn(u.currency, dayOf(t)));
          const fee = (t.commission ?? 0) + (t.tax ?? 0);
          if (t.side === 'BUY') {
            buy += (t.amount + fee) * rate;
            cap += (t.amount + fee) * rate;
            q += t.quantity;
          } else {
            sell += (t.amount - fee) * rate;
            soldQty += t.quantity;
          }
        }
        if (q > 0) {
          capital[day] += cap;
          invested[day] = true;
        }
        if (soldQty > 0) {
          const left = q - soldQty;
          cap = left <= 0 || sameQty(left, 0) ? 0 : cap * (left / q);
          q = cap === 0 && sameQty(left, 0) ? 0 : left;
        }
      }
      if (includeDividends)
        for (const d of u.dividends) {
          if (d.paidDate.slice(0, 7) !== month) continue;
          if (d.currency !== 'KRW' && d.currency !== 'USD') {
            skippedDividends++;
            continue;
          }
          dividend += d.amount * need(rateOn(d.currency, d.paidDate.slice(0, 10)));
          dividendCount++;
        }
    }
    const investedDays = invested.filter(Boolean).length;
    const base = { month, startKrw: start, endKrw: end, buyKrw: buy, sellKrw: sell, dividendKrw: dividend, largeFlow: false };
    if (investedDays === 0) {
      skippedDividends += dividendCount;
      return { ...base, status: 'empty', r: 0, dividendKrw: 0 };
    }
    const avg = capital.reduce((s, c) => s + c, 0) / investedDays;
    if (blank || !(avg > 0)) return { ...base, status: 'blank', r: null, startKrw: null, endKrw: null, buyKrw: null, sellKrw: null, dividendKrw: null };
    // 처음 산 달·다 판 달은 한쪽 끝이 0이라 큰 입출금이 당연하고, 투자한 날만 평균 내 오차가 작다 — 표시하지 않는다.
    const largeFlow = start > 0 && end > 0 && Math.max(buy, sell) > start;
    return { ...base, status: 'ok', r: (end - start - buy + sell + dividend) / avg, largeFlow };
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

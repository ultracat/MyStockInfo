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
  | 'fx'
  /** 필요한 날의 환율이 일부만 없다 — 수익 기여도(calc/contribution.ts)만 쓴다. 수익률은 그 달을 비운다. */
  | 'fx-gap';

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

export const sameQty = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-5, 1e-6 * Math.max(Math.abs(a), Math.abs(b)));
export const dayOf = (t: StoredTrade) => t.executedAt.slice(0, 10);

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
export function monthEndQty(u: TwrUnit, months: string[]): number[] {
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
export const inMonths = (date: string, months: string[]) => date.slice(0, 7) >= months[0] && date.slice(0, 7) <= months[months.length - 1];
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
  /** 단가 0으로 들어온 주식을 그날 시세만큼 들어온 돈으로 센 종목(분할이면 앞뒤 가격이 맞물려 여기 없다). */
  freeShares: TwrUnit[];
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
 * 그 구간 체결가와 앞뒤 월말 종가의 비율이 **모두**(견준 매매가 두 건 이상) 같은 분할 비율 근처여야 한다 — 상장 첫날 급등처럼 일부만 어긋나면 실제 등락이다.
 */
function looksSplit(u: TwrUnit, closeOf: (month: string) => number | null): boolean {
  let qty = 0;
  let ratios: number[] = [];
  let compared = 0; // 종가와 견준 매매 수 — 한 건의 비율 둘은 그날만 튄 값일 수 있다
  let months = new Set<string>();
  for (const t of u.trades) {
    const month = dayOf(t).slice(0, 7);
    months.add(month);
    const near = t.price > 0 ? [closeOf(addMonths(month, -1)), closeOf(month)].filter((c): c is number => c !== null) : [];
    if (near.length) compared++;
    ratios.push(...near.map((c) => t.price / c));
    qty += t.side === 'BUY' ? t.quantity : -t.quantity;
    if (!sameQty(qty, 0)) continue;
    // 한 달 안에 사고판 구간은 월말 종가를 쓰지 않으니 상관없다
    if (months.size > 1 && compared >= 2) {
      const mean = Math.exp(ratios.reduce((s, r) => s + Math.log(r), 0) / ratios.length);
      const k = Math.max(mean, 1 / mean);
      if (ratios.every((r) => within(r, mean, 1.35)) && SPLIT_FACTORS.some((f) => within(k, f, 1.2))) return true;
    }
    qty = 0;
    ratios = [];
    compared = 0;
    months = new Set();
  }
  return false;
}

/** unit 하나의 한 달 — 배열 첨자는 날짜(0 = 월초, 곧 전달 말). 금액은 원화. */
export interface UnitMonth {
  qty: number[];
  /** 하루 끝 평가 / 어제 수량을 오늘 체결가(매매가 없으면 하루 끝 가격)로 평가한 값 / 매매 뒤 수량을 체결가로 평가한 값(말일은 종가와 다르다). */
  end: number[];
  mid: number[];
  traded: number[];
  buy: number[];
  sell: number[];
  /** 판 돈 중 어제부터 갖고 있던 주식 몫 — 같은 날 산 돈에 쓰인 것으로 본다. */
  sellPrior: number[];
  /** 그날 체결가나 월말 종가가 있는가(없으면 추정 가격). */
  known: boolean[];
  /** 단가 0 매수를 분할이 아니라 들어온 돈으로 센 금액(`buy`에 들어 있다). */
  gift: number[];
  /** 그런 매수가 있었는가 — 환율을 몰라 금액이 0이어도 참이다. */
  gifted: boolean;
}

/** `p0`·`p1`은 월초·월말 원화 가격(안 들고 있으면 null), `rateOf`는 매매일 환율. 같은 날의 매매 순서는 결과에 영향을 주지 않는다. */
function buildUnitMonth(trades: StoredTrade[], days: number, q0: number, p0: number | null, p1: number | null, rateOf: (t: StoredTrade) => number): UnitMonth {
  const zeros = () => new Array<number>(days + 1).fill(0);
  const [qty, end, mid, traded, buy, sell, sellPrior] = [zeros(), zeros(), zeros(), zeros(), zeros(), zeros(), zeros()];
  const free = zeros(); // 단가 0 매수(분할·무상증자로 늘었거나, 입고·이벤트로 받은 주식)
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
  qty[0] = q0;
  for (let d = 1; d <= days; d++) {
    const q = qty[d - 1] + free[d] + bought[d] - sold[d];
    qty[d] = sameQty(q, 0) ? 0 : q;
  }
  // 그날의 체결 가격. 어제 없던 주식을 사서 그날 일부를 팔았으면 판 가격이 나중 가격이다(상장 첫날 급등). 그 밖에는 순서를 모르니 평균
  const vwap = (d: number) => (paidQty[d] > 0 ? paid[d] / paidQty[d] : 0);
  const lastTrade = (d: number) => (qty[d - 1] === 0 && bought[d] > 0 && soldPaid[d] > 0 ? soldPaid[d] / sold[d] : vwap(d));
  const raw: Array<[number, number]> = [];
  if (p0 !== null && p0 > 0) raw.push([0, p0]);
  for (let d = 1; d <= days; d++) {
    const p = d === days && p1 !== null ? p1 : lastTrade(d); // 말일에 매매가 있어도 하루 끝은 종가
    if (p > 0) raw.push([d, p]);
  }

  // 단가 0 매수가 분할인가 — 앞뒤로 아는 가격이 그대로보다 수량 비율만큼 나눈 쪽에 가까울 때만. 사이에 아는 가격이 없는 것끼리는 묶어서 본다.
  // 분할이면 그날 이후 기준으로 예전 가격을 나눠 이어 준다. after[d] = d일 뒤에 있을 분할 비율의 곱
  const ratio = new Array<number>(days + 1).fill(1);
  const groups = new Map<number, number[]>();
  for (let d = 1; d <= days; d++) if (free[d] > 0 && qty[d - 1] > 0) {
    ratio[d] = (qty[d - 1] + free[d]) / qty[d - 1];
    const next = raw.findIndex(([m]) => m >= d);
    groups.set(next, [...(groups.get(next) ?? []), d]);
  }
  for (const [next, ds] of groups) {
    const factor = ds.reduce((f, d) => f * ratio[d], 1);
    const move = next > 0 ? Math.log(raw[next][1] / raw[next - 1][1]) : 0;
    if (Math.abs(move + Math.log(factor)) >= Math.abs(move)) for (const d of ds) ratio[d] = 1;
  }
  const after = new Array<number>(days + 1).fill(1);
  for (let d = days - 1; d >= 0; d--) after[d] = after[d + 1] * ratio[d + 1];

  const marks = raw.map(([d, p]): [number, number] => [d, p / after[d]]);
  const known = new Array<boolean>(days + 1).fill(false);
  for (const [d] of raw) known[d] = true;
  let k = 0;
  const price = zeros();
  const gift = zeros();
  let gifted = false;
  for (let d = 0; d <= days && marks.length; d++) {
    while (k < marks.length - 1 && marks[k + 1][0] <= d) k++;
    const [a, pa] = marks[k];
    const next = marks[k + 1];
    price[d] = d <= a || !next ? pa : pa * (next[1] / pa) ** ((d - a) / (next[0] - a));
  }
  for (let d = 0; d <= days; d++) {
    end[d] = qty[d] * price[d] * after[d];
    if (d === 0) continue;
    const trade = paidQty[d] > 0 ? vwap(d) / after[d] : price[d];
    mid[d] = qty[d - 1] * trade * after[d - 1];
    traded[d] = paidQty[d] > 0 ? qty[d] * lastTrade(d) : end[d];
    if (free[d] > 0 && ratio[d] === 1) {
      gift[d] = free[d] * trade * after[d]; // 분할이 아닌 공짜 주식은 수익이 아니라 그 값만큼 들어온 돈
      buy[d] += gift[d];
      gifted = true;
    }
    if (sold[d] > 0) sellPrior[d] = Math.max(0, sell[d]) * Math.min(1, (qty[d - 1] * ratio[d]) / sold[d]);
  }
  return { qty, end, mid, traded, buy, sell, sellPrior, known, gift, gifted };
}

/** 받은 날 들고 있던 값의 이 비율을 넘는 배당은 그 전에 판 주식에서 나온 것일 수 있다 — 이 날수만큼 거슬러 올라가 본다. */
const LATE_DIVIDEND_RATIO = 0.1;
const LATE_DIVIDEND_DAYS = 180;
/** 그날 배당을 받을 수 있던 주식의 값 — 어제부터 들고 있던 것, 없으면 그날 산 것. */
const dayValue = (m: UnitMonth, d: number) => m.mid[d] || Math.max(m.end[d], m.buy[d]);

/** 기간의 종목별 평가·매매·배당(원화) — 수익률(computeTwr)과 수익 기여도(calc/contribution.ts)가 같은 자료와 같은 제외 규칙을 쓴다. */
export interface TwrPrepared {
  included: TwrUnit[];
  excluded: TwrExcluded[];
  bigMoves: TwrUnit[];
  /** `included`와 같은 순서, 달마다. 들고 있지도 사고팔지도 않은 달은 null. */
  byUnit: Array<Array<UnitMonth | null>>;
  /** unit 열쇠 → 기간 직전 달부터의 월말 수량. */
  qtys: Map<string, number[]>;
  /** 달·날마다의 배당 합 — 하루의 앞 단계 / 뒤 단계. */
  early: number[][];
  late: number[][];
  /** 종목별 배당 합(`included`와 같은 순서). */
  dividendKrw: number[];
  /** 환율이 없어 계산하지 못한 달. */
  blank: boolean[];
  /** 그 환율이 필요했던 종목(`included`의 번호) — 금액이 0으로 들어가 있어 쓰면 안 된다. */
  noRate: Set<number>;
  lastDays: number[];
  skippedDividends: number;
}

export function prepareTwr(
  { units, unmatchedDividends }: TwrUnits,
  months: string[],
  today: string,
  closes: MonthlyCloses,
  rates: RatesByDate,
  includeDividends = true
): TwrPrepared {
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
  const noRate = new Set<number>();
  const need = (ui: number, mi: number, rate: number | null): number => {
    if (rate === null) {
      blank[mi] = true;
      noRate.add(ui);
    }
    return rate ?? 0;
  };
  const lastDays = months.map((m) => Number(valuationDate(m, today).slice(8, 10)));
  const byUnit = included.map((u, ui) =>
    months.map((month, mi) => {
      const [q0, q1] = [qtys.get(u.key)![mi], qtys.get(u.key)![mi + 1]];
      const priceAt = (m: string) => priceOf(u, m)! * need(ui, mi, rateOn(u.currency, valuationDate(m, today)));
      const list = u.trades.filter((t) => dayOf(t).slice(0, 7) === month);
      if (q0 === 0 && !list.length) return null;
      return buildUnitMonth(list, lastDays[mi], q0, q0 > 0 ? priceAt(all[mi]) : null, q1 > 0 ? priceAt(month) : null, (t) => need(ui, mi, rateOn(u.currency, dayOf(t))));
    })
  );

  // 배당은 받은 날의 수익. 단 그날 들고 있던 값의 10%를 넘으면 그 전에 판 주식의 배당일 수 있어, 10% 이하가 되는 가장 가까운 앞날로 옮긴다.
  // 그런 날이 없으면 아직 들고 있을 때는 받은 날(큰 특별배당), 다 팔았으면 가장 많이 들고 있던 날. 옮길 날이 기간 전이면 넣지 않고 센다.
  // 어제부터 들고 있던 종목의 배당(early)은 그날 새로 들어온 돈으로 나누지 않는다.
  const dividendKrw = included.map(() => 0);
  const early = lastDays.map((n) => new Array<number>(n + 1).fill(0));
  const late = lastDays.map((n) => new Array<number>(n + 1).fill(0));
  const valued = blank.map((b) => !b); // 환율이 없는 달은 값을 모른다
  /** 기간이 시작되기 전, 배당을 받은 `paid`에서 180일 안에 들고 있던 가장 큰 값 — 기간 전 종가는 받지 않으므로 기간 첫 가격(없으면 마지막 체결가)으로 어림한다. */
  const heldBefore = (u: TwrUnit, paid: string, rate: number): number => {
    let q = 0;
    let max = 0;
    let price = 0;
    for (const t of u.trades) {
      if (inMonths(dayOf(t), months) || dayOf(t) > months[0]) break;
      if (dayCount(dayOf(t), paid) - 1 <= LATE_DIVIDEND_DAYS) max = Math.max(max, q);
      q += t.side === 'BUY' ? t.quantity : -t.quantity;
      if (t.price > 0) price = t.price;
    }
    return Math.max(max, q) * ((q > 0 && !sameQty(q, 0) ? priceOf(u, all[0]) : null) ?? price) * rate;
  };
  const placeDividend = (u: TwrUnit, list: Array<UnitMonth | null>, amount: number, paid: string): [number, number] | null => {
    const paidMonth = months.indexOf(paid.slice(0, 7));
    const paidDay = Number(paid.slice(8, 10));
    let left = LATE_DIVIDEND_DAYS;
    let best: [number, number] | null = null;
    let most = 0;
    for (let mi = paidMonth; mi >= 0 && left >= 0; mi--) {
      const um = list[mi];
      for (let d = mi === paidMonth ? paidDay : lastDays[mi]; d >= 1 && left >= 0; d--, left--) {
        if (!um || !(um.qty[d] > 0 || um.qty[d - 1] > 0 || um.buy[d] > 0)) continue;
        if (!valued[mi]) return [mi, d]; // 어차피 비우는 달이다
        const value = dayValue(um, d);
        if (amount <= value * LATE_DIVIDEND_RATIO) return [mi, d];
        if (value > most) [best, most] = [[mi, d], value];
      }
    }
    const now = list[paidMonth];
    const held = !!now && (now.qty[paidDay] > 0 || now.qty[paidDay - 1] > 0);
    if (left >= 0) {
      const before = heldBefore(u, paid, rateOn(u.currency, paid) ?? rateOn(u.currency, valuationDate(all[0], today)) ?? 0);
      if (before > 0 && (amount <= before * LATE_DIVIDEND_RATIO || (!held && before > most))) return null;
    }
    return held ? [paidMonth, paidDay] : best;
  };
  if (includeDividends)
    included.forEach((u, ui) => {
      for (const d of u.dividends.filter(inPeriod)) {
        const paid = d.paidDate.slice(0, 10) > today ? today : d.paidDate.slice(0, 10);
        const rate = d.currency === 'KRW' || d.currency === 'USD' ? rateOn(d.currency, paid) : undefined;
        const at = rate === undefined ? null : placeDividend(u, byUnit[ui], d.amount * (rate ?? 0), paid);
        if (!at || rate === undefined) skippedDividends++;
        else {
          const krw = d.amount * need(ui, at[0], rate);
          (byUnit[ui][at[0]]!.qty[at[1] - 1] > 0 ? early : late)[at[0]][at[1]] += krw;
          dividendKrw[ui] += krw;
        }
      }
    });
  return { included, excluded, bigMoves, byUnit, qtys, early, late, dividendKrw, blank, noRate, lastDays, skippedDividends };
}

export function computeTwr(
  built: TwrUnits,
  months: string[],
  today: string,
  closes: MonthlyCloses,
  rates: RatesByDate,
  toKrw: ToKrw,
  includeDividends = true
): TwrResult {
  const { units } = built;
  const { included, excluded, bigMoves, byUnit, qtys, early, late, blank, lastDays, skippedDividends } = prepareTwr(built, months, today, closes, rates, includeDividends);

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
      if (before > 0) growth *= (mid + early[mi][d]) / before;
      const reused = Math.min(b, sum((p) => p.sellPrior[d])); // 판 돈으로 산 만큼은 새 돈이 아니다
      const base = mid + b - reused;
      const traded = sum((p) => p.traded[d]);
      if (base > 0) growth *= (traded + s + late[mi][d] - reused) / base;
      if (traded > 0) growth *= end / traded; // 말일: 매매 뒤 종가까지의 등락은 남은 주식만 겪는다
      const guessed = sum((p) => (p.known[d] ? 0 : p.mid[d]));
      const left = mid + b - s; // 매매 뒤 남은 돈 — 많이 팔고 조금 남겼으면 그 조금의 추정 오차가 크게 보인다
      if (mid > 0 && Math.abs(b - s) > mid / 2 && guessed > Math.min(mid, left) / 10) largeFlow = true;
    }
    if (blank[mi]) return { month, status: 'blank', r: null, startKrw: null, endKrw: null, buyKrw: null, sellKrw: null, dividendKrw: null, largeFlow: false };
    const base = { month, startKrw: sum((p) => p.end[0]), endKrw: sum((p) => p.end[lastDays[mi]]), buyKrw: buy, sellKrw: sell, dividendKrw: [...early[mi], ...late[mi]].reduce((a, x) => a + x, 0) };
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
    freeShares: included.filter((_, i) => byUnit[i].some((m) => m?.gifted)),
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

// 해외주식 양도세 신고 자료 — 매도를 "주식등 양도소득금액 계산명세서"(소득세법 시행규칙 별지 제84호서식 부표 2)에 옮겨 적기 쉬운 줄로 만든다.
// 순수 함수, 테스트 frontend/test/taxFiling.test.ts. 근거·출처는 notes/페이지-실현손익-관심종목.md "해외주식 양도세 신고 자료".
//
// 화면 위쪽의 추정 카드(calc/realizedGains.ts — 체결일·월평균 환율·종목 단위 이동평균)와 일부러 다르다. 여기는 **결제일**로 연도를 나누고, 산 날과 판 날
// 각각의 결제일 환율을 쓰고, 증권사 계좌마다 따로 센다. 모르는 값은 짐작하지 않는다 — 그 매도를 빼고 이유와 함께 돌려준다.
import type { BrokerId, StoredHolding, StoredTrade } from '../types';
import { estimateOverseasCapitalGainsTax } from './realizedGains';
import { hasKrHolidays, isKrBankDay, isRealDay, isUsSettlementDay, isUsTradingDay, shiftDay, stepDay, usSettlementLag, usTradeDateOf } from './settlementCalendar';
import { tradesInOrder } from './tradeOrder';

export type CostMethod = 'FIFO' | 'AVERAGE';
export const COST_METHOD_LABELS: Record<CostMethod, string> = { FIFO: '선입선출', AVERAGE: '이동평균' };

/** 그날 환율과 실제로 고시된 날짜(그날 고시가 없으면 앞선 고시일). 받지 못했으면 null. */
export type RateOn = (date: string) => { rate: number; asOf: string } | null;

// ---- 결제일 ----------------------------------------------------------------------------------------------------------------

/** 매매 날짜가 미국 현지 날짜라고 확인된 증권사. */
const LOCAL_DATE_BROKERS: ReadonlySet<BrokerId> = new Set<BrokerId>(['kis']);
/** 매매 날짜가 한국 날짜라고 확인된 증권사 — 자정을 넘긴 체결은 미국 거래일이 하루 앞이다. 나머지는 어느 쪽인지 확인하지 못했다. */
const KOREAN_DATE_BROKERS: ReadonlySet<BrokerId> = new Set<BrokerId>(['toss']);

export interface Settlement {
  /** 국내 결제일 — 연도와 환율에 쓴다. */
  date: string;
  /** 가장 이르면 이날일 수 있다(현지 결제일에 돈이 오갔거나, 매매 날짜가 한국 날짜·결제일일 때). 증권사가 알려 준 날이면 `date`와 같다. */
  earliest: string;
  source: 'broker' | 'estimate';
  /** 매매 날짜가 한국 날짜이거나 어느 쪽인지 몰라 결제일이 하루 앞일 수 있다. */
  dayUnsure: boolean;
  /** 한국 휴일 표가 없는 해라 휴일을 가리지 못했다. */
  noCalendar: boolean;
  /** 추정한 날에 고시된 환율이 없어 다음 고시일로 옮겼다. */
  moved: boolean;
}

/** 매매 날짜 → 결제일 추정: 미국 결제일의 다음 한국 영업일. 체결 시각으로 미국 거래일을 알면(`usTradeDate`) 그 날에서 센다. 읽을 수 없는 날짜면 null. */
export function estimateSettlement(broker: BrokerId, executedAt: string, usTradeDate: string | null = null): Settlement | null {
  const day = executedAt.slice(0, 10);
  if (!isRealDay(day)) return null;
  const usSettled = (tradeDate: string) => {
    let d = tradeDate;
    for (let n = usSettlementLag(tradeDate); n > 0; n--) d = stepDay(d, 1, isUsSettlementDay);
    return d;
  };
  const before = stepDay(day, -1, isUsTradingDay);
  // 미국이 쉬는 날짜로 적힌 거래는 한국 날짜로 자정을 넘긴 앞 거래일의 것이다
  const local = usSettled(usTradeDate ?? (isUsTradingDay(day) ? day : before));
  const date = stepDay(local, 1, isKrBankDay);
  const isLocal = usTradeDate !== null || LOCAL_DATE_BROKERS.has(broker);
  const isKorean = KOREAN_DATE_BROKERS.has(broker);
  // 날짜의 뜻을 모르는 증권사는 적힌 날이 결제일일 수도 있다
  const bound = isLocal ? local : isKorean || usSettled(before) < day ? usSettled(before) : day;
  return {
    date,
    earliest: isKrBankDay(bound) ? bound : stepDay(bound, 1, isKrBankDay),
    source: 'estimate',
    dayUnsure: !isLocal && (!isKorean || stepDay(usSettled(before), 1, isKrBankDay) !== date),
    noCalendar: !hasKrHolidays(local) || !hasKrHolidays(date),
    moved: false,
  };
}

/** 증권사가 알려 준 결제일이 있으면 그것, 없으면 체결 시각이나 매매 날짜로 추정. */
export function settlementOf(t: Pick<StoredTrade, 'broker' | 'executedAt' | 'settlementDate' | 'filledAt'>): Settlement | null {
  const stated = t.settlementDate;
  const day = t.executedAt.slice(0, 10);
  if (stated && isRealDay(stated) && isRealDay(day) && stated >= day)
    return { date: stated, earliest: stated, source: 'broker', dayUnsure: false, noCalendar: false, moved: false };
  return estimateSettlement(t.broker, t.executedAt, usTradeDateOf(t.filledAt));
}

interface Settled {
  s: Settlement | null;
  fx: { rate: number; asOf: string } | null;
  /** 아직 금액을 매길 수 없는 까닭. */
  problem: 'date' | 'unsettled' | 'fx' | 'fx-today' | null;
}

/**
 * 결제일의 환율 — 법은 돈이 오간 날의 환율이다. 추정한 날에 고시가 없으면 그날은 은행이 쉰 것이라 **다음 고시일로 결제일을 옮긴다**(앞선 환율을 쓰지 않는다).
 * 증권사가 알려 준 날은 옮기지 않고 그 전에 마지막으로 고시된 환율을 쓴다. 오늘 고시가 아직 없으면 기다린다.
 */
function settle(s: Settlement | null, rateOn: RateOn, today: string): Settled {
  if (!s) return { s, fx: null, problem: 'date' };
  let date = s.date;
  for (let tries = 0; tries < 10; tries++) {
    const at = date === s.date ? s : { ...s, date, noCalendar: s.noCalendar || !hasKrHolidays(date), moved: true };
    if (date > today) return { s: at, fx: null, problem: 'unsettled' };
    const fx = rateOn(date);
    if (!fx) return { s: at, fx: null, problem: 'fx' };
    if (fx.asOf >= date) return { s: at, fx, problem: null };
    if (date === today && isKrBankDay(date)) return { s: at, fx: null, problem: 'fx-today' };
    if (s.source === 'broker') return { s: at, fx, problem: null };
    date = stepDay(date, 1, isKrBankDay);
  }
  return { s, fx: null, problem: 'fx' };
}

const yearOf = (date: string) => Number(date.slice(0, 4));

// ---- 자료 만들기 -----------------------------------------------------------------------------------------------------------

export type FilingRemark = 'year' | 'order' | 'unverified' | 'day' | 'calendar' | 'moved' | 'fx-previous' | 'fee';
export type FilingExcludeReason = 'date' | 'currency' | 'won' | 'oversold' | 'quantity' | 'none-held' | 'zero-cost' | 'amount' | 'unsettled' | 'fx' | 'fx-today';

/** 매도 한 건에서 나온 한 줄 — 선입선출이면 산 묶음마다 한 줄. 원화 금액은 모두 정수라 줄을 더하면 합계와 같다. */
export interface FilingRow {
  id: string;
  broker: BrokerId;
  accountId: string;
  symbol: string;
  name: string | null;
  method: CostMethod;
  quantity: number;
  tradeDate: string;
  settlement: Settlement;
  /** 산 것의 결제일. 이동평균은 섞인 매수의 처음과 마지막. */
  acquiredFrom: string;
  acquiredTo: string;
  /** 섞인 매수 중 하나라도 추정이면 추정. */
  acquiredSource: Settlement['source'];
  currency: string;
  sellForeign: number;
  sellRate: number;
  buyForeign: number;
  /** 산 날 환율 — 이동평균에서 여러 매수가 섞였으면 원화 ÷ 외화. */
  buyRate: number;
  proceedsKrw: number;
  costKrw: number;
  expensesKrw: number;
  gainKrw: number;
  remarks: FilingRemark[];
}

export interface FilingExcluded {
  trade: StoredTrade;
  settlement: Settlement | null;
  reason: FilingExcludeReason;
}

export interface FilingTotals {
  proceedsKrw: number;
  costKrw: number;
  expensesKrw: number;
  gainKrw: number;
  taxKrw: number;
}

export interface TaxFiling {
  year: number;
  /** 이 해로 본 매도 — 합계에 들어간다. */
  rows: FilingRow[];
  /** 다음 해로 봤지만 이 해일 수도 있는 매도 — 합계에 없다. */
  maybeRows: FilingRow[];
  /** 계산하지 못해 뺀 매도. */
  excluded: FilingExcluded[];
  totals: FilingTotals;
  /** 보유 종목을 받았나 — 아니면 어느 줄도 수량을 맞춰 보지 못했다. */
  holdingsLoaded: boolean;
  /** 체결 시각도 결제일도 없는 토스 매매가 있고, 그 해 매매내역을 다시 열면 채워질 연도. */
  tossYears: string[];
}

export interface FilingInput {
  trades: StoredTrade[];
  isGeneral: (broker: BrokerId, accountId: string) => boolean;
  /** 지금 보유 — 받지 못했으면 null(수량을 맞춰 보지 못한다). */
  holdings: Pick<StoredHolding, 'broker' | 'accountId' | 'symbol' | 'quantity'>[] | null;
  year: number;
  /** 지금 조회할 수 있는 토스 계좌 — 다시 열라는 안내를 그 계좌에만 한다. 주지 않으면 모두. */
  tossAccounts?: ReadonlySet<string>;
}

interface Group {
  trades: StoredTrade[];
  settlements: Map<StoredTrade, Settlement | null>;
}

const sameQty = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-6, 1e-7 * Math.max(Math.abs(a), Math.abs(b)));
const inYear = (s: Settlement | null, year: number) => s === null || yearOf(s.date) === year || yearOf(s.earliest) === year;
/** 결제일이 뒤로 옮겨질 수 있는 것까지 넉넉하게. */
const nearYear = (s: Settlement | null, year: number) => inYear(s, year) || (s!.source === 'estimate' && yearOf(shiftDay(s!.date, 14)) === year);

/** 원화로 적혀 있어도 해외 종목인 코드 — 영문 티커나 한국 것이 아닌 ISIN. 국내 종목코드는 숫자로 시작하는 여섯 자리다. */
const looksOverseas = (symbol: string) => /^[A-Z]{1,5}([./ -][A-Z]{1,3})?$/i.test(symbol) || /^(?!KR)[A-Z]{2}[A-Z0-9]{9}\d$/i.test(symbol);

/** 그 해에 팔았을 수 있는 (증권사, 계좌, 종목)의 매매 전부 — 일반 계좌의 해외 종목만. */
function groupsFor({ trades, isGeneral, year }: Pick<FilingInput, 'trades' | 'isGeneral' | 'year'>, sold: typeof inYear = nearYear): Group[] {
  const by = new Map<string, StoredTrade[]>();
  for (const t of trades) {
    if (!isGeneral(t.broker, t.accountId)) continue;
    const key = JSON.stringify([t.broker, t.accountId, t.symbol]);
    const list = by.get(key);
    if (list) list.push(t);
    else by.set(key, [t]);
  }
  const out: Group[] = [];
  for (const list of by.values()) {
    if (list.every((t) => t.currency === 'KRW') && !looksOverseas(list[0].symbol)) continue;
    const settlements = new Map(list.map((t) => [t, settlementOf(t)]));
    if (list.some((t) => t.side === 'SELL' && sold(settlements.get(t)!, year))) out.push({ trades: list, settlements });
  }
  return out;
}

/** 그 해 자료에 쓰이는 매매 — 그 해 매도와 그 앞의 매매. */
function tradesUsed(g: Group, year: number): StoredTrade[] {
  const last = g.trades.filter((t) => t.side === 'SELL' && nearYear(g.settlements.get(t)!, year)).reduce((m, t) => (t.executedAt > m ? t.executedAt : m), '');
  return g.trades.filter((t) => t.executedAt <= last && (t.side === 'BUY' || nearYear(g.settlements.get(t)!, year)));
}

/** 환율이 필요한 날짜(아직 오지 않은 날은 뺀다). 받은 환율(`rateOn`)을 주면 그날 고시가 없어 이어서 볼 다음 날까지 — 더 늘지 않을 때까지 받는다. */
export function filingFxDates(input: Pick<FilingInput, 'trades' | 'isGeneral' | 'year'>, today: string, rateOn: RateOn = () => null): string[] {
  const dates = new Set<string>();
  const ask: RateOn = (d) => {
    dates.add(d);
    return rateOn(d);
  };
  for (const g of groupsFor(input))
    if (g.trades.every((t) => t.currency === 'USD')) for (const t of tradesUsed(g, input.year)) settle(g.settlements.get(t)!, ask, today);
  return [...dates].sort();
}

/** 그 해 신고할 매도가 있을 수 있는 증권사(취득가액 계산 방법을 고를 곳). */
export function filingBrokers(input: Pick<FilingInput, 'trades' | 'isGeneral' | 'year'>): BrokerId[] {
  return [...new Set(groupsFor(input, inYear).map((g) => g.trades[0].broker))];
}

/** 매수·매도 하나의 확인할 것 — 묶음을 합칠 때 하나라도 참이면 참. */
interface Flags {
  noFee: boolean;
  previousFx: boolean;
  dayUnsure: boolean;
  noCalendar: boolean;
  moved: boolean;
  estimated: boolean;
}
const flagsOf = (t: StoredTrade, { s, fx }: Settled): Flags => ({
  noFee: t.commission === null,
  previousFx: !!s && !!fx && fx.asOf < s.date,
  dayUnsure: !!s?.dayUnsure,
  noCalendar: !!s?.noCalendar,
  moved: !!s?.moved,
  estimated: s?.source !== 'broker',
});
const either = (a: Flags, b: Flags): Flags => ({
  noFee: a.noFee || b.noFee,
  previousFx: a.previousFx || b.previousFx,
  dayUnsure: a.dayUnsure || b.dayUnsure,
  noCalendar: a.noCalendar || b.noCalendar,
  moved: a.moved || b.moved,
  estimated: a.estimated || b.estimated,
});

interface Lot {
  qty: number;
  foreign: number;
  krw: number;
  feeKrw: number;
  /** 산 날 환율 — 매수가 섞이면 null(원화 ÷ 외화로 보인다). */
  rate: number | null;
  /** 환율을 모르는 매수가 섞였다. */
  unknownFx: boolean;
  flags: Flags;
  from: string;
  to: string;
}

/** `from`(전체 수량)에서 `qty`만큼의 정수 원화 — 마지막 조각이 나머지를 가져가 합이 어긋나지 않는다. */
const share = (total: number, qty: number, from: number) => (sameQty(qty, from) ? total : Math.round((total * qty) / from));
const amountOf = (t: StoredTrade) => (t.amount > 0 ? t.amount : t.quantity * t.price);
const feeOf = (t: StoredTrade) => (t.commission ?? 0) + (t.tax ?? 0);
const perShare = (t: StoredTrade) => (amountOf(t) + feeOf(t)) / t.quantity;

const dayOf = (t: StoredTrade) => t.executedAt.slice(0, 10);

/** 날짜별 매매(날짜순)와, 순서를 아는 날 — 하루에 한 건이거나 모든 매매의 체결 시각이 있고 서로 다르다. */
function tradeDays(trades: StoredTrade[]): { day: string; trades: StoredTrade[]; known: boolean }[] {
  const byDay = new Map<string, StoredTrade[]>();
  for (const t of trades) byDay.set(dayOf(t), [...(byDay.get(dayOf(t)) ?? []), t]);
  return [...byDay.keys()].sort().map((day) => {
    const list = byDay.get(day)!;
    const at = list.map((t) => Date.parse(t.filledAt ?? ''));
    const timed = !at.some(Number.isNaN) && new Set(at).size === at.length;
    return { day, trades: timed ? [...list].sort((a, b) => Date.parse(a.filledAt!) - Date.parse(b.filledAt!)) : list, known: timed || list.length === 1 };
  });
}

/** 화면에 쓰는 순서 — 시각을 아는 날은 시각 순, 모르는 날은 다른 화면과 같은 `tradesInOrder`. */
function filingOrder(trades: StoredTrade[]): StoredTrade[] {
  const usual = tradesInOrder(trades);
  return tradeDays(trades).flatMap((d) => (d.known ? d.trades : usual.filter((t) => dayOf(t) === d.day)));
}

/** 같은 날 매매의 순서를 바꿔 본 것들 — 산 것 먼저/판 것 먼저/하나만 사고 판 것 × 비싼 매수 먼저/싼 매수 먼저.
 *  "하나만 사고"는 그날 매수를 다 섞은 평균이 우연히 앞 평균과 같을 때를 잡는다. 순서를 모르는 날이 없으면 빈 배열. */
function otherOrders(trades: StoredTrade[]): StoredTrade[][] {
  const days = tradeDays(trades);
  if (days.every((d) => d.known)) return [];
  return [Infinity, 0, 1].flatMap((buysFirst) =>
    [1, -1].map((dir) => {
      const out: StoredTrade[] = [];
      let held = 0;
      const take = (t: StoredTrade) => {
        held = t.side === 'BUY' ? held + t.quantity : Math.max(0, held - t.quantity);
        out.push(t);
      };
      for (const d of days) {
        if (d.known) {
          d.trades.forEach(take);
          continue;
        }
        const buys = d.trades.filter((t) => t.side === 'BUY').sort((a, b) => dir * (perShare(a) - perShare(b)));
        const sells = d.trades.filter((t) => t.side === 'SELL').sort((a, b) => a.quantity - b.quantity);
        const all = buys.length;
        while (buys.length + sells.length) {
          const sellNow = !buys.length || (all - buys.length >= buysFirst && sells.length > 0 && (sells[0].quantity <= held || sameQty(sells[0].quantity, held)));
          take((sellNow ? sells : buys).shift()!);
        }
      }
      return out;
    })
  );
}

const PERMUTE_UP_TO = 6;
const permutations = <T,>(list: T[]): T[][] => (list.length < 2 ? [list] : list.flatMap((x, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((p) => [x, ...p])));

/**
 * 선입선출에서 원가가 순서에 달린 매도일 — 산 것을 차례로 이어 놓고, 그날 판 구간이 "순서를 모르는 하루치 매수"의 **일부만** 가져갈 때다(통째로 가져가면 순서가 상관없다).
 * 가격이 셋 이상이면 가운데를 가져가는 매도는 비싼 것 먼저/싼 것 먼저 둘로는 드러나지 않아 모든 순서로 구간의 원가를 잰다. 매수가 많으면 재지 않고 표시한다.
 */
function fifoUnsureDays(trades: StoredTrade[], won: (t: StoredTrade) => number): Set<string> {
  const batches: { from: number; to: number; buys: StoredTrade[] }[] = [];
  const sales: { from: number; to: number; day: string }[] = [];
  let bought = 0;
  let sold = 0;
  const sumQty = (list: StoredTrade[]) => list.reduce((n, t) => n + t.quantity, 0);
  for (const d of tradeDays(trades)) {
    const buys = d.trades.filter((t) => t.side === 'BUY' && t.quantity > 0);
    const sells = sumQty(d.trades.filter((t) => t.side === 'SELL'));
    if (!d.known && buys.length > 1) batches.push({ from: bought, to: bought + sumQty(buys), buys });
    bought += sumQty(buys);
    // 매수 기록보다 많이 판 매도는 산 만큼만 — 넘친 수량을 세면 뒤 매도의 구간이 밀려 표시가 빠진다(원가 계산도 0주로 되돌린다)
    const to = Math.min(sold + sells, bought);
    if (sells > 0) sales.push({ from: sold, to, day: d.day });
    sold = to;
  }
  const unsure = new Set<string>();
  for (const b of batches) {
    const cuts = sales
      .map((s) => ({ day: s.day, from: Math.max(s.from, b.from) - b.from, to: Math.min(s.to, b.to) - b.from }))
      .filter((c) => c.to > c.from && !sameQty(c.to, c.from) && !sameQty(c.to - c.from, b.to - b.from));
    if (!cuts.length) continue;
    const orders = b.buys.length <= PERMUTE_UP_TO ? permutations(b.buys) : null;
    const same = new Set(b.buys.map((t) => won(t) / t.quantity)).size === 1;
    if (same) continue;
    for (const c of cuts) {
      if (!orders) {
        unsure.add(c.day);
        continue;
      }
      const costs = orders.map((order) => {
        let at = 0;
        let cost = 0;
        for (const t of order) {
          cost += (won(t) * Math.max(0, Math.min(c.to, at + t.quantity) - Math.max(c.from, at))) / t.quantity;
          at += t.quantity;
        }
        return cost;
      });
      if (Math.max(...costs) - Math.min(...costs) > ORDER_TOLERANCE_KRW) unsure.add(c.day);
    }
  }
  return unsure;
}

/** 줄마다 원 단위로 반올림해 순서만 바뀌어도 몇 원은 달라진다. */
const ORDER_TOLERANCE_KRW = 10;

type Computed = { rows: FilingRow[]; excluded: FilingExcluded[] };

/** 가능한 순서끼리 그날 매도의 수량·취득가액·필요경비 합이 다르면 그날 매도에 표시한다. 체결 시각이 없으면 어느 순서가 맞는지 알 수 없다. */
function markUnsureOrder(base: Computed, others: Computed[], unsure: Set<string>): void {
  const perDay = (rows: FilingRow[]) => {
    const m = new Map<string, { qty: number; krw: number }>();
    for (const r of rows) {
      const d = m.get(r.tradeDate) ?? { qty: 0, krw: 0 };
      m.set(r.tradeDate, { qty: d.qty + r.quantity, krw: d.krw + r.costKrw + r.expensesKrw });
    }
    return m;
  };
  const oversold = (c: Computed) => c.excluded.filter((e) => e.reason === 'oversold').length;
  const mine = perDay(base.rows);
  for (const o of others) {
    if (oversold(o) > oversold(base)) continue; // 있을 수 없는 순서
    const theirs = perDay(o.rows);
    for (const [day, a] of mine) {
      const b = theirs.get(day);
      if (!b || !sameQty(a.qty, b.qty) || Math.abs(a.krw - b.krw) > ORDER_TOLERANCE_KRW) unsure.add(day);
    }
  }
  for (const r of base.rows) if (unsure.has(r.tradeDate)) r.remarks.push('order');
}

function computeGroup(g: Group, holdings: FilingInput['holdings'], methodOf: (b: BrokerId) => CostMethod, rateOn: RateOn, today: string): Computed {
  const settled = new Map(g.trades.map((t) => [t, settle(g.settlements.get(t)!, rateOn, today)]));
  const reason: FilingExcludeReason | null = g.trades.some((t) => !g.settlements.get(t))
    ? 'date'
    : g.trades.every((t) => t.currency === 'KRW')
      ? 'won'
      : g.trades.some((t) => t.currency !== 'USD')
        ? 'currency'
        : null;
  if (reason) return { rows: [], excluded: g.trades.filter((t) => t.side === 'SELL').map((trade) => ({ trade, settlement: g.settlements.get(trade)!, reason })) };

  const method = methodOf(g.trades[0].broker);
  const run = (ordered: StoredTrade[]) => computeOrdered(ordered, settled, holdings, method);
  const base = run(filingOrder(g.trades));
  // 환율을 묻지 않은 매수(그 해 매도 뒤의 것)는 원가에 쓰이지 않는다
  const won = (t: StoredTrade) => (amountOf(t) + feeOf(t)) * (settled.get(t)!.fx?.rate ?? 0);
  markUnsureOrder(base, otherOrders(g.trades).map(run), method === 'FIFO' ? fifoUnsureDays(g.trades, won) : new Set());
  return base;
}

function computeOrdered(ordered: StoredTrade[], settled: Map<StoredTrade, Settled>, holdings: FilingInput['holdings'], method: CostMethod): Computed {
  const rows: FilingRow[] = [];
  const excluded: FilingExcluded[] = [];
  const first = ordered[0];

  // 수량이 0이 될 때마다 한 묶음(episode). 매수 기록이 빠졌거나 수량이 바뀐 흔적이 있으면 그 묶음의 매도는 원가를 믿을 수 없어 모두 뺀다.
  interface Sale {
    trade: StoredTrade;
    rows: FilingRow[];
    reason: FilingExcludeReason | null;
  }
  let sales: Sale[] = [];
  let lots: Lot[] = [];
  let zeroCost = false;
  const close = (reason: FilingExcludeReason | null) => {
    for (const s of sales) {
      const why = reason ?? s.reason ?? (s.rows.length ? null : 'amount');
      if (why) excluded.push({ trade: s.trade, settlement: settled.get(s.trade)!.s, reason: why });
      else rows.push(...s.rows);
    }
    sales = [];
    lots = [];
    zeroCost = false;
  };

  let held = 0;
  let closedLast = false;
  for (const t of ordered) {
    const at = settled.get(t)!;
    const s = at.s!;
    const fx = at.problem ? null : at.fx;
    const foreign = amountOf(t);
    if (closedLast) close(null);
    closedLast = false;

    if (t.side === 'BUY') {
      if (!(t.quantity > 0)) continue;
      if (!(foreign > 0)) zeroCost = true;
      const lot: Lot = {
        qty: t.quantity,
        foreign,
        krw: fx ? Math.round(foreign * fx.rate) : 0,
        feeKrw: fx ? Math.round(feeOf(t) * fx.rate) : 0,
        rate: fx?.rate ?? null,
        unknownFx: !fx,
        flags: flagsOf(t, at),
        from: s.date,
        to: s.date,
      };
      const pool = lots[0];
      if (method === 'AVERAGE' && pool) {
        lots = [
          {
            qty: pool.qty + lot.qty,
            foreign: pool.foreign + lot.foreign,
            krw: pool.krw + lot.krw,
            feeKrw: pool.feeKrw + lot.feeKrw,
            rate: null,
            unknownFx: pool.unknownFx || lot.unknownFx,
            flags: either(pool.flags, lot.flags),
            from: lot.from < pool.from ? lot.from : pool.from,
            to: lot.to > pool.to ? lot.to : pool.to,
          },
        ];
      } else lots.push(lot);
      held += t.quantity;
      continue;
    }

    const sale: Sale = { trade: t, rows: [], reason: zeroCost ? 'zero-cost' : !(foreign > 0) ? 'amount' : at.problem };
    sales.push(sale);
    if (t.quantity > held && !sameQty(t.quantity, held)) {
      close('oversold');
      held = 0;
      continue;
    }
    let left = t.quantity;
    let leftForeign = foreign;
    let leftKrw = fx ? Math.round(foreign * fx.rate) : 0;
    let leftFee = fx ? Math.round(feeOf(t) * fx.rate) : 0;
    while (left > 0 && lots.length) {
      const lot = lots[0];
      const qty = sameQty(left, lot.qty) ? lot.qty : Math.min(left, lot.qty);
      const last = sameQty(qty, left);
      const proceedsKrw = last ? leftKrw : share(leftKrw, qty, left);
      const sellFee = last ? leftFee : share(leftFee, qty, left);
      const sellForeign = last ? leftForeign : (leftForeign * qty) / left;
      const costKrw = share(lot.krw, qty, lot.qty);
      const buyFee = share(lot.feeKrw, qty, lot.qty);
      const buyForeign = sameQty(qty, lot.qty) ? lot.foreign : (lot.foreign * qty) / lot.qty;
      if (lot.unknownFx) sale.reason ??= 'fx';
      if (fx) {
        const both = either(flagsOf(t, at), lot.flags);
        const remarks: FilingRemark[] = [];
        if (yearOf(s.earliest) !== yearOf(s.date)) remarks.push('year');
        if (both.dayUnsure) remarks.push('day');
        if (both.noCalendar) remarks.push('calendar');
        if (both.moved) remarks.push('moved');
        if (both.previousFx) remarks.push('fx-previous');
        if (both.noFee) remarks.push('fee');
        sale.rows.push({
          id: `${t.broker}|${t.accountId}|${t.id}|${sale.rows.length}`,
          broker: t.broker,
          accountId: t.accountId,
          symbol: t.symbol,
          name: t.name,
          method,
          quantity: qty,
          tradeDate: t.executedAt.slice(0, 10),
          settlement: s,
          acquiredFrom: lot.from,
          acquiredTo: lot.to,
          acquiredSource: lot.flags.estimated ? 'estimate' : 'broker',
          currency: t.currency,
          sellForeign,
          sellRate: fx.rate,
          buyForeign,
          buyRate: lot.rate ?? (lot.foreign > 0 ? lot.krw / lot.foreign : 0),
          proceedsKrw,
          costKrw,
          expensesKrw: sellFee + buyFee,
          gainKrw: proceedsKrw - costKrw - sellFee - buyFee,
          remarks,
        });
      }
      if (sameQty(qty, lot.qty)) lots.shift();
      else lots[0] = { ...lot, qty: lot.qty - qty, foreign: lot.foreign - buyForeign, krw: lot.krw - costKrw, feeKrw: lot.feeKrw - buyFee };
      left = last ? 0 : left - qty;
      leftKrw -= proceedsKrw;
      leftFee -= sellFee;
      leftForeign -= sellForeign;
    }
    held = sameQty(held, t.quantity) ? 0 : held - t.quantity;
    // 마지막 묶음은 지금 보유 수량과 맞춰 본 뒤에 닫는다
    closedLast = held === 0;
  }

  // 액면분할·병합·입고는 매매내역에 없고 수량 차이로만 드러난다.
  const own = holdings?.filter((h) => h.broker === first.broker && h.accountId === first.accountId && h.quantity > 0) ?? [];
  const heldNow = own.filter((h) => h.symbol === first.symbol).reduce((sum, h) => sum + h.quantity, 0);
  let verified = false;
  if (!holdings) close(null);
  else if (sameQty(held, heldNow)) {
    close(null);
    // 이 계좌의 보유가 하나도 없으면 정말 없는 것인지, 아직 받지 않은 것인지 알 수 없다
    verified = own.length > 0;
  } else close(heldNow > 0 ? 'quantity' : 'none-held'); // 언제 어긋났는지는 알 수 없다 — 이미 0으로 끝난 앞 묶음에는 확인하라는 표시를 남긴다
  if (!verified) for (const r of rows) r.remarks.push('unverified');
  return { rows, excluded };
}

export function filingTotals(rows: FilingRow[]): FilingTotals {
  const sum = (pick: (r: FilingRow) => number) => rows.reduce((n, r) => n + pick(r), 0);
  const gainKrw = sum((r) => r.gainKrw);
  return {
    proceedsKrw: sum((r) => r.proceedsKrw),
    costKrw: sum((r) => r.costKrw),
    expensesKrw: sum((r) => r.expensesKrw),
    gainKrw,
    taxKrw: Math.round(estimateOverseasCapitalGainsTax(gainKrw)),
  };
}

/** 다시 열면 체결 시각을 받을 수 있는 토스 매매의 연도. 토스는 한 해를 통째로 받으므로 그 계좌의 그 해에 시각 칸이 있는 행이 하나라도 있으면 이미 다시 연 것이다
 *  (그래도 남은 행은 토스가 주지 않는 것이라 안내하지 않는다). 조회 기간은 주문한 날 기준이라 1/1 체결은 앞 해 조회에 들어 있을 수 있다. */
function tossYearsToReopen(input: FilingInput): string[] {
  const yearsOf = (t: StoredTrade) => {
    const y = t.executedAt.slice(0, 4);
    return t.executedAt.slice(5, 10) === '01-01' ? [String(Number(y) - 1), y] : [y];
  };
  // 1/1 매매는 어느 해를 다시 열어 받은 것인지 알 수 없어 '다시 열었다'는 근거로 쓰지 않는다
  const reopened = new Set(input.trades.filter((t) => t.broker === 'toss' && t.filledAt !== undefined && t.executedAt.slice(5, 10) !== '01-01').flatMap((t) => yearsOf(t).map((y) => `${t.accountId}|${y}`)));
  const years = groupsFor(input, inYear)
    .filter((g) => g.trades[0].broker === 'toss' && g.trades.every((t) => t.currency === 'USD') && (!input.tossAccounts || input.tossAccounts.has(g.trades[0].accountId)))
    .flatMap((g) => tradesUsed(g, input.year))
    .filter((t) => t.filledAt === undefined && !t.settlementDate && !yearsOf(t).some((y) => reopened.has(`${t.accountId}|${y}`)))
    .flatMap(yearsOf);
  return [...new Set(years)].sort();
}

export function buildTaxFiling(input: FilingInput & { methodOf: (broker: BrokerId) => CostMethod; rateOn: RateOn; today: string }): TaxFiling {
  const { year } = input;
  const all = groupsFor(input).map((g) => computeGroup(g, input.holdings, input.methodOf, input.rateOn, input.today));
  const byDate = (a: FilingRow, b: FilingRow) => (a.settlement.date !== b.settlement.date ? (a.settlement.date < b.settlement.date ? -1 : 1) : 0);
  const rows = all.flatMap((r) => r.rows).sort(byDate);
  const mine = rows.filter((r) => yearOf(r.settlement.date) === year);
  return {
    year,
    rows: mine,
    maybeRows: rows.filter((r) => yearOf(r.settlement.date) !== year && yearOf(r.settlement.earliest) === year),
    excluded: all
      .flatMap((r) => r.excluded)
      .filter((e) => inYear(e.settlement, year))
      .sort((a, b) => (a.trade.executedAt < b.trade.executedAt ? -1 : a.trade.executedAt > b.trade.executedAt ? 1 : 0)),
    totals: filingTotals(mine),
    holdingsLoaded: input.holdings !== null,
    tossYears: tossYearsToReopen(input),
  };
}

// ---- 글자 ------------------------------------------------------------------------------------------------------------------

export const EXCLUDE_TEXT: Record<FilingExcludeReason, string> = {
  date: '이 종목에 날짜를 읽을 수 없는 매매가 있습니다',
  currency: '이 종목에 달러가 아닌 통화의 매매가 있어 환율을 구할 수 없습니다',
  won: '해외 종목으로 보이는데 원화로 기록돼 있어 달러 금액과 환율을 알 수 없습니다',
  oversold: '매수 기록보다 많이 팔았습니다. 산 해부터 올해까지 매매내역을 모두 모았는지, 입고나 액면분할이 있었는지 확인하세요',
  quantity:
    '매매내역으로 센 수량이 지금 보유 수량과 다릅니다. 산 해부터 올해까지 매매내역을 모두 모았는지, 보유 종목을 새로고침했는지, 액면분할이나 입고가 있었는지 확인하세요',
  'none-held':
    '매매내역으로는 주식이 남아 있는데 보유 종목에는 없습니다. 산 해부터 올해까지 매매내역을 모두 모았는지, 보유 종목을 새로고침했는지, 주식 병합이나 출고가 있었는지 확인하세요',
  'zero-cost': '0원에 들어온 주식이 섞여 있어 취득가액을 알 수 없습니다(액면분할, 무상, 이벤트 주식)',
  amount: '매도금액이 0원으로 기록돼 있습니다',
  unsettled: '아직 결제되지 않았습니다(결제일이 오늘보다 뒤)',
  fx: '판 날이나 산 날의 환율을 받지 못했습니다',
  'fx-today': '오늘 결제된 매도인데 오늘 환율이 아직 고시되지 않았습니다',
};

export function remarkText(remark: FilingRemark, r: Pick<FilingRow, 'settlement'>): string {
  switch (remark) {
    case 'year':
      return `귀속 연도 확인 필요(결제일이 ${r.settlement.earliest}일 수도 있음)`;
    case 'fee':
      return '수수료 기록 없음(필요경비가 실제보다 적을 수 있음)';
    case 'order':
      return '같은 날 매매 순서 확인 필요(순서에 따라 취득가액이 달라짐)';
    case 'day':
      return '결제일·환율이 하루 다를 수 있음';
    case 'calendar':
      return '결제일 확인 필요(한국 휴일 자료가 없는 해)';
    case 'moved':
      return '추정한 결제일에 고시된 환율이 없어 다음 고시일을 결제일로 봄';
    case 'fx-previous':
      return '증권사 결제일에 고시된 환율이 없어 그 전 마지막 고시 환율 사용';
    case 'unverified':
      return '보유 수량과 맞는지 확인하지 못함(액면분할, 입고, 빠진 매매 확인)';
  }
}

export const acquiredText = (r: Pick<FilingRow, 'acquiredFrom' | 'acquiredTo'>) => (r.acquiredFrom === r.acquiredTo ? r.acquiredFrom : `${r.acquiredFrom} ~ ${r.acquiredTo}`);

export const SOURCE_TEXT: Record<Settlement['source'], string> = { broker: '증권사 결제일', estimate: '추정' };

/** 합계를 읽기 전에 알아야 할 것 — 화면은 합계 위에, CSV는 합계 줄 비고(제목만)에 적는다. */
export function filingNotes(f: TaxFiling): { title: string; body: string }[] {
  const count = (m: FilingRemark) => f.rows.filter((r) => r.remarks.includes(m)).length;
  const out: { title: string; body: string }[] = [];
  const add = (n: number, title: string, body: string) => {
    if (n > 0) out.push({ title, body });
  };
  if (!f.holdingsLoaded)
    out.push({ title: '보유 종목을 받지 못해 수량을 하나도 맞춰 보지 못했습니다.', body: '빠진 매매나 액면분할이 있어도 알 수 없습니다. 보유 종목 화면을 새로고침한 뒤 이 화면을 다시 여세요.' });
  add(f.excluded.length, `합계에서 뺀 매도 ${f.excluded.length}건이 있어 완전하지 않습니다.`, '아래 "계산하지 못한 매도"에서 이유를 확인하세요.');
  const unsureYear = count('year');
  add(
    unsureYear + f.maybeRows.length,
    `귀속 연도 확인 필요: 합계에 넣은 것 ${unsureYear}줄, 다음 해로 보고 뺀 것 ${f.maybeRows.length}줄.`,
    '연말·연초 매도라 결제일에 따라 연도가 달라질 수 있습니다. 증권사 거래내역의 결제일을 확인하세요.'
  );
  const order = count('order');
  add(order, `같은 날 매매 순서 확인 필요: ${order}줄.`, '같은 날 여러 번 사고팔아 순서에 따라 취득가액이 달라집니다. 체결 시각을 모릅니다. 증권사 자료의 취득가액과 맞춰 보세요.');
  const unverified = f.holdingsLoaded ? count('unverified') : 0;
  add(unverified, `보유 수량과 맞춰 보지 못한 것: ${unverified}줄.`, '그 계좌의 보유 종목이 하나도 없거나, 같은 종목의 뒤 매매가 보유 수량과 다릅니다. 매매내역이 빠지지 않았는지 확인하세요.');
  const day = count('day');
  add(day, `결제일·환율이 하루 다를 수 있음: ${day}줄.`, '매매 날짜가 한국 날짜이거나, 한국 날짜인지 미국 날짜인지 확인하지 못한 증권사이고, 체결 시각도 없습니다. 산 날이 그런 것도 셉니다.');
  const fee = count('fee');
  add(fee, `수수료 기록이 없는 것: ${fee}줄. 필요경비가 실제보다 적습니다.`, '그만큼 양도소득금액과 세액이 크게 나옵니다. 산 쪽에 없는 것도 셉니다. 증권사 자료의 필요경비를 쓰세요.');
  const calendar = count('calendar');
  add(calendar, `한국 휴일 자료가 없는 해의 결제일: ${calendar}줄.`, '결제일이 휴일일 수 있습니다. 증권사 거래내역의 결제일을 확인하세요.');
  add(
    f.tossYears.length,
    `체결 시각이 없는 토스증권 매매가 있습니다(${f.tossYears.join(', ')}년).`,
    '매매내역 화면에서 토스증권 계좌마다 이 연도를 다시 여세요. 체결 시각을 받아 미국 거래일과 같은 날의 순서를 정확히 셉니다.'
  );
  return out;
}

/** 이름은 별지 제84호서식 부표 2의 칸 이름을 따랐다(②의 ISIN은 앱이 모른다). */
export const FILING_CSV_HEADER = [
  '구분', '증권사', '계좌', '주식등 종목명', '종목코드', '양도주식등 수', '양도일자(결제일)', '양도일자 근거', '가장 이를 수 있는 결제일', '체결일', '주당양도가액(원)', '양도가액(원)',
  '취득일자(결제일)', '취득일자 근거', '주당취득가액(원)', '취득가액(원)', '필요경비(원)', '양도소득금액(원)', '추정 세액(원)', '통화', '양도 외화금액', '양도 적용 환율', '취득 외화금액', '취득 적용 환율',
  '취득가액 계산', '비고',
];

const num = (v: number, digits: number) => String(Math.round(v * 10 ** digits) / 10 ** digits);

/** CSV 전체 — 계산한 줄, 연도를 확인할 줄, 뺀 매도, 합계를 한 표로. 뺀 것이 있으면 합계 줄에도 적는다. */
export function filingCsv(f: TaxFiling, text: { broker: (b: BrokerId) => string; account: (b: BrokerId, accountId: string) => string }): string[][] {
  const line = (kind: string, r: FilingRow) => [
    kind, text.broker(r.broker), text.account(r.broker, r.accountId), r.name ?? '', r.symbol, num(r.quantity, 8), r.settlement.date, SOURCE_TEXT[r.settlement.source], r.settlement.earliest, r.tradeDate,
    num(r.proceedsKrw / r.quantity, 2), String(r.proceedsKrw), acquiredText(r), SOURCE_TEXT[r.acquiredSource], num(r.costKrw / r.quantity, 2), String(r.costKrw), String(r.expensesKrw), String(r.gainKrw), '',
    r.currency, num(r.sellForeign, 4), num(r.sellRate, 4), num(r.buyForeign, 4), num(r.buyRate, 4), COST_METHOD_LABELS[r.method],
    r.remarks.map((m) => remarkText(m, r)).join(' / '),
  ];
  const blank = (cells: Record<string, string>) => FILING_CSV_HEADER.map((h) => cells[h] ?? '');
  return [
    FILING_CSV_HEADER,
    ...f.rows.map((r) => line(r.remarks.includes('year') ? '귀속 연도 확인 필요(합계 포함)' : '합계 포함', r)),
    ...f.maybeRows.map((r) => line('귀속 연도 확인 필요(합계 제외)', r)),
    ...f.excluded.map((e) =>
      blank({
        구분: '계산 못 함(합계 제외)', 증권사: text.broker(e.trade.broker), 계좌: text.account(e.trade.broker, e.trade.accountId), '주식등 종목명': e.trade.name ?? '', 종목코드: e.trade.symbol,
        '양도주식등 수': num(e.trade.quantity, 8), '양도일자(결제일)': e.settlement?.date ?? '', '양도일자 근거': e.settlement ? SOURCE_TEXT[e.settlement.source] : '',
        '가장 이를 수 있는 결제일': e.settlement?.earliest ?? '', 체결일: e.trade.executedAt,
        통화: e.trade.currency, '양도 외화금액': e.trade.currency === 'KRW' ? '' : num(amountOf(e.trade), 4), 비고: EXCLUDE_TEXT[e.reason],
      })
    ),
    blank({
      구분: `${f.year}년 합계`, '양도가액(원)': String(f.totals.proceedsKrw), '취득가액(원)': String(f.totals.costKrw), '필요경비(원)': String(f.totals.expensesKrw),
      '양도소득금액(원)': String(f.totals.gainKrw), 비고: [...filingNotes(f).map((n) => n.title), '참고용입니다. 증권사 공식 자료와 맞춰 보세요.'].join(' '),
    }),
    blank({ 구분: '추정 세액', '추정 세액(원)': String(f.totals.taxKrw), 비고: '기본공제 250만 원을 뺀 뒤 22%(지방소득세 포함)' }),
  ];
}

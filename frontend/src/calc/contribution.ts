// 수익 기여도 — 고른 기간에 어느 종목이 얼마를 벌거나 잃었는가. 분석 화면, 순수 함수, 테스트 frontend/test/contribution.test.ts.
//
// 종목마다 수익 = 끝 평가 − 처음 평가 − 산 금액 + 판 금액 + 배당 (원화, 그날 환율). 산 금액에는 수수료·세금을 더하고 판 금액에서는 뺀다.
// 자료와 제외 규칙은 시간가중 수익률과 같다(calc/timeWeighted.ts prepareTwr) — 그래서 환율 빈칸이 없으면 합계가 그 카드의 달별 표와 맞는다:
// 마지막 달 끝 평가 − 첫 달 처음 평가 − 매수 합 + 매도 합 + 배당 합.
//
// 가격과 환율로 나누기(달러 종목): 대시보드 "주가 효과 · 환율 효과"와 같은 방식이다.
//   가격 = 달러로 번 돈 × 끝 환율, 환율 = 나머지(들어가고 나온 달러 × 환율이 변한 만큼).
// 끝 환율은 들고 있으면 기간 끝, 다 팔았으면 마지막으로 판 날의 환율 — 판 뒤의 환율 변동이 섞이지 않게 0주가 될 때마다 끊어 센다.
import {
  dayOf,
  inMonths,
  prepareTwr,
  sameQty,
  valuationDate,
  addMonths,
  type RatesByDate,
  type TwrExcluded,
  type TwrPrepared,
  type TwrUnit,
  type TwrUnits,
} from './timeWeighted';
import type { MonthlyCloses } from './overview';

/** 금액은 모두 원 단위 정수 — 수익 = 끝 − 처음 − 매수 + 매도 + 배당 = 가격 + 환율 + 배당이 정확히 맞는다. */
export interface ContributionAmounts {
  startKrw: number;
  endKrw: number;
  buyKrw: number;
  sellKrw: number;
  dividendKrw: number;
  priceKrw: number;
  fxKrw: number;
  profitKrw: number;
  /** 수익 ÷ 하루 평균 투자금액(0.0123 = 1.23%p). 0.01%p 단위로 맞춰 행의 합이 합계와 같다. 나눌 금액이 없으면 null. */
  points: number | null;
}

export interface ContributionRow extends ContributionAmounts {
  key: string;
  symbol: string;
  name: string;
  currency: string;
  /** 지금은 다 판 종목. */
  closed: boolean;
  /** 같은 종목의 다른 계좌가 계산에서 빠졌다. */
  partial: boolean;
}

export interface Contribution {
  /** 수익이 큰 것부터. */
  rows: ContributionRow[];
  total: ContributionAmounts;
  /** 기여도의 분모 — 주식을 들고 있던 날들의 하루 평균 투자금액. */
  averageKrw: number | null;
  /** 가장 많이 넣은 날이 평균의 5배를 넘거나 합계 기여도가 ±100%를 넘는다 — 짧게 큰돈을 넣어 비율이 크게 보일 수 있다. */
  unevenBase: boolean;
  excluded: TwrExcluded[];
  unknownFeeTrades: number;
  skippedDividends: number;
  freeShares: TwrUnit[];
  bigMoves: TwrUnit[];
}

type Flows = Pick<ContributionAmounts, 'startKrw' | 'endKrw' | 'buyKrw' | 'sellKrw' | 'dividendKrw'>;

/** 달러 종목의 가격 몫(원화) — 0주가 될 때마다 그 매도일 환율로 끊는다. */
function priceEffect(u: TwrUnit, p: TwrPrepared, i: number, months: string[], today: string, rates: RatesByDate, f: Flows): number {
  const rateOn = (date: string) => rates[date] || 1; // 필요한 환율이 없는 종목은 이미 뺐다
  const days = new Set<string>();
  let qty = p.qtys.get(u.key)![0];
  let usd = -f.startKrw / rateOn(valuationDate(addMonths(months[0], -1), today));
  let price = 0;
  for (const t of u.trades) {
    const date = dayOf(t);
    if (!inMonths(date, months)) continue;
    const rate = rateOn(date);
    const mi = months.indexOf(date.slice(0, 7));
    const fee = (t.commission ?? 0) + (t.tax ?? 0);
    if (!days.has(date)) usd -= (p.byUnit[i][mi]?.gift[Math.min(p.lastDays[mi], Number(date.slice(8, 10)))] ?? 0) / rate;
    days.add(date);
    usd += t.side === 'BUY' ? -(t.amount + fee) : t.amount - fee;
    qty += t.side === 'BUY' ? t.quantity : -t.quantity;
    if (sameQty(qty, 0)) {
      price += usd * rate;
      usd = 0;
      qty = 0;
    }
  }
  if (qty === 0) return price;
  return price + usd * rateOn(valuationDate(months[months.length - 1], today)) + f.endKrw;
}

/** 하루 평균 투자금액 — 하루의 투자금액은 수익률 계산의 분모와 같다(어제부터 든 주식 + 그날 산 금액 − 판 돈으로 산 몫). 빈 날은 세지 않는다. */
function investedBase(p: TwrPrepared, use: number[]): { average: number | null; peak: number } {
  let sum = 0;
  let days = 0;
  let peak = 0;
  p.lastDays.forEach((last, mi) => {
    const parts = use.flatMap((i) => p.byUnit[i][mi] ?? []);
    for (let d = 1; d <= last; d++) {
      let [mid, buy, sold] = [0, 0, 0];
      for (const m of parts) {
        mid += m.mid[d];
        buy += m.buy[d];
        sold += m.sellPrior[d];
      }
      const base = mid + buy - Math.min(buy, sold);
      if (!(base > 0)) continue;
      sum += base;
      days++;
      peak = Math.max(peak, base);
    }
  });
  return { average: days ? sum / days : null, peak };
}

/** 비율들을 0.01%p 단위로 반올림하되 합이 `total`의 반올림과 같게 — 버린 몫이 큰 것부터 하나씩 올린다. */
export function roundedPoints(values: number[], total: number): number[] {
  const units = values.map((v) => Math.floor(v * 1e4));
  let left = Math.round(total * 1e4) - units.reduce((a, b) => a + b, 0);
  const order = values.map((v, i) => [v * 1e4 - units[i], i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) if (left-- > 0) units[i]++;
  return units.map((n) => n / 1e4);
}

const sumOf = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((s, r) => s + f(r), 0);

export function addAmounts(rows: ContributionAmounts[]): ContributionAmounts {
  return {
    startKrw: sumOf(rows, (r) => r.startKrw),
    endKrw: sumOf(rows, (r) => r.endKrw),
    buyKrw: sumOf(rows, (r) => r.buyKrw),
    sellKrw: sumOf(rows, (r) => r.sellKrw),
    dividendKrw: sumOf(rows, (r) => r.dividendKrw),
    priceKrw: sumOf(rows, (r) => r.priceKrw),
    fxKrw: sumOf(rows, (r) => r.fxKrw),
    profitKrw: sumOf(rows, (r) => r.profitKrw),
    points: rows.some((r) => r.points === null) ? null : Math.round(sumOf(rows, (r) => r.points! * 1e4)) / 1e4,
  };
}

export function computeContribution(built: TwrUnits, months: string[], today: string, closes: MonthlyCloses, rates: RatesByDate): Contribution {
  const p = prepareTwr(built, months, today, closes, rates);
  const use = p.included.map((_, i) => i).filter((i) => !p.noRate.has(i));
  const excluded = [...p.excluded, ...[...p.noRate].map((i): TwrExcluded => ({ unit: p.included[i], reason: 'fx-gap' }))].sort(
    (a, b) => (b.unit.heldValueKrw ?? 0) - (a.unit.heldValueKrw ?? 0)
  );
  const lastMonth = months.length - 1;

  // 같은 종목은 계좌가 달라도 한 줄 — 계좌마다 계산한 뒤 더한다
  const groups = new Map<string, { units: TwrUnit[]; flows: Flows; fx: number }>();
  for (const i of use) {
    const u = p.included[i];
    const list = p.byUnit[i];
    const total = (f: 'buy' | 'sell') => sumOf(list, (m) => (m ? sumOf(m[f], (v) => v) : 0));
    const flows: Flows = {
      startKrw: list[0]?.end[0] ?? 0,
      endKrw: list[lastMonth]?.end[p.lastDays[lastMonth]] ?? 0,
      buyKrw: total('buy'),
      sellKrw: total('sell'),
      dividendKrw: p.dividendKrw[i],
    };
    const fx = u.currency === 'KRW' ? 0 : flows.endKrw - flows.startKrw - flows.buyKrw + flows.sellKrw - priceEffect(u, p, i, months, today, rates, flows);
    const key = `${u.currency}|${u.symbol}`;
    const g = groups.get(key);
    if (!g) groups.set(key, { units: [u], flows, fx });
    else {
      g.units.push(u);
      for (const k of Object.keys(flows) as Array<keyof Flows>) g.flows[k] += flows[k];
      g.fx += fx;
    }
  }

  const { average, peak } = investedBase(p, use);
  const rows = [...groups.entries()].map(([key, { units, flows, fx }]): ContributionRow => {
    // 먼저 원 단위로 맞춘 뒤 더하고 뺀다 — 화면의 숫자끼리 정확히 맞게
    const [startKrw, endKrw, buyKrw, sellKrw, dividendKrw, fxKrw] = [flows.startKrw, flows.endKrw, flows.buyKrw, flows.sellKrw, flows.dividendKrw, fx].map((v) => Math.round(v) || 0);
    const profitKrw = endKrw - startKrw - buyKrw + sellKrw + dividendKrw;
    const [first] = units;
    return {
      key,
      symbol: first.symbol,
      name: (units.find((u) => u.computedQty > 0) ?? first).name,
      currency: first.currency,
      closed: units.every((u) => u.computedQty === 0),
      partial: excluded.some((e) => e.unit.symbol === first.symbol && e.unit.currency === first.currency),
      startKrw, endKrw, buyKrw, sellKrw, dividendKrw, fxKrw, profitKrw,
      priceKrw: profitKrw - dividendKrw - fxKrw,
      points: null,
    };
  });
  rows.sort((a, b) => b.profitKrw - a.profitKrw || (a.key < b.key ? -1 : 1));
  if (average !== null) {
    const points = roundedPoints(rows.map((r) => r.profitKrw / average), sumOf(rows, (r) => r.profitKrw) / average);
    rows.forEach((r, i) => (r.points = points[i]));
  }

  const used = use.map((i) => p.included[i]);
  const total = addAmounts(rows);
  return {
    rows,
    total,
    averageKrw: average,
    unevenBase: average !== null && (peak > average * 5 || Math.abs(total.profitKrw) > average),
    excluded,
    unknownFeeTrades: sumOf(used, (u) => u.trades.filter((t) => inMonths(dayOf(t), months) && t.commission === null && t.tax === null).length),
    skippedDividends: p.skippedDividends,
    freeShares: use.filter((i) => p.byUnit[i].some((m) => m?.gifted)).map((i) => p.included[i]),
    bigMoves: p.bigMoves.filter((u) => used.includes(u)),
  };
}

/** 금액이 큰(번 것이든 잃은 것이든) `n`개만 두고 나머지를 한 줄로 — 합계는 그대로다. */
export function topContributions(rows: ContributionRow[], n: number): { shown: ContributionRow[]; rest: ContributionAmounts | null; restCount: number } {
  if (rows.length <= n + 1) return { shown: rows, rest: null, restCount: 0 };
  const top = new Set([...rows].sort((a, b) => Math.abs(b.profitKrw) - Math.abs(a.profitKrw)).slice(0, n));
  const others = rows.filter((r) => !top.has(r));
  return { shown: rows.filter((r) => top.has(r)), rest: addAmounts(others), restCount: others.length };
}

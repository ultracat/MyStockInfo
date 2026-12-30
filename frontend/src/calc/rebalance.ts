// 목표 비중·리밸런싱(리밸런싱 화면) — 순수 함수, 테스트 frontend/test/rebalance.test.ts.
//
// 규칙:
// - 같은 종목은 모든 증권사·계좌를 합친다(원화 환산 평가금액). 달러 종목은 환율이 있을 때만 — 없으면 **목표까지** 계산에서 빼고 알린다
//   (목표만 남기면 가진 종목을 0원으로 보고 다른 종목을 팔아 사라고 한다). 저장된 목표는 화면이 그대로 둔다.
// - **목표를 정한 종목끼리만** 맞춘다 — 목표가 없는 보유 종목은 "유지"(손대지 않음)로 따로 보여 준다. 목표 합이 100%가 아니면 100%로
//   비례 환산해 쓰고 화면이 알린다.
// - **현금 목표**(선택, `CASH_TARGET_SYMBOL`): 있으면 원화 예수금을 종목 하나처럼 목표 대상에 넣는다. 없으면 현금은 계산에 전혀 들어가지 않는다.
//   예수금을 모르면(null) 0으로 보지 않고 현금 목표를 빼고 계산한 뒤 `cashIgnored`로 알린다.
// - 추가 투자금(원)을 넣으면 그만큼 기준 금액이 늘어난다. "매수만" 보기는 팔지 않고 부족한 종목에 부족분 비율대로 나눈다.
import type { TargetWeight } from '../types';

/** 현금 목표의 자리 — 종목코드에 못 쓰는 `@`로 시작한다(백엔드 db/planner.ts와 같은 값). */
export const CASH_TARGET_SYMBOL = '@CASH';

export interface RebalanceHolding {
  symbol: string;
  name: string;
  currency: string | null;
  quantity: number;
  lastPrice: number;
  marketValue: number;
}

export interface RebalanceRow {
  symbol: string;
  name: string;
  /** 원화 환산 평가금액(달러는 환율 적용). */
  valueKrw: number;
  /** 목표 대상 기준 금액 대비 현재 비중(%). 목표 없는 종목은 전체 대비. */
  currentPct: number;
  /** 정규화한 목표 비중(%) — 목표 없는 종목은 null. */
  targetPct: number | null;
  /** 목표 금액 − 현재(양수 = 사야 함, 음수 = 팔아야 함). 목표 없으면 0. */
  diffKrw: number;
  /** 그만큼의 대략적 수량(현재가 기준, 원화 환산) — 현재가가 없으면 null. */
  diffShares: number | null;
  /** "매수만" 보기에서 이 종목에 넣을 금액. */
  buyOnlyKrw: number;
  priceKrw: number | null;
}

export interface RebalanceResult {
  rows: RebalanceRow[];
  /** 목표 대상 종목의 평가금액 합 + 추가 투자금. */
  baseKrw: number;
  totalKrw: number;
  /** 계산에 쓴 목표의 합(환율·예수금을 몰라 뺀 목표 제외). */
  targetSum: number;
  /** 적어 둔 목표 전부의 합 — "100%가 아님" 안내는 이것으로 판단한다(뺀 목표 때문에 40%로 보이지 않게). */
  allTargetSum: number;
  /** 환율이 없어 뺀 달러 종목(목표도 뺐다). */
  unconverted: string[];
  /** 현금 목표가 있지만 예수금을 몰라 뺐다. */
  cashIgnored: boolean;
}

export function rebalance(
  holdings: RebalanceHolding[],
  allTargets: TargetWeight[],
  fxRate: number | null,
  extraCashKrw = 0,
  cashKrw: number | null = null
): RebalanceResult {
  const hasCashTarget = allTargets.some((t) => t.symbol === CASH_TARGET_SYMBOL);
  const cashIgnored = hasCashTarget && cashKrw === null;
  const bySymbol = new Map<string, { name: string; valueKrw: number; priceKrw: number | null }>();
  const unconverted = new Set(fxRate ? [] : holdings.filter((h) => h.currency === 'USD').map((h) => h.symbol));
  const targets = allTargets.filter((t) => !(cashIgnored && t.symbol === CASH_TARGET_SYMBOL) && !unconverted.has(t.symbol));
  for (const h of holdings) {
    if (unconverted.has(h.symbol)) continue;
    const rate = h.currency === 'USD' ? fxRate! : 1;
    const cur = bySymbol.get(h.symbol) ?? { name: h.name, valueKrw: 0, priceKrw: h.lastPrice > 0 ? h.lastPrice * rate : null };
    cur.valueKrw += h.marketValue * rate;
    bySymbol.set(h.symbol, cur);
  }
  const targetSum = targets.reduce((s, t) => s + t.weight, 0);
  const allTargetSum = allTargets.reduce((s, t) => s + t.weight, 0);
  const targetBySymbol = new Map(targets.map((t) => [t.symbol, t]));
  const totalKrw = [...bySymbol.values()].reduce((s, v) => s + v.valueKrw, 0);
  // 전체 평가금액(목표 없는 종목의 비중 기준)에는 현금을 넣지 않는다
  if (hasCashTarget && cashKrw !== null) bySymbol.set(CASH_TARGET_SYMBOL, { name: '현금', valueKrw: cashKrw, priceKrw: null });
  const targetedValue = targets.reduce((s, t) => s + (bySymbol.get(t.symbol)?.valueKrw ?? 0), 0);
  const baseKrw = targetedValue + Math.max(0, extraCashKrw);

  const symbols = [...new Set([...targets.map((t) => t.symbol), ...bySymbol.keys()])];
  const shortfall = new Map<string, number>();
  const rows: RebalanceRow[] = symbols.map((symbol) => {
    const held = bySymbol.get(symbol);
    const t = targetBySymbol.get(symbol);
    const valueKrw = held?.valueKrw ?? 0;
    const targetPct = t && targetSum > 0 ? (t.weight / targetSum) * 100 : t ? 0 : null;
    const diffKrw = targetPct === null ? 0 : (baseKrw * targetPct) / 100 - valueKrw;
    if (targetPct !== null && diffKrw > 0) shortfall.set(symbol, diffKrw);
    const priceKrw = held?.priceKrw ?? null;
    return {
      symbol,
      name: held?.name ?? t?.name ?? symbol,
      valueKrw: Math.round(valueKrw),
      currentPct: targetPct === null ? (totalKrw > 0 ? (valueKrw / totalKrw) * 100 : 0) : baseKrw > 0 ? (valueKrw / baseKrw) * 100 : 0,
      targetPct,
      diffKrw: Math.round(diffKrw),
      diffShares: priceKrw ? diffKrw / priceKrw : null,
      buyOnlyKrw: 0,
      priceKrw,
    };
  });

  // 매수만 — 추가 투자금을 부족분 비율로 나눈다(부족분보다 많이 넣지 않는다).
  const need = [...shortfall.values()].reduce((s, v) => s + v, 0);
  const cash = Math.max(0, extraCashKrw);
  if (need > 0 && cash > 0) {
    const ratio = Math.min(1, cash / need);
    for (const r of rows) r.buyOnlyKrw = Math.round((shortfall.get(r.symbol) ?? 0) * ratio);
  }
  rows.sort((a, b) => (a.targetPct === null ? 1 : 0) - (b.targetPct === null ? 1 : 0) || b.valueKrw - a.valueKrw);
  return { rows, baseKrw: Math.round(baseKrw), totalKrw: Math.round(totalKrw), targetSum, allTargetSum, unconverted: [...unconverted], cashIgnored };
}

/**
 * "현재 비중으로 채우기"의 목표(%, 소수 한 자리) — 보유한 것 전체를 하나의 기준으로 다시 나눈다(`currentPct`는 목표 유무에 따라 기준이 다르다).
 * 현금 목표가 있으면 현금도 넣는다. 반올림으로 생긴 차이는 가장 큰 종목에 더해 합이 꼭 100%다. 아주 작은 종목도 0.0%(= 다 팔기)가 되지 않게 0.1%로 둔다.
 * `keepCashPct`는 예수금을 몰라 현금 줄이 없을 때 적혀 있던 현금 목표 — 그대로 두고 종목은 나머지를 나눠 갖는다.
 */
export function currentWeights(rows: RebalanceRow[], keepCashPct: number | null = null): Record<string, number> {
  const held = rows.filter((r) => r.valueKrw > 0);
  const sum = held.reduce((s, r) => s + r.valueKrw, 0);
  const keep = held.some((r) => r.symbol === CASH_TARGET_SYMBOL) ? null : keepCashPct;
  const cashTenths = keep === null ? 0 : Math.round(keep * 10);
  const total = Math.max(0, 1000 - cashTenths); // 0.1% 단위
  const tenths = new Map(held.map((r) => [r.symbol, total > 0 ? Math.max(1, Math.round((r.valueKrw / sum) * total)) : 0]));
  const biggest = [...held].sort((a, b) => b.valueKrw - a.valueKrw)[0];
  if (biggest) {
    const rest = total - [...tenths.values()].reduce((s, v) => s + v, 0);
    tenths.set(biggest.symbol, Math.max(0, tenths.get(biggest.symbol)! + rest));
  }
  if (keep !== null) tenths.set(CASH_TARGET_SYMBOL, cashTenths);
  return Object.fromEntries([...tenths].map(([symbol, v]) => [symbol, v / 10]));
}

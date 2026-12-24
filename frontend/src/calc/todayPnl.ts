// "오늘 손익(전일 대비)" 계산(순수 함수, 테스트: frontend/test/todayPnl.test.ts) — 데스크톱 대시보드(Overview.tsx)와 휴대폰 대시보드가 같이 쓴다.
//
// 정의: 종목마다 (현재가 − 전일 종가) × **지금 보유 수량**. 전일 종가는 증권사 잔고 응답에 있는 값만 쓴다(추정하지 않는다):
//   - 전일 종가를 주는 증권사(KIS 국내) → 위 식 그대로. 오늘 산 수량도 매수가가 아니라 전일 종가 기준으로 센다.
//   - 전일 종가 없이 "일간 손익"만 주는 증권사(토스) → 그 금액을 그대로 쓴다(오늘 산 수량을 어떻게 세는지는 그 증권사 기준).
//   - 둘 다 없는 줄(CSV 전용 증권사, KIS 해외·NH·키움·LS·DB·KB, 휴대폰의 PC 기준 행 등 — 키움은 실키 검증 전이라 라이브러리가 채우지 않는다) → 값 없음("—"), 합계에서 빼고 "일부 제외"로 알린다.
// 달러 종목은 변동액을 **현재 환율**로 원화 환산한다 — 환율이 하루 사이 움직인 몫은 들어가지 않는다(주가 변동분만).
// 가격은 실제 거래 가격(수정주가 아님) — 권리락·액면분할 당일은 증권사가 주는 전일 종가(기준가) 그대로다.
import type { ToKrw } from './overview';

/** 계산에 쓰는 보유 한 줄의 필드 — `FlatHolding`이 이 모양을 채운다. */
export interface TodayPnlHolding {
  symbol: string;
  name: string;
  currency: string | null;
  quantity: number;
  lastPrice: number;
  /** 전일 종가(주당, 종목 통화) — 증권사가 준 값만. */
  previousClose?: number | null;
  /** 증권사가 알려 준 일간 손익(종목 통화). */
  dailyProfitLossAmount?: number | null;
}

const isPositive = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/**
 * 보유 한 줄의 오늘 변동(종목 통화) — `change` 변동액, `prevValue` 전일 평가금액(등락률의 분모). 값을 구할 수 없으면 null.
 * 전일 종가가 있으면 그것을 먼저 쓰고, 없으면 증권사 일간 손익(전일 평가금액 = 수량 × 현재가 − 일간 손익).
 */
export function holdingDayChange(
  h: Pick<TodayPnlHolding, 'quantity' | 'lastPrice' | 'previousClose' | 'dailyProfitLossAmount'>
): { change: number; prevValue: number } | null {
  if (!isPositive(h.quantity) || !isPositive(h.lastPrice)) return null;
  if (isPositive(h.previousClose)) {
    return { change: (h.lastPrice - h.previousClose) * h.quantity, prevValue: h.previousClose * h.quantity };
  }
  const amount = h.dailyProfitLossAmount;
  if (typeof amount === 'number' && Number.isFinite(amount)) {
    return { change: amount, prevValue: h.quantity * h.lastPrice - amount };
  }
  return null;
}

export interface TodayPnlRow {
  symbol: string;
  name: string;
  /** 오늘 손익(원화) — 이 종목의 어느 줄에서도 구하지 못했으면 null(화면은 "—"). */
  changeKrw: number | null;
  /** 전일 평가금액 대비 비율(0.0123 = 1.23%) — 분모가 0 이하이거나 값이 없으면 null. */
  rate: number | null;
  /** 이 종목의 일부 줄(다른 증권사·계좌)만 값이 있어 나머지는 빠졌다. */
  partial: boolean;
}

export interface TodayPnl {
  /** 값이 있는 줄의 합(원화). 값이 있는 줄이 하나도 없으면 null. */
  totalKrw: number | null;
  /** 합계에 든 줄의 전일 평가금액 합 대비 비율. */
  rate: number | null;
  /** 종목별(증권사·계좌를 합쳐 같은 종목 코드) — 값 있는 종목이 변동액 절댓값이 큰 순, 값 없는 종목은 맨 뒤. */
  rows: TodayPnlRow[];
  /** 합계에 (일부라도) 든 종목 수. */
  includedSymbols: number;
  /** 전일 종가·일간 손익이 없어 줄이 빠진 종목 수(일부만 빠진 종목 포함). */
  noDataSymbols: number;
  /** 값은 있지만 환율이 없어 원화로 못 바꾼 종목 수 — `noDataSymbols`에 든 종목은 여기서 다시 세지 않는다(두 안내에 같은 종목이 겹치지 않게). */
  noFxSymbols: number;
}

/** 전 보유(증권사·계좌 무관)의 오늘 손익 — 수량 0 이하인 줄은 세지 않는다. */
export function todayPnl(holdings: TodayPnlHolding[], toKrw: ToKrw): TodayPnl {
  const bySymbol = new Map<string, { name: string; change: number; prev: number; included: number; noData: number; noFx: number }>();
  let total = 0;
  let prevTotal = 0;
  let includedLines = 0;
  for (const h of holdings) {
    if (!isPositive(h.quantity)) continue;
    const e = bySymbol.get(h.symbol) ?? { name: h.name, change: 0, prev: 0, included: 0, noData: 0, noFx: 0 };
    bySymbol.set(h.symbol, e);
    const d = holdingDayChange(h);
    if (!d) {
      e.noData++;
      continue;
    }
    const change = toKrw(d.change, h.currency);
    const prev = toKrw(d.prevValue, h.currency);
    if (change === null || prev === null) {
      e.noFx++;
      continue;
    }
    e.change += change;
    e.prev += prev;
    e.included++;
    total += change;
    prevTotal += prev;
    includedLines++;
  }
  const entries = [...bySymbol.entries()];
  const rows: TodayPnlRow[] = entries
    .map(([symbol, e]) => ({
      symbol,
      name: e.name,
      changeKrw: e.included > 0 ? e.change : null,
      rate: e.included > 0 && e.prev > 0 ? e.change / e.prev : null,
      partial: e.included > 0 && e.noData + e.noFx > 0,
    }))
    .sort((a, b) => {
      if (a.changeKrw === null || b.changeKrw === null) return a.changeKrw === null ? (b.changeKrw === null ? a.symbol.localeCompare(b.symbol) : 1) : -1;
      return Math.abs(b.changeKrw) - Math.abs(a.changeKrw) || a.symbol.localeCompare(b.symbol);
    });
  return {
    totalKrw: includedLines > 0 ? total : null,
    rate: includedLines > 0 && prevTotal > 0 ? total / prevTotal : null,
    rows,
    includedSymbols: entries.filter(([, e]) => e.included > 0).length,
    noDataSymbols: entries.filter(([, e]) => e.noData > 0).length,
    noFxSymbols: entries.filter(([, e]) => e.noFx > 0 && e.noData === 0).length,
  };
}

/** 값이 하나도 없을 때의 안내(전일 종가를 주는 보유가 없음) — 두 대시보드가 같은 문구를 쓴다. 이유는 `todayPnlEmptyText`가 고른다. */
export const TODAY_PNL_EMPTY_TEXT = '전일 종가를 알려 주는 증권사의 보유가 없어 계산하지 않습니다.';
/** 값은 있는데 전부 환율이 없어 원화로 못 바꾼 경우(달러 보유만 있고 환율을 못 받음). */
export const TODAY_PNL_NO_FX_TEXT = '환율이 없어 달러 종목의 오늘 손익을 원화로 계산하지 못했습니다.';

/** 합계가 없을 때(totalKrw null) 보일 이유 — 전일 종가가 없어서인지, 환율이 없어서인지 가른다. */
export function todayPnlEmptyText(p: Pick<TodayPnl, 'noFxSymbols'>): string {
  return p.noFxSymbols > 0 ? TODAY_PNL_NO_FX_TEXT : TODAY_PNL_EMPTY_TEXT;
}

/** 타일 제목·설명 — 두 대시보드 공용. */
export const TODAY_PNL_LABEL = '오늘 손익 (전일 대비)';
export const TODAY_PNL_HELP =
  '(현재가 − 전일 종가) × 지금 보유 수량입니다. 오늘 산 수량도 전일 종가 기준으로 계산합니다. 전일 종가는 증권사가 알려 주는 값만 씁니다 — ' +
  '토스증권은 토스가 계산한 일간 손익을 그대로 쓰고, 한국투자증권 국내는 잔고의 전일 종가로 계산합니다. ' +
  '그 밖의 보유(CSV로 관리하는 증권사, 한국투자증권 해외, NH·키움·LS·DB·KB증권, PC 기준 값)는 전일 종가가 없어 "—"로 두고 합계에서 뺍니다. ' +
  '달러 종목은 현재 환율로 환산하며 환율 변동분은 넣지 않습니다. 장 시작 전에는 직전 거래일의 변동이 보일 수 있습니다.';

/**
 * 합계에서 빠진 것이 있으면 "일부 제외 — 3종목은 전일 종가 없음", 없으면 null. 환율이 없어 빠진 종목도 따로 알린다.
 * 값이 하나도 없을 때(totalKrw null)는 `todayPnlEmptyText`를 쓰므로 여기서는 null.
 */
export function todayPnlExcludedNote(p: Pick<TodayPnl, 'totalKrw' | 'noDataSymbols' | 'noFxSymbols'>): string | null {
  if (p.totalKrw === null) return null;
  const parts: string[] = [];
  if (p.noDataSymbols > 0) parts.push(`${p.noDataSymbols}종목은 전일 종가 없음`);
  if (p.noFxSymbols > 0) parts.push(`${p.noFxSymbols}종목은 환율 없음`);
  return parts.length ? `일부 제외 — ${parts.join(', ')}` : null;
}

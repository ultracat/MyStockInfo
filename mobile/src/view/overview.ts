import { BROKER_LABELS } from '@frontend/brokers';
import {
  dividendMonthlyRows,
  heldDividendTotal,
  OTHER_COLOR,
  SERIES_COLORS,
  yearDividendTotal,
  type FlatHolding,
  type RateFor,
  type ToKrw,
} from '@frontend/calc/overview';
import type { DonutSlice } from '@frontend/components/DonutChart';
import { formatKrwValue, formatRatePct, formatSignedKrw, ratioOf } from '@frontend/format';
import type { AccountLabel, BrokerId, DividendRecord } from '@frontend/types';
import type { Tone } from './holdings';

// 모바일 대시보드 계산 — 데스크톱 Overview.tsx 상단 타일(73~95행)과 같은 식을 좁은 화면의 타일 셋으로.
// 데스크톱 쪽은 이 함수를 쓰지 않는다(데스크톱 화면 파일은 고치지 않음) — 같은 값인지는 test/overviewView.test.ts가 고정한다.

/** `useOverviewData()`가 돌려주는 것 중 타일에 쓰는 값. */
export interface OverviewTileInput {
  holdings: FlatHolding[];
  dividends: DividendRecord[];
  accountLabels: AccountLabel[];
  totalPurchaseKrw: number;
  totalMarketKrw: number;
  dividendFxRateFor: RateFor;
}

export interface SummaryTile {
  label: '총자산' | '평가손익' | '올해 배당';
  value: string;
  sub: string | null;
  tone: Tone;
}

/**
 * 상단 타일 — 모든 % 는 데스크톱처럼 **총 매입금액 대비**. 평가손익의 "배당 포함"은 데스크톱 "총 손익금액(배당 포함)"과 같은
 * `heldDividendTotal`(지금 보유 중인 계좌·종목의 누적 배당), 올해 배당은 `year`년 지급분(달러는 지급월 평균 환율).
 * 색은 데스크톱 그대로 손익 0 이상이면 good.
 */
export function summaryTiles(state: OverviewTileInput, year: number): SummaryTile[] {
  const { totalPurchaseKrw, totalMarketKrw, dividendFxRateFor } = state;
  const totalPl = totalMarketKrw - totalPurchaseKrw;
  const held = heldDividendTotal(state.holdings, state.dividends, state.accountLabels, dividendFxRateFor);
  const yearDividends = yearDividendTotal(dividendMonthlyRows(state.dividends, year), dividendFxRateFor);
  const plRate = ratioOf(totalPl, totalPurchaseKrw);
  return [
    {
      label: '총자산',
      value: formatKrwValue(totalMarketKrw),
      sub: plRate === null ? null : `매입 대비 ${formatRatePct(plRate)}`,
      tone: 'flat',
    },
    {
      label: '평가손익',
      value: formatSignedKrw(totalPl),
      sub: `수익률 ${formatRatePct(plRate)} · 배당 포함 ${formatSignedKrw(totalPl + held.totalKrw)}`,
      tone: totalPl >= 0 ? 'good' : 'critical',
    },
    {
      label: '올해 배당',
      value: formatKrwValue(yearDividends.totalKrw),
      sub: `투자금 대비 ${formatRatePct(ratioOf(yearDividends.totalKrw, totalPurchaseKrw), false)}`,
      tone: 'flat',
    },
  ];
}

/** 도넛은 6조각까지(DonutChart 규칙) — 넘으면 상위 5 + "기타 n곳". */
const MAX_SLICES = SERIES_COLORS.length;

/**
 * 증권사별 비중 도넛 — 원화 평가액(데스크톱 holdingSlices처럼 수량 × 현재가) 합, 큰 순. 환율이 없어 원화로 못 바꾼 달러 종목은 뺀다
 * (그 수는 `unconvertedUsdCount`로 알린다). 0 이하인 증권사는 조각을 만들지 않는다.
 */
export function brokerSlices(holdings: FlatHolding[], toKrw: ToKrw): DonutSlice[] {
  const byBroker = new Map<BrokerId, number>();
  for (const h of holdings) {
    const v = toKrw(h.quantity * h.lastPrice, h.currency);
    if (v === null) continue;
    byBroker.set(h.broker, (byBroker.get(h.broker) ?? 0) + v);
  }
  const entries = [...byBroker.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const fits = entries.length <= MAX_SLICES;
  const top = fits ? entries : entries.slice(0, MAX_SLICES - 1);
  const slices: DonutSlice[] = top.map(([broker, value], i) => ({ label: BROKER_LABELS[broker], value, color: SERIES_COLORS[i] }));
  if (!fits) {
    const rest = entries.slice(MAX_SLICES - 1);
    slices.push({ label: `기타 ${rest.length}곳`, value: rest.reduce((s, [, v]) => s + v, 0), color: OTHER_COLOR });
  }
  return slices;
}

/** 원화로 바꾸지 못한(환율 없음) 달러 보유 줄 수 — 데스크톱 `unconvertedUsdHoldings`와 같은 판정(`toKrw`가 null). */
export function unconvertedUsdCount(holdings: FlatHolding[], toKrw: ToKrw): number {
  return holdings.filter((h) => toKrw(h.quantity * h.lastPrice, h.currency) === null).length;
}

/** 환율이 없어 합계에서 빠진 달러 종목 안내 — 보유 화면과 같은 "환율 미적용" 낱말. 없으면 null. */
export function unconvertedNotice(n: number): string | null {
  return n > 0 ? `환율 미적용 — 환율을 가져오지 못해 달러 종목 ${n}개(환산 못 함)를 합계에서 뺐습니다.` : null;
}

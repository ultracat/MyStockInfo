import { BROKER_LABELS } from '@frontend/brokers';
import {
  dividendMonthlyRows,
  heldDividendTotal,
  holdingValue,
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
 * 배당 기록이 하나도 없을 때(모바일은 Sheets로 PC 기록을 받기 전엔 보통 비어 있다) — 배당 화면(`view/dividends.ts` `recordsEmptyText`)과 같은 문구.
 * "0원"으로 보이면 받은 배당이 없는 것처럼 읽히므로 값 대신 "-"와 이 문구를 보인다.
 */
export const DIVIDENDS_EMPTY_TEXT = '배당 기록이 없습니다. 설정 → Google Sheets를 연결하면 PC의 배당 기록을 받아 옵니다.';

/** 순자산 흐름 카드가 빌 때 — 스냅숏은 폰에서 쓰지 않고 시트(Snapshots 탭)에서만 받는다. */
export const NET_WORTH_EMPTY_TEXT = '순자산 기록이 없습니다. 설정 → Google Sheets를 연결하면 PC의 월별 기록을 받아 옵니다.';

/**
 * 달러 배당의 환율 기준 — PC는 한국수출입은행 키로 **지급월 평균 환율**을 쓰지만, 폰은 그 키를 두지 않아(`mobilePlatform` secrets = null)
 * 월평균 조회가 늘 비고 `dividendFxRateFor`가 모든 달에 **현재 환율**(실시간 또는 PC 기준 환율)을 쓴다. 계산 함수(`yearDividendTotal`)는
 * 데스크톱과 같으므로, 같은 기록이어도 달러분만 PC "올해 받은 배당금"과 조금 다를 수 있다(2026-12-22 실기기) — 그 기준을 숫자 옆에 적는다.
 */
export const USD_CURRENT_RATE_TEXT = '달러는 현재 환율로 환산(PC는 지급월 평균 환율)';

/** 그 해 원화로 환산해 더한 달러 배당이 있는지 — 있을 때만 `USD_CURRENT_RATE_TEXT`를 붙인다(환율이 없어 빠진 달은 따로 알린다). */
export function hasConvertedUsd(rows: Array<{ month: string; totalUsd: number }>, rateFor: RateFor): boolean {
  return rows.some((r) => r.totalUsd > 0 && !!rateFor(r.month));
}

/** 환율이 없어 합계에서 빠진 달러 배당이 있을 때 — 데스크톱 Overview.tsx "총 손익금액(배당 포함)" 타일 문구 그대로. */
export const UNCONVERTED_DIVIDEND_TEXT = '일부 배당은 환율이 없어 빠짐';

/**
 * 상단 타일 — 모든 % 는 데스크톱처럼 **총 매입금액 대비**. 평가손익의 "배당 포함"은 데스크톱 "총 손익금액(배당 포함)"과 같은
 * `heldDividendTotal`(지금 보유 중인 계좌·종목의 누적 배당), 올해 배당은 `year`년 지급분(달러는 지급월 평균 환율).
 * 색은 데스크톱 그대로 손익 0 이상이면 good. 배당 기록이 없으면 "배당 포함"을 빼고 올해 배당은 "-" + `DIVIDENDS_EMPTY_TEXT`.
 * 환율이 없어 빠진 달러 배당이 있으면 그 타일에 `UNCONVERTED_DIVIDEND_TEXT`를 붙인다(조용히 줄어든 합계를 보이지 않게).
 * 올해 배당에 환산한 달러가 있으면 `USD_CURRENT_RATE_TEXT`(폰은 현재 환율 — PC와 다를 수 있는 이유)를 붙인다.
 */
export function summaryTiles(state: OverviewTileInput, year: number): SummaryTile[] {
  const { totalPurchaseKrw, totalMarketKrw, dividendFxRateFor } = state;
  const totalPl = totalMarketKrw - totalPurchaseKrw;
  const plRate = ratioOf(totalPl, totalPurchaseKrw);
  const marketTile: SummaryTile = {
    label: '총자산',
    value: formatKrwValue(totalMarketKrw),
    sub: plRate === null ? null : `매입 대비 ${formatRatePct(plRate)}`,
    tone: 'flat',
  };
  const plTone: Tone = totalPl >= 0 ? 'good' : 'critical';
  if (state.dividends.length === 0) {
    return [
      marketTile,
      { label: '평가손익', value: formatSignedKrw(totalPl), sub: `수익률 ${formatRatePct(plRate)}`, tone: plTone },
      { label: '올해 배당', value: '-', sub: DIVIDENDS_EMPTY_TEXT, tone: 'flat' },
    ];
  }
  const held = heldDividendTotal(state.holdings, state.dividends, state.accountLabels, dividendFxRateFor);
  const yearRows = dividendMonthlyRows(state.dividends, year);
  const yearDividends = yearDividendTotal(yearRows, dividendFxRateFor);
  const withUnconverted = (parts: string[], unconverted: boolean) => [...parts, ...(unconverted ? [UNCONVERTED_DIVIDEND_TEXT] : [])].join(' · ');
  return [
    marketTile,
    {
      label: '평가손익',
      value: formatSignedKrw(totalPl),
      sub: withUnconverted([`수익률 ${formatRatePct(plRate)}`, `배당 포함 ${formatSignedKrw(totalPl + held.totalKrw)}`], held.unconverted),
      tone: plTone,
    },
    {
      label: '올해 배당',
      value: formatKrwValue(yearDividends.totalKrw),
      sub: withUnconverted(
        [
          `투자금 대비 ${formatRatePct(ratioOf(yearDividends.totalKrw, totalPurchaseKrw), false)}`,
          ...(hasConvertedUsd(yearRows, dividendFxRateFor) ? [USD_CURRENT_RATE_TEXT] : []),
        ],
        yearDividends.hasUnconvertedUsd,
      ),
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
    const v = toKrw(holdingValue(h), h.currency);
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

/** 원화로 바꾸지 못한(환율 없음) 달러 보유 종목 수 — 데스크톱 `unconvertedUsdHoldings`와 같은 판정(`toKrw`가 null). 수량 0인 줄은 세지 않는다. */
export function unconvertedUsdCount(holdings: FlatHolding[], toKrw: ToKrw): number {
  return holdings.filter((h) => h.quantity > 0 && toKrw(holdingValue(h), h.currency) === null).length;
}

/** 환율이 없어 합계에서 빠진 달러 종목 안내 — 보유 화면과 같은 "환율 미적용" 낱말. 없으면 null. */
export function unconvertedNotice(n: number): string | null {
  return n > 0 ? `환율 미적용 — 환율을 가져오지 못해 달러 종목 ${n}개(환산 못 함)를 합계에서 뺐습니다.` : null;
}

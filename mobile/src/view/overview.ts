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
import { todayPnlEmptyText, todayPnlExcludedNote, type TodayPnl, type TodayPnlRow } from '@frontend/calc/todayPnl';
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
  /** 받은 월평균 환율(`useOverviewData`) — 폰은 PC가 시트 FxMonthly로 내보낸 값. 없는 달은 현재 환율로 바뀐 것. */
  monthlyAvgFxRates: Record<string, { rate: number } | null>;
}

export interface SummaryTile {
  label: '총 평가금액' | '평가손익' | '올해 배당';
  value: string;
  sub: string | null;
  tone: Tone;
}

/**
 * 배당 기록이 하나도 없을 때(모바일은 Sheets로 PC 기록을 받기 전엔 보통 비어 있다) — 배당 화면(`view/dividends.ts` `recordsEmptyText`)과 같은 문구.
 * "0원"으로 보이면 받은 배당이 없는 것처럼 읽히므로 값 대신 "-"와 이 문구를 보인다.
 */
export const DIVIDENDS_EMPTY_TEXT = '배당 기록이 없습니다. 설정에서 Google Sheets를 연결하거나 파일에서 가져오면 PC의 배당 기록이 보입니다.';

/** 순자산 흐름 카드가 빌 때 — 스냅숏은 폰에서 쓰지 않고 시트(Snapshots 탭)·파일에서만 받는다. */
export const NET_WORTH_EMPTY_TEXT = '순자산 기록이 없습니다. 설정에서 Google Sheets를 연결하거나 파일에서 가져오면 PC의 월별 기록이 보입니다.';

/**
 * 달러 배당의 환율 기준 — PC는 한국수출입은행 **지급월 평균 환율**로 바꾼다. 폰에는 그 키가 없어(`mobilePlatform` secrets = null) PC가 시트
 * FxMonthly 탭으로 내보낸 월평균을 월평균 라우트가 대신 돌려준다(`sheets/fxMonthlyRoute.ts`) — 그러면 계산 함수(`yearDividendTotal`)와 환율이
 * 같아 PC와 같은 금액이다. 그 달 값을 못 받았으면(옛 PC·PC에 키 없음·시트 연결 없음) `dividendFxRateFor`가 현재 환율을 써서 PC와 다를 수 있다 —
 * 그때만 이 문구를 붙인다(2026-12-22 실기기에서 폰이 조금 작게 나온 원인).
 */
export const USD_CURRENT_RATE_TEXT = '일부 달러 배당은 현재 환율로 환산';

/** 환율이 없어 합계에서 빠진 달러 배당이 있을 때 — 데스크톱 Overview.tsx "총 손익금액(배당 포함)" 타일 문구 그대로. */
export const UNCONVERTED_DIVIDEND_TEXT = '일부 배당은 환율이 없어 빠짐';

/** 그 해 달러 배당 중 월평균 없이 현재 환율로 바꿔 더한 달이 있는지(환율이 아예 없어 빠진 달은 `UNCONVERTED_DIVIDEND_TEXT`가 따로 알린다). */
export function usesCurrentRate(
  rows: Array<{ month: string; totalUsd: number }>,
  rateFor: RateFor,
  hasMonthlyAvg: (month: string) => boolean,
): boolean {
  return rows.some((r) => r.totalUsd > 0 && !!rateFor(r.month) && !hasMonthlyAvg(r.month));
}

/** 대시보드 요약 카드(휴대폰용 재설계) — 큰 총 평가금액 아래 평가손익·수익률, 배당 포함 수익, 올해 배당. 값·안내 문구는 `summaryTiles`와 한 벌. */
export interface HeroSummary {
  totalText: string;
  plText: string;
  /** 매입 대비 수익률("+13.97%", 매입이 0이면 "-"). */
  plRateText: string;
  plRate: number | null;
  tone: Tone;
  /** 배당 기록이 있을 때만 — 평가손익 + 지금 보유 계좌·종목의 누적 배당(`heldDividendTotal`). */
  withDividend: { text: string; tone: Tone; unconverted: boolean } | null;
  /** 배당 기록이 없으면 "-" + `DIVIDENDS_EMPTY_TEXT`. */
  yearDividend: { text: string; rateText: string | null; notes: string[] };
}

/**
 * 요약 값 — 모든 % 는 데스크톱처럼 **총 매입금액 대비**. "배당 포함"은 데스크톱 "총 손익금액(배당 포함)"과 같은
 * `heldDividendTotal`(지금 보유 중인 계좌·종목의 누적 배당), 올해 배당은 `year`년 지급분(달러는 지급월 평균 환율).
 * 색은 데스크톱 그대로 손익 0 이상이면 good. 배당 기록이 없으면 "배당 포함"을 빼고 올해 배당은 "-" + `DIVIDENDS_EMPTY_TEXT`.
 * 환율이 없어 빠진 달러 배당이 있으면 `UNCONVERTED_DIVIDEND_TEXT`를 붙인다(조용히 줄어든 합계를 보이지 않게).
 * 올해 배당에 월평균 없이 현재 환율로 바꾼 달러가 있으면 `USD_CURRENT_RATE_TEXT`(PC와 다를 수 있는 이유)를 붙인다.
 */
export function heroSummary(state: OverviewTileInput, year: number): HeroSummary {
  const { totalPurchaseKrw, totalMarketKrw, dividendFxRateFor } = state;
  const totalPl = totalMarketKrw - totalPurchaseKrw;
  const plRate = ratioOf(totalPl, totalPurchaseKrw);
  const base = {
    totalText: formatKrwValue(totalMarketKrw),
    plText: formatSignedKrw(totalPl),
    plRateText: formatRatePct(plRate),
    plRate,
    tone: (totalPl >= 0 ? 'good' : 'critical') as Tone,
  };
  if (state.dividends.length === 0) {
    return { ...base, withDividend: null, yearDividend: { text: '-', rateText: null, notes: [DIVIDENDS_EMPTY_TEXT] } };
  }
  const held = heldDividendTotal(state.holdings, state.dividends, state.accountLabels, dividendFxRateFor);
  const yearRows = dividendMonthlyRows(state.dividends, year);
  const yearDividends = yearDividendTotal(yearRows, dividendFxRateFor);
  const withDiv = totalPl + held.totalKrw;
  return {
    ...base,
    withDividend: { text: formatSignedKrw(withDiv), tone: withDiv >= 0 ? 'good' : 'critical', unconverted: held.unconverted },
    yearDividend: {
      text: formatKrwValue(yearDividends.totalKrw),
      rateText: formatRatePct(ratioOf(yearDividends.totalKrw, totalPurchaseKrw), false),
      notes: [
        ...(usesCurrentRate(yearRows, dividendFxRateFor, (m) => !!state.monthlyAvgFxRates[m]?.rate) ? [USD_CURRENT_RATE_TEXT] : []),
        ...(yearDividends.hasUnconvertedUsd ? [UNCONVERTED_DIVIDEND_TEXT] : []),
      ],
    },
  };
}

/**
 * 상단 타일 셋(예전 배치) — `heroSummary`와 같은 값을 데스크톱 상단 타일 모양 문구로. 데스크톱과 같은 값인지는 이 함수의 테스트가 고정한다
 * (test/overviewView.test.ts — 휴대폰 요약 카드도 같은 `heroSummary`에서 나온다).
 */
export function summaryTiles(state: OverviewTileInput, year: number): SummaryTile[] {
  const h = heroSummary(state, year);
  const marketTile: SummaryTile = {
    label: '총 평가금액',
    value: h.totalText,
    sub: h.plRate === null ? null : `매입 대비 ${h.plRateText}`,
    tone: 'flat',
  };
  if (h.withDividend === null) {
    return [
      marketTile,
      { label: '평가손익', value: h.plText, sub: `수익률 ${h.plRateText}`, tone: h.tone },
      { label: '올해 배당', value: '-', sub: DIVIDENDS_EMPTY_TEXT, tone: 'flat' },
    ];
  }
  const withUnconverted = (parts: string[], unconverted: boolean) => [...parts, ...(unconverted ? [UNCONVERTED_DIVIDEND_TEXT] : [])].join(' · ');
  return [
    marketTile,
    {
      label: '평가손익',
      value: h.plText,
      sub: withUnconverted([`수익률 ${h.plRateText}`, `배당 포함 ${h.withDividend.text}`], h.withDividend.unconverted),
      tone: h.tone,
    },
    {
      label: '올해 배당',
      value: h.yearDividend.text,
      sub: [`투자금 대비 ${h.yearDividend.rateText}`, ...h.yearDividend.notes].join(' · '),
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

// ---- 오늘 손익(전일 대비) ------------------------------------------------------------------------------------------

/** 요약 카드의 "오늘" 줄 — 값·등락률·색과, 합계에서 빠진 보유가 있을 때의 안내(없으면 null). 계산은 데스크톱과 같은 `todayPnl`. */
export interface TodaySummary {
  /** "+12,000원", 값이 하나도 없으면 "—". */
  text: string;
  /** "+1.23%" — 값이 없으면 null. */
  rateText: string | null;
  tone: Tone;
  /** "일부 제외 — …" 또는 값이 없을 때의 이유. 다 들어갔으면 null. */
  note: string | null;
}

const toneOf = (v: number): Tone => (v > 0 ? 'good' : v < 0 ? 'critical' : 'flat');

export function todaySummary(p: TodayPnl): TodaySummary {
  if (p.totalKrw === null) return { text: '—', rateText: null, tone: 'flat', note: todayPnlEmptyText(p) };
  return { text: formatSignedKrw(p.totalKrw), rateText: formatRatePct(p.rate), tone: toneOf(p.totalKrw), note: todayPnlExcludedNote(p) };
}

/** 상위 종목 줄에 붙는 "오늘 +1,200원 (+0.41%)" — 전일 종가가 없는 종목은 "오늘 —"(색 없음). 일부 계좌만 든 종목은 "일부"를 붙인다. */
export function todayRowText(row: TodayPnlRow | undefined): { text: string; tone: Tone } {
  if (!row || row.changeKrw === null) return { text: '오늘 —', tone: 'flat' };
  const rate = row.rate === null ? '' : ` (${formatRatePct(row.rate)})`;
  return { text: `오늘 ${formatSignedKrw(row.changeKrw)}${rate}${row.partial ? ' · 일부' : ''}`, tone: toneOf(row.changeKrw) };
}

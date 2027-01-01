import { excludeReceived, monthlySummaryRows, upcomingLoadNotice, upcomingMonthlyRows, upcomingNet } from '@frontend/calc/dividends';
import type { RateFor } from '@frontend/calc/overview';
import { monthsFrom } from '@frontend/calc/projection';
import { formatMoneyIn } from '@frontend/format';
import type { AccountLabel, DividendRecord, MonthlySummaryRow, UpcomingDividend } from '@frontend/types';
import type { FxFallback } from '@frontend/fxLoader';
import { monthMoneyText, yearOptions } from './dividends';
import { USD_CURRENT_RATE_TEXT, usesCurrentRate } from './overview';
import { fxBasisText } from './pcBasis';

// 월별 배당 카드(대시보드·배당 탭 공용) — 연도를 고르거나 "앞으로 12개월"을 본다. 받은 배당(세후 기록) 위에 남은 예상(세후 추정)을 얹는다.
// 예상은 데스크톱 "앞으로 12개월 예상 배당"과 같은 원본·규칙(`upcomingMonthlyRows` — 지급월, 없으면 기준월)이고, 이번 달부터만 센다.

/** 연도(4자리) 또는 이번 달부터 12개월. */
export type DividendView = number | 'next12';

export interface DividendBar {
  /** YYYY-MM */
  month: string;
  receivedKrw: number;
  expectedKrw: number;
  /** 환율이 없어 빠진 달러가 있는 달. */
  unconvertedUsd: boolean;
}

export interface DividendMonths {
  bars: DividendBar[];
  receivedKrw: number;
  expectedKrw: number;
  totalKrw: number;
  /**
   * 월평균 = 합계 ÷ `months`. 값을 아는 달만 센다 — 지난 해·예상까지 아는 보기는 12, 예상을 모르는 올해는 이번 달까지, 받은 기록이 하나도 없는
   * 올해는 이번 달부터. 예상을 모르는 "앞으로 12개월"은 null(한 달 치를 12로 나누게 된다).
   */
  average: { krw: number; months: number } | null;
  max: number;
  hasUnconvertedUsd: boolean;
}

/** 고를 것 — 올해, 앞으로 12개월, 그다음 기록이 있는 지난 해(최근 순). */
export function dividendViews(records: Pick<DividendRecord, 'paidDate'>[], today: string): { view: DividendView; label: string }[] {
  const [first, ...rest] = yearOptions(records, today).map((y) => ({ view: y as DividendView, label: `${y}년` }));
  return [first, { view: 'next12', label: '앞으로 12개월' }, ...rest];
}

export function viewTitle(view: DividendView): string {
  return view === 'next12' ? '앞으로 12개월' : `${view}년`;
}

/** 예상이 들어가는 보기인지 — 지난 해에는 남은 예상이 없다. */
export function hasForecast(view: DividendView, today: string): boolean {
  return view === 'next12' || view >= Number(today.slice(0, 4));
}

function viewMonths(view: DividendView, today: string): string[] {
  return monthsFrom(view === 'next12' ? today : `${view}-01-01`, 12);
}

/** 아직 받지 않은 다가오는 배당 — 일정이나 받은 기록을 아직 못 받았으면 null(기록 없이 세면 이미 받은 배당을 또 센다).
 *  첫 일정 조회가 모두 실패하면 코어는 빈 목록에 `builtAt: null`을 준다 — 예상 0원이 아니라 모르는 것이다. */
export function pendingDividends(
  upcoming: { items: UpcomingDividend[] | null; available: boolean; builtAt?: string | null },
  records: DividendRecord[] | null,
  labels: AccountLabel[],
): UpcomingDividend[] | null {
  if (!upcoming.available || upcoming.items === null || records === null) return null;
  if (upcoming.items.length === 0 && upcoming.builtAt === null) return null;
  return excludeReceived(upcoming.items, records, labels);
}

export function dividendMonths(
  view: DividendView,
  records: DividendRecord[],
  pending: UpcomingDividend[] | null,
  rateFor: RateFor,
  today: string,
): DividendMonths {
  const thisMonth = today.slice(0, 7);
  const received = new Map(monthlySummaryRows(records).map((r) => [r.month, r]));
  const expected = new Map(upcomingMonthlyRows(pending ?? [], 'ALL', 'ALL').map((r) => [r.month, r]));
  const bars = viewMonths(view, today).map((month): DividendBar => {
    const rate = rateFor(month);
    const krw = (r: MonthlySummaryRow | undefined) => (r ? r.totalKrw + (rate ? r.totalUsd * rate : 0) : 0);
    const got = received.get(month);
    const more = month >= thisMonth ? expected.get(month) : undefined;
    return {
      month,
      receivedKrw: krw(got),
      expectedKrw: krw(more),
      unconvertedUsd: !rate && ((got?.totalUsd ?? 0) > 0 || (more?.totalUsd ?? 0) > 0),
    };
  });
  const receivedKrw = bars.reduce((s, b) => s + b.receivedKrw, 0);
  const expectedKrw = bars.reduce((s, b) => s + b.expectedKrw, 0);
  const totalKrw = receivedKrw + expectedKrw;
  const monthNo = Number(today.slice(5, 7));
  let known: number | null = 12;
  if (view === 'next12') known = pending === null ? null : 12;
  else if (hasForecast(view, today)) known = pending === null ? monthNo : records.length === 0 ? 13 - monthNo : 12;
  return {
    bars,
    receivedKrw,
    expectedKrw,
    totalKrw,
    average: known === null ? null : { krw: totalKrw / known, months: known },
    max: Math.max(0, ...bars.map((b) => b.receivedKrw + b.expectedKrw)),
    hasUnconvertedUsd: bars.some((b) => b.unconvertedUsd),
  };
}

/** 이 보기의 달러 배당(받음·예상) 중 지급월 평균이 없어 오늘 환율로 바꾼 것이 있으면 한 줄 — 오늘 환율이 대체 환율(PC 기준·마지막 조회)이면 그 출처까지. */
export function currentRateNote(
  view: DividendView,
  records: DividendRecord[],
  pending: UpcomingDividend[] | null,
  rateFor: RateFor,
  hasMonthlyAvg: (month: string) => boolean,
  fxFallback: FxFallback | null,
  today: string,
  now: number = Date.now(),
): string | null {
  const inView = new Set(viewMonths(view, today));
  const thisMonth = today.slice(0, 7);
  const rows = [
    ...monthlySummaryRows(records),
    ...(hasForecast(view, today) ? upcomingMonthlyRows(pending ?? [], 'ALL', 'ALL').filter((r) => r.month >= thisMonth) : []),
  ].filter((r) => inView.has(r.month));
  if (!usesCurrentRate(rows, rateFor, hasMonthlyAvg)) return null;
  return fxFallback ? `달러 배당 일부 — 환율: ${fxBasisText(fxFallback, now)}` : USD_CURRENT_RATE_TEXT;
}

/** 예상이 없거나 덜 온 까닭 한 줄(다 받았으면 null) — 예상이 0원인 것과 아직 모르는 것을 구분해 보인다. */
export function forecastNotice(upcoming: {
  items: unknown[] | null;
  available: boolean;
  error: string | null;
  builtAt: string | null;
  refreshing: boolean;
  failed?: { symbol: string; name: string }[];
}): string | null {
  if (!upcoming.available) return '예상 배당은 설정 → 증권사 연동에서 한국투자증권 키를 넣으면 보입니다.';
  if (upcoming.items === null) return upcoming.error ? '예상 배당을 받지 못했습니다.' : '예상 배당을 불러오는 중…';
  if (!upcoming.builtAt && upcoming.refreshing) return '예상 배당을 불러오는 중…';
  return upcomingLoadNotice(upcoming);
}

export interface ExpectedGroup {
  /** YYYY-MM */
  month: string;
  title: string;
  totalText: string;
  rows: { key: string; name: string; amountText: string }[];
}

/** 달마다 예상 배당(세후) — 같은 종목은 계좌를 합쳐 한 줄, 큰 금액 순. 예상이 있는 달만. 그 달 합계는 막대의 예상과 같다. */
export function expectedGroups(view: DividendView, pending: UpcomingDividend[], rateFor: RateFor, today: string): ExpectedGroup[] {
  const thisMonth = today.slice(0, 7);
  return viewMonths(view, today)
    .filter((m) => m >= thisMonth)
    .flatMap((month) => {
      const items = pending.filter((i) => (i.payDate ?? i.recordDate ?? '').startsWith(month));
      const [sum] = upcomingMonthlyRows(items, 'ALL', 'ALL');
      if (!sum) return [];
      const rate = rateFor(month);
      const bySymbol = new Map<string, { name: string; currency: 'KRW' | 'USD'; net: number }>();
      for (const i of items) {
        const key = `${i.currency}|${i.symbol}`;
        const row = bySymbol.get(key) ?? { name: i.name, currency: i.currency, net: 0 };
        row.net += i.currency === 'USD' ? upcomingNet(i) : Math.round(upcomingNet(i));
        bySymbol.set(key, row);
      }
      const size = (r: { currency: string; net: number }) => (r.currency === 'USD' ? r.net * (rate ?? 1) : r.net);
      return [
        {
          month,
          title: `${Number(month.slice(0, 4))}년 ${Number(month.slice(5, 7))}월`,
          totalText: monthMoneyText(sum, rate),
          rows: [...bySymbol]
            .sort(([, a], [, b]) => size(b) - size(a))
            .map(([key, r]) => ({ key, name: r.name, amountText: formatMoneyIn(r.net, r.currency) })),
        },
      ];
    });
}

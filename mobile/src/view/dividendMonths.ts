import { excludeReceived, monthlySummaryRows, upcomingLoadNotice, upcomingMonthlyRows, upcomingNet } from '@frontend/calc/dividends';
import type { RateFor } from '@frontend/calc/overview';
import { monthsFrom } from '@frontend/calc/projection';
import { formatMoneyIn } from '@frontend/format';
import type { AccountLabel, DividendRecord, MonthlySummaryRow, UpcomingDividend } from '@frontend/types';
import { monthMoneyText, yearOptions } from './dividends';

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
  /** 월평균 = 합계 ÷ `averageMonths`(예상을 더하지 못한 올해만 이번 달까지, 그 밖은 12). */
  averageKrw: number;
  averageMonths: number;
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

/** 아직 받지 않은 다가오는 배당 — 일정이나 받은 기록을 아직 못 받았으면 null(기록 없이 세면 이미 받은 배당을 또 센다). */
export function pendingDividends(
  upcoming: { items: UpcomingDividend[] | null; available: boolean },
  records: DividendRecord[] | null,
  labels: AccountLabel[],
): UpcomingDividend[] | null {
  if (!upcoming.available || upcoming.items === null || records === null) return null;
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
  const averageMonths = view === Number(today.slice(0, 4)) && pending === null ? Number(today.slice(5, 7)) : 12;
  return {
    bars,
    receivedKrw,
    expectedKrw,
    totalKrw,
    averageKrw: totalKrw / averageMonths,
    averageMonths,
    max: Math.max(0, ...bars.map((b) => b.receivedKrw + b.expectedKrw)),
    hasUnconvertedUsd: bars.some((b) => b.unconvertedUsd),
  };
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

import { dividendMonthlyRows, holdingValue, yearDividendTotal, type FlatHolding, type RateFor, type ToKrw } from '@frontend/calc/overview';
import type { DonutSlice } from '@frontend/components/DonutChart';
import type { SnapshotRecord } from '@frontend/types';

// 모바일 대시보드 화면 계산(휴대폰용 재설계, 2026-12-22) — 보유 비중 상위 종목, 증권사 비중 누적 막대, 월별 배당 막대, 순자산 기간 고르기,
// 끌어서 새로고침. React 없이 테스트하려고 순수 함수로 둔다(test/dashboardView.test.ts). 요약 카드 값은 view/overview.ts `heroSummary`.

// ---- 보유 비중 상위 종목 -------------------------------------------------------------------------------------------

export interface TopHoldingRow {
  symbol: string;
  name: string;
  valueKrw: number;
  /** 0~1 — 원화로 바꾼 보유 합계 대비. */
  weight: number;
}

export interface TopHoldings {
  rows: TopHoldingRow[];
  /** 상위 n 밖의 종목 합("기타 n종목") — 없으면 null. */
  rest: { count: number; valueKrw: number; weight: number } | null;
  /** 원화로 바꾼 보유 합계(환율이 없어 못 바꾼 달러 종목은 빠진다 — 화면은 `unconvertedNotice`로 따로 알린다). */
  totalKrw: number;
  /** 상위 n보다 종목이 많으면 true(펼치기 버튼). */
  more: boolean;
}

/**
 * 종목별(증권사·계좌를 합쳐 같은 종목 코드) 원화 평가액 상위 `n` + 기타 — 데스크톱 `holdingSlices`와 같은 묶음·값(`holdingValue`).
 * 0 이하·원화로 못 바꾼 줄은 뺀다. 비중은 그 합계 대비라 상위 + 기타가 1이 된다.
 */
export function topHoldings(holdings: FlatHolding[], toKrw: ToKrw, n: number): TopHoldings {
  const bySymbol = new Map<string, { name: string; valueKrw: number }>();
  for (const h of holdings) {
    const v = toKrw(holdingValue(h), h.currency);
    if (v === null) continue;
    const e = bySymbol.get(h.symbol) ?? { name: h.name, valueKrw: 0 };
    e.valueKrw += v;
    bySymbol.set(h.symbol, e);
  }
  const entries = [...bySymbol.entries()]
    .map(([symbol, e]) => ({ symbol, ...e }))
    .filter((e) => e.valueKrw > 0)
    .sort((a, b) => b.valueKrw - a.valueKrw || a.symbol.localeCompare(b.symbol));
  const totalKrw = entries.reduce((s, e) => s + e.valueKrw, 0);
  const share = (v: number) => (totalKrw > 0 ? v / totalKrw : 0);
  const top = entries.slice(0, n);
  const others = entries.slice(n);
  const restValue = others.reduce((s, e) => s + e.valueKrw, 0);
  return {
    rows: top.map((e) => ({ ...e, weight: share(e.valueKrw) })),
    rest: others.length > 0 ? { count: others.length, valueKrw: restValue, weight: share(restValue) } : null,
    totalKrw,
    more: others.length > 0,
  };
}

// ---- 증권사 비중 누적 막대 ------------------------------------------------------------------------------------------

export interface StackedShare extends DonutSlice {
  /** 0~1 — 막대 폭. */
  share: number;
  /** "37.4%" — 목록 글자. 반올림해도 모두 더하면 정확히 100.0%가 되게 나눈다(최대 나머지 방식). */
  pctText: string;
}

/**
 * 조각(`brokerSlices` — 큰 순, 6곳 넘으면 상위 5 + 기타)을 누적 막대 한 줄로. 막대 폭은 실제 비율, 글자는 0.1% 단위로 반올림하되
 * 합이 100.0%가 되도록 버림한 뒤 나머지가 큰 순으로 0.1%씩 더한다(37.4 + 33.3 + 29.4 = 100.1 같은 어긋남이 없게).
 */
export function stackedShares(slices: DonutSlice[]): StackedShare[] {
  const positive = slices.filter((s) => s.value > 0);
  const total = positive.reduce((s, x) => s + x.value, 0);
  if (total <= 0) return [];
  const raw = positive.map((s) => (s.value / total) * 1000); // 0.1% 단위
  const floors = raw.map(Math.floor);
  let left = 1000 - floors.reduce((s, x) => s + x, 0);
  const order = raw.map((r, i) => ({ i, rem: r - floors[i] })).sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    floors[i] += 1;
    left -= 1;
  }
  return positive.map((s, i) => ({ ...s, share: s.value / total, pctText: `${(floors[i] / 10).toFixed(1)}%` }));
}

// ---- 월별 배당 막대 ------------------------------------------------------------------------------------------------

export interface MonthBar {
  /** 1~12 */
  month: number;
  /** 원화 합(달러는 그 달 환율 — 환율이 없으면 그 달러는 빠지고 `unconvertedUsd`). */
  krw: number;
  unconvertedUsd: boolean;
}

export interface MonthlyDividendBars {
  bars: MonthBar[];
  /** = 대시보드 "올해 배당"(`yearDividendTotal`) — 막대를 다 더한 값과 같다. */
  totalKrw: number;
  /** 월평균 = 합계 ÷ `months`(올해면 이번 달까지, 지난해면 12). */
  averageKrw: number;
  months: number;
  max: number;
}

/**
 * 그 해 12개월 배당 막대(세후 실수령, 원화) — 계산은 대시보드 "올해 배당"과 같은 `dividendMonthlyRows` + `rateFor`(지급월 평균 환율, 없으면
 * 현재 환율)라 막대 합 = 올해 배당 합계. `throughMonth`는 월평균의 분모(올해는 지금 달, 지난 해는 12).
 */
export function monthlyDividendBars(
  dividends: Parameters<typeof dividendMonthlyRows>[0],
  year: number,
  rateFor: RateFor,
  throughMonth: number,
): MonthlyDividendBars {
  const rows = dividendMonthlyRows(dividends, year);
  const bars: MonthBar[] = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, krw: 0, unconvertedUsd: false }));
  for (const r of rows) {
    const idx = Number(r.month.slice(5, 7)) - 1;
    if (idx < 0 || idx > 11) continue;
    const rate = rateFor(r.month);
    bars[idx].krw = r.totalKrw + (rate ? r.totalUsd * rate : 0);
    bars[idx].unconvertedUsd = r.totalUsd > 0 && !rate;
  }
  const totalKrw = yearDividendTotal(rows, rateFor).totalKrw;
  const months = Math.min(12, Math.max(1, throughMonth));
  return { bars, totalKrw, averageKrw: totalKrw / months, months, max: Math.max(0, ...bars.map((b) => b.krw)) };
}

// ---- 순자산 흐름 기간 -----------------------------------------------------------------------------------------------

export type NetWorthPeriod = '1M' | '3M' | '1Y' | 'ALL';
export const NET_WORTH_PERIODS: { key: NetWorthPeriod; label: string; months: number | null }[] = [
  { key: '1M', label: '1개월', months: 1 },
  { key: '3M', label: '3개월', months: 3 },
  { key: '1Y', label: '1년', months: 12 },
  { key: 'ALL', label: '전체', months: null },
];

/** `today`(YYYY-MM-DD)에서 `months`달 전 날짜(YYYY-MM-DD). 그 달에 같은 날이 없으면 말일(3월 31일 − 1개월 = 2월 28/29일). */
export function monthsBefore(today: string, months: number): string {
  const [y, m, d] = today.split('-').map(Number);
  const total = y * 12 + (m - 1) - months;
  const ty = Math.floor(total / 12);
  const tm = total - ty * 12 + 1;
  const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  return `${ty}-${String(tm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** 기간 안의 기록만(날짜순) — 시작일 포함. 전체면 모두. */
export function filterNetWorth(rows: SnapshotRecord[], period: NetWorthPeriod, today: string): SnapshotRecord[] {
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const months = NET_WORTH_PERIODS.find((p) => p.key === period)?.months ?? null;
  if (months === null) return sorted;
  const from = monthsBefore(today, months);
  return sorted.filter((r) => r.date >= from && r.date <= today);
}

/**
 * 처음 고를 기간 — `preferred`(3개월)에 기록이 있으면 그것, 없으면 기록이 있는 가장 짧은 기간, 그것도 없으면 전체
 * (PC가 한동안 내보내지 않아 최근 기록이 없을 때 "이 기간에는 기록이 없습니다"로 시작하지 않게).
 */
export function defaultNetWorthPeriod(rows: SnapshotRecord[], today: string, preferred: NetWorthPeriod = '3M'): NetWorthPeriod {
  if (filterNetWorth(rows, preferred, today).length > 0) return preferred;
  return NET_WORTH_PERIODS.find((p) => filterNetWorth(rows, p.key, today).length > 0)?.key ?? 'ALL';
}

/** 순자산 흐름의 보기 — 주식(평가금액·투자금) / 총자산(PC가 기록한 총자산·평가금액). 데스크톱 `NetWorthChart`의 `mode`와 같다. */
export type NetWorthMode = 'stock' | 'total';

const NET_WORTH_LINES: Record<NetWorthMode, { main: (r: SnapshotRecord) => number; sub: (r: SnapshotRecord) => number }> = {
  stock: { main: (r) => r.totalMarketValueKrw, sub: (r) => r.totalPurchaseAmountKrw },
  total: { main: (r) => r.totalAssetsKrw ?? 0, sub: (r) => r.totalMarketValueKrw },
};

/** 그 보기에 그릴 기록 — 총자산은 기록한 날만(빈 날을 주식 금액으로 채우면 첫날 튀어 보인다). */
export function netWorthRowsFor(rows: SnapshotRecord[], mode: NetWorthMode): SnapshotRecord[] {
  return mode === 'total' ? rows.filter((r) => r.totalAssetsKrw !== undefined) : rows;
}

/** 큰 글씨로 보일 금액(주식 = 평가금액, 총자산 = 총자산). */
export const netWorthValue = (r: SnapshotRecord, mode: NetWorthMode): number => NET_WORTH_LINES[mode].main(r);

/** 기간 처음 → 끝 금액 변화(원, 비율). 기록이 둘 미만이면 null. */
export function netWorthChange(rows: SnapshotRecord[], mode: NetWorthMode = 'stock'): { amount: number; rate: number | null } | null {
  if (rows.length < 2) return null;
  const first = netWorthValue(rows[0], mode);
  const last = netWorthValue(rows[rows.length - 1], mode);
  return { amount: last - first, rate: first > 0 ? (last - first) / first : null };
}

export interface LineGeometry {
  /** 굵은 선 — 주식 보기는 평가금액, 총자산 보기는 총자산. */
  main: string;
  /** 견주는 선 — 주식 보기는 투자금, 총자산 보기는 평가금액. */
  sub: string;
  /** 세로축 위·아래 끝 금액(여백 포함). */
  lo: number;
  hi: number;
}

/**
 * 선 두 개의 SVG 경로 — 0이 아니라 기록 범위(최저~최고)에 15% 여백을 둔다(데스크톱 NetWorthChart와 같은 이유: 0부터면 선이 평평).
 * 점이 하나면 가운데 짧은 가로선.
 */
export function netWorthLines(rows: SnapshotRecord[], width: number, height: number, mode: NetWorthMode = 'stock'): LineGeometry | null {
  if (rows.length === 0) return null;
  const { main, sub } = NET_WORTH_LINES[mode];
  const values = rows.flatMap((r) => [main(r), sub(r)]);
  const vMin = Math.min(...values);
  const vMax = Math.max(...values, 1);
  const pad = Math.max((vMax - vMin) * 0.15, vMax * 0.01);
  const lo = vMin < 0 ? vMin - pad : Math.max(0, vMin - pad); // 총자산은 대출이 크면 음수일 수 있다
  const hi = vMax + pad;
  const y = (v: number) => height - ((v - lo) / (hi - lo)) * height;
  const x = (i: number) => (rows.length === 1 ? width / 2 : (i / (rows.length - 1)) * width);
  const path = (pick: (r: SnapshotRecord) => number) =>
    rows.length === 1
      ? `M ${round(width / 2 - 8)} ${round(y(pick(rows[0])))} L ${round(width / 2 + 8)} ${round(y(pick(rows[0])))}`
      : rows.map((r, i) => `${i === 0 ? 'M' : 'L'} ${round(x(i))} ${round(y(pick(r)))}`).join(' ');
  return { main: path(main), sub: path(sub), lo, hi };
}

const round = (v: number) => Math.round(v * 10) / 10;

// ---- 끌어서 새로고침 -----------------------------------------------------------------------------------------------

/** 이만큼(화면 px) 당기면 놓았을 때 새로고침. */
export const PULL_THRESHOLD = 64;
/** 표시기가 내려오는 최대 거리. */
export const PULL_MAX = 96;

/** 손가락이 내려간 거리 → 표시기 거리(절반 저항, 최대 PULL_MAX). 위로 밀면 0. */
export function pullDistance(dy: number): number {
  return dy <= 0 ? 0 : Math.min(PULL_MAX, dy * 0.5);
}

export type PullPhase = 'idle' | 'pulling' | 'ready' | 'refreshing';

export function pullPhase(distance: number, refreshing: boolean): PullPhase {
  if (refreshing) return 'refreshing';
  if (distance <= 0) return 'idle';
  return distance >= PULL_THRESHOLD ? 'ready' : 'pulling';
}

/** 손을 뗄 때 새로고침할지 — 화면 맨 위에서 시작했고, 충분히 당겼고, 이미 새로고침 중이 아닐 때만. */
export function shouldRefreshOnRelease(distance: number, startedAtTop: boolean, refreshing: boolean): boolean {
  return startedAtTop && !refreshing && distance >= PULL_THRESHOLD;
}

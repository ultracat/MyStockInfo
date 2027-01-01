import { BROKER_LABELS } from '@frontend/brokers';
import { dividendMonthlyRows, yearDividendTotal, type RateFor } from '@frontend/calc/overview';
import { excludeReceived, monthlySummaryRows, sortUpcoming } from '@frontend/calc/dividends';
import { formatKrwValue, formatMoneyIn, usdFmt } from '@frontend/format';
import type { AccountLabel, DividendRecord, UpcomingDividend } from '@frontend/types';
import { DIVIDENDS_EMPTY_TEXT, UNCONVERTED_DIVIDEND_TEXT, USD_CURRENT_RATE_TEXT, usesCurrentRate } from './overview';

// 모바일 배당 화면 계산 — 받은 배당(로컬 배당 기록, Sheets로 받기 전엔 보통 비어 있음)과 다가오는 배당(한국투자증권 키로 만든 일정).
// 달러 배당은 데스크톱과 같은 `rateFor`(지급월 평균 환율 — 폰은 PC가 시트로 보낸 값, 없으면 오늘 환율)를 받는다. 환율이 없으면 합치지 않고 따로 알린다.

/** 받은 배당 기록이 비었을 때 — 대시보드 "올해 배당" 타일과 같은 문구(한 곳에서만 정의). */
export const recordsEmptyText = DIVIDENDS_EMPTY_TEXT;

/** 연도 선택지 — 기록이 있는 해 + 올해(`today`는 YYYY-MM-DD), 최근 순. 기록이 없으면 올해만. */
export function yearOptions(records: Pick<DividendRecord, 'paidDate'>[], today: string): number[] {
  const years = new Set<number>([Number(today.slice(0, 4))]);
  for (const r of records) {
    if (/^\d{4}/.test(r.paidDate)) years.add(Number(r.paidDate.slice(0, 4)));
  }
  return [...years].sort((a, b) => b - a);
}

/**
 * 그 해 달마다 받은 배당 합계(1월부터, 기록이 있는 달만) — 원화 + 달러 × 그 달 환율. 그 달 환율이 없으면 달러를 합치지 않고
 * "원화 + $x (환율 미적용)"으로 따로 보인다(frontend 환율 규칙 — 조용히 줄어든 합계를 보이지 않게).
 */
export function monthTotals(records: DividendRecord[], year: number, rateFor: RateFor): Array<{ month: number; text: string }> {
  const prefix = `${year}-`;
  return monthlySummaryRows(records.filter((r) => r.paidDate.startsWith(prefix))).map((row) => ({
    month: Number(row.month.slice(5, 7)),
    text: monthMoneyText(row, rateFor(row.month)),
  }));
}

/** 한 달 합계 글자 — 환율이 없으면 "원화 + $x (환율 미적용)". */
export function monthMoneyText(row: { totalKrw: number; totalUsd: number }, rate: number | null): string {
  if (row.totalUsd === 0 || rate) return formatKrwValue(row.totalKrw + (rate ? row.totalUsd * rate : 0));
  const usd = `${usdFmt.format(row.totalUsd)} (환율 미적용)`;
  return row.totalKrw !== 0 ? `${formatKrwValue(row.totalKrw)} + ${usd}` : usd;
}

/**
 * 그 해 합계 — 대시보드 "올해 배당"과 같은 식(`yearDividendTotal`). 월평균 없이 현재 환율로 바꾼 달러가 있으면 `USD_CURRENT_RATE_TEXT`
 * (`hasMonthlyAvg` — 그 달 월평균을 받았는지), 환율이 없어 빠진 달러가 있으면 대시보드와 같은 안내.
 */
export function yearTotal(
  records: DividendRecord[],
  year: number,
  rateFor: RateFor,
  hasMonthlyAvg: (month: string) => boolean,
): { text: string; note: string | null } {
  const rows = dividendMonthlyRows(records, year);
  const total = yearDividendTotal(rows, rateFor);
  const notes = [
    ...(usesCurrentRate(rows, rateFor, hasMonthlyAvg) ? [USD_CURRENT_RATE_TEXT] : []),
    ...(total.hasUnconvertedUsd ? [UNCONVERTED_DIVIDEND_TEXT] : []),
  ];
  return { text: formatKrwValue(total.totalKrw), note: notes.length > 0 ? notes.join(' · ') : null };
}

export interface RecordRow {
  key: string;
  dateText: string;
  name: string;
  brokerText: string;
  amountText: string;
}

/** 받은 배당 목록 — 그 해 기록만, 최근 지급일 순. 금액은 기록 통화 그대로(세후 실수령액). */
export function recordRows(records: DividendRecord[], year: number): RecordRow[] {
  const prefix = `${year}-`;
  return records
    .filter((r) => r.paidDate.startsWith(prefix))
    .sort((a, b) => b.paidDate.localeCompare(a.paidDate))
    .map((r) => ({
      key: r.id,
      dateText: r.paidDate,
      name: r.name,
      brokerText: BROKER_LABELS[r.broker],
      amountText: formatMoneyIn(r.amount, r.currency),
    }));
}

export interface RecordGroup {
  /** 1~12 */
  month: number;
  /** 머리 줄 — "12월" */
  title: string;
  /** 그 달 합계(`monthTotals`의 글자 그대로 — 환율이 없으면 "원화 + $x (환율 미적용)"). */
  totalText: string;
  rows: RecordRow[];
}

/**
 * 받은 배당 목록을 달로 묶는다(휴대폰용 재설계) — `rows`(`recordRows`: 최근 지급일 순) 순서를 그대로 두고 달이 바뀔 때마다 머리 줄.
 * 머리의 합계는 월별 합계(`monthTotals`)와 같은 글자.
 */
export function groupRecordsByMonth(rows: RecordRow[], months: Array<{ month: number; text: string }>): RecordGroup[] {
  const groups: RecordGroup[] = [];
  for (const r of rows) {
    const month = Number(r.dateText.slice(5, 7));
    let g = groups[groups.length - 1];
    if (!g || g.month !== month) {
      g = { month, title: `${month}월`, totalText: months.find((m) => m.month === month)?.text ?? '', rows: [] };
      groups.push(g);
    }
    g.rows.push(r);
  }
  return groups;
}

/**
 * 다가오는 배당 중 화면에 보일 것 — 데스크톱 배당 화면의 목록과 같은 규칙: 이미 받은 것(`excludeReceived`)은 빼고, 확정은 모두,
 * 예상·추정은 이번 달(`today`의 달) 지급분까지(지급일이 없으면 기준일로 본다).
 */
export function visibleUpcoming(items: UpcomingDividend[], received: DividendRecord[], today: string, labels: AccountLabel[]): UpcomingDividend[] {
  const thisMonth = today.slice(0, 7);
  return excludeReceived(items, received, labels).filter(
    (i) => i.status === 'confirmed' || (i.payDate ?? i.recordDate ?? '').slice(0, 7) <= thisMonth,
  );
}

export interface UpcomingCard {
  key: string;
  dateText: string;
  name: string;
  brokerText: string;
  statusText: '확정' | '예상' | '추정';
  amountText: string;
}

const STATUS_TEXT: Record<UpcomingDividend['status'], UpcomingCard['statusText']> = {
  confirmed: '확정',
  estimated: '예상',
  projected: '추정',
};

/** 다가오는 배당 카드 — 데스크톱 목록 순서(`sortUpcoming`: 지급일 → 계좌 → 종목명, 미정은 맨 뒤). 금액은 세전, 통화 그대로(원화는 원 단위). */
export function upcomingCards(items: UpcomingDividend[]): UpcomingCard[] {
  return sortUpcoming(items).map((i, idx) => ({
    key: `${i.broker}:${i.accountId}:${i.symbol}:${i.recordDate ?? ''}:${idx}`,
    dateText: i.payDate ?? (i.recordDate ? `미정 (기준 ${i.recordDate})` : '미정'),
    name: i.name,
    brokerText: BROKER_LABELS[i.broker],
    statusText: STATUS_TEXT[i.status],
    amountText: `세전 ${i.currency === 'USD' ? usdFmt.format(i.grossAmount) : formatKrwValue(i.grossAmount)}`,
  }));
}

import { isKrMarketClosed, hasKrHolidayTable } from './krMarketCalendar';
import { usMarketClosedDays } from './usMarketCalendar';
import { addDays } from '@ultracat/korea-broker-api/util';

// 배당을 받으려면 언제까지 사야 하나 — **마지막 매수일**(순수 계산). 결제가 끝나야 주주명부에 오른다.
// - 국내: 매수 2영업일 뒤 결제(T+2) → 기준일(휴장일이면 직전 거래일)에서 2거래일 전. 예: 기준일 2026-12-31(연말 휴장) → 30일 → 28일.
// - 미국: 배당락일 직전 거래일. 결제가 하루(T+1)로 줄면서 보통 배당은 배당락일 = 기준일이다(Nasdaq Rule 11140(b)(1), 2024-05-29 기준일부터).
//   큰 특별배당은 배당락일이 지급 뒤로 밀리므로 **일정에 배당락일이 있으면 그것을 쓰고**, 없으면 기준일로 짐작하되 확실하지 않다고 표시한다.
// - 국내 휴장일 표가 없는 해가 끼면(그리고 KIS 휴장일조회 값도 없으면) 확실하지 않다고 표시한다 — 화면·알림은 "무렵"을 붙인다.

export interface LastBuyDay {
  date: string;
  /** false면 휴장일이나 배당락일을 확인하지 못해 하루 이틀 다를 수 있다. */
  certain: boolean;
}

/** `date`에서 거슬러 첫 거래일(`inclusive`면 그날 포함). */
function tradingDayBefore(date: string, isClosed: (d: string) => boolean, inclusive = false): string {
  let d = inclusive ? date : addDays(date, -1);
  for (let i = 0; i < 20 && isClosed(d); i++) d = addDays(d, -1);
  return d;
}

function closedCheck(currency: 'KRW' | 'USD', krCalendar: Record<string, boolean>, around: string): (d: string) => boolean {
  if (currency === 'KRW') return (d) => (d in krCalendar ? !krCalendar[d] : isKrMarketClosed(d));
  const holidays = usMarketClosedDays(addDays(around, -40), addDays(around, 10));
  return (d) => {
    const w = new Date(`${d}T00:00:00Z`).getUTCDay();
    return w === 0 || w === 6 || d in holidays;
  };
}

/** `krCalendar`는 KIS 국내휴장일조회 값(날짜 → 개장 여부) — 있는 날짜는 휴장일 표보다 먼저 본다. */
export function lastBuyDay(
  event: { recordDate: string; exDate?: string | null; currency: 'KRW' | 'USD' },
  krCalendar: Record<string, boolean> = {}
): LastBuyDay {
  const isClosed = closedCheck(event.currency, krCalendar, event.exDate ?? event.recordDate);
  if (event.currency === 'USD') {
    const ex = event.exDate ?? tradingDayBefore(event.recordDate, isClosed, true);
    return { date: tradingDayBefore(ex, isClosed), certain: Boolean(event.exDate) };
  }
  const settle = tradingDayBefore(event.recordDate, isClosed, true);
  const date = tradingDayBefore(tradingDayBefore(settle, isClosed), isClosed);
  let certain = true;
  for (let d = date; d <= event.recordDate; d = addDays(d, 1)) if (!(d in krCalendar) && !hasKrHolidayTable(Number(d.slice(0, 4)))) certain = false;
  return { date, certain };
}

/** 마지막 매수일 알림을 띄울 때인가 — 2거래일 전부터 그날까지. */
export function inLastBuyNoticeWindow(lastBuy: string, today: string, currency: 'KRW' | 'USD', krCalendar: Record<string, boolean> = {}): boolean {
  if (today > lastBuy) return false;
  const isClosed = closedCheck(currency, krCalendar, lastBuy);
  return today >= tradingDayBefore(tradingDayBefore(lastBuy, isClosed), isClosed);
}

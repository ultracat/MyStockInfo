import { addDays } from '@ultracat/korea-broker-api/util';
import { isKrMarketClosed } from './krMarketCalendar';
import { nyseHolidays } from './usMarketCalendar';

// 어떤 체결이 "가장 최근 거래일"의 것인지 — 거래 정지·거래 없는 종목의 며칠 전 등락을 오늘 손익으로 세지 않기 위해(dayQuotes.ts).
// 순수 함수(테스트: test/marketSession.test.ts). 임시 휴장(국가 애도일·선거일 추가 등)은 표에 없어 그날은 모두 "거래 없음"이 된다 — 틀린 금액보다 빈칸.

export type Market = 'KR' | 'US';

const MARKETS: Record<Market, { zone: string; openMinute: (date: string) => number; closed: (date: string) => boolean }> = {
  KR: { zone: 'Asia/Seoul', openMinute: krOpenMinute, closed: isKrMarketClosed },
  US: { zone: 'America/New_York', openMinute: () => 9 * 60 + 30, closed: isUsMarketClosed },
};

/** 국내 정규장 개장 — 9시, 그해 첫 거래일(증시 개장식)만 10시. 수능일의 10시 개장은 표에 없어 9시로 본다. */
function krOpenMinute(date: string): number {
  let first = `${date.slice(0, 4)}-01-01`;
  while (isKrMarketClosed(first)) first = addDays(first, 1);
  return date === first ? 10 * 60 : 9 * 60;
}

function isUsMarketClosed(date: string): boolean {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return weekday === 0 || weekday === 6 || nyseHolidays(Number(date.slice(0, 4))).includes(date);
}

const formats = new Map<string, Intl.DateTimeFormat>();
function localTime(market: Market, at: Date): { date: string; minute: number } {
  const { zone } = MARKETS[market];
  let f = formats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    formats.set(zone, f);
  }
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
}

/** 정규장이 이미 열린 가장 최근 거래일(그 시장의 날짜) — 개장 전·휴장일이면 그 앞 거래일. */
export function latestOpenedSession(market: Market, now: Date): string {
  const { date, minute } = localTime(market, now);
  const { openMinute, closed } = MARKETS[market];
  let day = minute < openMinute(date) ? addDays(date, -1) : date;
  while (closed(day)) day = addDays(day, -1);
  return day;
}

/** 오늘(그 시장의 날짜) 정규장이 이미 열렸나 — 장이 끝난 뒤에도 그날 안이면 참. */
export function openedToday(market: Market, now: Date): boolean {
  return latestOpenedSession(market, now) === localTime(market, now).date;
}

/**
 * 그 시각의 체결이 가장 최근 거래일(또는 그 뒤 — 오늘 프리마켓)의 것인가. 미국은 현지 20시부터의 주간거래를 다음 거래일로 센다
 * (직전 종가를 고르는 라이브러리의 `previousCloseFrom`과 같은 기준).
 */
export function isLatestSessionTrade(market: Market, tradedAt: Date, now: Date): boolean {
  if (!Number.isFinite(tradedAt.getTime())) return false;
  const { date, minute } = localTime(market, tradedAt);
  const session = market === 'US' && minute >= 20 * 60 ? addDays(date, 1) : date;
  return session >= latestOpenedSession(market, now);
}

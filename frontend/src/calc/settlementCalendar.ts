// 해외주식 결제일을 세는 달력 — 양도세 신고 자료(calc/taxFiling.ts)만 쓴다. 다가오는 배당 등이 쓰는 backend의 휴장일 표와 일부러 따로 둔다:
// 결제는 증시가 아니라 **은행이 여는 날**에 된다. 순수 함수, 테스트 frontend/test/taxFiling.test.ts.
import { nyseHolidays } from '../../../backend/src/usMarketCalendar';

const DAY_MS = 86_400_000;
const two = (n: number) => String(n).padStart(2, '0');
// 날짜 글자만 다룬다(UTC 자정으로 세서 PC 시간대와 상관없다)
const isoDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
};
export const shiftDay = (date: string, n: number) => isoDay(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS);
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const isWeekend = (date: string) => [0, 6].includes(weekday(date));

/** 글자가 있는 날짜(YYYY-MM-DD)인가. */
export function isRealDay(day: string): boolean {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  return !Number.isNaN(time) && isoDay(time) === day;
}

/**
 * 한국의 평일 휴일(은행이 쉬는 날) — 한국거래소 "휴장일" 표(open.krx.co.kr 시장정보, 연도별 조회, 2026-12-31 확인)에서 옮겼다. 임시공휴일·대체공휴일·선거일·근로자의 날이 들어 있다.
 * **연말 휴장일(12/31 등)은 뺐다** — 증시만 쉬고 은행은 열어 해외주식 결제가 된다. 해마다 12월에 거래소가 다음 해를 올리면 한 해를 더한다.
 */
const KR_HOLIDAYS: Record<number, string> = {
  2010: '01-01 02-15 03-01 05-05 05-21 06-02 09-21 09-22 09-23',
  2011: '02-02 02-03 02-04 03-01 05-05 05-10 06-06 08-15 09-12 09-13 10-03',
  2012: '01-23 01-24 03-01 04-11 05-01 05-28 06-06 08-15 10-01 10-03 12-19 12-25',
  2013: '01-01 02-11 03-01 05-01 05-17 06-06 08-15 09-18 09-19 09-20 10-03 10-09 12-25',
  2014: '01-01 01-30 01-31 05-01 05-05 05-06 06-04 06-06 08-15 09-08 09-09 09-10 10-03 10-09 12-25',
  2015: '01-01 02-18 02-19 02-20 05-01 05-05 05-25 08-14 09-28 09-29 10-09 12-25',
  2016: '01-01 02-08 02-09 02-10 03-01 04-13 05-05 05-06 06-06 08-15 09-14 09-15 09-16 10-03',
  2017: '01-27 01-30 03-01 05-01 05-03 05-05 05-09 06-06 08-15 10-02 10-03 10-04 10-05 10-06 10-09 12-25',
  2018: '01-01 02-15 02-16 03-01 05-01 05-07 05-22 06-06 06-13 08-15 09-24 09-25 09-26 10-03 10-09 12-25',
  2019: '01-01 02-04 02-05 02-06 03-01 05-01 05-06 06-06 08-15 09-12 09-13 10-03 10-09 12-25',
  2020: '01-01 01-24 01-27 04-15 04-30 05-01 05-05 08-17 09-30 10-01 10-02 10-09 12-25',
  2021: '01-01 02-11 02-12 03-01 05-05 05-19 08-16 09-20 09-21 09-22 10-04 10-11',
  2022: '01-31 02-01 02-02 03-01 03-09 05-05 06-01 06-06 08-15 09-09 09-12 10-03 10-10',
  2023: '01-23 01-24 03-01 05-01 05-05 05-29 06-06 08-15 09-28 09-29 10-02 10-03 10-09 12-25',
  2024: '01-01 02-09 02-12 03-01 04-10 05-01 05-06 05-15 06-06 08-15 09-16 09-17 09-18 10-01 10-03 10-09 12-25',
  2025: '01-01 01-27 01-28 01-29 01-30 03-03 05-01 05-05 05-06 06-03 06-06 08-15 10-03 10-06 10-07 10-08 10-09 12-25',
  2026: '01-01 02-16 02-17 02-18 03-02 05-01 05-05 05-25 06-03 07-17 08-17 09-24 09-25 10-05 10-09 12-25',
  2027: '01-01 02-08 02-09 03-01 05-03 05-05 05-13 07-19 08-16 09-14 09-15 09-16 10-04 10-11 12-27',
};
const krHolidays = new Set(Object.entries(KR_HOLIDAYS).flatMap(([y, ds]) => ds.split(' ').map((d) => `${y}-${d}`)));

/** 이 날의 해에 휴일 표가 있나 — 없으면 주말과 1/1만 안다. */
export const hasKrHolidays = (date: string) => Number(date.slice(0, 4)) in KR_HOLIDAYS;
export const isKrBankDay = (date: string) => !isWeekend(date) && !date.endsWith('-01-01') && !krHolidays.has(date);

const usHolidays = new Map<number, Set<string>>();
export function isUsTradingDay(date: string): boolean {
  if (isWeekend(date)) return false;
  const year = Number(date.slice(0, 4));
  if (!usHolidays.has(year)) usHolidays.set(year, new Set(nyseHolidays(year)));
  return !usHolidays.get(year)!.has(date);
}

/**
 * 미국에서 주식이 결제되는 날 — 증시가 여는 날에서 콜럼버스 데이(10월 둘째 월요일)와 재향군인의 날(11/11, 일요일이면 월요일)을 뺀다. 증시는 열지만 은행이 쉬어 결제가 없다:
 * FINRA "Extensions of Time Filing Schedule"("Columbus Day and Veterans Day are not settlement dates because banking institutions…"), DTC 공지 B#23036-25(2026년 휴일표, "open but will not provide settlement services").
 */
export function isUsSettlementDay(date: string): boolean {
  if (!isUsTradingDay(date)) return false;
  const md = date.slice(5);
  const monday = weekday(date) === 1;
  const columbus = monday && md >= '10-08' && md <= '10-14';
  return !columbus && md !== '11-11' && !(monday && md === '11-12');
}

export function stepDay(date: string, by: 1 | -1, ok: (d: string) => boolean): string {
  let d = shiftDay(date, by);
  while (!ok(d)) d = shiftDay(d, by);
  return d;
}

/** 미국 결제가 거래일 몇 영업일 뒤인가 — 2024-05-28 거래부터 1일, 2017-09-05부터 2일, 그 전은 3일. */
export const usSettlementLag = (tradeDate: string) => (tradeDate >= '2024-05-28' ? 1 : tradeDate >= '2017-09-05' ? 2 : 3);

const newYork = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });

/**
 * 체결 시각(시차가 붙은 ISO) → 미국 거래일. 거래일 하나는 전날 뉴욕 20시(토스 데이마켓 시작)부터 그날 20시(애프터마켓 끝)까지다: 토스 Open API `market-calendar/US`의 예가
 * 미국 영업일 2026-03-25의 데이마켓을 한국 3/25 09:00(뉴욕 3/24 20:00)부터, 애프터마켓을 3/26 07:00까지로 적었고, "데이마켓에 접수한 주문도 같은 거래일의 애프터마켓 종료까지 유효"하다고 했다.
 * 서머타임은 뉴욕 시각으로 바꿔 세므로 따로 볼 것이 없다. 시각을 읽을 수 없거나 그 거래일이 휴장일이면 null(추정으로 되돌아간다).
 */
export function usTradeDateOf(filledAt: string | null | undefined): string | null {
  if (!filledAt || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(Z|[+-]\d{2}:?\d{2})$/.test(filledAt)) return null;
  const time = Date.parse(filledAt);
  if (Number.isNaN(time)) return null;
  const at = Object.fromEntries(newYork.formatToParts(new Date(time)).map((p) => [p.type, p.value]));
  const day = `${at.year}-${at.month}-${at.day}`;
  const session = Number(at.hour) >= 20 ? shiftDay(day, 1) : day;
  return isUsTradingDay(session) ? session : null;
}

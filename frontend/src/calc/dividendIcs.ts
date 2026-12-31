// 다가오는 배당을 캘린더 파일(.ics, RFC 5545)로 — 순수 함수, 테스트 frontend/test/dividendIcs.test.ts. 설계 이유: frontend/notes/페이지-배당-매매.md.
// 캘린더는 대개 클라우드에 올라간다 — 계좌번호·증권사 이름은 어떤 선택에서도 넣지 않고, 금액·수량은 고른 때만(금액 가리기 중에는 안) 넣는다.
import { formatLocalDate, isHidingAmounts, krw, qtyFmt, usd4dp, usdFmt } from '../format';
import type { BuyableDividend, UpcomingDividend } from '../types';
import { upcomingLoadNotice } from './dividends';

// ---- iCalendar 글자 ----------------------------------------------------------------------------------------------------

export interface IcsEvent {
  uid: string;
  /** 하루 종일 일정의 날짜(YYYY-MM-DD). */
  date: string;
  summary: string;
  description: string;
}

/** TEXT 값 — `\ ; ,`와 줄바꿈을 이스케이프하고 그 밖의 제어 문자는 뺀다. */
export function escapeIcsText(s: string): string {
  return s
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .replace(/[\\;,]/g, '\\$&')
    .replace(/\n/g, '\\n');
}

const utf8 = new TextEncoder();

/** 한 줄은 CRLF를 빼고 75**바이트**까지 — 넘으면 다음 줄을 공백 한 칸으로 잇는다. 글자(코드 포인트) 중간은 자르지 않는다. */
export function foldIcsLine(line: string): string {
  let out = '';
  let bytes = 0;
  for (const ch of line) {
    const n = utf8.encode(ch).length;
    if (bytes + n > 75) {
      out += '\r\n ';
      bytes = 1;
    }
    out += ch;
    bytes += n;
  }
  return out;
}

const DAY_MS = 864e5;
const dayNumber = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / DAY_MS;
/** 1970-01-01부터의 날수 → YYYYMMDD. */
const compactDay = (day: number) => new Date(day * DAY_MS).toISOString().replace(/T.*|-/g, '');

export function buildIcs(events: IcsEvent[], now: Date): string {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, '');
  // 다시 가져올 때 "더 새 일정"으로 보이게 저장할 때마다 커지는 수(분) — 앱은 전에 저장한 파일을 모른다.
  const sequence = Math.floor(now.getTime() / 60_000);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MyStock//Dividends//KO', 'CALSCALE:GREGORIAN'];
  for (const e of events) {
    const day = dayNumber(e.date);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}`,
      `DTSTAMP:${stamp}`,
      `SEQUENCE:${sequence}`,
      `DTSTART;VALUE=DATE:${compactDay(day)}`,
      `DTEND;VALUE=DATE:${compactDay(day + 1)}`, // 끝 날짜는 포함하지 않는다
      `SUMMARY:${escapeIcsText(e.summary)}`,
      `DESCRIPTION:${escapeIcsText(e.description)}`,
      'TRANSP:TRANSPARENT', // 하루 종일 "바쁨"으로 잡히지 않게
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map((l) => `${foldIcsLine(l)}\r\n`).join('');
}

// ---- 배당 → 일정 -------------------------------------------------------------------------------------------------------

export interface DividendIcsOptions {
  payDays: boolean;
  lastBuyDays: boolean;
  amounts: boolean;
}

export interface DividendIcsInput {
  /** 백엔드가 준 12개월치 그대로. */
  all: UpcomingDividend[];
  /** 그중 아직 받지 않은 것(`excludeReceived`) — `all`과 같은 객체여야 한다. */
  pending: UpcomingDividend[];
  buyable: BuyableDividend[];
  today: string;
}

/** 배당 한 번(종목 × 회차) — 여러 계좌의 같은 배당을 일정 하나로 모은다. */
interface Payout {
  items: UpcomingDividend[];
  buyable: BuyableDividend | null;
}

/** 기준일이 이만큼(일) 안이면 같은 배당 — 백엔드가 확정 건과 예상을 맞추는 폭과 같다(`itemsFromSnapshot`). */
const SAME_PAYOUT_DAYS = 3;

const anchorOf = (p: { recordDate: string | null; payDate: string | null }) => p.recordDate ?? p.payDate;

function groupPayouts(all: UpcomingDividend[], buyable: BuyableDividend[]): Map<string, Payout[]> {
  const bySymbol = new Map<string, Payout[]>();
  const near = (a: string | null, b: string | null) => a !== null && b !== null && Math.abs(dayNumber(a) - dayNumber(b)) <= SAME_PAYOUT_DAYS;
  const listOf = (d: { currency: string; symbol: string }) => {
    const k = `${d.currency === 'USD' ? 'US' : 'KR'}-${d.symbol}`;
    if (!bySymbol.has(k)) bySymbol.set(k, []);
    return bySymbol.get(k)!;
  };
  for (const i of all) {
    if (!anchorOf(i)) continue;
    const list = listOf(i);
    // 한 계좌의 두 배당은 날짜가 가까워도 다른 배당이다
    const found = list.find(
      (p) =>
        p.items.every((x) => x.broker !== i.broker || x.accountId !== i.accountId) &&
        p.items.some((x) => (x.recordDate && i.recordDate ? near(x.recordDate, i.recordDate) : near(x.payDate, i.payDate)))
    );
    if (found) found.items.push(i);
    else list.push({ items: [i], buyable: null });
  }
  for (const b of buyable) {
    const list = listOf(b);
    const found =
      list.find((p) => !p.buyable && p.items.some((x) => x.recordDate === b.recordDate)) ??
      list.find((p) => !p.buyable && p.items.some((x) => near(x.recordDate ?? x.payDate, b.recordDate)));
    if (found) found.buyable = b;
    else list.push({ items: [], buyable: b });
  }
  return bySymbol;
}

const RANK = { confirmed: 0, estimated: 1, projected: 2 } as const;
const isAnnounced = (i: UpcomingDividend) => i.status !== 'projected' || i.lastBuyDate !== undefined;

/** 날짜를 믿을 순서로 — 확정, 발표된 일정, 짐작한 일정. */
const byFirmness = (items: UpcomingDividend[]) => [...items].sort((a, b) => RANK[a.status] - RANK[b.status] || Number(isAnnounced(b)) - Number(isAnnounced(a)));

function payoutAnchor(p: Payout): string {
  const lead = byFirmness(p.items)[0];
  return p.buyable?.recordDate ?? lead.recordDate ?? lead.payDate!;
}

/**
 * 다시 저장해도 같은 배당이면 같은 이름 — 추정이 발표로 바뀌며 기준일·지급일이 며칠 움직여도 그대로이게 날짜가 아니라 **기준일이 든 달**(매주
 * 분배는 그 주 월요일)로 짓는다. 한 달에 두 번(정기 + 특별) 있으면 그 둘만 기준일로 가른다. 기준일이 다른 달(주)로 넘어가면 바뀐다.
 */
function payoutKeys(payouts: Payout[]): Map<Payout, string> {
  const days = payouts.map((p) => dayNumber(payoutAnchor(p))).sort((a, b) => a - b);
  const gaps = days.slice(1).map((d, i) => d - days[i]).sort((a, b) => a - b);
  const weekly = gaps.length >= 2 && gaps[gaps.length >> 1] <= 10;
  const periodOf = (p: Payout) => {
    const anchor = payoutAnchor(p);
    const day = dayNumber(anchor);
    return weekly ? `w${compactDay(day - ((day + 3) % 7))}` : `m${anchor.slice(0, 7).replace('-', '')}`; // 1970-01-01은 목요일
  };
  const count = new Map<string, number>();
  for (const p of payouts) count.set(periodOf(p), (count.get(periodOf(p)) ?? 0) + 1);
  return new Map(payouts.map((p) => [p, count.get(periodOf(p)) === 1 ? periodOf(p) : `d${payoutAnchor(p).replaceAll('-', '')}`]));
}

const STATUS_TEXT = {
  confirmed: '확정: 계좌에 배정된 배당입니다.',
  estimated: '예상: 발표된 일정입니다. 바뀔 수 있습니다.',
  announcedOnly: '추정: 일정은 발표됐고 금액은 정해지지 않았습니다.',
  projected: '추정: 지난 일정으로 짐작한 날짜입니다. 실제와 다를 수 있습니다.',
} as const;

const money = (currency: 'KRW' | 'USD', v: number) => (currency === 'USD' ? usdFmt.format(v) : `${krw.format(v)}원`);
const perShareText = (currency: 'KRW' | 'USD', v: number) => (currency === 'USD' ? usd4dp.format(v) : `${krw.format(v)}원`);

function amountLines(items: UpcomingDividend[], buyable: BuyableDividend | null): string[] {
  const currency = items[0]?.currency ?? buyable?.currency ?? 'KRW';
  const per = items.find((i) => i.perShare !== null)?.perShare ?? buyable?.perShare ?? null;
  const known = items.length > 0 && items.every((i) => i.quantity > 0);
  return [
    items.length ? `금액(세전): ${money(currency, items.reduce((s, i) => s + i.grossAmount, 0))}` : '',
    known ? `수량: ${qtyFmt.format(items.reduce((s, i) => s + i.quantity, 0))}주` : '',
    per !== null ? `주당(세전): ${perShareText(currency, per)}` : '',
  ];
}

export interface DividendIcsPlan {
  events: IcsEvent[];
  payDays: number;
  lastBuyDays: number;
  /** 지급일이 정해지지 않아 지급일 일정을 만들지 못한 배당 수. */
  noPayDate: number;
}

/**
 * 고른 종류의 일정 목록(날짜순). 지급일은 배당 달력과 같은 12개월치에 "매수 기한이 남은 배당"의 발표된 지급일을 더하고, 마지막 매수일은 발표된
 * 기준일로 계산한 `buyable`만 쓴다(짐작한 기준일에는 없다). 날짜가 없으면 만들지 않는다.
 */
export function dividendIcsPlan({ all, pending, buyable, today }: DividendIcsInput, options: DividendIcsOptions): DividendIcsPlan {
  const withAmounts = options.amounts && !isHidingAmounts();
  const pendingSet = new Set(pending);
  const plan: DividendIcsPlan = { events: [], payDays: 0, lastBuyDays: 0, noPayDate: 0 };
  const describe = (lines: string[]) => [...lines, `${today}에 MyStock에서 저장한 일정입니다.`].filter(Boolean).join('\n');

  for (const [symbolKey, payouts] of groupPayouts(all, buyable)) {
    const keys = payoutKeys(payouts);
    const uid = (kind: string, p: Payout) => `${kind}-${symbolKey.replace(/[^A-Za-z0-9._-]/g, '_')}-${keys.get(p)}@mystock`;
    for (const p of payouts) {
      const items = byFirmness(p.items.filter((i) => pendingSet.has(i)));
      const name = items[0]?.name || p.buyable?.name || p.items[0]?.name || symbolKey.slice(3);
      const code = `종목코드: ${symbolKey.slice(3)}`;
      const received = p.items.length > 0 && items.length === 0;

      if (options.payDays && !received) {
        const payDate = items.find((i) => i.payDate)?.payDate ?? p.buyable?.payDate ?? null;
        if (!payDate) plan.noPayDate++;
        else if (payDate >= today) {
          const last = items[items.length - 1]; // 가장 덜 확실한 계좌 몫에 맞춰 적는다
          const status = !last ? 'estimated' : last.status === 'projected' && isAnnounced(last) ? 'announcedOnly' : last.status;
          const recordDate = items[0]?.recordDate ?? p.buyable?.recordDate;
          plan.payDays++;
          plan.events.push({
            uid: uid('pay', p),
            date: payDate,
            summary: `${name} 배당 지급일${status === 'confirmed' ? '' : ' (예상)'}`,
            description: describe([code, STATUS_TEXT[status], recordDate ? `기준일: ${recordDate}${status === 'projected' ? ' (추정)' : ''}` : '', ...(withAmounts ? amountLines(items, p.buyable) : [])]),
          });
        }
      }

      const b = p.buyable;
      if (options.lastBuyDays && b && b.lastBuyDate >= today) {
        const notes = [b.lastBuyCertain ? '' : '예상', b.currency === 'USD' ? '미국 날짜' : ''].filter(Boolean).join(', ');
        plan.lastBuyDays++;
        plan.events.push({
          uid: uid('buy', p),
          date: b.lastBuyDate,
          summary: `${name} 배당 마지막 매수일${b.lastBuyCertain ? '' : ' 무렵'}${notes ? ` (${notes})` : ''}`,
          description: describe([
            code,
            b.lastBuyCertain ? '이날까지 사야 배당을 받습니다.' : '휴장일이나 배당락일을 확인하지 못해 하루 이틀 다를 수 있습니다. 사기 전에 증권사에서 확인하세요.',
            `기준일: ${b.recordDate}`,
            ...(withAmounts ? amountLines([], b) : []),
          ]),
        });
      }
    }
  }
  plan.events.sort((a, b) => a.date.localeCompare(b.date) || a.summary.localeCompare(b.summary, 'ko'));
  return plan;
}

/** 일정을 다 받지 못한 채 만든 파일이면 그 이유, 아니면 null. 화면 안내(`upcomingLoadNotice`)가 말하지 않는 경우(예전 일정을 쓰는 중, 한두 번 실패한 종목)까지 본다. */
export function icsIncompleteReason(
  s: Parameters<typeof upcomingLoadNotice>[0] & { error: string | null; missing?: { symbol: string; name: string }[] },
  today: string
): string | null {
  if (s.error) return '배당 일정을 새로 받지 못해 전에 받은 일정으로 만들었습니다.';
  const notice = upcomingLoadNotice(s);
  if (notice) return notice;
  if (s.missing?.length) {
    const more = s.missing.length > 3 ? ` 외 ${s.missing.length - 3}종목` : '';
    return `배당 일정을 받지 못한 종목: ${s.missing.slice(0, 3).map((m) => m.name).join(', ')}${more}.`;
  }
  const built = s.builtAt ? formatLocalDate(new Date(s.builtAt)) : null;
  if (built && built < today) return `오늘 일정을 다 받지 못했습니다. 일부는 ${built}에 받은 일정입니다.`;
  return null;
}

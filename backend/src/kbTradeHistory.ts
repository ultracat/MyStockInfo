import { KbHasMorePagesError, type TradeRecord } from '@ultracat/korea-broker-api';
import { addDays, daysInMonth } from '@ultracat/korea-broker-api/util';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isCalendarDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
}

/** KB 매매내역 조회 기간 검사 — 형식(YYYY-MM-DD)만 보면 `2026-02-30`·`2026-13-01`이나 거꾸로 된 기간이 증권사까지 가서
 *  502로 돌아오거나 monthRanges가 엉뚱하게 나눈다. 문제가 있으면 화면에 보일 문구, 없으면 null. */
export function validateKbDateRange(from: unknown, to: unknown): string | null {
  if (typeof from !== 'string' || typeof to !== 'string' || !isCalendarDate(from) || !isCalendarDate(to)) {
    return 'from/to는 실제 날짜(YYYY-MM-DD)여야 합니다.';
  }
  if (from > to) return 'from이 to보다 늦습니다.';
  return null;
}

/** `from`~`to`(YYYY-MM-DD, 양끝 포함)를 달 경계로 나눈다 — 첫·끝 달은 주어진 날짜에서 자른다. */
export function monthRanges(from: string, to: string): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  let start = from;
  while (start <= to) {
    const [y, m] = start.split('-').map(Number);
    const monthEnd = `${y}-${String(m).padStart(2, '0')}-${String(daysInMonth(y, m)).padStart(2, '0')}`;
    const end = monthEnd < to ? monthEnd : to;
    out.push({ from: start, to: end });
    start = addDays(end, 1);
  }
  return out;
}

/** 한 번에 받아 보고, 다음 페이지가 있으면(`KbHasMorePagesError`) `split`으로 나눈 기간마다 다시 받는다. */
async function fetchOrSplit(
  from: string,
  to: string,
  fetchRange: (from: string, to: string) => Promise<TradeRecord[]>,
  split: (from: string, to: string) => Promise<TradeRecord[]>
): Promise<TradeRecord[]> {
  try {
    return await fetchRange(from, to);
  } catch (err) {
    if (!(err instanceof KbHasMorePagesError)) throw err;
  }
  return split(from, to);
}

/**
 * KB 매매내역 — 라이브러리는 연속조회가 없어 한 페이지를 넘으면 `KbHasMorePagesError`를 던진다. 앱은 늘 "올해 1/1~오늘"로
 * 부르므로 그대로 두면 거래가 한 페이지를 넘는 날부터 연말까지 매번 실패한다 → 그때만 달마다, 그 달도 넘으면 그 달만 하루씩
 * 나눠 다시 받는다. 하루치도 넘으면 잘린 목록을 저장하지 않게 그 오류를 그대로 던진다(사용자가 기간을 고를 수 없어 더 나눌 데가 없다).
 */
export async function fetchKbTradesSplitByMonth(
  from: string,
  to: string,
  fetchRange: (from: string, to: string) => Promise<TradeRecord[]>
): Promise<TradeRecord[]> {
  const byDay = async (f: string, t: string): Promise<TradeRecord[]> => {
    const out: TradeRecord[] = [];
    for (let d = f; d <= t; d = addDays(d, 1)) out.push(...(await fetchRange(d, d)));
    return out;
  };
  return fetchOrSplit(from, to, fetchRange, async (f, t) => {
    const out: TradeRecord[] = [];
    for (const r of monthRanges(f, t)) {
      out.push(...(r.from === r.to ? await fetchRange(r.from, r.to) : await fetchOrSplit(r.from, r.to, fetchRange, byDay)));
    }
    return out;
  });
}

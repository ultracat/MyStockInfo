import { KbHasMorePagesError, type TradeRecord } from '@ultracat/korea-broker-api';
import { addDays, daysInMonth } from '@ultracat/korea-broker-api/util';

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

/**
 * KB 매매내역 — 라이브러리는 연속조회가 없어 한 페이지를 넘으면 `KbHasMorePagesError`를 던진다. 앱은 늘 "올해 1/1~오늘"로
 * 부르므로 그대로 두면 거래가 한 페이지를 넘는 날부터 연말까지 매번 실패한다 → 그때만 달마다 나눠 다시 받는다.
 * 한 달도 넘으면 잘린 목록을 저장하지 않게 그 오류를 그대로 던진다.
 */
export async function fetchKbTradesSplitByMonth(
  from: string,
  to: string,
  fetchRange: (from: string, to: string) => Promise<TradeRecord[]>
): Promise<TradeRecord[]> {
  try {
    return await fetchRange(from, to);
  } catch (err) {
    if (!(err instanceof KbHasMorePagesError)) throw err;
  }
  const out: TradeRecord[] = [];
  for (const r of monthRanges(from, to)) out.push(...(await fetchRange(r.from, r.to)));
  return out;
}

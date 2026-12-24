// "마지막 조회" 표시 문구 — 휴대폰이 증권사에서 마지막으로 직접 받아 이 기기에 남겨 둔 실시간 값(대체 보유의 한 종류, allHoldings.ts)을
// 지금 값·"PC 기준" 값과 구분해 알린다. 순수 함수(api를 읽지 않는다) — 데스크톱은 이 값을 만들지 않는다.

/**
 * 대체 값(보유·환율)의 출처 — 'last-live'는 이 기기가 마지막으로 직접 받은 값, 그 밖은 PC가 내보낸 값("PC 기준"): 'pc-fetched'면 함께 넘기는 시각이
 * PC가 증권사에서 받은 시각(보유만), undefined면 PC가 내보낸 시각.
 * 화면으로 넘기는 칸은 선택(`?`)이 아니라 이 타입으로 **꼭 적게** 둔다 — 빠뜨리면 마지막 조회 값이 "PC 기준"으로 보인다.
 */
export type FallbackSource = 'last-live' | 'pc-fetched' | undefined;

/** "오래됨"을 붙이는 나이 — PC 기준 표시(format.ts PC_BASIS_STALE_MS)와 같은 7일. */
export const LAST_LIVE_STALE_MS = 7 * 24 * 60 * 60_000;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** 지난 시간 — "방금"·"n분 전"·"n시간 전"·"n일 전"(내림). 시계가 뒤로 가 음수면 "방금". */
export function agoText(ageMs: number): string {
  if (ageMs < MIN) return '방금';
  if (ageMs < HOUR) return `${Math.floor(ageMs / MIN)}분 전`;
  if (ageMs < DAY) return `${Math.floor(ageMs / HOUR)}시간 전`;
  return `${Math.floor(ageMs / DAY)}일 전`;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * "마지막 조회 14:05 (3시간 전)" — 오늘이 아니면 날짜를 붙이고("마지막 조회 12월 22일 14:05 (2일 전)"), 7일이 넘으면 "(8일 전 · 오래됨)".
 * `fetchedAt`은 그 값을 증권사에서 받은 시각(ISO), 시각은 이 기기 시간대의 24시간제.
 */
export function lastLiveText(fetchedAt: string, now: number = Date.now()): string {
  const d = new Date(fetchedAt);
  const t = d.getTime();
  if (Number.isNaN(t)) return '마지막 조회 · 시각 모름';
  const n = new Date(now);
  const sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  const clock = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const when = sameDay ? clock : `${d.getMonth() + 1}월 ${d.getDate()}일 ${clock}`;
  const age = now - t;
  return `마지막 조회 ${when} (${agoText(age)}${age > LAST_LIVE_STALE_MS ? ' · 오래됨' : ''})`;
}

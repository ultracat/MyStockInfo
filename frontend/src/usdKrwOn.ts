import { api } from './api';
import { formatLocalDate, localToday } from './format';

// 날짜별 원/달러 매매기준율 받기 — 시간가중 수익률과 양도세 신고 자료가 같이 쓴다. 지난 날짜는 백엔드가 디스크에 남기고, 여기는 이 실행 동안 다시 묻지 않게만 한다.
const DATES_PER_CALL = 40;
const RETRY_MS = 10 * 60_000; // 못 받은 것은 10분 뒤(또는 "다시 받기") 다시

export type UsdKrwOn = { rate: number; asOf: string };
/** `at` = 값을 받은 때, `tried` = 마지막으로 물은 때. */
const cache = new Map<string, { at: number; tried: number; value: UsdKrwOn | null }>();

/** 그날 고시(11시) 전에 받은 "오늘" 값은 앞 영업일 것이라 나중에 다시 묻는다. */
const isEarly = (date: string) => {
  const c = cache.get(date);
  return !!c?.value && c.value.asOf < date && formatLocalDate(new Date(c.at)) <= date;
};
const ready = (date: string) => {
  const c = cache.get(date);
  return !!c && ((c.value !== null && !isEarly(date)) || Date.now() - c.tried < RETRY_MS);
};

export const usdKrwOn = (date: string): UsdKrwOn | null => cache.get(date)?.value ?? null;
/** 고시가 끝난 뒤 확인한 값만 — 지난 날짜인데 그날 고시 전에 받은 값뿐이면 "그날 고시가 없었다"고 말할 수 없어 null. */
export const confirmedUsdKrwOn = (date: string): UsdKrwOn | null => (isEarly(date) && date < localToday() ? null : usdKrwOn(date));
export const missingUsdKrwOn = (dates: string[]) => dates.filter((d) => !ready(d));
/** 못 받은 날과 고시 전에 받은 날을 기다리지 않고 다시 묻게 한다(가진 값은 그대로 둔다). */
export function forgetMissingUsdKrwOn(dates: string[]): void {
  for (const d of dates) {
    const c = cache.get(d);
    if (c && (!c.value || isEarly(d))) c.tried = 0;
  }
}

/** 아직 없는 날짜만 조금씩 차례로 받는다. 다시 묻다가 실패해도 앞서 받은 값을 지우지 않는다. */
export async function loadUsdKrwOn(dates: string[], alive: () => boolean, onPart: (count: number) => void): Promise<void> {
  const wanted = missingUsdKrwOn(dates);
  for (let i = 0; i < wanted.length && alive(); i += DATES_PER_CALL) {
    const part = wanted.slice(i, i + DATES_PER_CALL);
    const r = await api.getUsdKrwRatesOn(part);
    const now = Date.now();
    for (const d of part) {
      const before = cache.get(d);
      cache.set(d, r[d] || !before?.value ? { at: now, tried: now, value: r[d] ?? null } : { ...before, tried: now });
    }
    onPart(part.length);
    if (part.every((d) => !r[d])) break; // 키가 없거나 하루 한도가 찼다 — 나머지도 마찬가지
  }
}

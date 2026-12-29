import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import type { IndexCloses, MonthlyCloses } from '../../calc/overview';
import { addMonths, monthsBetween, type RatesByDate, type TwrNeeds } from '../../calc/timeWeighted';
import { localToday } from '../../format';

// 시간가중 수익률 카드가 쓸 월말 종가·날짜별 환율·지수를 받는다 — 고른 기간에 필요한 것만, 조금씩 차례로(한꺼번에 던지지 않는다).
// 지난달까지의 종가와 지난 날짜의 환율은 백엔드가 디스크에 남기고, 여기는 이 실행 동안 같은 것을 다시 묻지 않게만 한다.
const SYMBOLS_PER_CALL = 8;
const DATES_PER_CALL = 40;
const CLOSE_TTL_MS = 4 * 3600_000; // 백엔드 일봉 캐시와 같게
const MISS_TTL_MS = 10 * 60_000; // 못 받은 것은 10분 뒤(또는 "다시 받기") 다시
const MAX_INDEX_MONTHS = 60; // /index-monthly 상한

const closeCache = new Map<string, { from: string; at: number; list: MonthlyCloses[string] }>();
const rateCache = new Map<string, { at: number; rate: number | null }>();
const indexCache = new Map<number, { at: number; value: IndexCloses }>();

/** 필요한 달의 종가가 빠짐없이 있는가 — 몇 달만 온 것도 "못 받은 것"이다(백엔드는 조회가 실패하면 저장해 둔 달만 준다). */
const closesComplete = (symbol: string, needed: string[]) => {
  const have = new Set(closeCache.get(symbol)?.list.filter((c) => c.closePrice > 0).map((c) => c.month));
  return needed.every((m) => have.has(m)) && have.size > 0;
};
const closeReady = (symbol: string, from: string, needed: string[]) => {
  const c = closeCache.get(symbol);
  return !!c && c.from <= from && Date.now() - c.at < (closesComplete(symbol, needed) ? CLOSE_TTL_MS : MISS_TTL_MS);
};
/** 종목마다 필요한 달 — S&P500 비교용 SPY는 기간 전체. */
const neededCloses = (needs: TwrNeeds): Record<string, string[]> => ({
  ...needs.closeMonths,
  SPY: monthsBetween(needs.fromMonth, addMonths(localToday().slice(0, 7), -1)),
});
const rateReady = (date: string) => {
  const r = rateCache.get(date);
  return !!r && (r.rate !== null || Date.now() - r.at < MISS_TTL_MS);
};

export interface TwrData {
  closes: MonthlyCloses;
  rates: RatesByDate;
  index: IndexCloses;
  /** 토스증권 키가 있는가(월말 종가의 유일한 출처) — 확인하지 못했으면 null. */
  tossConfigured: boolean | null;
}

const chunks = <T,>(list: T[], n: number): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));

/** 이 기간에 못 받은 것(빈 종가, 몇 달 빠진 종가, 환율)만 잊는다 — 다음 받기가 다시 묻는다. */
export function forgetMissing(needs: TwrNeeds): void {
  for (const [s, months] of Object.entries(neededCloses(needs))) if (!closesComplete(s, months)) closeCache.delete(s);
  for (const d of needs.fxDates) if (rateCache.get(d)?.rate == null) rateCache.delete(d);
}

export async function loadTwrData(needs: TwrNeeds, monthCount: number, alive: () => boolean, onProgress: (done: number, total: number) => void): Promise<TwrData> {
  const needed = neededCloses(needs);
  const wanted = Object.keys(needed);
  const symbols = wanted.filter((s) => !closeReady(s, needs.fromMonth, needed[s]));
  const dates = needs.fxDates.filter((d) => !rateReady(d));
  const total = symbols.length + dates.length;
  let done = 0;
  onProgress(done, total);

  const brokersPromise = api.listBrokers().then(
    (list) => list.some((b) => b.id === 'toss' && b.configured),
    () => null
  );
  const indexMonths = Math.min(MAX_INDEX_MONTHS, monthCount);
  const cachedIndex = indexCache.get(indexMonths);
  const indexPromise =
    cachedIndex && Date.now() - cachedIndex.at < CLOSE_TTL_MS
      ? Promise.resolve(cachedIndex.value)
      : api.getIndexMonthly(indexMonths).then(
          (value) => {
            if (Object.values(value).some((l) => l.length)) indexCache.set(indexMonths, { at: Date.now(), value });
            return value;
          },
          () => ({}) as IndexCloses // 지수는 없어도 내 수익률은 보인다
        );

  for (const part of chunks(symbols, SYMBOLS_PER_CALL)) {
    if (!alive()) break;
    const r = await api.getMonthlyClosePrices(part, monthCount + 1);
    for (const s of part) {
      // 지난달까지의 종가는 바뀌지 않는다 — 이번 조회가 덜 왔어도 전에 받은 달은 남긴다
      const byMonth = new Map([...(closeCache.get(s)?.list ?? []), ...(r[s] ?? [])].map((c) => [c.month, c]));
      closeCache.set(s, { from: needs.fromMonth, at: Date.now(), list: [...byMonth.values()] });
    }
    onProgress((done += part.length), total);
  }
  for (const part of chunks(dates, DATES_PER_CALL)) {
    if (!alive()) break;
    const r = await api.getUsdKrwRatesOn(part);
    for (const d of part) rateCache.set(d, { at: Date.now(), rate: r[d]?.rate ?? null });
    onProgress((done += part.length), total);
    if (part.every((d) => !r[d])) break; // 키가 없거나 하루 한도가 찼다 — 나머지도 마찬가지
  }
  const index = await indexPromise;
  return {
    closes: Object.fromEntries(wanted.map((s) => [s, closeCache.get(s)?.list ?? []])),
    rates: Object.fromEntries(needs.fxDates.map((d) => [d, rateCache.get(d)?.rate ?? null])),
    index,
    tossConfigured: await brokersPromise,
  };
}

export function useTwrData(needs: TwrNeeds | null, monthCount: number) {
  const key = needs ? JSON.stringify([needs, monthCount]) : '';
  const [state, setState] = useState<{ key: string; data: TwrData | null; error: string | null }>({ key: '', data: null, error: null });
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!key) return;
    let alive = true;
    const [n, count] = JSON.parse(key) as [TwrNeeds, number];
    loadTwrData(n, count, () => alive, (done, total) => alive && setProgress({ done, total })).then(
      (data) => alive && setState({ key, data, error: null }),
      (e: unknown) => alive && setState({ key, data: null, error: (e as Error).message })
    );
    return () => {
      alive = false;
    };
  }, [key, attempt]);

  /** 못 받은 것만 다시 받는다. */
  const retry = useCallback(() => {
    if (key) forgetMissing((JSON.parse(key) as [TwrNeeds, number])[0]);
    setState({ key: '', data: null, error: null });
    setAttempt((n) => n + 1);
  }, [key]);

  // 기간을 바꾼 직후 예전 기간의 자료로 계산하지 않게 — 지금 key의 것만 돌려준다
  const current = state.key === key ? state : null;
  return { data: current?.data ?? null, error: current?.error ?? null, loading: !!key && !current, progress, retry };
}

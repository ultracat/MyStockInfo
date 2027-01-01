import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { api } from '../../api';
import { symbolsNeedingQuotes, type DayQuotes, type TodayPnlHolding } from '../../calc/todayPnl';
import { usePageActive } from '../../pageActivity';
import type { DayQuote } from '../../types';

// "오늘 손익"의 빈칸을 채울 시세 — 데스크톱 대시보드만 쓴다(휴대폰·분석은 이 모듈을 부르지 않는다).
// 보유를 새로 받을 때마다 한 번, 화면을 그린 뒤에 받는다. 시세는 종목별 값이라 그 사이 보유(수량)가 바뀌어도 계산은 늘 지금 보유로 한다.

/** 새 시세를 받는 동안 앞의 시세를 더 보이는 시간 — 오래 숨겨 둔 화면에 어제 시세가 섞이지 않게. */
const KEEP_OLD_MS = 10 * 60_000;
/** 백엔드 상한(MAX_DAY_QUOTE_SYMBOLS)과 같게 — 넘는 종목은 "—"로 남는다. */
const MAX_SYMBOLS = 300;

export interface DayQuotesState {
  quotes: DayQuotes;
  loading: boolean;
}

const EMPTY: DayQuotesState = { quotes: new Map(), loading: false };
let state = EMPTY;
let receivedAt = 0;
let lastKey: string | null = null;
let requestId = 0;
const listeners = new Set<() => void>();

function set(next: DayQuotesState): void {
  state = next;
  listeners.forEach((l) => l());
}

export const getDayQuotesState = (): DayQuotesState => state;

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export function resetDayQuotes(): void {
  requestId++;
  lastKey = null;
  receivedAt = 0;
  set(EMPTY);
}

const keyOf = (symbols: string[], loadedAt: Date) => `${loadedAt.getTime()}|${symbols.join(',')}`;

/** 이 보유로는 아직 시세를 받지 않았다(곧 받는다) — 받기 전 한 순간에 "전일 종가 없음"이 보이지 않게 `loading`으로 친다. */
export const isDayQuotesPending = (symbols: string[], loadedAt: Date | null): boolean =>
  loadedAt !== null && symbols.length > 0 && keyOf(symbols, loadedAt) !== lastKey;

/**
 * 시세 받기 — 같은 보유(받은 시각 + 종목)로 이미 받았거나 받는 중이면 건너뛴다. 늦게 온 옛 응답은 버린다. 실패하면 비운다(시세 없던 때처럼 "—").
 */
export async function loadDayQuotes(symbols: string[], loadedAt: Date): Promise<void> {
  const key = keyOf(symbols, loadedAt);
  if (key === lastKey) return;
  lastKey = key;
  const id = ++requestId;
  if (symbols.length === 0) return set(EMPTY);
  set({ quotes: Date.now() - receivedAt < KEEP_OLD_MS ? state.quotes : EMPTY.quotes, loading: true });
  const res = await api.getDayQuotes(symbols.slice(0, MAX_SYMBOLS)).catch(() => ({ quotes: [], untraded: [] }));
  if (id !== requestId) return;
  receivedAt = Date.now();
  const quotes = new Map<string, DayQuote | 'untraded'>(res.untraded.map((s) => [s.toUpperCase(), 'untraded']));
  for (const q of res.quotes) quotes.set(q.symbol.toUpperCase(), q);
  set({ quotes, loading: false });
}

/** `loadedAt`이 null(아직 새로 받은 보유가 없음 — 저장된 보유를 보이는 중)이거나 화면이 숨겨져 있으면 받지 않는다. */
export function useDayQuotes(holdings: TodayPnlHolding[], loadedAt: Date | null): DayQuotesState {
  const active = usePageActive();
  const symbols = useMemo(() => symbolsNeedingQuotes(holdings), [holdings]);
  useEffect(() => {
    if (active && loadedAt) void loadDayQuotes(symbols, loadedAt);
  }, [active, loadedAt, symbols]);
  const s = useSyncExternalStore(subscribe, getDayQuotesState);
  return { quotes: s.quotes, loading: s.loading || isDayQuotesPending(symbols, loadedAt) };
}

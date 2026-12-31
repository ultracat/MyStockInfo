import { useEffect, useSyncExternalStore } from 'react';
import { subscribeCredentialChange } from './brokerSession';
import { localToday } from './format';
import { usePageActive } from './pageActivity';

// 화면을 열어 둔 채 목록이 그대로여도 낡지 않는 보조 자료(매수 유의사항·섹터·ETF 구성) — 모듈에 두고 화면끼리 나눠 쓴다.
// - 보이는 화면이 있을 때만, 받은 지 `maxAgeMs`가 지났거나 날짜가 바뀌었으면 다시 받는다. 숨겨진 화면은 다시 보일 때.
// - 실패하거나 일부만 받았으면 1분 → 2분 → 4분 … 최대 30분 간격으로 다시 받는다. 같은 키의 요청은 한 번에 하나뿐이다.
// - 앞서 받은 값은 실패해도 남는다. 믿어도 되는지는 쓰는 쪽이 `error`와 `day`(받은 날)로 정한다. 테스트 frontend/test/freshStore.test.ts.

const MINUTE = 60_000;
const MAX_ENTRIES = 30;
export const FRESH_MS = 30 * MINUTE;

export interface FreshEntry<T> {
  value: T | null;
  /** `value`를 받기 시작한 날(이 PC 날짜). */
  day: string | null;
  /** 마지막 시도가 실패한 까닭 — 성공했으면 null. */
  error: string | null;
  failures: number;
  polls: number;
  nextAt: number;
}

export interface FreshOptions<T> {
  fetch: (key: string) => Promise<T>;
  maxAgeMs?: number;
  /** 일부만 받은 값인가 — 실패처럼 간격을 늘려 가며 다시 받는다. */
  incomplete?: (value: T, key: string) => boolean;
  /** 만드는 중인 값이면 다시 물을 간격(ms). `polls`는 지금까지 이어서 물은 횟수. */
  pollMs?: (value: T, polls: number) => number | null;
  now?: () => number;
  today?: () => string;
}

export interface FreshStore<T> {
  get(key: string): FreshEntry<T> | undefined;
  entries(): Array<[string, FreshEntry<T>]>;
  /** 받을 때가 됐으면 받는다 — 아니면 아무 일도 하지 않는다. 실패는 `error`로 남고 던지지 않는다. */
  ensure(key: string): Promise<void>;
  /** 다음에 `ensure`를 부를 때까지(ms). */
  waitMs(key: string): number;
  isToday(entry: FreshEntry<T>): boolean;
  /** 다음 `ensure`가 바로 받게 한다(키가 바뀐 때). */
  expire(): void;
  /** 값이 바뀔 때마다 커지는 번호. */
  version(): number;
  subscribe(fn: () => void): () => void;
}

export function createFreshStore<T>({ fetch, maxAgeMs = FRESH_MS, incomplete, pollMs, now = Date.now, today = localToday }: FreshOptions<T>): FreshStore<T> {
  const map = new Map<string, FreshEntry<T>>();
  const inflight = new Map<string, Promise<void>>();
  const listeners = new Set<() => void>();
  let generation = 0;
  let version = 0;
  const emit = () => {
    version++;
    listeners.forEach((l) => l());
  };
  const backoff = (failures: number) => Math.min(FRESH_MS, MINUTE * 2 ** (failures - 1));
  const isToday = (e: FreshEntry<T>) => e.day === today();
  // 날짜가 바뀌면 바로 다시 받되, 실패가 이어지는 중이면 그 간격을 지킨다
  const due = (e: FreshEntry<T> | undefined) => !e || now() >= e.nextAt || (!e.failures && !isToday(e));

  const load = async (key: string): Promise<void> => {
    const prev = map.get(key);
    const day = today();
    const started = generation;
    let next: FreshEntry<T>;
    try {
      const value = await fetch(key);
      const failures = incomplete?.(value, key) ? (prev?.failures ?? 0) + 1 : 0;
      const poll = pollMs?.(value, prev?.polls ?? 0) ?? null;
      const wait = failures ? backoff(failures) : (poll ?? maxAgeMs);
      next = { value, day, error: null, failures, polls: poll === null ? 0 : (prev?.polls ?? 0) + 1, nextAt: now() + wait };
    } catch (e) {
      const failures = (prev?.failures ?? 0) + 1;
      next = { value: prev?.value ?? null, day: prev?.day ?? null, error: (e as Error)?.message || '받지 못했습니다.', failures, polls: 0, nextAt: now() + backoff(failures) };
    }
    if (started !== generation) next = { ...next, failures: 0, nextAt: 0 }; // 받는 사이 키가 바뀌었다
    map.delete(key);
    map.set(key, next);
    if (map.size > MAX_ENTRIES) map.delete(map.keys().next().value!);
    inflight.delete(key);
    emit();
  };

  return {
    get: (key) => map.get(key),
    entries: () => [...map.entries()],
    ensure(key) {
      const running = inflight.get(key);
      if (running) return running;
      if (!key || !due(map.get(key))) return Promise.resolve();
      const p = load(key);
      inflight.set(key, p);
      return p;
    },
    waitMs(key) {
      const e = map.get(key);
      if (!e || due(e)) return 0;
      const midnight = new Date(now());
      midnight.setHours(24, 0, 1, 0);
      return Math.min(e.nextAt, e.failures ? Infinity : midnight.getTime()) - now();
    },
    isToday,
    expire() {
      generation++;
      for (const [k, e] of map) map.set(k, { ...e, failures: 0, nextAt: 0 });
      emit();
    },
    version: () => version,
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}

/** 증권사 키를 넣거나 바꾸면 "키가 없음"이나 실패가 남지 않게 바로 다시 받는다. */
export function expireOnCredentialChange(store: FreshStore<unknown>): void {
  subscribeCredentialChange(() => store.expire());
}

/** 받을 때마다 다음 차례를 잡으며 `key`를 신선하게 둔다. 돌려준 함수를 부르면 멈춘다. */
export function keepFresh(store: FreshStore<unknown>, key: string): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const tick = () => {
    timer = undefined;
    void store.ensure(key).then(() => {
      if (stopped) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(tick, Math.max(1000, store.waitMs(key)));
    });
  };
  tick();
  // 키가 바뀌어 만료되면 다음 차례를 기다리지 않는다
  const unsubscribe = store.subscribe(() => {
    if (!timer || store.waitMs(key) > 0) return;
    clearTimeout(timer);
    tick();
  });
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    unsubscribe();
  };
}

/** `key`(정렬한 종목 목록, 비면 받지 않음)의 값을 보이는 동안 신선하게 둔다. 아직 한 번도 끝나지 않았으면 undefined. */
export function useFresh<T>(store: FreshStore<T>, key: string, enabled = true): FreshEntry<T> | undefined {
  const active = usePageActive() && enabled && !!key;
  const read = () => (key ? store.get(key) : undefined);
  const entry = useSyncExternalStore(store.subscribe, read, read);
  useEffect(() => (active ? keepFresh(store, key) : undefined), [store, key, active]);
  return entry;
}

export const symbolsKey = (symbols: string[]) => [...new Set(symbols)].sort().join(',');

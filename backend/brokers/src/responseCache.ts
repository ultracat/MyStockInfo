/** Default freshness window for cached broker API responses (5 s). / 브로커 API 응답 캐시의 기본 유효 시간(5초). */
export const DEFAULT_TTL_MS = 5000;

/**
 * Freshness window (30 s) for holdings, cash, account lists and the current exchange rate — long enough that repeated
 * calls for the same account in quick succession reuse the cache, short enough that polling once a minute always gets new data. Use `forceRefresh` to skip it.
 *
 * 보유종목/예수금/계좌목록/현재 환율용 — 쓰는 쪽은 같은 계좌를 짧은 간격으로 거듭 조회하거나
 * 여러 곳에서 같은 계좌의 포트폴리오를 각자 부르기 쉽다. 5초 TTL로는 그때마다 브로커 API를
 * 다시 쳤다. 30초면 그 사이 반복 조회는 캐시로 끝나고, 1분 간격 폴링은 항상 만료 후라
 * 여전히 새 값을 받는다 —
 * 새로 받으려면 forceRefresh로 이 캐시를 건너뛴다.
 */
export const PORTFOLIO_TTL_MS = 30_000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<unknown>>();

// 만료된 항목은 같은 key로 다시 조회될 때만 덮어써져서, 한 번 쓰고 마는 key
// (기간별 매매내역, 종목 조합별 시세 등)가 프로세스가 사는 동안 계속 쌓였다 —
// 일정 간격으로 만료 항목을 정리한다(Map 순회라 항목 수에 비례, 매 호출마다
// 할 필요는 없음).
const SWEEP_INTERVAL_MS = 60_000;
let lastSweepAt = Date.now();

function sweepExpired(now: number): void {
  if (now - lastSweepAt < SWEEP_INTERVAL_MS) return;
  lastSweepAt = now;
  for (const [key, entry] of cache) {
    if (entry.expiresAt <= now) cache.delete(key);
  }
}

// Tracks a fetcher call that's still in flight per key, so two callers that
// ask for the same key before either has resolved share one real network
// call instead of both firing it — a plain TTL cache (above) doesn't cover
// this, since neither call has anything to read yet. This matters because
// callers often fire the same request twice in quick succession (e.g. two
// independent callers asking for the same account at once). Without coalescing, two near-simultaneous requests for the same
// account hit the broker's API concurrently, and some brokers respond to
// that with errors that look unrelated to rate limiting (e.g. Toss's
// /api/v1/holdings has returned "account-not-found" on the loser of such a
// race) rather than a clean 429.
const inFlight = new Map<string, Promise<unknown>>();

/**
 * Caches whatever `fetcher` resolves to under `key` for `ttlMs`, so
 * re-requesting the same broker endpoint within that window (repeated calls
 * in quick succession) reuses the last response instead of hitting the
 * broker's API again — some brokers (KIS) rate-limit tightly enough that
 * this matters even under light usage. Also coalesces concurrent calls for
 * the same key that land before the first one resolves. Rejections are
 * never cached. Pass `forceRefresh: true` (e.g. from a user's refresh
 * action) to bypass both and always issue a fresh call. `ttlMs` may be a
 * function of the resolved value (e.g. shorter for partial results); a TTL
 * of 0 or less caches nothing (in-flight sharing still applies).
 *
 * `fetcher` 결과를 `key`로 `ttlMs` 동안 캐시해, 그 사이 같은 요청은 증권사 API를 다시 부르지 않고 직전 응답을 쓴다.
 * 첫 요청이 끝나기 전에 들어온 같은 키 요청은 그 요청을 함께 기다린다. 실패는 캐시하지 않는다.
 * `forceRefresh: true`면 둘 다 건너뛰고 새로 부른다.
 * `ttlMs`는 받은 값에 따라 달리 줄 수도 있다(함수) — 예: 일부만 받은 결과는 짧게.
 * 0 이하면 캐시하지 않는다(진행 중 요청 공유는 그대로).
 */
export async function withCache<T>(
  key: string,
  ttlMs: number | ((value: T) => number),
  fetcher: () => Promise<T>,
  opts: { forceRefresh?: boolean } = {}
): Promise<T> {
  if (!opts.forceRefresh) {
    const cached = cache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value as T;

    const pending = inFlight.get(key);
    if (pending) return pending as Promise<T>;
  }

  // forceRefresh는 진행 중인 요청을 기다리지 않고 새 요청을 inFlight에 올린다 — 그 뒤에 먼저 시작한 요청이 끝나면
  // (1) 새 요청의 inFlight 항목을 지우거나 (2) 더 오래된 응답으로 캐시를 덮어쓰면 안 된다. 그래서 둘 다
  // "inFlight의 지금 항목이 이 요청일 때만" 한다. fetcher는 다음 틱에 부른다(`Promise.resolve().then`) — 동기로 던지는
  // fetcher도 `promise`가 정해진 뒤에 정리 코드가 돌게.
  const promise: Promise<T> = Promise.resolve()
    .then(fetcher)
    .then((value) => {
      const ttl = typeof ttlMs === 'function' ? ttlMs(value) : ttlMs;
      if (inFlight.get(key) === promise && ttl > 0) {
        const now = Date.now();
        sweepExpired(now);
        cache.set(key, { value, expiresAt: now + ttl });
      }
      return value;
    })
    .finally(() => {
      if (inFlight.get(key) === promise) inFlight.delete(key);
    });
  inFlight.set(key, promise);
  return promise;
}

/**
 * Drops cached responses and in-flight markers for every key starting with `prefix`. `invalidateBrokerTokens` calls
 * it with `'<broker>:'` when credentials change, so responses fetched with the old key (holdings, balances; up to 30 s)
 * are not served for the new one. A request still in flight will not cache its result when it finishes.
 *
 * `prefix`로 시작하는 키의 캐시와 진행 중 표시를 버린다 — 자격증명을 바꾸거나 지웠을 때(`invalidateBrokerTokens`가
 *  `'<브로커>:'`로 부른다) 이전 키로 받은 응답(보유·잔고 등, 최대 30초)이 새 키의 결과로 나오지 않게.
 *  진행 중인 요청은 끝나도 결과를 캐시하지 않는다. */
export function invalidateCacheByPrefix(prefix: string): void {
  for (const key of cache.keys()) if (key.startsWith(prefix)) cache.delete(key);
  for (const key of inFlight.keys()) if (key.startsWith(prefix)) inFlight.delete(key);
}

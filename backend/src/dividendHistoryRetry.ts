import type { BrokerId } from './brokerIds';

// 주당 배당 이력(dividendHistory.ts)에서 받다가 실패한 종목을 다시 해 볼 시각(메모리) — 카드를 여닫을 때마다 다시 부르지 않게.
// 한국투자증권 키를 바꾸거나 지우면 잊는다(brokerIds.ts invalidateTokensFor — 순환 import를 피하려고 따로 둔다).

const RETRY_MS = 30 * 60_000;
const retryAt = new Map<string, number>();
let generation = 0;

export const historyRetryGeneration = () => generation;
export const historyRetryDue = (key: string) => Date.now() >= (retryAt.get(key) ?? 0);
/** `started`(조회를 시작할 때의 세대) 뒤로 키가 바뀌었으면 적지 않는다 — 옛 키의 실패다. */
export function markHistoryFailed(key: string, started: number): void {
  if (started === generation) retryAt.set(key, Date.now() + RETRY_MS);
}
export function forgetHistoryRetries(broker: BrokerId = 'kis'): void {
  if (broker !== 'kis') return;
  generation++;
  retryAt.clear();
}

import { keyGeneration } from '../keyGeneration';
import type { DividendSyncResult } from '../dividendSyncTypes';
import type { BrokerId } from '../brokerIds';

/**
 * 한 증권사의 배당 동기화를 한 번에 하나만 돌린다(동시 호출은 같은 결과를 받는다). 도는 중에 키가 바뀌면:
 * - 돌던 것은 `assertSameKey()`에서 멈춘다 — 저장 직전에 부른다. 옛 계좌 목록에 새 로그인의 배당이 저장돼 두 번 세던 문제(2027-01-02).
 * - 바뀐 뒤의 호출은 돌던 것에 얹히지 않고 새로 시작한다.
 */
export function singleRun(broker: BrokerId, run: (assertSameKey: () => void) => Promise<DividendSyncResult>): () => Promise<DividendSyncResult> {
  let current: { generation: number; promise: Promise<DividendSyncResult> } | null = null;
  return () => {
    const generation = keyGeneration(broker);
    if (current?.generation === generation) return current.promise;
    const assertSameKey = () => {
      if (keyGeneration(broker) !== generation) throw new Error('배당을 받는 동안 API 키가 바뀌어 저장하지 않았습니다. 다시 시도해 주세요.');
    };
    const entry = { generation, promise: run(assertSameKey) };
    current = entry;
    const done = () => {
      if (current === entry) current = null;
    };
    entry.promise.then(done, done);
    return entry.promise;
  };
}

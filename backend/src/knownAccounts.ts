import type { BrokerId } from './brokerIds';

// 지금 키로 **성공해서 받은** 증권사별 계좌 목록(메모리) — 키를 다른 계좌로 바꾼 뒤 보유 저장소에 남은 옛 계좌 행을 다가오는 배당에서
// 빼는 데 쓴다(upcomingDividends.ts). 저장소 행은 지우지 않는다. 조회가 실패했거나 아직 안 받았으면 "모름"(null)이고, 그때는 아무것도 빼지 않는다.
// 키를 바꾸거나 지우면 잊는다(brokerIds.ts invalidateTokensFor). 앱을 다시 켜면 처음 받을 때까지 모른다.

const known = new Map<BrokerId, ReadonlySet<string>>();
const generation = new Map<BrokerId, number>();

type AccountListListener = (broker: BrokerId, ids: ReadonlySet<string> | null) => void;
let listener: AccountListListener | null = null;
/** 목록을 새로 알았거나(ids) 잊었을 때(null) 부를 함수 — 데스크톱만 등록해 디스크에 남긴다(savedAccountLists.ts). 실패해도 조회·키 저장을 막지 않는다. */
export function onAccountListChange(fn: AccountListListener): void {
  listener = fn;
}
function tell(broker: BrokerId, ids: ReadonlySet<string> | null): void {
  try {
    listener?.(broker, ids);
  } catch (err) {
    console.warn('[known-accounts] 계좌 목록 저장 실패:', (err as Error)?.name);
  }
}

export function knownAccountIds(broker: BrokerId): ReadonlySet<string> | null {
  return known.get(broker) ?? null;
}

/**
 * 계좌 목록 조회를 시작할 때 부르고, 성공하면 돌려받은 함수에 계좌 id를 넘긴다. 그 사이 키가 바뀌었으면(옛 키의 목록) 버린다.
 * 빈 목록도 버린다 — 그것만으로 그 증권사 행을 전부 빼지 않는다.
 */
export function trackAccountList(broker: BrokerId): (accountIds: string[]) => void {
  const started = generation.get(broker) ?? 0;
  return (accountIds) => {
    if (accountIds.length === 0 || started !== (generation.get(broker) ?? 0)) return;
    const ids = new Set(accountIds);
    known.set(broker, ids);
    tell(broker, ids);
  };
}

export function forgetKnownAccounts(broker: BrokerId): void {
  generation.set(broker, (generation.get(broker) ?? 0) + 1);
  known.delete(broker);
  tell(broker, null);
}

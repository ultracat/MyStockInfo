import { onAccountListChange } from './knownAccounts';
import { JsonStore } from './jsonStore';
import { getDataDir } from './paths';
import type { BrokerId } from './brokerIds';

/**
 * 증권사별로 **마지막으로 성공해서 받은 계좌 id 목록**을 디스크에 남긴다(`account-lists.json`) — `knownAccounts.ts`는 메모리뿐이라 앱을 켠 직후엔
 * 키를 바꾸기 전 계좌의 보유 행을 가려낼 수 없다. 대시보드 첫 화면(routes/storedHoldings.ts)만 읽는다.
 * - 키를 바꾸거나 지우면 그 증권사 목록을 지운다(knownAccounts.ts `forgetKnownAccounts`와 함께).
 * - **이 PC에서 받은 값**이라 백업에 넣지 않고 복원도 하지 않는다(backup.ts). 손상되면 비운다(다시 받으면 된다).
 * - 데스크톱 전용 — desktopPlatform.ts가 연결한다. 휴대폰은 이 파일을 싣지도, 쓰지도 않는다.
 */
export const ACCOUNT_LISTS_FILE = 'account-lists.json';

type Lists = Partial<Record<BrokerId, string[]>>;
const store = () => new JsonStore<Lists>(ACCOUNT_LISTS_FILE, getDataDir(), {}, { onCorrupt: 'reset' });

/** 마지막으로 받은 계좌 id — 한 번도 못 받았거나 키를 바꾼 뒤면 null(모름). */
export function savedAccountIds(broker: BrokerId): ReadonlySet<string> | null {
  const ids = store().read()[broker];
  return Array.isArray(ids) && ids.length > 0 ? new Set(ids) : null;
}

export function keepAccountListsOnDisk(): void {
  onAccountListChange((broker, ids) => {
    const prev = store().read()[broker];
    const next = ids && [...ids].sort();
    if (JSON.stringify(prev ?? null) === JSON.stringify(next)) return;
    store().update((cur) => {
      const { [broker]: _old, ...rest } = cur;
      return next ? { ...rest, [broker]: next } : rest;
    });
  });
}

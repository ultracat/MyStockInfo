import type { BrokerAdapter, ApiBrokerId } from './types';
import { tossAdapter } from './toss/tossAdapter';
import { kisAdapter } from './kis/kisAdapter';
import { nhAdapter } from './nh/nhAdapter';
import { kiwoomAdapter } from './kiwoom/kiwoomAdapter';
import { lsAdapter } from './ls/lsAdapter';
import { dbAdapter } from './db/dbAdapter';

// `BrokerAdapter`를 구현한 증권사만 여기 등록한다. KB증권은 앱키가 계좌 하나에 고정돼 여러 계좌를
// 다루는 어댑터 모양에 안 맞아 등록하지 않는다(kb/kbClient.ts를 직접 쓴다). 쓰는 쪽은 BrokerAdapter만
// 보고 짜면 되므로, 새 증권사는 어댑터 + 여기 등록 + credentialFields로 끝난다.
const registry: Partial<Record<ApiBrokerId, BrokerAdapter>> = {
  toss: tossAdapter,
  kis: kisAdapter,
  nh: nhAdapter,
  kiwoom: kiwoomAdapter,
  ls: lsAdapter,
  db: dbAdapter,
};

/**
 * Returns the `BrokerAdapter` for a broker (`toss`, `kis`, `nh`, `kiwoom`, `ls`, `db`). KB is not registered — its app
 * key is bound to a single account, so use its client directly.
 *
 * 증권사의 `BrokerAdapter`를 돌려준다. KB증권은 등록돼 있지 않다(앱키가 계좌 하나에 고정 — 클라이언트를 직접 쓴다).
 *
 * @throws {Error} when no adapter is registered for `broker`.
 */
export function getAdapter(broker: ApiBrokerId): BrokerAdapter {
  const adapter = registry[broker];
  if (!adapter) {
    throw new Error(`지원하지 않는 증권사입니다: ${broker}`);
  }
  return adapter;
}


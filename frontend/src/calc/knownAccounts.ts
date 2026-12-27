// 이 컴퓨터 기록에 나온 계좌의 합집합(순수 함수, 테스트: frontend/test/tradeAdd.test.ts) — 조회는 src/knownAccounts.ts.
import { accountLabelKey } from '../accountLabels';
import { CSV_ONLY_BROKER_IDS } from '../brokers';
import type { BrokerId } from '../types';

export interface KnownAccount {
  broker: BrokerId;
  accountId: string;
}

/** 출처마다 하나만 봐서는 빠진다 — 보유종목만 있는 계좌, 세금 유형만 등록한 계좌가 있다.
 *  배당은 CSV 전용 증권사 것만 센다(API 증권사 배당의 계좌는 표시용 번호일 수 있다 — accountLabels.ts resolveDividendAccountId). */
export function unionKnownAccounts(sources: {
  /** 매매내역·보유종목·계좌 별칭·세금 유형 */
  accounts: KnownAccount[];
  dividends: { broker: BrokerId; accountId: string | null }[];
}): KnownAccount[] {
  const known = new Map<string, KnownAccount>();
  const add = (broker: BrokerId, accountId: string) => known.set(accountLabelKey(broker, accountId), { broker, accountId });
  for (const a of sources.accounts) add(a.broker, a.accountId);
  for (const d of sources.dividends) if (d.accountId && CSV_ONLY_BROKER_IDS.includes(d.broker)) add(d.broker, d.accountId);
  return Array.from(known.values());
}

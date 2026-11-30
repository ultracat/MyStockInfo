import { fetchLsDividendCandidates } from '../../brokers/src/ls/lsDividendSync';
import type { DividendSyncKind } from '../../brokers/src/types';
import { replaceSyncedDividends, type NewDividendInput } from '../db/dividends';
import { isTaxDeferredAccount } from '../db/accountTaxTypes';
import type { DividendSyncResult } from '../dividendSyncTypes';

// LS증권 배당 동기화 — API 우선, 그 계좌 배당 기록을 통째로 교체. 후보(계좌 거래내역 입출금 중 원화 배당·분배 줄)는
// brokers/src/ls/lsDividendSync.ts가 받는다. 해외(달러) 배당은 확인하지 못해 넣지 않는다 → 동기화 소유는 **원화 기록만**(KIS와 같음,
// rowOwnership.ts) — 달러 배당은 사용자가 직접 적는다. ⚠ 실키 미검증 — `npm run check:ls`가 판정한다.

let inFlight: Promise<DividendSyncResult> | null = null;

export function syncLsDividends(): Promise<DividendSyncResult> {
  if (!inFlight) inFlight = runSync().finally(() => (inFlight = null));
  return inFlight;
}

async function runSync(): Promise<DividendSyncResult> {
  const { accountNo, candidates } = await fetchLsDividendCandidates((id) => isTaxDeferredAccount('ls', id));
  const byKind: Record<DividendSyncKind, number> = { dividend: 0, etfDistribution: 0, taxRefund: 0 };
  const inputs: NewDividendInput[] = candidates.map((c) => {
    byKind[c.kind]++;
    return { broker: 'ls', accountId: accountNo, symbol: c.symbol, name: c.name, currency: c.currency, amount: c.amount, tax: c.tax, paidDate: c.paidDate, memo: null };
  });
  // 원화 기록만 교체 대상 — 사용자가 직접 적은 달러 배당은 건드리지 않는다.
  const r = replaceSyncedDividends('ls', (rec) => (rec.accountId === null || rec.accountId === accountNo) && rec.currency !== 'USD', inputs);
  return { broker: 'ls', ...r, total: inputs.length, byKind, skipped: 0 };
}

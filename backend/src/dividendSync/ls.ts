import { fetchLsDividendCandidates, type DividendSyncKind } from '@ultracat/korea-broker-api';
import { replaceSyncedDividends, type NewDividendInput } from '../db/dividends';
import { isTaxDeferredAccount } from '../db/accountTaxTypes';
import type { DividendSyncResult } from '../dividendSyncTypes';

// LS증권 배당 동기화 — API 우선, 그 계좌 배당 기록을 통째로 교체. 후보(계좌 거래내역 입출금 중 원화 배당·분배 줄)는
// brokers/src/ls/lsDividendSync.ts가 받는다. 해외(달러) 배당은 확인하지 못해 넣지 않는다 → 동기화 소유는 **원화 기록만**(KIS와 같음,
// rowOwnership.ts) — 달러 배당은 사용자가 직접 적는다. ⚠ 실키 미검증 — `npm run check:ls`가 판정한다.

// 라이브러리가 배당 후보를 조회하는 시작일(brokers/src/ls/lsDividendSync.ts의 SYNC_FROM과 같아야 한다) — 이보다 이른 기록은 API가 보지 않은
// 기간이라 교체 범위에서 뺀다(replaceSyncedDividends의 since). 라이브러리 쪽이 앞당겨져도 API가 준 가장 이른 날짜까지 범위가 넓어진다.
const SYNC_SINCE = '2015-01-01';

let inFlight: Promise<DividendSyncResult> | null = null;

export function syncLsDividends(): Promise<DividendSyncResult> {
  if (!inFlight) inFlight = runSync().finally(() => (inFlight = null));
  return inFlight;
}

async function runSync(): Promise<DividendSyncResult> {
  const { accountId, candidates } = await fetchLsDividendCandidates((id) => isTaxDeferredAccount('ls', id));
  const byKind: Record<DividendSyncKind, number> = { dividend: 0, etfDistribution: 0, taxRefund: 0 };
  const inputs: NewDividendInput[] = candidates.map((c) => {
    byKind[c.kind]++;
    return { broker: 'ls', accountId, symbol: c.symbol, name: c.name, currency: c.currency, amount: c.amount, tax: c.tax, paidDate: c.paidDate, memo: null };
  });
  // 원화 기록만 교체 대상 — 사용자가 직접 적은 달러 배당은 건드리지 않는다.
  const r = replaceSyncedDividends('ls', (rec) => (rec.accountId === null || rec.accountId === accountId) && rec.currency !== 'USD', inputs, {
    since: SYNC_SINCE,
  });
  return { broker: 'ls', ...r, total: inputs.length, byKind, skipped: 0 };
}

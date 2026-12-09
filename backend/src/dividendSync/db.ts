import { fetchDbDividendCandidates, type DividendSyncKind } from '@ultracat/korea-broker-api';
import { replaceSyncedDividends, type NewDividendInput } from '../db/dividends';
import { isTaxDeferredAccount } from '../db/accountTaxTypes';
import type { DividendSyncResult } from '../dividendSyncTypes';

// DB증권 배당 동기화 — 토스·한투·NH·키움과 같은 원칙(API 우선, 그 계좌 배당 기록을 통째로 교체). 후보(원화 국내 거래내역, 달러 해외 거래내역)는
// brokers/src/db/dbDividendSync.ts가 받는다. NH처럼 **원화·달러 모두 동기화 소유**. 해외 조회가 실패하면 동기화를 통째로 실패시킨다
// (일부만 받은 채 교체하면 달러 배당이 지워진다). ⚠ 실키 미검증 — `npm run check:db`가 판정한다.

// 라이브러리가 배당 후보를 조회하는 시작일(brokers/src/db/dbDividendSync.ts의 SYNC_FROM과 같아야 한다) — 이보다 이른 기록은 API가 보지 않은
// 기간이라 교체 범위에서 뺀다(replaceSyncedDividends의 since). 라이브러리 쪽이 앞당겨져도 API가 준 가장 이른 날짜까지 범위가 넓어진다.
const SYNC_SINCE = '2015-01-01';

let inFlight: Promise<DividendSyncResult> | null = null;

export function syncDbDividends(): Promise<DividendSyncResult> {
  if (!inFlight) inFlight = runSync().finally(() => (inFlight = null));
  return inFlight;
}

async function runSync(): Promise<DividendSyncResult> {
  const { accountId, candidates } = await fetchDbDividendCandidates((id) => isTaxDeferredAccount('db', id));
  const byKind: Record<DividendSyncKind, number> = { dividend: 0, etfDistribution: 0, taxRefund: 0 };
  const inputs: NewDividendInput[] = candidates.map((c) => {
    byKind[c.kind]++;
    return { broker: 'db', accountId, symbol: c.symbol, name: c.name, currency: c.currency, amount: c.amount, tax: c.tax, paidDate: c.paidDate, memo: null };
  });
  const r = replaceSyncedDividends('db', (rec) => rec.accountId === null || rec.accountId === accountId, inputs, {
    since: SYNC_SINCE,
  });
  return { broker: 'db', ...r, total: inputs.length, byKind, skipped: 0 };
}

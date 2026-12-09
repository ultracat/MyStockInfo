import { fetchKiwoomDividendCandidates, type DividendSyncKind } from '@ultracat/korea-broker-api';
import { replaceSyncedDividends, type NewDividendInput } from '../db/dividends';
import type { DividendSyncResult } from '../dividendSyncTypes';

// 키움증권 배당 동기화 — 토스·한투·NH와 같은 원칙(API 우선, 그 계좌 배당 기록을 통째로 교체). 후보(위탁종합거래내역 입금 중 배당·분배 적요)는
// brokers/src/kiwoom/kiwoomDividendSync.ts가 받고, 원화·달러 모두 동기화 소유(rowOwnership.ts).
// ⚠ 실키 미검증 — 적요 문구·세후 금액 필드는 kiwoomMappers.ts의 classifyKiwoomDividends "⚠ 가정".

// 라이브러리가 배당 후보를 조회하는 시작일(brokers/src/kiwoom/kiwoomDividendSync.ts의 SYNC_FROM과 같아야 한다) — 이보다 이른 기록은 API가 보지 않은
// 기간이라 교체 범위에서 뺀다(replaceSyncedDividends의 since). 라이브러리 쪽이 앞당겨져도 API가 준 가장 이른 날짜까지 범위가 넓어진다.
const SYNC_SINCE = '2015-01-01';

let inFlight: Promise<DividendSyncResult> | null = null;

export function syncKiwoomDividends(): Promise<DividendSyncResult> {
  if (!inFlight) inFlight = runSync().finally(() => (inFlight = null));
  return inFlight;
}

async function runSync(): Promise<DividendSyncResult> {
  const { accountId, candidates } = await fetchKiwoomDividendCandidates();
  const byKind: Record<DividendSyncKind, number> = { dividend: 0, etfDistribution: 0, taxRefund: 0 };
  const inputs: NewDividendInput[] = candidates.map((c) => {
    byKind[c.kind]++;
    return { broker: 'kiwoom', accountId, symbol: c.symbol, name: c.name, currency: c.currency, amount: c.amount, tax: c.tax, paidDate: c.paidDate, memo: null };
  });
  // 앱키가 계좌 하나라 계좌 칸이 빈 키움 기록도 그 계좌 것으로 본다(KIS와 같음).
  const r = replaceSyncedDividends('kiwoom', (rec) => rec.accountId === null || rec.accountId === accountId, inputs, {
    since: SYNC_SINCE,
  });
  return { broker: 'kiwoom', ...r, total: inputs.length, byKind, skipped: 0 };
}

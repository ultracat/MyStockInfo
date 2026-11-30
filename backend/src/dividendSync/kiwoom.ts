import { fetchKiwoomDividendCandidates } from '../../brokers/src/kiwoom/kiwoomDividendSync';
import type { DividendSyncKind } from '../../brokers/src/types';
import { replaceSyncedDividends, type NewDividendInput } from '../db/dividends';
import type { DividendSyncResult } from '../dividendSyncTypes';

// 키움증권 배당 동기화 — 토스·한투·NH와 같은 원칙(API 우선, 그 계좌 배당 기록을 통째로 교체). 후보(위탁종합거래내역 입금 중 배당·분배 적요)는
// brokers/src/kiwoom/kiwoomDividendSync.ts가 받고, 원화·달러 모두 동기화 소유(rowOwnership.ts).
// ⚠ 실키 미검증 — 적요 문구·세후 금액 필드는 kiwoomMappers.ts의 classifyKiwoomDividends "⚠ 가정".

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
  const r = replaceSyncedDividends('kiwoom', (rec) => rec.accountId === null || rec.accountId === accountId, inputs);
  return { broker: 'kiwoom', ...r, total: inputs.length, byKind, skipped: 0 };
}

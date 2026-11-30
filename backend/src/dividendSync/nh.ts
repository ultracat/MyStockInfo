import { fetchNhDividendCandidates } from '../../brokers/src/nh/nhDividendSync';
import type { DividendSyncKind } from '../../brokers/src/types';
import { replaceSyncedDividends, type NewDividendInput } from '../db/dividends';
import type { DividendSyncResult } from '../dividendSyncTypes';

// NH투자증권(나무) 배당 동기화 — 토스·한투와 같은 원칙(API 우선으로 그 계좌 배당 기록을 통째로 교체). 후보(국내 종합거래내역 입출금, 미국 해외
// 일별거래내역 입금의 배당·분배 적요)는 brokers/src/nh/nhDividendSync.ts가 받는다. NH는 해외 배당도 계좌 기준으로 주므로
// **원화·달러 모두 동기화 소유**다(KIS와 다름, rowOwnership.ts). ⚠ 실데이터 미검증 — nhMappers.ts의 "⚠ 가정" 참고.

let inFlight: Promise<DividendSyncResult> | null = null;

export function syncNhDividends(): Promise<DividendSyncResult> {
  if (!inFlight) inFlight = runSync().finally(() => (inFlight = null));
  return inFlight;
}

async function runSync(): Promise<DividendSyncResult> {
  const fetched = await fetchNhDividendCandidates();
  const accounts = fetched.map((f) => f.accountId);
  const inputs: NewDividendInput[] = [];
  const byKind: Record<DividendSyncKind, number> = { dividend: 0, etfDistribution: 0, taxRefund: 0 };

  for (const { accountId, candidates } of fetched) {
    for (const c of candidates) {
      byKind[c.kind]++;
      inputs.push({
        broker: 'nh',
        accountId,
        symbol: c.symbol,
        name: c.name,
        currency: c.currency,
        amount: c.amount,
        tax: c.tax,
        paidDate: c.paidDate,
        memo: null,
      });
    }
  }

  // 교체 범위: 앱키에 연결된 실전 계좌들 + 계좌 칸이 빈 NH 기록(계좌가 하나뿐일 때만 그 계좌 것으로 본다).
  const owned = new Set(accounts);
  const r = replaceSyncedDividends(
    'nh',
    (rec) => (rec.accountId === null ? accounts.length === 1 : owned.has(rec.accountId)),
    inputs
  );
  return { broker: 'nh', ...r, total: inputs.length, byKind, skipped: 0 };
}

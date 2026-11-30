import { fetchKisDividendCandidates } from '../../brokers/src/kis/kisDividendSync';
import type { DividendSyncKind } from '../../brokers/src/types';
import { replaceSyncedDividends, type NewDividendInput } from '../db/dividends';
import { isTaxDeferredAccount } from '../db/accountTaxTypes';
import type { DividendSyncResult } from '../dividendSyncTypes';

// 한국투자증권 배당 동기화 — 후보를 받는 쪽(기간별계좌권리현황조회 CTRGA011R, 세금·ISA 처리)은 brokers/src/kis/kisDividendSync.ts,
// 여기는 **API 우선으로 로컬 배당 기록을 덮어쓰는** 앱 쪽이다(토스와 같은 원칙, dividendSync/toss.ts).

let inFlight: Promise<DividendSyncResult> | null = null;

export function syncKisDividends(): Promise<DividendSyncResult> {
  if (!inFlight) inFlight = runSync().finally(() => { inFlight = null; });
  return inFlight;
}

async function runSync(): Promise<DividendSyncResult> {
  const { accountId, candidates, upcoming } = await fetchKisDividendCandidates((id) => isTaxDeferredAccount('kis', id));

  const inputs: NewDividendInput[] = candidates.map((c) => ({
    broker: 'kis',
    accountId,
    symbol: c.symbol,
    name: c.name || c.symbol,
    currency: 'KRW',
    amount: c.amount,
    tax: c.tax,
    paidDate: c.paidDate,
    memo: null,
  }));
  // 이 앱의 KIS 연동은 계좌 하나(자격증명의 CANO+상품코드)다. 계좌 칸이 빈 KIS 기록도 그 계좌 것으로 본다.
  // 달러 기록(미국 주식 배당, 직접 입력)은 API가 모르는 것이라 교체 범위에서 뺀다.
  const r = replaceSyncedDividends(
    'kis',
    (rec) => rec.currency !== 'USD' && (rec.accountId === null || rec.accountId === accountId),
    inputs
  );
  const byKind: Record<DividendSyncKind, number> = { dividend: 0, etfDistribution: 0, taxRefund: 0 };
  for (const c of candidates) byKind[c.kind]++;
  return { broker: 'kis', ...r, total: inputs.length, byKind, skipped: upcoming };
}

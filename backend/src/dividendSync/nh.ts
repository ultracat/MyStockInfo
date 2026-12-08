import { fetchNhDividendCandidates } from '@ultracat/korea-broker-api';
import { replaceSyncedDividends, type NewDividendInput } from '../db/dividends';
import type { DividendSyncResult } from '../dividendSyncTypes';

// NH투자증권(나무) 배당 동기화 — 토스·한투와 같은 원칙(API 우선으로 그 계좌 배당 기록을 통째로 교체). 후보(국내 종합거래내역 입출금, 미국 해외
// 일별거래내역 입금의 배당·분배 적요)는 brokers/src/nh/nhDividendSync.ts가 받는다. NH는 해외 배당도 계좌 기준으로 주므로
// **원화·달러 모두 동기화 소유**다(KIS와 다름, rowOwnership.ts). ⚠ 실데이터 미검증 — nhMappers.ts의 "⚠ 가정" 참고.

// 조회 시작일(brokers/src/nh/nhDividendSync.ts의 SYNC_FROM과 같아야 한다) — 그 전 기록은 교체 범위 밖(kiwoom.ts 참고).
const SYNC_SINCE = '2000-01-01';

let inFlight: Promise<DividendSyncResult> | null = null;

export function syncNhDividends(): Promise<DividendSyncResult> {
  if (!inFlight) inFlight = runSync().finally(() => (inFlight = null));
  return inFlight;
}

async function runSync(): Promise<DividendSyncResult> {
  const fetched = await fetchNhDividendCandidates();
  const accountCount = fetched.length;
  const result: DividendSyncResult = {
    broker: 'nh',
    added: 0,
    removed: 0,
    unchanged: 0,
    total: 0,
    byKind: { dividend: 0, etfDistribution: 0, taxRefund: 0 },
    skipped: 0,
  };

  // 계좌마다 따로 교체한다(토스와 같음) — 한 번에 묶어 교체하면 "0건이면 지우지 않는다" 보호가 계좌 단위로 걸리지 않아,
  // 한 계좌가 일시적으로 0건을 받아도 다른 계좌에 행이 있으면 그 계좌 기록이 통째로 지워진다.
  for (const { accountId, candidates } of fetched) {
    const inputs: NewDividendInput[] = candidates.map((c) => {
      result.byKind[c.kind]++;
      return {
        broker: 'nh',
        accountId,
        symbol: c.symbol,
        name: c.name,
        currency: c.currency,
        amount: c.amount,
        tax: c.tax,
        paidDate: c.paidDate,
        memo: null,
      };
    });
    // 교체 범위: 이 계좌 + 계좌 칸이 빈 NH 기록(앱키에 연결된 실전 계좌가 하나뿐일 때만 그 계좌 것으로 본다).
    const r = replaceSyncedDividends(
      'nh',
      (rec) => (rec.accountId === null ? accountCount === 1 : rec.accountId === accountId),
      inputs,
      { since: SYNC_SINCE }
    );
    result.added += r.added;
    result.removed += r.removed;
    result.unchanged += r.unchanged;
    result.total += inputs.length;
  }
  return result;
}

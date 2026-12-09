// LS증권 배당 동기화 — 토스·한투·NH·키움과 같은 원칙(API 우선, 그 계좌 배당 기록을 통째로 교체). 계좌 거래내역 입출금(QryTp 1) 중
// 배당·분배 줄(원화)을 가져온다(xingFamily.classifyLedgerDividends). 해외(달러) 배당은 이 표에서 확인하지 못해 넣지 않는다 →
// LS는 **원화 배당만** API로 받는다(KIS와 같음) — 달러 배당은 계좌 기준 API에서 못 가른다.
// ⚠ 실키 미검증 — 적요·세후 금액은 classifyLedgerDividends의 "⚠ 가정". `npm run check:ls`가 판정한다.
import { classifyLedgerDividends, type LedgerDividend } from '../xingFamily';
import { kstToday } from '../util/kstDate';
import { fetchLsAccount, fetchLsLedger } from './lsClient';

const SYNC_FROM = '2015-01-01';

/**
 * One LS Securities dividend candidate returned by `fetchLsDividendCandidates`: symbol, name, currency (KRW only for now), after-tax `amount`,
 * withheld `tax`, `paidDate` (YYYY-MM-DD) and `kind`.
 *
 * LS증권 배당 후보 한 건(`fetchLsDividendCandidates`의 `candidates`).
 */
export type LsDividendCandidate = LedgerDividend;

/**
 * Fetches the LS account number and KRW dividend candidates from the account ledger (cash in/out rows since 2015-01-01, bypassing caches); USD
 * dividends are not included. `isTaxDeferred(accountId)` marks tax-deferred accounts. Returns `{ accountId, candidates }` (the same shape as
 * the Kiwoom and DB functions); it does not touch local storage. Unverified with real keys.
 *
 * 계좌번호와 원화 배당 후보를 API에서 받는다 — 로컬 저장소는 모른다(기록 교체는 쓰는 쪽이 한다).
 */
export async function fetchLsDividendCandidates(isTaxDeferred: (accountId: string) => boolean): Promise<{ accountId: string; candidates: LsDividendCandidate[] }> {
  const { accountNo: accountId } = await fetchLsAccount({ forceRefresh: true });
  const rows = await fetchLsLedger(SYNC_FROM, kstToday(), '1', { forceRefresh: true });
  return { accountId, candidates: classifyLedgerDividends(rows, { taxDeferred: isTaxDeferred(accountId) }) };
}

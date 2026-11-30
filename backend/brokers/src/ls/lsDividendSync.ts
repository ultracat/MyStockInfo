// LS증권 배당 동기화 — 토스·한투·NH·키움과 같은 원칙(API 우선, 그 계좌 배당 기록을 통째로 교체). 계좌 거래내역 입출금(QryTp 1) 중
// 배당·분배 줄(원화)을 가져온다(xingFamily.classifyLedgerDividends). 해외(달러) 배당은 이 표에서 확인하지 못해 넣지 않는다 →
// LS의 동기화 소유는 **원화 기록만**(KIS와 같음, rowOwnership.ts) — 달러 배당은 사용자가 직접 적는다.
// ⚠ 실키 미검증 — 적요·세후 금액은 classifyLedgerDividends의 "⚠ 가정". `npm run check:ls`가 판정한다.
import { classifyLedgerDividends } from '../xingFamily';
import { kstToday } from '../util/kstDate';
import { fetchLsAccount, fetchLsLedger } from './lsClient';

const SYNC_FROM = '2015-01-01';
/** 계좌번호와 원화 배당 후보를 API에서 받는다 — 로컬 저장소는 모른다(교체는 앱의 dividendSync/ls.ts). */
export async function fetchLsDividendCandidates(isTaxDeferred: (accountId: string) => boolean) {
  const { accountNo } = await fetchLsAccount({ forceRefresh: true });
  const rows = await fetchLsLedger(SYNC_FROM, kstToday(), '1', { forceRefresh: true });
  return { accountNo, candidates: classifyLedgerDividends(rows, { taxDeferred: isTaxDeferred(accountNo) }) };
}

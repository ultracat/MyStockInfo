import { fetchKiwoomAccountNo, fetchKiwoomTransactions } from './kiwoomClient';
import { classifyKiwoomDividends, type KiwoomDividendCandidate } from './kiwoomMappers';
import { kstToday } from '../util/kstDate';

// 키움증권 배당 동기화 — 토스·한투·NH와 같은 원칙(API 우선, 그 계좌 배당 기록을 통째로 교체). 위탁종합거래내역 입금(tp 6)
// 중 배당·분배 적요를 원화(국내)·달러(미국) 모두 가져온다 → 원화·달러 배당 모두 API로 받는다.
// ⚠ 실키 미검증 — 적요 문구·세후 금액 필드는 kiwoomMappers.ts의 classifyKiwoomDividends "⚠ 가정".

/** 시작일 — 조회는 1년 단위로 나눠 부른다(kiwoomClient의 yearWindows). 키움 REST API가 2024년 말 공개라 그 전 기록이
 *  필요하면 앞당긴다(빈 해는 빠르게 끝난다). */
const SYNC_FROM = '2015-01-01';

/**
 * Fetches the Kiwoom account number and dividend candidates (KRW and USD) from deposit rows of the transaction history since 2015-01-01,
 * bypassing caches. Returns `{ accountId, candidates }`; it does not touch local storage. Unverified with real keys.
 *
 * 계좌번호와 배당 후보를 API에서 받는다 — 로컬 저장소는 모른다(기록 교체는 쓰는 쪽이 한다).
 */
export async function fetchKiwoomDividendCandidates(): Promise<{ accountId: string; candidates: KiwoomDividendCandidate[] }> {
  const today = kstToday();
  const accountId = await fetchKiwoomAccountNo({ forceRefresh: true });
  const rows = await fetchKiwoomTransactions(SYNC_FROM, today, '6', '0', { forceRefresh: true });
  return { accountId, candidates: classifyKiwoomDividends(rows) };
}

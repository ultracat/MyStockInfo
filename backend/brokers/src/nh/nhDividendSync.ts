import { fetchNhAccounts, fetchNhOverseasTransactions, fetchNhTotalTransactions } from './nhClient';
import { classifyNhDomesticDividends, classifyNhOverseasDividends, type NhDividendCandidate } from './nhMappers';
import { kstToday } from '../util/kstDate';

// NH투자증권(나무) 배당 동기화 — 토스·한투와 같은 원칙(API 우선으로 그 계좌 배당 기록을 통째로 교체).
// 국내는 종합거래내역 입출금, 미국은 해외 일별거래내역 입금에서 배당·분배 적요를 고른다(nhMappers.ts).
// NH는 해외 배당도 계좌 기준으로 주므로 **원화·달러 모두 동기화 소유**다(KIS와 다름, rowOwnership.ts).
// ⚠ 실데이터 미검증 — 적요 문구와 세전/세후 가정은 nhMappers.ts의 "⚠ 가정" 참고.

/** 조회 시작일. 종합거래내역은 기간 제한이 명세에 없어 넉넉히 잡는다(실키로 2000-01-01~오늘 요청이 정상 응답함). */
const SYNC_FROM = '2000-01-01';


/** 실전 계좌별 배당 후보를 API에서 받는다 — 로컬 저장소는 모른다(교체는 앱의 dividendSync/nh.ts). */
export async function fetchNhDividendCandidates(): Promise<Array<{ accountId: string; candidates: NhDividendCandidate[] }>> {
  const today = kstToday();
  const accounts = (await fetchNhAccounts({ forceRefresh: true })).map((a) => a.accountNo);
  const out: Array<{ accountId: string; candidates: NhDividendCandidate[] }> = [];
  for (const accountId of accounts) {
    // 해외 조회가 실패하면 그 계좌 동기화 전체를 실패시킨다 — 일부만 받은 채 교체하면 달러 배당이 지워진다.
    const [domesticRows, overseasRows] = await Promise.all([
      fetchNhTotalTransactions(accountId, SYNC_FROM, today, '01', { forceRefresh: true }),
      fetchNhOverseasTransactions(accountId, SYNC_FROM, today, '01', { forceRefresh: true }),
    ]);
    out.push({ accountId, candidates: [...classifyNhDomesticDividends(domesticRows), ...classifyNhOverseasDividends(overseasRows)] });
  }
  return out;
}

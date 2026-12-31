import { holdingFetchTimes, type StoredHolding } from './db/holdingsStore';
import { KNOWN_BROKERS } from './knownBrokers';
import { savedAccountIds } from './savedAccountLists';
import { listCurrentHoldings } from './upcomingDividends';

const API_BROKERS = KNOWN_BROKERS.filter((b) => b.hasApiIntegration).map((b) => b.id);

/**
 * 이 PC에 저장된 **지금 보유**와 그것을 증권사에서 마지막으로 받은 시각 — 대시보드 첫 화면(routes/storedHoldings.ts)과 AI 연결(aiConnection/tools.ts)이 읽는다.
 * 증권사를 부르지 않는다. 키를 지운 증권사의 옛 행은 `listCurrentHoldings`가 빼고, 바꾸기 전 계좌의 옛 행은 디스크에 남긴 마지막 계좌
 * 목록(savedAccountLists.ts)으로 뺀다. **목록을 모르는 API 증권사가 하나라도 있으면 빈 목록을 준다**(`unknown: true`) — 옛 계좌가 섞였을 수도, 그
 * 증권사를 빼면 합계가 줄어들 수도 있어 어느 쪽도 보이지 않는다. 한 번 조회에 성공하면 다음부터 보인다.
 */
export async function storedCurrentHoldings(): Promise<{ rows: StoredHolding[]; fetchedAt: string | null; csvAsOf: string | null; unknown: boolean }> {
  const current = (await listCurrentHoldings()).filter((h) => h.quantity > 0);
  // 한국투자증권은 키에 계좌번호가 있어 listCurrentHoldings가 이미 지금 계좌만 남긴다
  const listed = API_BROKERS.filter((b) => b !== 'kis' && current.some((h) => h.broker === b)).map((b) => [b, savedAccountIds(b)] as const);
  if (listed.some(([, ids]) => ids === null)) return { rows: [], fetchedAt: null, csvAsOf: null, unknown: true };
  const accounts = new Map(listed);
  const rows = current.filter((h) => accounts.get(h.broker)?.has(h.accountId) ?? true);
  // 시각은 API로 받는 증권사만 본다 — CSV 증권사 행은 가져온 날 그대로가 정상이라 "오래된 값"이 아니다
  const fetchedAt = holdingFetchTimes();
  const api = rows.filter((h) => API_BROKERS.includes(h.broker));
  const times = (api.length ? api : rows).map(fetchedAt);
  const known = times.filter((t): t is number => t !== null);
  // CSV로 관리하는 증권사 행 중 가장 오래된 시각 — 위의 시각에는 들어가지 않으므로 따로 알린다
  const csv = rows.filter((h) => !API_BROKERS.includes(h.broker)).map(fetchedAt).filter((t): t is number => t !== null);
  const csvAsOf = csv.length ? new Date(Math.min(...csv)).toISOString() : null;
  // 하나라도 모르면 모른다고 한다. 증권사마다 다르면 가장 오래된 시각
  return { rows, fetchedAt: known.length > 0 && known.length === times.length ? new Date(Math.min(...known)).toISOString() : null, csvAsOf, unknown: false };
}

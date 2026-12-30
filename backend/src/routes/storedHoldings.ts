import { Router } from 'express';
import { holdingFetchTimes } from '../db/holdingsStore';
import { KNOWN_BROKERS } from '../knownBrokers';
import { savedAccountIds } from '../savedAccountLists';
import { listCurrentHoldings } from '../upcomingDividends';

/**
 * 이 PC에 저장된 **지금 보유**와 그것을 증권사에서 마지막으로 받은 시각 — 데스크톱 대시보드가 첫 받기 동안 먼저 그린다(frontend overviewStore.ts
 * `showStoredFirst`). 증권사를 부르지 않는다. 키를 지운 증권사의 옛 행은 `listCurrentHoldings`가 빼고, 바꾸기 전 계좌의
 * 옛 행은 디스크에 남긴 마지막 계좌 목록(savedAccountLists.ts)으로 뺀다. **목록을 모르는 API 증권사가 하나라도 있으면 빈 목록을 준다** — 옛 계좌가
 * 섞였을 수도, 그 증권사를 빼면 합계가 줄어들 수도 있어 어느 쪽도 보이지 않는다(화면은 예전처럼 "불러오는 중"). 한 번 조회에 성공하면 다음부터 보인다.
 * ⚠ 데스크톱 전용 — 코어 라우트(core/index.ts phase1Routes)에 넣지 않는다. 휴대폰은 자기 대체 보유(마지막 조회·PC 기준)를 쓴다.
 */
export const storedHoldingsRouter = Router();

const API_BROKERS = KNOWN_BROKERS.filter((b) => b.hasApiIntegration).map((b) => b.id);

storedHoldingsRouter.get('/', async (_req, res) => {
  const current = (await listCurrentHoldings()).filter((h) => h.quantity > 0);
  // 한국투자증권은 키에 계좌번호가 있어 listCurrentHoldings가 이미 지금 계좌만 남긴다
  const listed = API_BROKERS.filter((b) => b !== 'kis' && current.some((h) => h.broker === b)).map((b) => [b, savedAccountIds(b)] as const);
  if (listed.some(([, ids]) => ids === null)) return res.json({ rows: [], fetchedAt: null });
  const accounts = new Map(listed);
  const rows = current.filter((h) => accounts.get(h.broker)?.has(h.accountId) ?? true);
  // 시각은 API로 받는 증권사만 본다 — CSV 증권사 행은 가져온 날 그대로가 정상이라 "오래된 값"이 아니다
  const fetchedAt = holdingFetchTimes();
  const api = rows.filter((h) => API_BROKERS.includes(h.broker));
  const times = (api.length ? api : rows).map(fetchedAt);
  const known = times.filter((t): t is number => t !== null);
  // 하나라도 모르면 모른다고 한다. 증권사마다 다르면 가장 오래된 시각
  res.json({ rows, fetchedAt: known.length > 0 && known.length === times.length ? new Date(Math.min(...known)).toISOString() : null });
});

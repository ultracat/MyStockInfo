import { Router } from 'express';
import { isApiBrokerId } from '../brokerIds';
import { holdingFetchTimes } from '../db/holdingsStore';
import { listCurrentHoldings } from '../upcomingDividends';

/**
 * 이 PC에 저장된 **지금 보유**와 그것을 증권사에서 마지막으로 받은 시각 — 데스크톱 대시보드가 첫 받기 동안 먼저 그린다(frontend overviewStore.ts
 * `showStoredFirst`). 증권사를 부르지 않는다. 키를 지운 증권사·바꾸기 전 계좌의 옛 행은 `listCurrentHoldings`가 뺀다.
 * ⚠ 데스크톱 전용 — 코어 라우트(core/index.ts phase1Routes)에 넣지 않는다. 휴대폰은 자기 대체 보유(마지막 조회·PC 기준)를 쓴다.
 */
export const storedHoldingsRouter = Router();

storedHoldingsRouter.get('/', async (_req, res) => {
  const rows = (await listCurrentHoldings()).filter((h) => h.quantity > 0);
  // 시각은 API로 받는 증권사만 본다 — CSV 증권사 행은 가져온 날 그대로가 정상이라 "오래된 값"이 아니다
  const fetchedAt = holdingFetchTimes();
  const api = rows.filter((h) => isApiBrokerId(h.broker) && h.broker !== 'kb');
  const times = (api.length ? api : rows).map(fetchedAt);
  const known = times.filter((t): t is number => t !== null);
  // 하나라도 모르면 모른다고 한다. 증권사마다 다르면 가장 오래된 시각
  res.json({ rows, fetchedAt: known.length > 0 && known.length === times.length ? new Date(Math.min(...known)).toISOString() : null });
});

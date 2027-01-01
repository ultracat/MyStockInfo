import { Router } from 'express';
import { storedCurrentHoldings } from '../storedCurrentHoldings';
import { asyncRoute } from './asyncRoute';

/**
 * 저장된 지금 보유와 받은 시각 — 데스크톱 대시보드가 첫 받기 동안 먼저 그린다(frontend overviewStore.ts `showStoredFirst`). 규칙은 storedCurrentHoldings.ts.
 * 빈 목록이면 화면은 예전처럼 "불러오는 중"이다.
 * ⚠ 데스크톱 전용 — 코어 라우트(core/index.ts phase1Routes)에 넣지 않는다. 휴대폰은 자기 대체 보유(마지막 조회·PC 기준)를 쓴다.
 */
export const storedHoldingsRouter = Router();

storedHoldingsRouter.get('/', asyncRoute(async (_req, res) => {
  const { rows, fetchedAt } = await storedCurrentHoldings();
  res.json({ rows, fetchedAt });
}));

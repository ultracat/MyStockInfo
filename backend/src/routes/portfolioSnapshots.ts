import { Router } from 'express';
import { upsertSnapshot } from '../db/portfolioSnapshots';

export const portfolioSnapshotsRouter = Router();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// GET /는 코어(core/routes/stores.ts)로 옮겼다 — server.ts가 이 라우터보다 먼저 꽂는다. POST는 데스크톱 전용.

portfolioSnapshotsRouter.post('/', (req, res) => {
  const { date, totalMarketValueKrw, totalPurchaseAmountKrw, totalProfitLossKrw, totalAssetsKrw } = (req.body ?? {}) as Record<
    string,
    unknown
  >;

  if (
    typeof date !== 'string' ||
    !DATE_RE.test(date) ||
    typeof totalMarketValueKrw !== 'number' ||
    !Number.isFinite(totalMarketValueKrw) ||
    typeof totalPurchaseAmountKrw !== 'number' ||
    !Number.isFinite(totalPurchaseAmountKrw) ||
    typeof totalProfitLossKrw !== 'number' ||
    !Number.isFinite(totalProfitLossKrw)
  ) {
    return res.status(400).json({
      error: 'date(YYYY-MM-DD), totalMarketValueKrw, totalPurchaseAmountKrw, totalProfitLossKrw(모두 숫자)가 필요합니다.',
    });
  }

  // 총자산은 선택 — 없으면 모름(같은 날 값 유지), null이면 지움(db/portfolioSnapshots.ts).
  if (totalAssetsKrw !== undefined && totalAssetsKrw !== null && (typeof totalAssetsKrw !== 'number' || !Number.isFinite(totalAssetsKrw))) {
    return res.status(400).json({ error: 'totalAssetsKrw는 숫자 또는 null이어야 합니다.' });
  }

  const record = upsertSnapshot({ date, totalMarketValueKrw, totalPurchaseAmountKrw, totalProfitLossKrw, totalAssetsKrw });
  res.status(201).json(record);
});

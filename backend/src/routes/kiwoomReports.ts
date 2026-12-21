import { Router } from 'express';
import { fetchKiwoomAccountNo, fetchKiwoomDomesticRealized, fetchKiwoomUsRealized, isKiwoomConfigured, mapKiwoomDomesticRealized, mapKiwoomUsRealized, withCache } from '@ultracat/korea-broker-api';
import { handleBrokerApiError } from './brokerApiError';

export const kiwoomReportsRouter = Router();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NOT_CONFIGURED = '키움증권 API 키가 설정되지 않았습니다.';

// 키움이 계산한 실현손익 — 실현손익 화면 비교 카드(KIS·NH와 같은 모양). 국내 ka10073(매도 건별), 미국 ust21530(원화 기준).
// 미국이 실패해도 국내는 보여준다(overseasRows null). ⚠ 실키 미검증.
kiwoomReportsRouter.get('/realized', async (req, res) => {
  if (!isKiwoomConfigured()) return res.status(409).json({ error: NOT_CONFIGURED });
  const { from, to } = req.query;
  if (typeof from !== 'string' || !DATE_RE.test(from) || typeof to !== 'string' || !DATE_RE.test(to)) {
    return res.status(400).json({ error: 'from/to(YYYY-MM-DD)가 필요합니다.' });
  }
  try {
    const result = await withCache(`kiwoom:realized:${from}:${to}`, 600_000, async () => {
      const accountId = await fetchKiwoomAccountNo();
      const rows = mapKiwoomDomesticRealized(await fetchKiwoomDomesticRealized(from, to));
      const overseasRows = await fetchKiwoomUsRealized(from, to).then(mapKiwoomUsRealized, (err) => {
        console.warn('[kiwoom] 미국 실현손익 조회 실패:', (err as Error).message);
        return null;
      });
      return { accountIds: [accountId], rows, overseasRows };
    });
    res.json(result);
  } catch (err) {
    handleBrokerApiError(err, res);
  }
});
// GET /cash-flows는 코어로 옮겼다(core/routes/brokers.ts).

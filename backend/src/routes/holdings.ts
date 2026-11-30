import { Router } from 'express';
import { getAdapter } from '../../brokers/src/registry';
import type { BrokerId } from '../../brokers/src/types';
import { handleBrokerApiError } from '../../brokers/src/errors';
import { replaceSnapshot } from '../db/holdingsStore';

export const holdingsRouter = Router();

holdingsRouter.get('/:broker/:accountId', async (req, res) => {
  const broker = req.params.broker as BrokerId;
  const { accountId } = req.params;
  const forceRefresh = req.query.refresh === 'true';
  try {
    const adapter = getAdapter(broker);
    if (!adapter.isConfigured()) {
      return res.status(409).json({ error: `${adapter.displayName} API 키가 설정되지 않았습니다.` });
    }
    const portfolio = await adapter.getPortfolio(accountId, { forceRefresh });
    // write-through: 실시간 조회가 성공할 때마다 로컬 저장소도 최신 스냅샷으로
    // 갱신해둔다(CSV 내보내기/가져오기, API 연동이 없는 브로커 대비용) — 저장
    // 실패가 실시간 응답 자체를 막으면 안 되므로 별도로 감싼다.
    // 모의투자 계좌는 저장하지 않는다 — 로컬 저장소는 다가오는 배당 예상·CSV 내보내기 등이 "실제 보유"로 읽는다.
    try {
      // 해외 잔고처럼 일부 시장만 실패한 부분 결과면(failedMarkets) 그 시장의 저장 행은 지우지 않는다 — types.ts 참고.
      if (!(await adapter.isPaperAccount?.(accountId))) {
        replaceSnapshot(broker, accountId, portfolio.positions, { keepMarkets: portfolio.failedMarkets });
      }
    } catch (storeErr) {
      console.error('[holdings-store] 로컬 저장 실패:', storeErr);
    }
    res.json(portfolio);
  } catch (err) {
    handleBrokerApiError(err, res);
  }
});

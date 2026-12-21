import { Router } from 'express';
import { handleBrokerApiError } from './brokerApiError';
import { invalidateBrokerTokens } from '@ultracat/korea-broker-api';
import { KNOWN_BROKERS } from '../knownBrokers';
import { getBrokerAdapter, isApiBrokerId, type BrokerId } from '../brokerIds';
import { clearBrokerRevokedNotice } from '../brokerRevokedNotice';

export const accountsRouter = Router();

accountsRouter.get('/', (_req, res) => {
  // KNOWN_BROKERS(등록된 어댑터 유무와 무관하게 이 앱이 아는 브로커 전체)를 순회한다
  // — CSV 전용 브로커(hasApiIntegration: false)는 자격증명 개념이 없으므로 항상
  // configured: true(프론트가 바로 선택할 수 있게). API 브로커는 isConfigured()로
  // 판단하되, 개별 try/catch로 감싸서 브로커 하나의 자격증명 조회가 죽어도 나머지
  // 목록은 그대로 응답된다.
  const brokers = KNOWN_BROKERS.map((b) => {
    if (!b.hasApiIntegration) {
      return { id: b.id, displayName: b.displayName, configured: true };
    }
    let configured = false;
    try {
      configured = getBrokerAdapter(b.id).isConfigured();
    } catch (err) {
      console.error(`[${b.id}] isConfigured() threw:`, err);
    }
    return { id: b.id, displayName: b.displayName, configured };
  });
  res.json(brokers);
});

accountsRouter.get('/:broker', async (req, res) => {
  const broker = req.params.broker as BrokerId;
  const forceRefresh = req.query.refresh === 'true';
  // ?paper=true — 모의투자 계좌도(보유·매매 화면의 계좌 선택용). 합계를 내는 화면은 붙이지 않는다.
  const includePaper = req.query.paper === 'true';
  try {
    const adapter = getBrokerAdapter(broker);
    if (!adapter.isConfigured()) {
      return res.status(409).json({ error: `${adapter.displayName} API 키가 설정되지 않았습니다.` });
    }
    res.json(await adapter.listAccounts({ forceRefresh, includePaper }));
  } catch (err) {
    handleBrokerApiError(err, res);
  }
});

// 다시 연결 — "다른 기기에 밀려남"(409 BROKER_TOKEN_REVOKED)을 푼다. 메모리 토큰·응답 캐시를 버리고 밀려남 상태도 풀어서
// 다음 조회가 새로 발급한다(그러면 이번엔 다른 기기가 밀려난다 — 그래서 자동으로 부르지 않고 사용자가 누르거나 창이 포커스를 받을 때만).
accountsRouter.post('/:broker/reconnect', async (req, res) => {
  const { broker } = req.params;
  if (!isApiBrokerId(broker)) return res.status(400).json({ error: `API 연동이 없는 증권사입니다: ${broker}` });
  try {
    await invalidateBrokerTokens(broker);
    clearBrokerRevokedNotice(broker);
    res.status(204).end();
  } catch (err) {
    handleBrokerApiError(err, res);
  }
});

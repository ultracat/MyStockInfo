import { Router } from 'express';
import { kstToday } from '@ultracat/korea-broker-api/util';
import { getPlanner } from '../db/planner';
import { SecureStorageUnavailableError } from '../secureStorage';
import { checkDartKey } from '../dart/dartClient';
import { dartFilingsStatus, resetDartBackoff } from '../dart/dartFilings';
import { clearDartKey, hasDartKey, setDartKey } from '../dart/dartKey';
import { asyncRoute } from './asyncRoute';

// OpenDART 공시 — 인증키(값은 절대 돌려주지 않는다)와 내 종목의 최근 공시. 데스크톱 전용(휴대폰은 알림이 없고 이 라우트도 코어에 없다).
export const dartRouter = Router();

dartRouter.get('/filings', (_req, res) => {
  res.json({ configured: hasDartKey(), enabled: getPlanner().alerts.disclosures, ...dartFilingsStatus() });
});

dartRouter.get('/key', (_req, res) => {
  res.json({ configured: hasDartKey() });
});

dartRouter.post('/key', asyncRoute(async (req, res) => {
  const authKey = typeof req.body?.authKey === 'string' ? req.body.authKey.trim() : '';
  if (!/^[A-Za-z0-9]{40}$/.test(authKey)) {
    return res.status(400).json({ error: '인증키 형식이 올바르지 않습니다. OpenDART에서 발급받은 40자리 인증키를 그대로 붙여 넣어 주세요.' });
  }
  const check = await checkDartKey(authKey, kstToday());
  if (check === 'invalid') {
    return res.status(400).json({ error: 'OpenDART가 이 인증키를 거부했습니다. 키가 맞는지, OpenDART에서 사용할 수 있는 상태인지 확인해 주세요.' });
  }
  try {
    await setDartKey(authKey);
  } catch (err) {
    if (err instanceof SecureStorageUnavailableError) return res.status(409).json({ error: err.message });
    throw err;
  }
  resetDartBackoff();
  // 한도 초과·연결 실패는 키가 틀렸다는 뜻이 아니라 저장은 한다.
  res.json({
    configured: true,
    verified: check === 'ok',
    warning:
      check === 'limit'
        ? '오늘 조회 한도가 다 찼다고 응답했습니다. 키는 저장했고, 내일부터 확인합니다.'
        : check === 'unreachable'
          ? '지금 OpenDART에 연결하지 못해 키를 확인하지 못했습니다. 키는 저장했습니다.'
          : null,
  });
}));

dartRouter.delete('/key', (_req, res) => {
  clearDartKey();
  resetDartBackoff();
  res.json({ configured: false });
});

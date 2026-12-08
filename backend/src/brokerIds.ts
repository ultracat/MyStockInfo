// 앱이 다루는 증권사 id — 증권사 모듈(`brokers/`)이 아는 API 증권사(`ApiBrokerId`)에, CSV로만 관리하는 증권사(삼성·미래에셋)를 더한 것.
// 증권사 모듈은 이 파일을 모른다(경계: backend/brokers/tsconfig.json).
import { API_BROKER_IDS, getAdapter, invalidateBrokerTokens, type ApiBrokerId, type BrokerAdapter } from '@ultracat/korea-broker-api';

export type BrokerId = ApiBrokerId | 'samsung' | 'mirae';

/** API 연동이 있는(증권사 모듈이 아는) id인지 — 라우트가 URL에서 받은 문자열을 걸러 쓴다. */
export function isApiBrokerId(id: string): id is ApiBrokerId {
  return (API_BROKER_IDS as readonly string[]).includes(id);
}

/**
 * 증권사 모듈의 `getAdapter`는 API 증권사만 받는다 — CSV 전용(삼성·미래에셋)·알 수 없는 id는 예전과 같은
 * "지원하지 않는 증권사입니다" 오류를 던진다(라우트가 500으로 응답하던 그대로).
 */
export function getBrokerAdapter(broker: string): BrokerAdapter {
  if (!isApiBrokerId(broker)) throw new Error(`지원하지 않는 증권사입니다: ${broker}`);
  return getAdapter(broker);
}

/** 자격증명을 바꾸거나 지울 때 접속 토큰·응답 캐시를 버린다 — CSV 전용 증권사는 지울 게 없어 아무것도 안 한다. */
export function invalidateTokensFor(broker: BrokerId): void {
  if (isApiBrokerId(broker)) invalidateBrokerTokens(broker);
}

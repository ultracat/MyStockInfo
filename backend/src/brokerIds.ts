// 앱이 다루는 증권사 id — 증권사 모듈(`brokers/`)이 아는 API 증권사(`ApiBrokerId`)에, CSV로만 관리하는 증권사(삼성·미래에셋)를 더한 것.
// 증권사 모듈은 이 파일을 모른다(경계: backend/brokers/tsconfig.json).
import { clearBrokerRevokedNotice } from './brokerRevokedNotice';
import { forgetKnownAccounts } from './knownAccounts';
import { forgetHistoryRetries } from './dividendHistoryRetry';
import { bumpKeyGeneration } from './keyGeneration';
import { detachTossDividends } from './db/tossDividends';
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

/** 자격증명을 저장한 뒤 접속 토큰을 버려야 하는가 — 값이 바뀌었거나(`changed`) 토스(늘 버림: 토큰이 메모리뿐이라 다시 받는 비용이 작고,
 *  "다른 기기에서 사용 중"으로 끊긴 상태를 같은 키 재저장으로도 풀 수 있게 — 사용자 설명서). 같은 값을 다시 저장한 것뿐이면 그대로 둔다
 *  (NH는 재발급마다 계좌주에게 보안 알림, KIS·DB는 발급 빈도 제한). 데스크톱 credentials.ts와 모바일 CredentialsPort가 같은 규칙을 쓰게 여기 둔다
 *  — 지울 때(clear)는 늘 invalidateTokensFor. */
export function invalidatesTokensOnSave(broker: BrokerId, changed: boolean): boolean {
  return changed || broker === 'toss';
}

/** 자격증명을 바꾸거나 지울 때 접속 토큰·응답 캐시를 버린다(밀려남 상태도 풀리므로 "알림 한 번" 기록도, 옛 키의 계좌 목록(knownAccounts.ts)과 토스 배당 행의 계좌 순번도 함께 지운다) — CSV 전용 증권사는 지울 게 없어 아무것도 안 한다.
 *  메모리 토큰·응답 캐시는 invalidateBrokerTokens 안에서 동기로 먼저 버려진다(첫 await 전). 저장된 토큰을 지우는 remove()는
 *  플랫폼마다 다르다: 데스크톱(파일)은 동기라 이 호출 안에서 끝나고, 모바일(보안 저장소 플러그인)은 비동기라 이 함수가 돌아온 뒤에 끝난다
 *  — 기다리지 않는다(모바일 보안 저장소는 호출 순서대로 처리돼 뒤따르는 저장이 삭제를 앞지르지 않는다). 삭제가 실패해도 자격증명 저장은 막지 않고 경고만 남긴다. */
export function invalidateTokensFor(broker: BrokerId): void {
  if (!isApiBrokerId(broker)) return;
  bumpKeyGeneration(broker);
  clearBrokerRevokedNotice(broker);
  forgetKnownAccounts(broker);
  forgetHistoryRetries(broker);
  if (broker === 'toss') detachTossDividends();
  invalidateBrokerTokens(broker).catch((err: unknown) => {
    console.warn(`[credentials] ${broker} 토큰 파일 삭제 실패:`, err instanceof Error ? err.message : err);
  });
}

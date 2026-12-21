import type { BrokerDeps, CredentialProvider } from '@ultracat/korea-broker-api';
import { platform } from './platform';

// 증권사 모듈 주입(`configureBrokers`) 중 플랫폼과 무관한 부분 — 데스크톱 brokerSetup.ts와 모바일(6단계)이 같은 값을 쓰게 여기 둔다.
// 저장소(`secretStore`·`cacheStore`)만 플랫폼마다 다르다(데스크톱: 데이터 폴더 파일, 모바일: 앱 저장소). 토큰 파일 이름(`<브로커>-token.json`)은
// 증권사 모듈이 정해서 넘긴다 — 앱이 따로 정하지 않는다.

/** 자격증명은 Platform을 거친다 — 부를 때마다 platform()을 본다(설정 순서와 무관하게). */
export const platformBrokerCredentials: CredentialProvider = {
  get: (broker) => platform().credentials.get(broker),
  has: (broker) => platform().credentials.has(broker),
};

/**
 * 토스는 재발급하면 이전 토큰이 바로 죽는다 — 만료 전 401은 "다른 기기(폰 등)가 같은 키로 새로 발급"으로 보고 다시 발급하지 않는다
 * (서로 밀어내는 핑퐁 방지 — 데스크톱과 모바일이 같은 키를 쓰면 바로 이 상황이다). 라우트가 409 BROKER_TOKEN_REVOKED로 알리고,
 * 사용자가 다시 연결하면 푼다(core/routes/brokers.ts POST /accounts/:broker/reconnect).
 */
export const BROKER_TOKEN_REVOCATION: NonNullable<BrokerDeps['tokenRevocation']> = { toss: 'throw' };

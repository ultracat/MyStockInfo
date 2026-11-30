// 증권사 모듈의 공개 입구 — 앱(backend/src·electron/src)은 이 파일(`brokers/src`)과 `brokers/src/util`로만 가져온다.
// 내부 파일을 직접 가져오면 린트(eslint.config.mjs `no-restricted-imports`)가 오류로 막는다 — backend/brokers/CLAUDE.md.
// 내보내는 범위는 앱이 실제로 쓰는 것에서 시작한다(넓히는 건 필요할 때).
export * from './types';
export * from './errors';
export {
  configureBrokers,
  isBrokersConfigured,
  BrokersNotConfiguredError,
  resetBrokersConfigForTest, // 테스트 전용 — 앱 코드는 쓰지 않는다
  type BrokerDeps,
  type CredentialProvider,
  type AsyncKeyValueStore,
  type KeyValueStore,
} from './config';
export { getAdapter } from './registry';
export { CREDENTIAL_FIELDS, type CredentialFieldSpec } from './credentialFields';
export { withCache, invalidateCacheByPrefix } from './responseCache';
export { invalidateBrokerTokens } from './tokenManager';

// 증권사별 — `toss.fetchTossPrices`처럼 묶음으로도, 이름이 증권사 접두(fetchToss…·fetchKis…)라 겹치지 않으므로 평평하게도 가져올 수 있다.
export * as toss from './toss';
export * as kis from './kis';
export * as nh from './nh';
export * as kiwoom from './kiwoom';
export * as ls from './ls';
export * as db from './db';
export * as kb from './kb';
export * from './toss';
export * from './kis';
export * from './nh';
export * from './kiwoom';
export * from './ls';
export * from './db';
export * from './kb';

// 패키지의 공개 입구 — 쓰는 쪽은 이 파일(`@ultracat/korea-broker-api`)과 `@ultracat/korea-broker-api/util`로만 가져온다.
// 내부 파일을 직접 가져오면 린트(eslint.config.mjs `no-restricted-imports`)가 오류로 막는다 — 패키지 루트 CLAUDE.md.
// 내보내는 범위는 실제로 쓰이는 것에서 시작한다(넓히는 건 필요할 때).
export * from './types';
export * from './errors';
export {
  configureBrokers,
  isBrokersConfigured,
  BrokersNotConfiguredError,
  resetBrokersConfigForTest, // 테스트 전용 — 운영 코드는 쓰지 않는다
  type BrokerDeps,
  type CredentialProvider,
  type AsyncKeyValueStore,
  type KeyValueStore,
} from './config';
export { getAdapter } from './registry';
export { CREDENTIAL_FIELDS, type CredentialFieldSpec } from './credentialFields';
export { withCache, invalidateCacheByPrefix } from './responseCache';
export { invalidateBrokerTokens } from './tokenManager';
export { createEncryptedFileStore, createPlainFileStore, type EncryptedFileStoreOptions, type PlainFileStore } from './stores';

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

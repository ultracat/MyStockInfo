// 코어 입구 — 모바일 앱(6단계, Capacitor WebView)이 Vite로 번들해 앱 안에서 라우트를 부른다. 데스크톱 server.ts도 phase1Routes를 여기서 가져온다.
// ⚠ 여기서 import로 닿는 모든 파일은 node:*·electron·express·cors·adm-zip을 import하지 않고 Buffer·process·__dirname을 쓰지 않는다
// — test/coreNeutral.test.ts가 그래프를 따라가며 막는다. 노트: backend/notes/코어-분리.md
import type { RouteDef } from './http';
import { storeRoutes } from './routes/stores';
import { brokerRoutes } from './routes/brokers';
import { marketSettingsRoutes } from './routes/marketSettings';

/** 1단계 모바일 화면이 부르는 라우트 전부('/api' 아래 경로) — 등록 순서 = 일치 우선순위(데스크톱 server.ts도 이 순서로 꽂는다). */
export const phase1Routes: RouteDef[] = [...storeRoutes, ...brokerRoutes, ...marketSettingsRoutes];

export {
  setPlatform,
  platform,
  isPlatformConfigured,
  appStore,
  SecureStorageUnavailableError,
  PlatformNotConfiguredError,
  type Platform,
  type KvStore,
  type StoreOptions,
  type CredentialsPort,
  type SecretsPort,
  type SecretName,
  type StockNameEntry,
} from './platform';
export { matchRoute, validateRoutes, parseQuery, type RouteDef, type CoreRequest, type CoreReply, type CoreHandler } from './http';
export { toErrorReply, unhandledErrorReply, tokenRevokedReply } from './errors';
export { createMemoryPlatform, type MemoryPlatformOptions } from './memoryPlatform';
export { platformBrokerCredentials, BROKER_TOKEN_REVOCATION } from './brokerConfig';
// 모바일 CredentialsPort는 저장·삭제 뒤 이 규칙대로 토큰을 버린다(데스크톱 credentials.ts와 같게).
export { invalidatesTokensOnSave, invalidateTokensFor, isApiBrokerId, type BrokerId } from '../brokerIds';
// 모바일 시작(mobile/src/boot.ts)이 증권사 모듈을 직접 설정하고(데스크톱 brokerSetup.ts와 같은 값), 로그에 남기는 오류 문구를 가린다.
export { configureBrokers, isBrokersConfigured, type BrokerDeps } from '@ultracat/korea-broker-api';
export { redactText } from '@ultracat/korea-broker-api/util';

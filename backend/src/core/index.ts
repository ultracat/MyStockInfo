// 코어 입구 — 모바일 앱(6단계, Capacitor WebView)이 Vite로 번들해 앱 안에서 라우트를 부른다. 데스크톱 server.ts도 phase1Routes를 여기서 가져온다.
// ⚠ 여기서 import로 닿는 모든 파일은 node:*·electron·express·cors·adm-zip을 import하지 않고 Buffer·process·__dirname을 쓰지 않는다
// — test/coreNeutral.test.ts가 그래프를 따라가며 막는다. 노트: backend/notes/코어-분리.md
import type { RouteDef } from './http';
import { storeRoutes } from './routes/stores';
import { brokerRoutes } from './routes/brokers';
import { marketSettingsRoutes } from './routes/marketSettings';
import { watchlistRoutes } from './routes/watchlist';

/** 1단계 모바일 화면이 부르는 라우트 전부('/api' 아래 경로) — 등록 순서 = 일치 우선순위(데스크톱 server.ts도 이 순서로 꽂는다). */
export const phase1Routes: RouteDef[] = [...storeRoutes, ...brokerRoutes, ...marketSettingsRoutes, ...watchlistRoutes];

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
// 폰의 Sheets 반영(mobile/src/sheets/sheetImport.ts) — 시트 탭·헤더, 시트 행 → 가져오기 입력, 행 형식 검증, 저장소 통째 교체.
// 데스크톱 Sheets 가져오기(google/sheetsSync.ts)·CSV 가져오기(routes/*)와 같은 함수다(두 플랫폼의 검증 규칙이 갈라지지 않게).
export {
  HOLDINGS_SHEET_HEADER,
  PHONE_HOLDINGS_SHEET_HEADER,
  TRADES_SHEET_HEADER,
  DIVIDENDS_SHEET_HEADER,
  ACCOUNT_LABELS_SHEET_HEADER,
  PHONE_ACCOUNT_LABELS_SHEET_HEADER,
  SNAPSHOTS_SHEET_HEADER,
  PHONE_SNAPSHOTS_SHEET_HEADER,
  FX_MONTHLY_SHEET_HEADER,
  WATCHLIST_SHEET_HEADER,
  META_SHEET_HEADER,
  META_HOLDINGS_FETCHED_PREFIX,
  SHEET_SCHEMA_VERSION,
  SHEET_TAB_TITLES,
  type SheetTab,
} from '../google/sheetSchemas';
export { cellsToRecords, missingColumns, holdingsRowToInput, tradesRowToInput, dividendsRowToInput } from '../sheetRows';
// 휴대폰용 파일(Google 없이 PC → 폰) — 암호화 형식과 열기. 폰의 "파일에서 가져오기"(mobile/src/sheets/phoneFileImport.ts)가 쓴다.
export {
  openPhoneFile,
  sealPhoneFile,
  PhoneFileError,
  PHONE_FILE_MAX_LENGTH,
  type PhoneFileContent,
  type PhoneFileErrorCode,
} from '../phoneFile';
export { parseHoldingImportRow, parseTradeImportRow, parseDividendImportRow, type HoldingImportRow } from '../importRows';
export { KNOWN_BROKERS, BROKER_IDS } from '../knownBrokers';
export { listHoldings, replaceAllHoldings, type StoredHolding, type UpsertHoldingInput } from '../db/holdingsStore';
// 휴대폰만: 다가오는 배당이 시트의 PC 행도 세게(boot.ts), 시트의 KB 계좌번호 표기를 이 기기 KB 키의 표기에 맞추게(sheetImport.ts).
export { setUpcomingHoldingsFallback, type UpcomingHoldingsFallback } from '../upcomingDividends';
export { sameAccountNumber } from '../accountNumber';
export { getKbLinkedAccountId, isKbConfigured } from '@ultracat/korea-broker-api';
export { listTrades, replaceAllTrades, type StoredTrade, type ImportTradeInput } from '../db/tradesStore';
export { listDividends, replaceAllDividends, type DividendRecord, type NewDividendInput } from '../db/dividends';
export { listAccountLabels, replaceAllAccountLabels, type AccountLabel } from '../db/accountLabels';
export { listAccountTaxTypes, replaceAllAccountTaxTypes, type AccountTaxTypeEntry } from '../db/accountTaxTypes';
export { listSnapshots, replaceAllSnapshots, type SnapshotRecord } from '../db/portfolioSnapshots';
export { listWatchlist, replaceAllWatchlist, type WatchlistEntry } from '../db/watchlist';

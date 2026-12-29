import { App as CapacitorApp } from '@capacitor/app';
import { CapacitorHttp, Capacitor, registerPlugin } from '@capacitor/core';
import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin';
import {
  BROKER_TOKEN_REVOCATION,
  configureBrokers,
  listAccountLabels,
  phase1Routes,
  platformBrokerCredentials,
  setPlatform,
  setUpcomingHoldingsFallback,
} from '@mystock/backend/core';
import { setTransport } from '@frontend/api';
import { setHoldingsFallback } from '@frontend/allHoldings';
import { setFallbackUsdKrwRate } from '@frontend/fxLoader';
import { createInAppTransport, type TransportGuard } from './inAppTransport';
import { createLastLiveCache, EMPTY_LAST_LIVE, LAST_LIVE_FILE, withLastLiveCache, type LastLiveFile } from './lastLive/lastLiveCache';
import { createLastLiveRate, LAST_LIVE_RATE_FILE, withLastLiveRate, type LastLiveRateFile } from './lastLive/lastLiveRate';
import { wipeDeviceData } from './platform/deviceReset';
import { capacitorFileBackend, loadStores, type FileBackend, type FileStores } from './platform/fileStore';
import { createMobilePlatform } from './platform/mobilePlatform';
import { createNativeFetch } from './platform/nativeFetch';
import { deviceSecureStorage } from './platform/deviceStorage';
import type { KeychainPlugin } from './platform/iosKeychain';
import { createSecureCredentials, KEYS_UNREAD_MESSAGE, type SecureCredentials, type SecureStorage } from './platform/secureCredentials';
import { createFallbackProviders } from './sheets/fallbackProvider';
import { createSheetMonthlyAvgRoute } from './sheets/fxMonthlyRoute';
import { currentPcSource, isPcSourceValid, PHONE_FILE_STATE_FILE, readPhoneFileState } from './sheets/phoneFileImport';
import { readSheetFallback, readSheetFxMonthly, SHEET_FALLBACK_FILE, SHEET_FX_MONTHLY_FILE, SHEET_TRADES_FILE, SHEET_WATCHLIST_FILE } from './sheets/sheetImport';
import { SHEETS_STATE_FILE } from './sheets/sheetsSync';
import { sheetsSync } from './sheets/useSheetsSync';

// 앱 시작 순서 — 이 순서를 바꾸지 않는다:
//  1. 저장 파일을 모두 메모리로 읽는다(코어 저장소는 동기). 읽지 못한 파일은 그 파일만 비우고 계속한다(fileStore.ts).
//  2. setPlatform — 코어가 저장소·자격증명을 쓸 수 있게.
//  3. configureBrokers — 자격증명 포트의 set/clear가 토큰을 무효화할 때 설정된 증권사 모듈이 필요하다(화면이 부르기 전에 끝나야 한다).
//     자격증명·밀려남 정책은 데스크톱 backend/src/brokerSetup.ts와 같은 코어 상수, HTTP는 네이티브(nativeFetch.ts).
//  4. setTransport — 이때부터 화면의 api.*가 코어 라우트로 간다(월평균 환율만 시트 값 — sheets/fxMonthlyRoute.ts).
//     전송은 "마지막 조회 값 보관"으로 한 겹 감싼다(성공한 보유·실시간 환율 응답을 남김 — lastLive/).
//  5. 대체 보유 공급자 주입(마지막 조회 값·시트의 "PC 기준" 보유·환율 — sheets/fallbackProvider.ts). 그다음 main.tsx가 렌더한다.
// 노트: mobile/notes/ (6단계)

const SECRET_FILE_PREFIX = 'secret-file:';

/** 증권사 토큰 저장소(`<broker>-token.json` 등) — 보안 저장소 `secret-file:<파일 이름>`에 JSON. 깨진 값은 없는 것으로(토큰은 다시 받는다). */
function secretFileStore<T extends object>(storage: SecureStorage, fileName: string) {
  const key = SECRET_FILE_PREFIX + fileName;
  return {
    async read(): Promise<T | null> {
      const raw = await storage.get(key);
      if (raw === null) return null;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    },
    write: (value: T) => storage.set(key, JSON.stringify(value)),
    remove: () => storage.remove(key),
  };
}

/**
 * 시작 때 바꿔 끼울 수 있는 바깥 자원 — 기본은 Capacitor 플러그인. "예시 데이터로 둘러보기"(`src/demo/demoBoot.ts`)와 개발용 데모(`devDemo.ts`)가
 * 메모리 파일·보안 저장소와 네트워크 없는 fetch를 넣는다. 순서는 그대로다.
 */
export interface BootDeps {
  files: FileBackend;
  secureStorage: SecureStorage;
  brokerFetch: typeof fetch;
}

function defaultDeps(): BootDeps {
  return {
    files: capacitorFileBackend(),
    secureStorage: deviceSecureStorage(Capacitor.getPlatform(), {
      secureStorage: () => SecureStoragePlugin,
      keychain: () => registerPlugin<KeychainPlugin>('MyStockKeychain'),
    }),
    brokerFetch: createNativeFetch((opts) => CapacitorHttp.request(opts)),
  };
}

/**
 * 시작이 순서대로 부르는 코어·화면 쪽 연결 지점 — 기본은 실제 함수. 테스트(test/boot.test.ts)가 기록용으로 바꿔 끼워 위 순서와
 * 실패 경로(저장 파일·보안 저장소를 못 읽으면 아무것도 연결하지 않는다)를 고정한다. 앱 코드는 두 번째 인자를 넘기지 않는다.
 */
export interface BootWiring {
  setPlatform: typeof setPlatform;
  configureBrokers: typeof configureBrokers;
  setTransport: typeof setTransport;
  setHoldingsFallback: typeof setHoldingsFallback;
  setUpcomingHoldingsFallback: typeof setUpcomingHoldingsFallback;
  setFallbackUsdKrwRate: typeof setFallbackUsdKrwRate;
  onPause: (flush: () => void) => Promise<unknown>;
}

export const realWiring: BootWiring = {
  setPlatform,
  configureBrokers,
  setTransport,
  setHoldingsFallback,
  setUpcomingHoldingsFallback,
  setFallbackUsdKrwRate,
  onPause: (flush) => CapacitorApp.addListener('pause', flush),
};

/** 키가 있는지를 답하는 요청 — 키 목록을 못 읽은 동안에는 "없음" 대신 오류로 답한다(화면은 오류 + 다시 시도를 보인다). */
const KEY_STATUS_PATHS = new Set(['/settings/credentials', '/settings/credential-info', '/accounts']);

/**
 * 시작 때 보안 저장소 키 목록을 못 읽었으면(기기 잠금 등) 요청마다 한 번 다시 읽는다. 그래도 못 읽으면 키 상태 요청만 503으로 답한다 —
 * 나머지(로컬 기록 읽기 등)는 그대로 간다. 한 번 읽히면 그 뒤로는 아무 일도 하지 않는다.
 */
export function keyListGuard(credentials: Pick<SecureCredentials, 'ensureListed'>): TransportGuard {
  return async (method, path) => {
    if (await credentials.ensureListed()) return null;
    return method === 'GET' && KEY_STATUS_PATHS.has(path) ? { status: 503, json: { error: KEYS_UNREAD_MESSAGE } } : null;
  };
}

/** 지금 실행의 파일 저장소 — 설정의 "이 기기 데이터 초기화"와 안내 배너가 쓴다. 시작이 저장소 읽기 전에 실패했으면 `stores`는 null. */
let session: { files: FileBackend; stores: FileStores | null } | null = null;

export function bootStores(): FileStores | null {
  return session?.stores ?? null;
}

/**
 * 이 기기의 데이터 파일을 지운다(키·Google 로그인·시트 연결은 그대로 — platform/deviceReset.ts). 지우지 못하면 던진다.
 * 던질 때는 저장소를 원래대로 돌려 놓는다(fileStore.ts thaw) — 앱을 계속 써도 저장이 파일에 남는다.
 * 그 뒤 메모리의 값은 지운 파일과 어긋나므로, 부른 쪽이 앱을 다시 시작한다(설정: 화면 다시 불러오기, 시작 실패 화면: boot() 다시).
 */
export async function resetDeviceData(): Promise<void> {
  const files = session?.files ?? capacitorFileBackend();
  await session?.stores?.freeze();
  try {
    await wipeDeviceData(files);
  } catch (err) {
    await session?.stores?.thaw();
    throw err;
  }
}

export async function boot(deps: BootDeps = defaultDeps(), wiring: BootWiring = realWiring): Promise<void> {
  session = { files: deps.files, stores: null };
  const stores = await loadStores(deps.files);
  session.stores = stores;
  // PC 데이터의 출처와 값 — 화면이 그리는 중에 처음 읽는 파일들이라, 깨졌으면 여기서 미리 격리해 첫 화면부터 알린다(StoreRecoveryNotice.tsx).
  stores.store(SHEETS_STATE_FILE, null);
  stores.store(PHONE_FILE_STATE_FILE, null);
  stores.store(SHEET_FALLBACK_FILE, null, { onCorrupt: 'reset' });
  stores.store(SHEET_FX_MONTHLY_FILE, null, { onCorrupt: 'reset' });
  stores.store(SHEET_TRADES_FILE, null, { onCorrupt: 'reset' });
  stores.store(SHEET_WATCHLIST_FILE, null, { onCorrupt: 'reset' });
  const storage = deps.secureStorage;
  const credentials = await createSecureCredentials(storage);
  wiring.setPlatform(createMobilePlatform({ stores, credentials }));

  wiring.configureBrokers({
    credentials: platformBrokerCredentials,
    secretStore: <T extends object>(fileName: string) => secretFileStore<T>(storage, fileName),
    cacheStore: <T,>(fileName: string, initial: T) => stores.store<T>(fileName, initial, { onCorrupt: 'reset' }),
    tokenRevocation: BROKER_TOKEN_REVOCATION,
    fetch: deps.brokerFetch,
  });

  // "PC 기준" 값의 출처 — 연결된 시트와 가져온 파일 중 나중에 반영한 쪽(sheets/phoneFileImport.ts currentPcSource).
  const pcSource = () => currentPcSource(sheetsSync().getState(), readPhoneFileState());
  // 대체 보유·월평균 환율은 파일마다 적힌 자기 출처로 본다(그 탭만 건너뛴 회차에는 마지막 출처와 다르다).
  const isValidSource = (id: string | undefined) => isPcSourceValid(id, sheetsSync().getState(), readPhoneFileState());
  // 월평균 환율은 PC가 시트로 보낸 값(폰에는 한국수출입은행 키가 없다) — 코어 라우트보다 앞에 둔다(첫 일치).
  const monthlyAvgRoute = createSheetMonthlyAvgRoute({ read: readSheetFxMonthly, isValidSource });
  // 마지막 조회 값 보관 — 지나가는 보유 응답을 데이터 폴더에 남기고, 키를 바꾸거나 지우면 그 증권사 값을 지운다(lastLive/lastLiveCache.ts).
  // 다시 받으면 되는 값이라 파일이 깨지면 비우고 계속한다('reset' — 안내 배너에도 넣지 않는다).
  const lastLive = createLastLiveCache(stores.store<LastLiveFile>(LAST_LIVE_FILE, EMPTY_LAST_LIVE, { onCorrupt: 'reset' }));
  // 실시간 환율도 같은 식으로(lastLive/lastLiveRate.ts).
  const lastRate = createLastLiveRate(stores.store<LastLiveRateFile | null>(LAST_LIVE_RATE_FILE, null, { onCorrupt: 'reset' }));
  const inApp = createInAppTransport([monthlyAvgRoute, ...phase1Routes], keyListGuard(credentials));
  wiring.setTransport(withLastLiveRate(withLastLiveCache(inApp, lastLive), lastRate));

  const fallback = createFallbackProviders({
    readFallback: readSheetFallback,
    isValidSource,
    readState: pcSource,
    readLabels: listAccountLabels,
    readLastLive: lastLive.read,
    readLastRate: lastRate.read,
  });
  wiring.setHoldingsFallback(fallback.holdings);
  wiring.setUpcomingHoldingsFallback(fallback.upcoming); // 다가오는 배당도 같은 PC 행을 센다
  wiring.setFallbackUsdKrwRate(fallback.usdKrwRate);

  // 백그라운드로 가면 대기 중인 파일 쓰기를 끝낸다 — 그 뒤 시스템이 앱을 끝내도 마지막 값이 남게. 실패는 fileStore가 기록한다.
  // 등록 실패는 오류 종류만 남긴다(앱은 그대로 — 쓰기는 다음 쓰기 때 flush된다).
  wiring.onPause(() => {
    void stores.flush();
  }).catch((err: unknown) => {
    console.error('[mobile] pause 리스너 등록 실패:', err instanceof Error ? err.name : typeof err);
  });
}

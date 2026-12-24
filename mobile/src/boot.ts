import { App as CapacitorApp } from '@capacitor/app';
import { CapacitorHttp, Capacitor, registerPlugin } from '@capacitor/core';
import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin';
import {
  BROKER_TOKEN_REVOCATION,
  configureBrokers,
  phase1Routes,
  platformBrokerCredentials,
  setPlatform,
} from '@mystock/backend/core';
import { setTransport } from '@frontend/api';
import { setHoldingsFallback } from '@frontend/allHoldings';
import { setFallbackUsdKrwRate } from '@frontend/fxLoader';
import { createInAppTransport } from './inAppTransport';
import { capacitorFileBackend, loadStores, type FileBackend } from './platform/fileStore';
import { createMobilePlatform } from './platform/mobilePlatform';
import { createNativeFetch } from './platform/nativeFetch';
import { deviceSecureStorage } from './platform/deviceStorage';
import type { KeychainPlugin } from './platform/iosKeychain';
import { createSecureCredentials, type SecureStorage } from './platform/secureCredentials';
import { createFallbackProviders } from './sheets/fallbackProvider';
import { createSheetMonthlyAvgRoute } from './sheets/fxMonthlyRoute';
import { readSheetFallback, readSheetFxMonthly } from './sheets/sheetImport';
import { sheetsSync } from './sheets/useSheetsSync';

// 앱 시작 순서 — 이 순서를 바꾸지 않는다:
//  1. 저장 파일을 모두 메모리로 읽는다(코어 저장소는 동기).
//  2. setPlatform — 코어가 저장소·자격증명을 쓸 수 있게.
//  3. configureBrokers — 자격증명 포트의 set/clear가 토큰을 무효화할 때 설정된 증권사 모듈이 필요하다(화면이 부르기 전에 끝나야 한다).
//     자격증명·밀려남 정책은 데스크톱 backend/src/brokerSetup.ts와 같은 코어 상수, HTTP는 네이티브(nativeFetch.ts).
//  4. setTransport — 이때부터 화면의 api.*가 코어 라우트로 간다(월평균 환율만 시트 값 — sheets/fxMonthlyRoute.ts).
//  5. "PC 기준" 공급자 주입(시트의 대체 보유·환율 — sheets/fallbackProvider.ts). 그다음 main.tsx가 렌더한다.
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
 * 시작 때 바꿔 끼울 수 있는 바깥 자원 — 기본은 Capacitor 플러그인. 개발용 데모(`src/demo/`, `?demo=1`, dev 서버에서만)가 메모리 파일·보안 저장소와
 * 네트워크 없는 fetch를 넣는다. 순서는 그대로다.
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
  setFallbackUsdKrwRate: typeof setFallbackUsdKrwRate;
  onPause: (flush: () => void) => Promise<unknown>;
}

const realWiring: BootWiring = {
  setPlatform,
  configureBrokers,
  setTransport,
  setHoldingsFallback,
  setFallbackUsdKrwRate,
  onPause: (flush) => CapacitorApp.addListener('pause', flush),
};

export async function boot(deps: BootDeps = defaultDeps(), wiring: BootWiring = realWiring): Promise<void> {
  const stores = await loadStores(deps.files);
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

  // 월평균 환율은 PC가 시트로 보낸 값(폰에는 한국수출입은행 키가 없다) — 코어 라우트보다 앞에 둔다(첫 일치).
  const monthlyAvgRoute = createSheetMonthlyAvgRoute({ read: readSheetFxMonthly, spreadsheetId: () => sheetsSync().getState().spreadsheetId });
  wiring.setTransport(createInAppTransport([monthlyAvgRoute, ...phase1Routes]));

  const fallback = createFallbackProviders({ readFallback: readSheetFallback, readState: () => sheetsSync().getState() });
  wiring.setHoldingsFallback(fallback.holdings);
  wiring.setFallbackUsdKrwRate(fallback.usdKrwRate);

  // 백그라운드로 가면 대기 중인 파일 쓰기를 끝낸다 — 그 뒤 시스템이 앱을 끝내도 마지막 값이 남게. 실패는 fileStore가 기록한다.
  // 등록 실패는 오류 종류만 남긴다(앱은 그대로 — 쓰기는 다음 쓰기 때 flush된다).
  wiring.onPause(() => {
    void stores.flush();
  }).catch((err: unknown) => {
    console.error('[mobile] pause 리스너 등록 실패:', err instanceof Error ? err.name : typeof err);
  });
}

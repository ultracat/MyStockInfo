import type { CredentialsPort, Platform, StockNameEntry } from '@mystock/backend/core';
import type { FileStores } from './fileStore';

// 모바일 Platform — 코어가 쓰는 저장소·종목명 캐시·자격증명·비밀값·알림을 앱 안 구현으로 잇는다(데스크톱: backend/src/desktopPlatform.ts).
//  - 저장소: fileStore.ts(메모리 + 파일 쓰기 큐).
//  - 종목명 캐시: 저장소 `stockNames.json`(종목 코드 → 항목) — 다시 받으면 되는 캐시라 손상되면 'reset'.
//  - 비밀값: 지금 이름은 수출입은행 키뿐인데 모바일에서는 입력받지 않는다(설계 5-1 — 환율은 토스 키가 있으면 토스) → 늘 없음.
//  - 알림: 1단계는 화면 배너로 충분하다 — 아무것도 하지 않는다.
// 노트: mobile/notes/ (6단계)

export const STOCK_NAMES_FILE = 'stockNames.json';

export interface MobilePlatformDeps {
  stores: FileStores;
  credentials: CredentialsPort;
}

export function createMobilePlatform(deps: MobilePlatformDeps): Platform {
  const { stores } = deps;
  const stockNames = () => stores.store<Record<string, StockNameEntry>>(STOCK_NAMES_FILE, {}, { onCorrupt: 'reset' });
  return {
    store: (fileName, initial, opts) => stores.store(fileName, initial, opts),
    stockNames: {
      get: (symbol) => {
        const all = stockNames().read();
        return Object.hasOwn(all, symbol) ? all[symbol] : null;
      },
      put: (entry) => void stockNames().update((all) => ({ ...all, [entry.symbol]: entry })),
    },
    credentials: deps.credentials,
    secrets: {
      get: async () => null,
      set: async () => {
        throw new Error('모바일에서는 이 값을 저장하지 않습니다.');
      },
    },
    notify: () => {},
  };
}

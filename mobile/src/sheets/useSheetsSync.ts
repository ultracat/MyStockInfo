import { useSyncExternalStore } from 'react';
import { CapacitorHttp } from '@capacitor/core';
import { getKbLinkedAccountId, isKbConfigured } from '@mystock/backend/core';
import { resetAllHoldingsCache } from '@frontend/allHoldings';
import { markDataChanged } from '@frontend/pageActivity';
import { bootStores } from '../boot';
import { disconnectGoogle, getSheetsAccessToken, invalidateSheetsToken } from '../platform/googleAuth';
import { createNativeFetch } from '../platform/nativeFetch';
import { emitSheetApplied } from './sheetEvents';
import { readPhoneFileState } from './phoneFileImport';
import { applySheetSnapshot } from './sheetImport';
import { readSheet } from './sheetsClient';
import { createSheetsSync, type SheetsSync, type SheetsSyncDeps, type SheetsSyncState } from './sheetsSync';

// 앱 하나에 하나 — 셸(시작·재개 자동 읽기)과 설정 Google 카드가 같은 상태를 본다. 저장소를 쓰므로 boot() 뒤에만 부른다(처음 쓸 때 만든다).

let instance: SheetsSync | null = null;
let readOverride: SheetsSyncDeps['read'] | null = null;

/**
 * `src/demo/`만 — 시트 읽기를 바꾼다(Google 권한·네트워크 없이). 처음 쓰기 전에 부른다.
 * 예시 모드(demoBoot.ts)는 늘 실패하는 읽기를(시트를 읽을 일이 없다), 개발용 데모(devDemo.ts)는 가짜 시트를 넣는다. null이면 원래 읽기로 되돌린다.
 */
export function setSheetReadOverride(read: SheetsSyncDeps['read'] | null): void {
  readOverride = read;
}

/** 이 기기 KB 키에 적어 둔 계좌번호(없으면 null) — 시트·파일의 KB 계좌번호 표기를 여기에 맞춘다(sheetImport.ts `ApplyOptions.kbAccountId`). */
export async function deviceKbAccountId(): Promise<string | null> {
  return isKbConfigured() ? await getKbLinkedAccountId() : null;
}

/** PC 데이터(시트·파일)를 반영한 뒤 — 숨은 화면은 다음에 보일 때, 보이는 화면은 바로 다시 읽게 하고 보유 캐시를 비운다. */
export function notifyPcDataApplied(): void {
  resetAllHoldingsCache();
  markDataChanged();
  emitSheetApplied();
}

export function sheetsSync(): SheetsSync {
  if (!instance) {
    const fetch = createNativeFetch((o) => CapacitorHttp.request(o));
    instance = createSheetsSync({
      // 부를 때마다 본다 — 예시 시작이 실패해 실제 시작으로 넘어가면 바꿔 둔 읽기를 되돌린다(demoBoot.ts bootOrDemo).
      read: (id, opts) =>
        readOverride
          ? readOverride(id, opts)
          : readSheet(id, { fetch, getToken: getSheetsAccessToken, invalidateToken: invalidateSheetsToken }, { interactive: opts.interactive }),
      apply: applySheetSnapshot,
      kbAccountId: deviceKbAccountId,
      recoveredCount: () => bootStores()?.recovered().length ?? 0,
      fileImport: readPhoneFileState,
      signOut: disconnectGoogle,
      // 숨은 화면은 markDataChanged로 다음에 보일 때, 보이는 화면은 emitSheetApplied로 바로(useSheetApplied.ts). PC 행이 바뀌었으니 보유 캐시도 비운다.
      onApplied: notifyPcDataApplied,
    });
  }
  return instance;
}

export function useSheetsSync(): SheetsSyncState {
  const s = sheetsSync();
  return useSyncExternalStore(s.subscribe, s.getState);
}

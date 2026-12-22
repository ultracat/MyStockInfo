import { useSyncExternalStore } from 'react';
import { CapacitorHttp } from '@capacitor/core';
import { markDataChanged } from '@frontend/pageActivity';
import { getSheetsAccessToken, invalidateSheetsToken } from '../platform/googleAuth';
import { createNativeFetch } from '../platform/nativeFetch';
import { applySheetSnapshot } from './sheetImport';
import { readSheet } from './sheetsClient';
import { createSheetsSync, type SheetsSync, type SheetsSyncState } from './sheetsSync';

// 앱 하나에 하나 — 셸(시작·재개 자동 읽기)과 설정 Google 카드가 같은 상태를 본다. 저장소를 쓰므로 boot() 뒤에만 부른다(처음 쓸 때 만든다).

let instance: SheetsSync | null = null;

export function sheetsSync(): SheetsSync {
  if (!instance) {
    const fetch = createNativeFetch((o) => CapacitorHttp.request(o));
    instance = createSheetsSync({
      read: (id, { interactive }) =>
        readSheet(id, { fetch, getToken: getSheetsAccessToken, invalidateToken: invalidateSheetsToken }, { interactive }),
      apply: applySheetSnapshot,
      invalidateToken: invalidateSheetsToken,
      onApplied: markDataChanged,
    });
  }
  return instance;
}

export function useSheetsSync(): SheetsSyncState {
  const s = sheetsSync();
  return useSyncExternalStore(s.subscribe, s.getState);
}

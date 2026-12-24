import { useState, useSyncExternalStore } from 'react';
import { bootStores } from './boot';
import { useSheetsSync } from './sheets/useSheetsSync';
import { currentPcSource, FILE_SOURCE_ID, readPhoneFileState } from './sheets/phoneFileImport';
import { filesToReport, storeRecoveryText } from './view/recovery';

// 읽지 못해 비운 저장소 알림 — 손상됐거나 읽을 수 없는 파일은 그 파일만 격리하고 빈 값으로 시작한다(platform/fileStore.ts).
// 조용히 비우지 않고 셸 위쪽에 한 번 알린다([닫기]로 지운다 — 그 뒤 새로 비운 파일이 생기면 다시 보인다). 다음 실행에는 보이지 않는다.

const NONE: readonly string[] = [];
const noop = () => () => {};

export function StoreRecoveryNotice() {
  const stores = bootStores();
  const recovered = useSyncExternalStore(stores ? stores.onRecovered : noop, stores ? stores.recovered : () => NONE);
  const caches = useSyncExternalStore(stores ? stores.onRecovered : noop, stores ? stores.recoveredCaches : () => NONE);
  const sheet = useSheetsSync();
  const source = { sheetConnected: sheet.spreadsheetId !== null, fromFile: currentPcSource(sheet, readPhoneFileState()).spreadsheetId === FILE_SOURCE_ID };
  const files = filesToReport(recovered, caches, source.fromFile);
  const [dismissed, setDismissed] = useState(0);

  const text = files.length > dismissed ? storeRecoveryText(files, source) : null;
  if (!text) return null;
  return (
    <div className="notice m-store-notice" role="alert">
      <span>{text}</span>
      <button type="button" className="ghost" onClick={() => setDismissed(files.length)}>
        닫기
      </button>
    </div>
  );
}

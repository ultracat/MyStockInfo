import { listTrades, type StoredTrade } from '@mystock/backend/core';
import { readSheetTrades } from './sheetImport';

// 매매내역 화면이 읽는 매매 — PC가 내보낸 것만이다(폰은 증권사에 매매를 묻지 않는다: 코어 라우트에 없다). CSV 증권사는 trades.json,
// API 증권사는 sheetTrades.json(sheetImport.ts). 두 파일은 증권사가 겹치지 않는다. 읽기만 하므로 저장소 값을 복사하지 않고 넘긴다.

export interface PcTrades {
  trades: StoredTrade[];
  /** PC가 내보낸 시각 — 이 앱 버전으로 가져온 적이 없으면 null. */
  exportedAt: string | null;
  dropped: number;
}

export function readPcTrades(): PcTrades {
  const sheet = readSheetTrades();
  return { trades: [...listTrades(), ...(sheet?.trades ?? [])], exportedAt: sheet?.exportedAt ?? null, dropped: sheet?.dropped ?? 0 };
}

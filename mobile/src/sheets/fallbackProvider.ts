import type { HoldingsFallbackProvider } from '@frontend/allHoldings';
import type { FallbackUsdKrwRateProvider } from '@frontend/fxLoader';
import type { BrokerId, StoredHolding } from '@frontend/types';
import type { SheetFallback } from './sheetImport';

// "PC 기준" 공급자(4단계 계획 작업 5) — 시트에서 받아 둔 API 증권사 보유(sheetFallback.json)와 PC 환율(googleSheets.json의 Meta usdKrwRate)을
// 화면 공용 코드(@frontend/allHoldings·fxLoader)에 주입한다(boot.ts). 언제 부를지(키 없음·증권사 전체 실패)는 공용 코드가 정한다.
// 시트 연결을 해제했으면(ID 없음) 둘 다 쓰지 않고, PC 행은 지금 연결된 시트에서 받은 것만 쓴다 — 파일은 남겨 두고 무시만 한다(다시 연결하면 다음 가져오기가 덮어쓴다).
//
// 마지막 조회 값(lastLive/lastLiveCache.ts — 이 기기가 그 증권사에서 마지막으로 직접 받아 남겨 둔 행)도 여기서 고른다. 우선순위:
//   실시간(공용 코드가 받았으면 여기를 부르지 않는다) > 마지막 조회 값(PC가 내보낸 것보다 새로울 때) > PC 기준.
//  - 'failed'(키는 있는데 그 증권사 전체 실패)일 때만 마지막 조회 값을 쓴다. 'no-key'는 늘 PC 기준(키를 지우면 보관한 값도 지운다).
//  - 시트가 연결돼 있지 않아도 마지막 조회 값은 쓴다(이 기능의 주된 쓰임 — Sheets 없이 밖에서 토스를 볼 때).
//  - 둘 중 하나만 돌려주므로 한 증권사의 마지막 조회 행과 PC 행이 합계에 같이 들어가지 않는다.
//  - 마지막 조회 값이 더 새롭고 그때 보유가 없었으면(빈 행) PC 행으로 내려가지 않는다 — 더 옛 값을 보이는 것이라서(공용 코드가 "없음"으로 본다).
// 노트: mobile/notes/모바일-골격.md "PC 기준 대체"·"마지막 조회 값 보관"

export interface FallbackSources {
  /** sheetFallback.json(없으면 null). */
  readFallback(): SheetFallback | null;
  /** 시트 연결 상태 — ID와 마지막 가져오기의 Meta. */
  readState(): { spreadsheetId: string | null; exportedAt: string | null; usdKrwRate: number | null };
  /** 그 증권사의 마지막 조회 값(없으면 null) — 주지 않으면 PC 기준만 쓴다. */
  readLastLive?(broker: BrokerId): { fetchedAt: string; rows: StoredHolding[] } | null;
}

export function createFallbackProviders(src: FallbackSources): {
  holdings: HoldingsFallbackProvider;
  usdKrwRate: FallbackUsdKrwRateProvider;
} {
  const pcRows = (broker: BrokerId): { exportedAt: string; rows: StoredHolding[] } | null => {
    const id = src.readState().spreadsheetId;
    if (!id) return null;
    const fb = src.readFallback();
    // 지금 연결된 시트에서 받은 행만 — 다른 시트로 바꿨거나 ID가 없는 옛 파일이면 다음 가져오기가 덮어쓸 때까지 쓰지 않는다.
    if (!fb?.exportedAt || !Array.isArray(fb.holdings) || fb.spreadsheetId !== id) return null;
    const rows = fb.holdings.filter((h) => h.broker === broker) as StoredHolding[];
    return rows.length > 0 ? { exportedAt: fb.exportedAt, rows } : null;
  };
  return {
    holdings: (broker, reason) => {
      const pc = pcRows(broker);
      if (reason !== 'failed') return pc;
      const last = src.readLastLive?.(broker) ?? null;
      if (!last) return pc;
      // PC가 내보낸 시각을 읽을 수 없으면(NaN) 비교가 거짓이라 마지막 조회 값을 쓴다 — 시각을 아는 쪽.
      if (pc && new Date(pc.exportedAt).getTime() >= new Date(last.fetchedAt).getTime()) return pc;
      return { exportedAt: last.fetchedAt, rows: last.rows, source: 'last-live' };
    },
    usdKrwRate: () => {
      const s = src.readState();
      if (!s.spreadsheetId || !s.exportedAt) return null;
      const rate = s.usdKrwRate;
      return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? { rate, exportedAt: s.exportedAt } : null;
    },
  };
}

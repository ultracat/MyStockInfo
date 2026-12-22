import type { HoldingsFallbackProvider } from '@frontend/allHoldings';
import type { FallbackUsdKrwRateProvider } from '@frontend/fxLoader';
import type { StoredHolding } from '@frontend/types';
import type { SheetFallback } from './sheetImport';

// "PC 기준" 공급자(4단계 계획 작업 5) — 시트에서 받아 둔 API 증권사 보유(sheetFallback.json)와 PC 환율(googleSheets.json의 Meta usdKrwRate)을
// 화면 공용 코드(@frontend/allHoldings·fxLoader)에 주입한다(boot.ts). 언제 부를지(키 없음·증권사 전체 실패)는 공용 코드가 정한다.
// 시트 연결을 해제했으면(ID 없음) 둘 다 쓰지 않고, PC 행은 지금 연결된 시트에서 받은 것만 쓴다 — 파일은 남겨 두고 무시만 한다(다시 연결하면 다음 가져오기가 덮어쓴다).
// 노트: mobile/notes/모바일-골격.md "PC 기준 대체"

export interface FallbackSources {
  /** sheetFallback.json(없으면 null). */
  readFallback(): SheetFallback | null;
  /** 시트 연결 상태 — ID와 마지막 가져오기의 Meta. */
  readState(): { spreadsheetId: string | null; exportedAt: string | null; usdKrwRate: number | null };
}

export function createFallbackProviders(src: FallbackSources): {
  holdings: HoldingsFallbackProvider;
  usdKrwRate: FallbackUsdKrwRateProvider;
} {
  return {
    holdings: (broker) => {
      const id = src.readState().spreadsheetId;
      if (!id) return null;
      const fb = src.readFallback();
      // 지금 연결된 시트에서 받은 행만 — 다른 시트로 바꿨거나 ID가 없는 옛 파일이면 다음 가져오기가 덮어쓸 때까지 쓰지 않는다.
      if (!fb?.exportedAt || !Array.isArray(fb.holdings) || fb.spreadsheetId !== id) return null;
      const rows = fb.holdings.filter((h) => h.broker === broker) as StoredHolding[];
      return rows.length > 0 ? { exportedAt: fb.exportedAt, rows } : null;
    },
    usdKrwRate: () => {
      const s = src.readState();
      if (!s.spreadsheetId || !s.exportedAt) return null;
      const rate = s.usdKrwRate;
      return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? { rate, exportedAt: s.exportedAt } : null;
    },
  };
}

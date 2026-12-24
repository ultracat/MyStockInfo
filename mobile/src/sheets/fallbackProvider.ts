import type { HoldingsFallbackProvider } from '@frontend/allHoldings';
import type { FallbackUsdKrwRateProvider } from '@frontend/fxLoader';
import type { AccountLabel, StoredHolding } from '@frontend/types';
import type { UpcomingHoldingsFallback } from '@mystock/backend/core';
import type { SheetFallback } from './sheetImport';

// "PC 기준" 공급자(4단계 계획 작업 5) — 시트에서 받아 둔 API 증권사 보유(sheetFallback.json)와 PC 환율(googleSheets.json의 Meta usdKrwRate)을
// 화면 공용 코드(@frontend/allHoldings·fxLoader)에 주입한다(boot.ts). 언제 부를지(키 없음·증권사 전체 실패)는 공용 코드가 정한다.
// 시트 연결을 해제했으면(ID 없음) 둘 다 쓰지 않고, PC 행은 지금 연결된 시트에서 받은 것만 쓴다 — 파일은 남겨 두고 무시만 한다(다시 연결하면 다음 가져오기가 덮어쓴다).
// PC 행의 계좌 id는 시트의 표시용 계좌번호(토스 "123-45-678901")인데 배당 기록·계좌 별칭·세금 유형은 내부 id(토스 accountSeq "1")로 붙는다 —
// 그대로 넘기면 "배당 포함 손익"에서 그 증권사 배당이 통째로 빠지고 별칭도 안 붙는다(2026-12-24). 그래서 넘길 때 별칭(`accountNumber` → `accountId`)으로
// 내부 id로 되돌린다(`toInternalAccountIds` — 배당 기록의 `resolveDividendAccountId`와 같은 규칙). 같은 행을 다가오는 배당(코어 `upcoming`)에도 준다.
// 노트: mobile/notes/모바일-골격.md "PC 기준 대체"

export interface FallbackSources {
  /** sheetFallback.json(없으면 null). */
  readFallback(): SheetFallback | null;
  /** 시트 연결 상태 — ID와 마지막 가져오기의 Meta. */
  readState(): { spreadsheetId: string | null; exportedAt: string | null; usdKrwRate: number | null };
  /** 계좌 별칭(시트 AccountLabels에서 받은 것 — 토스 표시 번호 → accountSeq의 유일한 출처). */
  readLabels(): AccountLabel[];
}

/** PC 행의 표시용 계좌번호를 별칭의 내부 계좌 id로 되돌린다 — 맞는 별칭이 없으면 그대로(그 계좌는 배당·별칭이 붙지 않을 뿐 합계는 맞다). */
export function toInternalAccountIds<T extends { broker: string; accountId: string }>(rows: T[], labels: AccountLabel[]): T[] {
  const byNumber = new Map<string, string>();
  for (const l of labels) if (l.accountNumber) byNumber.set(`${l.broker}|${l.accountNumber}`, l.accountId);
  if (byNumber.size === 0) return rows;
  return rows.map((r) => {
    const id = byNumber.get(`${r.broker}|${r.accountId}`);
    return id !== undefined && id !== r.accountId ? { ...r, accountId: id } : r;
  });
}

export function createFallbackProviders(src: FallbackSources): {
  holdings: HoldingsFallbackProvider;
  usdKrwRate: FallbackUsdKrwRateProvider;
  /** 다가오는 배당(코어 upcomingDividends.ts `setUpcomingHoldingsFallback`)용 — 화면과 같은 PC 행. */
  upcoming: UpcomingHoldingsFallback;
} {
  const pcRows = (broker: string): { exportedAt: string; rows: SheetFallback['holdings'] } | null => {
    const id = src.readState().spreadsheetId;
    if (!id) return null;
    const fb = src.readFallback();
    // 지금 연결된 시트에서 받은 행만 — 다른 시트로 바꿨거나 ID가 없는 옛 파일이면 다음 가져오기가 덮어쓸 때까지 쓰지 않는다.
    if (!fb?.exportedAt || !Array.isArray(fb.holdings) || fb.spreadsheetId !== id) return null;
    const rows = fb.holdings.filter((h) => h.broker === broker);
    return rows.length > 0 ? { exportedAt: fb.exportedAt, rows: toInternalAccountIds(rows, src.readLabels()) } : null;
  };
  return {
    holdings: (broker) => {
      const pc = pcRows(broker);
      return pc ? { exportedAt: pc.exportedAt, rows: pc.rows as StoredHolding[] } : null;
    },
    upcoming: (broker) => {
      const pc = pcRows(broker);
      return pc ? { asOf: pc.exportedAt, rows: pc.rows } : null;
    },
    usdKrwRate: () => {
      const s = src.readState();
      if (!s.spreadsheetId || !s.exportedAt) return null;
      const rate = s.usdKrwRate;
      return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? { rate, exportedAt: s.exportedAt } : null;
    },
  };
}

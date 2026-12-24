import type { HoldingsFallback, HoldingsFallbackReason } from '../allHoldings';
import type { FallbackSource } from '../lastLive';
import type { BrokerId, StoredHolding } from '../types';

// 보유 화면(useHoldings.ts)의 대체 보유 상태 — 순수 함수. 출처(`source`)를 필수 칸으로 둬서, 상태를 옮기는 곳에서 빠지면 타입 검사가 잡는다
// (빠지면 "마지막 조회" 값이 "PC 기준 · … 내보냄"으로 보였다, 2026-12-25). 데스크톱은 대체 보유가 없어 쓰지 않는다.

/** 지금 대체 보유로 보이는 증권사와 그 행. */
export interface ActiveFallback {
  broker: BrokerId;
  /** PC가 내보낸 시각, `source`가 'last-live'면 이 기기가 마지막으로 조회한 시각. */
  exportedAt: string;
  rows: StoredHolding[];
  source: FallbackSource;
  reason: HoldingsFallbackReason;
  /** 'failed'일 때 실시간 조회 오류 문구(허용 IP 안내용). */
  error: string | null;
}

export type FallbackView = Pick<ActiveFallback, 'exportedAt' | 'source' | 'reason' | 'error'>;

/** 화면에 넘기는 값 — 지금 고른 증권사의 대체 보유일 때만. */
export function fallbackView(fb: ActiveFallback | null, selected: BrokerId | null): FallbackView | null {
  return fb && fb.broker === selected ? { exportedAt: fb.exportedAt, source: fb.source, reason: fb.reason, error: fb.error } : null;
}

/** 공급자에게 다시 물은 값으로 — 시각·행·출처를 함께 바꾼다(이유·오류는 그대로). */
export function refreshedFallback(fb: ActiveFallback, fresh: HoldingsFallback): ActiveFallback {
  return { ...fb, exportedAt: fresh.exportedAt, rows: fresh.rows, source: fresh.source };
}

/** 새로고침했지만 아직 실시간이 아닐 때의 안내. */
export function stillFallbackNotice(source: FallbackSource): string {
  return `아직 실시간으로 받지 못해 ${source === 'last-live' ? '마지막 조회' : 'PC 기준'} 값을 보여 줍니다.`;
}

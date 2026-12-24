import { api } from './api';
import { pickLiveRate } from './fx';
import type { FallbackSource } from './lastLive';

/**
 * 실시간 환율이 없을 때 쓸 대체 환율 — 휴대폰이 시트 Meta·파일에서 받은 PC 환율과 그 내보낸 시각, 또는 이 기기가 마지막으로 받은 실시간
 * 환율(`source: 'last-live'`, `exportedAt`은 받은 시각). 무엇을 줄지는 공급자가 정한다. 데스크톱은 주입하지 않는다.
 */
export type FallbackUsdKrwRateProvider = () => { rate: number; exportedAt: string; source?: 'last-live' } | null;

/** 화면에 쓴 환율이 대체 환율일 때 그 시각과 출처(표시용). */
export interface FxFallback {
  at: string;
  source: FallbackSource;
}

export interface UsdKrwRates {
  manual: number | null;
  live: number | null;
  /** `live`가 대체 환율이면 그 시각·출처, 실시간이거나 없으면 null. */
  liveFallback: FxFallback | null;
}

let fallbackRate: FallbackUsdKrwRateProvider | null = null;

/** 대체 환율 공급자 주입(휴대폰 boot.ts) — null이면 끈다. */
export function setFallbackUsdKrwRate(provider: FallbackUsdKrwRateProvider | null): void {
  fallbackRate = provider;
}

/** 수동 환율과 실시간 환율을 **동시에** 받는다(예전엔 화면마다 수동 → 실시간 순으로 차례로 기다렸다). 실패는 null — 이 함수는
 *  던지지 않는다. 고르는 규칙은 fx.ts의 effectiveRate.
 *  실시간이 없고 대체 환율 공급자(휴대폰)가 값을 주면 `live`에 그 값을, `liveFallback`에 그 시각·출처를 넣는다 — 화면은 수동 환율이
 *  없을 때만 "PC 기준"·"마지막 조회" 환율로 표시한다. 공급자가 없으면 `liveFallback`은 늘 null(예전과 같다). */
export async function loadUsdKrwRates(
  opts?: { forceRefresh?: boolean }
): Promise<UsdKrwRates> {
  const [fx, liveRes] = await Promise.all([
    api.getFxRate().catch(() => ({ usdKrwRate: null })),
    api.getUsdKrwRate(opts).catch(() => ({ rate: null })),
  ]);
  const manual = fx.usdKrwRate ?? null;
  const live = pickLiveRate(liveRes);
  if (live === null && fallbackRate) {
    const fb = fallbackRate();
    if (fb && Number.isFinite(fb.rate) && fb.rate > 0) return { manual, live: fb.rate, liveFallback: { at: fb.exportedAt, source: fb.source } };
  }
  return { manual, live, liveFallback: null };
}

/** 화면에 대체 환율("PC 기준"·"마지막 조회")이라고 보일지 — 수동 환율이 있으면 그게 쓰이므로 아니다. */
export function fxFallbackOf(rates: Pick<UsdKrwRates, 'manual' | 'liveFallback'>): FxFallback | null {
  return rates.manual !== null && rates.manual > 0 ? null : rates.liveFallback;
}

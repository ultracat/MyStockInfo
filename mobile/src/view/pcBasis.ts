import { ipNotAllowedHint, isIpNotAllowed } from '@frontend/brokerErrors';
import { BROKER_LABELS } from '@frontend/brokers';
import { pcBasisText } from '@frontend/format';
import type { FxFallback } from '@frontend/fxLoader';
import { lastLiveText, type FallbackSource } from '@frontend/lastLive';
import type { BrokerId } from '@frontend/types';

// "PC 기준" 표시 문구(4단계 계획 작업 5) — 휴대폰이 시트에서 받은 PC 값(대체 보유·환율)을 대시보드·보유 화면에 증권사 단위로 알린다.
// 어느 숫자가 지금 값이고 어느 숫자가 PC 기준인지 분명하게(계획 Review Focus 5). 시각 문구는 @frontend/format pcBasisText(7일 넘으면 "(오래됨)").

/**
 * 합계에 지금 값이 아닌 것이 들어 있다는 한 줄 — PC 기준으로 채운 증권사, 마지막 조회 값으로 채운 증권사(`lastLiveBrokers`)를 따로 적는다.
 * 대체한 증권사도 대체 환율도 없으면 null.
 */
export function pcBasisTotalNote(
  fallbackBrokers: Partial<Record<BrokerId, string>>,
  fxFallback: FxFallback | null,
  lastLiveBrokers: Partial<Record<BrokerId, string>>,
): string | null {
  const names = (m: Partial<Record<BrokerId, string>>) => (Object.keys(m) as BrokerId[]).map((b) => BROKER_LABELS[b]).join('·');
  const pc = names(fallbackBrokers);
  const last = names(lastLiveBrokers);
  if (pc && last) return `합계에 PC 기준 값(${pc})과 마지막 조회 값(${last})이 들어 있습니다.`;
  if (pc) return `합계에 PC 기준 값이 들어 있습니다(${pc}).`;
  if (last) return `합계에 마지막 조회 값이 들어 있습니다(${last}).`;
  if (fxFallback !== null) return `합계의 달러 환산은 ${fxFallback.source === 'last-live' ? '마지막 조회' : 'PC 기준'} 환율입니다.`;
  return null;
}

/** 대체 환율의 출처와 시각 — PC가 내보낸 값과 이 기기가 마지막으로 받은 값은 문구가 다르다. */
const fxBasisText = (fx: FxFallback, now: number) => (fx.source === 'last-live' ? lastLiveText(fx.at, now) : pcBasisText(fx.at, now));

/** 대체 환율 한 줄 — "환율: PC 기준 · 12월 22일 오후 3:05 내보냄" 또는 "환율: 마지막 조회 14:05 (3시간 전)". 실시간·수동 환율이면 null. */
export function pcBasisFxNote(fxFallback: FxFallback | null, now: number = Date.now()): string | null {
  return fxFallback === null ? null : `환율: ${fxBasisText(fxFallback, now)}`;
}

/**
 * 보유 화면 — 고른 증권사를 PC 행(또는 마지막 조회 값)으로 보일 때의 안내. `basisNote`는 요약 카드 아래 한 줄. 이유(이 휴대폰에 키 없음 / 지금 실시간 조회 실패)를 붙이고,
 * 허용 IP 밖이면 IP 안내 문구를 따로 돌려준다(기존 안내 유지).
 */
export function holdingsFallbackLines(
  broker: BrokerId,
  fb: { exportedAt: string; reason: 'no-key' | 'failed'; error: string | null; source: FallbackSource },
  now: number = Date.now(),
): { notice: string; ipHint: string | null; basisNote: string } {
  const why = fb.reason === 'no-key' ? '이 휴대폰에는 키가 없음' : '지금 실시간으로 받지 못함';
  // 마지막 조회 값(이 기기가 직접 받아 남겨 둔 것 — `exportedAt`은 그 조회 시각)은 "PC 기준"과 다른 문구로.
  const lastLive = fb.source === 'last-live';
  return {
    notice: lastLive
      ? `${BROKER_LABELS[broker]} — ${lastLiveText(fb.exportedAt, now)} · ${why}`
      : `${BROKER_LABELS[broker]} — ${pcBasisText(fb.exportedAt, now, fb.source === 'pc-fetched' ? 'fetched' : 'exported')} (${why})`,
    basisNote: lastLive ? '마지막 조회 값' : 'PC 기준 값',
    ipHint: fb.reason === 'failed' && isIpNotAllowed(fb.error) ? ipNotAllowedHint(broker) : null,
  };
}

/**
 * 배당 화면 — 그 해 달러 배당 중 지급월 평균 환율이 없어 오늘 환율로 바꾼 것이 있고, 그 오늘 환율이 대체 환율(PC 기준·마지막 조회)이면 한 줄.
 * `monthHasRate(YYYY-MM)`이 false인 달만 오늘 환율을 쓴다(데스크톱 배당 화면 규칙).
 */
export function dividendsPcFxNote(
  records: { currency: string | null; paidDate: string }[],
  year: number,
  monthHasRate: (month: string) => boolean,
  fxFallback: FxFallback | null,
  now: number = Date.now(),
): string | null {
  if (fxFallback === null) return null;
  const used = records.some((r) => r.currency === 'USD' && r.paidDate.startsWith(`${year}-`) && !monthHasRate(r.paidDate.slice(0, 7)));
  return used ? `달러 배당 일부 — 환율: ${fxBasisText(fxFallback, now)}` : null;
}

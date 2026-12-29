import { targetGap } from '@frontend/calc/watchlist';
import { formatPriceIn, formatRatePct, pcBasisText } from '@frontend/format';
import type { CredentialStatus, WatchlistEntry } from '@frontend/types';
import type { SheetWatchlist, WatchTargetPrice } from '../sheets/sheetImport';
import type { Tone } from './holdings';

// 모바일 관심종목 문구 — 목록·목표가는 PC가 내보낸 것, 현재가·등락률은 이 휴대폰의 키로 받은 것. 공개 시세와 목표가는 데스크톱처럼 가리지 않는다.

/** 저장된 목록만 읽은 상태(`?prices=0`)에는 `lastPrice`가 없다 — 모르는 가격으로 맞춘다. */
export function withoutPrices(entries: WatchlistEntry[]): WatchlistEntry[] {
  return entries.map((e) => ({ ...e, lastPrice: null, changeRate: null }));
}

export interface WatchCard {
  symbol: string;
  name: string;
  /** 모르면 "-"(0으로 적지 않는다). */
  priceText: string;
  changeText: string | null;
  tone: Tone;
  subText: string;
  targetText: string | null;
  /** "도달" 또는 "3.2% 남음" — 현재가를 모르면 null. */
  gapText: string | null;
  reached: boolean;
}

export function watchCard(e: WatchlistEntry, target: WatchTargetPrice | undefined): WatchCard {
  const rate = e.changeRate ?? null;
  const targets = target
    ? [
        target.above !== null ? `${formatPriceIn(target.above, e.currency)} 이상` : null,
        target.below !== null ? `${formatPriceIn(target.below, e.currency)} 이하` : null,
      ].filter((t) => t !== null)
    : [];
  const gap = targetGap(e.lastPrice, target);
  const reached = gap !== null && gap <= 0;
  return {
    symbol: e.symbol,
    name: e.name,
    priceText: e.lastPrice === null ? '-' : formatPriceIn(e.lastPrice, e.currency),
    changeText: rate === null ? null : formatRatePct(rate),
    tone: rate === null || rate === 0 ? 'flat' : rate > 0 ? 'good' : 'critical',
    subText: [e.symbol, e.market].filter(Boolean).join(' · '),
    targetText: targets.length > 0 ? `목표가 ${targets.join(' · ')}` : null,
    gapText: gap === null ? null : reached ? '도달' : `${formatRatePct(gap, false)} 남음`,
    reached,
  };
}

export const WATCH_UPDATE_PC_TEXT = '관심종목을 받으려면 PC 앱을 업데이트하고 다시 내보내 주세요.';

/** 목록 위 안내 — 최신 내보내기에 관심종목이 없었으면 업데이트 안내(남아 있는 목록은 그대로 보인다). */
export function watchNotice(source: SheetWatchlist | null): string | null {
  return source?.missingAt ? WATCH_UPDATE_PC_TEXT : null;
}

export function watchEmptyText(source: SheetWatchlist | null): string {
  if (source?.exportedAt) return 'PC 앱에 등록한 관심종목이 없습니다.';
  return 'PC 앱의 관심종목이 여기에 보입니다. 설정에서 Google 시트나 파일을 가져와 주세요.';
}

export function watchBasisText(source: SheetWatchlist | null, now: number = Date.now()): string | null {
  return source?.exportedAt ? `목록·목표가: ${pcBasisText(source.exportedAt, now)}` : null;
}

/**
 * 가격이 비어 있는 이유 한 줄 — 다 있으면 null. 현재가는 토스증권(국내·해외) 또는 한국투자증권(국내)의 키로 받는다.
 * 키 상태를 모르면(`status` null) 이유를 짐작하지 않는다.
 */
export function watchPriceNote(entries: WatchlistEntry[], status: CredentialStatus | null): string | null {
  if (entries.length === 0 || entries.every((e) => e.lastPrice !== null)) return null;
  if (status && !status.toss && !status.kis) return '현재가는 이 휴대폰에 토스증권이나 한국투자증권 키를 넣으면 보입니다.';
  if (status && !status.toss) return '한국투자증권 키로는 국내 종목의 현재가만 보입니다. 해외 종목과 등락률은 토스증권 키가 필요합니다.';
  return '현재가를 받지 못한 종목은 "-"로 보입니다.';
}

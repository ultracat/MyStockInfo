import { ipNotAllowedHint, isIpNotAllowed } from '@frontend/brokerErrors';
import { targetGap, targetGapText } from '@frontend/calc/watchlist';
import { formatMonthDayTime, formatPriceIn, formatRatePct, pcBasisText } from '@frontend/format';
import type { CredentialStatus, WatchlistEntry, WatchlistQuotes } from '@frontend/types';
import type { SheetWatchlist, WatchTargetPrice } from '../sheets/sheetImport';
import type { Tone } from './holdings';

// 모바일 관심종목 문구 — 목록·목표가는 PC가 내보낸 것, 현재가·등락률은 이 휴대폰의 키로 받은 것. 공개 시세와 목표가는 데스크톱처럼 가리지 않는다.

/** 화면의 한 줄 — 언제 받은 시세인지, 지금 다시 받지 못해 예전 값인지. */
export interface WatchRow extends WatchlistEntry {
  /** 이 시세를 받은 시각(ISO) — 받은 적 없으면 null. */
  pricedAt: string | null;
  /** 마지막 조회에서 못 받아 예전 값을 보이는 중. */
  stale: boolean;
}

/** 저장된 목록만 읽었을 때(`?prices=0` — 시세 필드가 없다) — 화면에 있던 종목의 시세는 이어 쓴다(시트를 다시 가져와도 "-"로 깜빡이지 않게). */
export function carryQuotes(entries: WatchlistEntry[], shown: readonly WatchRow[]): WatchRow[] {
  const old = new Map(shown.map((r) => [r.symbol, r]));
  return entries.map((e) => {
    const o = old.get(e.symbol);
    return { ...e, lastPrice: o?.lastPrice ?? null, changeRate: o?.changeRate ?? null, pricedAt: o?.pricedAt ?? null, stale: o?.stale ?? false };
  });
}

/**
 * 새로 받은 시세를 합친다. 현재가를 못 받은 종목은(라우트는 실패해도 200에 null을 준다) 예전 현재가·등락률을 **짝으로** 두고 예전 값으로 표시한다.
 * 새 현재가에 등락률만 없으면 "-" — 예전 등락률을 새 가격 옆에 붙이면 틀린 값이 된다.
 */
export function mergeQuotes(next: WatchlistEntry[], shown: readonly WatchRow[], at: string): WatchRow[] {
  return carryQuotes(next, shown).map((old, i) => {
    const { lastPrice, changeRate } = next[i];
    if (lastPrice !== null) return { ...old, lastPrice, changeRate: changeRate ?? null, pricedAt: at, stale: false };
    return { ...old, stale: old.lastPrice !== null };
  });
}

/** 요청 자체가 실패했을 때 — 보이던 시세를 모두 예전 값으로 표시한다. */
export function markStale(rows: readonly WatchRow[]): WatchRow[] {
  return rows.map((r) => ({ ...r, stale: r.lastPrice !== null }));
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
  /** "도달" 또는 "3.2% 남음"(목표가 둘이면 "200,000원까지 3.2% 남음") — 현재가를 모르면 null. */
  gapText: string | null;
  reached: boolean;
  /** 예전 값이면 받은 시각 — 지금 값이면 null. */
  staleText: string | null;
}

export function watchCard(e: WatchRow, target: WatchTargetPrice | undefined): WatchCard {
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
    gapText: gap === null ? null : reached ? '도달' : targetGapText(e.lastPrice, target, e.currency),
    reached,
    staleText: e.stale ? `${(e.pricedAt && formatMonthDayTime(e.pricedAt)) ?? '예전'}에 받은 시세` : null,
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
 * 시세가 비었거나 예전 값인 이유 — 다 새로 받았으면 null. 토스증권은 국내·해외, 한국투자증권은 국내만 된다(토스가 안 되면 국내는 자동으로 한국투자증권).
 * 키 상태를 모르면(`status` null) 키 이야기는 짐작하지 않는다.
 */
export function watchPriceNote(rows: readonly WatchRow[], status: CredentialStatus | null, tossError: WatchlistQuotes['tossError']): string | null {
  if (rows.every((r) => r.lastPrice !== null && !r.stale && (r.changeRate ?? null) !== null)) return null;
  const reason = priceReason(rows, status, tossError);
  const old = rows.some((r) => r.stale) ? '새로 받지 못한 종목은 마지막으로 받은 시세와 그 시각을 보여 줍니다.' : null;
  return [reason, old].filter(Boolean).join(' ') || null;
}

function priceReason(rows: readonly WatchRow[], status: CredentialStatus | null, tossError: WatchlistQuotes['tossError']): string | null {
  if (tossError) {
    if (tossError.code === 'BROKER_TOKEN_REVOKED') return '토스증권이 다른 기기에서 사용 중이라 시세를 받지 못했습니다. 위의 다시 연결을 누르면 다시 받습니다.';
    if (isIpNotAllowed(`${tossError.error ?? ''} ${tossError.detail ?? ''}`)) return ipNotAllowedHint('toss');
    return '토스증권에서 시세를 받지 못했습니다. 잠시 뒤 새로고침해 주세요.';
  }
  if (status && !status.toss && !status.kis) return '현재가는 이 휴대폰에 토스증권이나 한국투자증권 키를 넣으면 보입니다.';
  if (status && !status.toss) {
    const missing = rows.filter((r) => r.lastPrice === null || r.stale || (r.changeRate ?? null) === null);
    const isDomestic = (r: WatchRow) => /^[0-9][0-9A-Z]{5}$/.test(r.symbol);
    return [
      missing.some((r) => !isDomestic(r)) ? '한국투자증권 키로는 국내 종목의 시세만 보입니다. 해외 종목은 토스증권 키가 필요합니다.' : null,
      missing.some(isDomestic) ? '한국투자증권에서 일부 시세를 받지 못했습니다. 잠시 뒤 새로고침해 주세요.' : null,
    ]
      .filter(Boolean)
      .join(' ');
  }
  return rows.some((r) => r.lastPrice === null || (!r.stale && (r.changeRate ?? null) === null)) ? '받지 못한 현재가·등락률은 "-"로 보입니다.' : null;
}

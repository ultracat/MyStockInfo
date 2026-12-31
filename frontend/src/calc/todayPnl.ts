// "오늘 손익(전일 대비)" 계산(순수 함수, 테스트: frontend/test/todayPnl.test.ts) — 데스크톱 대시보드(Overview.tsx)와 휴대폰 대시보드가 같이 쓴다.
//
// 정의: 종목마다 (현재가 − 전일 종가) × **지금 보유 수량**. 증권사 잔고 응답에 있는 값이 늘 먼저다(추정하지 않는다):
//   - 전일 종가를 주는 증권사(KIS 국내) → 위 식 그대로. 오늘 산 수량도 매수가가 아니라 전일 종가 기준으로 센다.
//   - 전일 종가 없이 "일간 손익"만 주는 증권사(토스) → 그 금액을 그대로 쓴다(오늘 산 수량을 어떻게 세는지는 그 증권사 기준).
//   - 둘 다 없는 줄(CSV 전용 증권사, KIS 해외·NH·키움·LS·DB·KB, 휴대폰의 PC 기준 행 등 — 키움은 실키 검증 전이라 라이브러리가 채우지 않는다)
//     → 데스크톱은 토스·KIS 시세(`quotes`)로 채운다: **현재가와 전일 종가를 둘 다 그 시세에서**(증권사 현재가와 섞지 않는다). 믿기 어려우면 뺀다(`quoteDayChange`).
//     시세도 없으면(휴대폰은 늘) 값 없음("—"), 합계에서 빼고 "일부 제외"로 알린다.
// 달러 종목은 변동액을 **현재 환율**로 원화 환산한다 — 환율이 하루 사이 움직인 몫은 들어가지 않는다(주가 변동분만).
// 가격은 실제 거래 가격(수정주가 아님) — 권리락·액면분할 당일은 증권사가 주는 전일 종가(기준가) 그대로다.
import { CSV_ONLY_BROKER_IDS } from '../brokers';
import type { BrokerId, DayQuote } from '../types';
import type { ToKrw } from './overview';

/** 계산에 쓰는 보유 한 줄의 필드 — `FlatHolding`이 이 모양을 채운다. */
export interface TodayPnlHolding {
  /** 시세와 견줄 때 저장된 가격(CSV·동기화)인지 가른다. */
  broker?: BrokerId;
  symbol: string;
  name: string;
  currency: string | null;
  quantity: number;
  lastPrice: number;
  /** 전일 종가(주당, 종목 통화) — 증권사가 준 값만. */
  previousClose?: number | null;
  /** 증권사가 알려 준 일간 손익(종목 통화). */
  dailyProfitLossAmount?: number | null;
}

const isPositive = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/**
 * 보유 한 줄의 오늘 변동(종목 통화) — `change` 변동액, `prevValue` 전일 평가금액(등락률의 분모). 값을 구할 수 없으면 null.
 * 전일 종가가 있으면 그것을 먼저 쓰고, 없으면 증권사 일간 손익(전일 평가금액 = 수량 × 현재가 − 일간 손익).
 */
export function holdingDayChange(
  h: Pick<TodayPnlHolding, 'quantity' | 'lastPrice' | 'previousClose' | 'dailyProfitLossAmount'>
): { change: number; prevValue: number } | null {
  if (!isPositive(h.quantity) || !isPositive(h.lastPrice)) return null;
  if (isPositive(h.previousClose)) {
    return { change: (h.lastPrice - h.previousClose) * h.quantity, prevValue: h.previousClose * h.quantity };
  }
  const amount = h.dailyProfitLossAmount;
  if (typeof amount === 'number' && Number.isFinite(amount)) {
    return { change: amount, prevValue: h.quantity * h.lastPrice - amount };
  }
  return null;
}

/** 종목코드(대문자) → 시세. */
export type DayQuotes = ReadonlyMap<string, DayQuote>;
const NO_QUOTES: DayQuotes = new Map();

/** 하루 등락이 이보다 크면 뺀다 — 국내 가격제한폭이 30%이고, 토스 일봉은 액면분할·병합 당일 조정 전 종가라 ±수십 % 이상으로 튄다. */
export const MAX_DAY_MOVE = 0.3;
/** 실시간 조회한 보유의 현재가와 시세가 이보다 다르면 뺀다 — 같은 종목이면 시간외·지연 차이는 몇 %, 흔한 분할(3:2 이상)은 33% 넘게 다르다. */
export const MAX_LIVE_GAP = 0.15;
/** CSV·동기화 보유의 가격은 몇 달 묵었을 수 있어 두 배(절반)까지는 받아들인다 — 그 이상은 분할이나 다른 종목으로 본다. */
export const MAX_STORED_RATIO = 2;

const isStored = (h: Pick<TodayPnlHolding, 'broker'>) => h.broker !== undefined && CSV_ONLY_BROKER_IDS.includes(h.broker);

/**
 * 시세로 채운 보유 한 줄의 오늘 변동 — 현재가·전일 종가 모두 시세의 값. 시세가 없으면 null, 믿기 어려우면 `'mismatch'`(틀린 숫자 대신 뺀다).
 * CSV 보유에 현재가가 없으면(0) 견줄 값이 없어 종목코드·통화만 본다.
 */
export function quoteDayChange(
  h: Pick<TodayPnlHolding, 'broker' | 'currency' | 'quantity' | 'lastPrice'>,
  q: DayQuote | undefined
): { change: number; prevValue: number } | 'mismatch' | null {
  if (!q || !isPositive(h.quantity) || !isPositive(q.price) || !isPositive(q.previousClose)) return null;
  if ((h.currency ?? 'KRW') !== q.currency) return 'mismatch';
  if (Math.abs(q.price / q.previousClose - 1) > MAX_DAY_MOVE + 1e-9) return 'mismatch';
  if (isPositive(h.lastPrice)) {
    const ratio = q.price / h.lastPrice;
    if (isStored(h) ? ratio >= MAX_STORED_RATIO || ratio <= 1 / MAX_STORED_RATIO : Math.abs(ratio - 1) > MAX_LIVE_GAP) return 'mismatch';
  } else if (!isStored(h)) return null;
  return { change: (q.price - q.previousClose) * h.quantity, prevValue: q.previousClose * h.quantity };
}

/** 시세가 필요한 종목코드 — 증권사 값이 없는 줄만, 계좌끼리 겹치는 종목은 한 번. 국내(여섯 글자)·미국 티커 꼴만(펀드 코드 등은 보내지 않는다). */
export function symbolsNeedingQuotes(holdings: TodayPnlHolding[]): string[] {
  const out = new Set<string>();
  for (const h of holdings) {
    if (!isPositive(h.quantity) || holdingDayChange(h)) continue;
    const symbol = h.symbol.toUpperCase();
    if ((h.currency ?? 'KRW') === 'KRW' ? /^[0-9][0-9A-Z]{5}$/.test(symbol) : h.currency === 'USD' && /^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol)) out.add(symbol);
  }
  return [...out].sort();
}

export interface TodayPnlRow {
  symbol: string;
  name: string;
  /** 오늘 손익(원화) — 이 종목의 어느 줄에서도 구하지 못했으면 null(화면은 "—"). */
  changeKrw: number | null;
  /** 전일 평가금액 대비 비율(0.0123 = 1.23%) — 분모가 0 이하이거나 값이 없으면 null. */
  rate: number | null;
  /** 이 종목의 일부 줄(다른 증권사·계좌)만 값이 있어 나머지는 빠졌다. */
  partial: boolean;
  /** 증권사 값이 없어 시세로 채운 줄이 있으면 그 출처. */
  quoteSource?: DayQuote['source'];
  /** 시세로 채운 줄의 수량이 마지막으로 입력(CSV)·동기화(KB)한 값이다. */
  storedQuantity?: boolean;
  /** 시세가 있지만 믿기 어려워 뺀 줄이 있다. */
  mismatch?: boolean;
}

export interface TodayPnl {
  /** 값이 있는 줄의 합(원화). 값이 있는 줄이 하나도 없으면 null. */
  totalKrw: number | null;
  /** 합계에 든 줄의 전일 평가금액 합 대비 비율. */
  rate: number | null;
  /** 종목별(증권사·계좌를 합쳐 같은 종목 코드) — 값 있는 종목이 변동액 절댓값이 큰 순, 값 없는 종목은 맨 뒤. */
  rows: TodayPnlRow[];
  /** 합계에 (일부라도) 든 종목 수. */
  includedSymbols: number;
  /** 전일 종가·일간 손익이 없어 줄이 빠진 종목 수(일부만 빠진 종목 포함). */
  noDataSymbols: number;
  /** 값은 있지만 환율이 없어 원화로 못 바꾼 종목 수 — `noDataSymbols`·`mismatchSymbols`에 든 종목은 여기서 다시 세지 않는다(두 안내에 같은 종목이 겹치지 않게). */
  noFxSymbols: number;
  /** 시세가 보유 가격·전일 종가와 너무 달라 뺀 종목 수 — `noDataSymbols`에 든 종목은 다시 세지 않는다. */
  mismatchSymbols: number;
  /** 합계에 시세로 채운 줄이 든 종목 수(출처별)와, 그중 수량이 입력·동기화한 값인 종목 수. */
  quoteSymbols: Record<DayQuote['source'], number>;
  storedQuantitySymbols: number;
}

/** 전 보유(증권사·계좌 무관)의 오늘 손익 — 수량 0 이하인 줄은 세지 않는다. */
export function todayPnl(holdings: TodayPnlHolding[], toKrw: ToKrw, quotes: DayQuotes = NO_QUOTES): TodayPnl {
  interface Entry { name: string; change: number; prev: number; included: number; noData: number; noFx: number; mismatch: number; source?: DayQuote['source']; stored: boolean }
  const bySymbol = new Map<string, Entry>();
  let total = 0;
  let prevTotal = 0;
  let includedLines = 0;
  for (const h of holdings) {
    if (!isPositive(h.quantity)) continue;
    const e = bySymbol.get(h.symbol) ?? { name: h.name, change: 0, prev: 0, included: 0, noData: 0, noFx: 0, mismatch: 0, stored: false };
    bySymbol.set(h.symbol, e);
    const own = holdingDayChange(h);
    const quote = own ? undefined : quotes.get(h.symbol.toUpperCase());
    const d = own ?? quoteDayChange(h, quote);
    if (d === 'mismatch') {
      e.mismatch++;
      continue;
    }
    if (!d) {
      e.noData++;
      continue;
    }
    const change = toKrw(d.change, h.currency);
    const prev = toKrw(d.prevValue, h.currency);
    if (change === null || prev === null) {
      e.noFx++;
      continue;
    }
    e.change += change;
    e.prev += prev;
    e.included++;
    if (quote) {
      e.source = quote.source;
      e.stored ||= isStored(h);
    }
    total += change;
    prevTotal += prev;
    includedLines++;
  }
  const entries = [...bySymbol.entries()];
  const rows: TodayPnlRow[] = entries
    .map(([symbol, e]) => ({
      symbol,
      name: e.name,
      changeKrw: e.included > 0 ? e.change : null,
      rate: e.included > 0 && e.prev > 0 ? e.change / e.prev : null,
      partial: e.included > 0 && e.noData + e.noFx + e.mismatch > 0,
      ...(e.source ? { quoteSource: e.source } : {}),
      ...(e.stored ? { storedQuantity: true } : {}),
      ...(e.mismatch ? { mismatch: true } : {}),
    }))
    .sort((a, b) => {
      if (a.changeKrw === null || b.changeKrw === null) return a.changeKrw === null ? (b.changeKrw === null ? a.symbol.localeCompare(b.symbol) : 1) : -1;
      return Math.abs(b.changeKrw) - Math.abs(a.changeKrw) || a.symbol.localeCompare(b.symbol);
    });
  return {
    totalKrw: includedLines > 0 ? total : null,
    rate: includedLines > 0 && prevTotal > 0 ? total / prevTotal : null,
    rows,
    includedSymbols: entries.filter(([, e]) => e.included > 0).length,
    noDataSymbols: entries.filter(([, e]) => e.noData > 0).length,
    noFxSymbols: entries.filter(([, e]) => e.noFx > 0 && e.noData + e.mismatch === 0).length,
    mismatchSymbols: entries.filter(([, e]) => e.mismatch > 0 && e.noData === 0).length,
    quoteSymbols: {
      toss: entries.filter(([, e]) => e.source === 'toss').length,
      kis: entries.filter(([, e]) => e.source === 'kis').length,
    },
    storedQuantitySymbols: entries.filter(([, e]) => e.stored).length,
  };
}

/** 값이 하나도 없을 때의 안내(전일 종가를 주는 보유가 없음) — 두 대시보드가 같은 문구를 쓴다. 이유는 `todayPnlEmptyText`가 고른다. */
export const TODAY_PNL_EMPTY_TEXT = '전일 종가를 아는 보유가 없어 계산하지 않습니다.';
/** 값은 있는데 전부 환율이 없어 원화로 못 바꾼 경우(달러 보유만 있고 환율을 못 받음). */
export const TODAY_PNL_NO_FX_TEXT = '환율이 없어 달러 종목의 오늘 손익을 원화로 계산하지 못했습니다.';

/** 시세는 있는데 보유 가격과 너무 달라 전부 뺀 경우. */
export const TODAY_PNL_MISMATCH_TEXT = '시세가 보유 가격과 크게 달라 계산하지 않습니다.';

/** 합계가 없을 때(totalKrw null) 보일 이유 — 전일 종가가 없어서인지, 환율이 없어서인지 가른다. */
export function todayPnlEmptyText(p: Pick<TodayPnl, 'noFxSymbols'> & Partial<Pick<TodayPnl, 'mismatchSymbols'>>): string {
  if (p.mismatchSymbols) return TODAY_PNL_MISMATCH_TEXT;
  return p.noFxSymbols > 0 ? TODAY_PNL_NO_FX_TEXT : TODAY_PNL_EMPTY_TEXT;
}

/** 타일 제목·설명 — 두 대시보드 공용. */
export const TODAY_PNL_LABEL = '오늘 손익 (전일 대비)';
export const TODAY_PNL_HELP =
  '(현재가 − 전일 종가) × 지금 보유 수량입니다. 오늘 산 수량도 전일 종가 기준으로 계산합니다. 증권사가 알려 주는 값을 먼저 씁니다 — ' +
  '토스증권은 토스가 계산한 일간 손익을 그대로 쓰고, 한국투자증권 국내는 잔고의 전일 종가로 계산합니다. ' +
  '그 밖의 보유(CSV로 관리하는 증권사, 한국투자증권 해외, NH·키움·LS·DB·KB증권)는 토스증권이나 한국투자증권 키가 있으면 그 시세의 현재가와 전일 종가로 계산합니다. ' +
  'CSV로 관리하는 보유의 수량은 마지막으로 입력한 값입니다. 시세를 받지 못했거나 보유 가격과 크게 다르면 "—"로 두고 합계에서 뺍니다. ' +
  '달러 종목은 현재 환율로 환산하며 환율 변동분은 넣지 않습니다. 장 시작 전에는 직전 거래일의 변동이 보일 수 있습니다.';

/**
 * 합계에서 빠진 것이 있으면 "일부 제외 — 3종목은 전일 종가 없음", 없으면 null. 환율이 없어 빠진 종목도 따로 알린다.
 * 값이 하나도 없을 때(totalKrw null)는 `todayPnlEmptyText`를 쓰므로 여기서는 null.
 */
export function todayPnlExcludedNote(p: Pick<TodayPnl, 'totalKrw' | 'noDataSymbols' | 'noFxSymbols'> & Partial<Pick<TodayPnl, 'mismatchSymbols'>>): string | null {
  if (p.totalKrw === null) return null;
  const parts: string[] = [];
  if (p.noDataSymbols > 0) parts.push(`${p.noDataSymbols}종목은 전일 종가 없음`);
  if (p.mismatchSymbols) parts.push(`${p.mismatchSymbols}종목은 시세가 보유 가격과 크게 다름`);
  if (p.noFxSymbols > 0) parts.push(`${p.noFxSymbols}종목은 환율 없음`);
  return parts.length ? `일부 제외 — ${parts.join(', ')}` : null;
}

const QUOTE_SOURCE_LABELS: Record<DayQuote['source'], string> = { toss: '토스증권 시세', kis: '한국투자증권 시세' };

/** 시세로 채운 몫의 안내 — "3종목은 토스증권 시세, 2종목은 한국투자증권 시세로 계산". 시세로 채운 것이 없으면 null. */
export function todayPnlQuoteNote(p: Pick<TodayPnl, 'totalKrw' | 'quoteSymbols'>): string | null {
  if (p.totalKrw === null) return null;
  const parts = (['toss', 'kis'] as const).filter((s) => p.quoteSymbols[s] > 0).map((s) => `${p.quoteSymbols[s]}종목은 ${QUOTE_SOURCE_LABELS[s]}`);
  return parts.length ? `${parts.join(', ')}로 계산` : null;
}

/** 종목 줄 아래 작은 글씨 — 시세 출처, 입력한 수량, 빠진 계좌·이유. 없으면 빈 배열. */
export function todayPnlRowNotes(r: TodayPnlRow): string[] {
  const notes: string[] = [];
  if (r.quoteSource) notes.push(QUOTE_SOURCE_LABELS[r.quoteSource]);
  if (r.storedQuantity) notes.push('마지막으로 입력한 수량');
  if (r.mismatch) notes.push(r.partial ? '일부 계좌는 시세가 크게 달라 제외' : '시세가 보유 가격과 크게 다름');
  else if (r.partial) notes.push('일부 계좌 제외');
  return notes;
}

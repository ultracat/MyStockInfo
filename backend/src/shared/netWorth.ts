// 순자산(주식 합계·예수금·총자산) 계산 — 화면(frontend)과 백엔드의 하루 한 번 자동 기록(dailyNetWorth.ts)이 **같은 코드**를 쓴다.
// 화면은 상대 경로로 가져간다(frontend `fx.ts`·`calc/overview.ts`·`calc/totalAssets.ts`가 다시 내보냄). 휴대폰 번들에도 들어간다.
// ⚠ 순수 함수만 — 아무것도 import하지 않는다(타입도). 여기서 백엔드 모듈을 끌어오면 화면 번들에 섞인다(test/dailyNetWorth.test.ts가 막는다).
//
// 규칙:
// - **모르는 금액은 0으로 세지 않는다** — 합계에서 빼고, 온전하지 않은 합계는 기록하지 않는다.
// - 순자산 기록에 남길 총자산(`snapshotTotal`)은 **전부 지금 받은 값일 때만** — 하루만 예수금이 빠지거나 옛 값이 섞이면 그래프가 거짓으로 튄다.
//   CSV 증권사 예수금은 매일 똑같이 빠지므로 막지 않는다. 조회는 됐는데 달러 줄이 없는 계좌(`usdNone`)는 달러가 없는 것이다.

// ---- 환율 ----

/** 실시간 응답 → 쓸 값. 토스는 매수·매도 사이의 중간값(midRate)을 함께 주므로 있으면 그것을 쓴다. */
export function pickLiveRate(live: { rate: number | null; midRate?: number | null } | null | undefined): number | null {
  if (!live || !live.rate) return null;
  return live.midRate ?? live.rate;
}

/** 수동 환율이 있으면 우선. 0·음수·NaN은 없는 것으로 본다. */
export function effectiveRate(manual: number | null | undefined, live: number | null | undefined): number | null {
  const ok = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
  if (ok(manual)) return manual;
  if (ok(live)) return live;
  return null;
}

/** 원화 환산 — 원화는 그대로, 달러는 환율이 없으면 null(합산 생략). */
export function toKrw(amount: number, currency: string | null | undefined, rate: number | null): number | null {
  if (currency === 'USD') return rate ? amount * rate : null;
  return amount;
}

// ---- 주식 합계 ----

/** 보유 한 줄의 평가금액(원화 환산 전) — `marketValue`가 있으면 그것, 없으면 수량 × 현재가. */
export function holdingValue(h: { quantity: number; lastPrice: number; marketValue?: number }): number {
  return h.marketValue ?? h.quantity * h.lastPrice;
}

export interface StockTotals {
  totalPurchaseKrw: number;
  totalMarketKrw: number;
  /** 환율이 없어 합계에서 빠진 달러 보유가 있다 — 줄어든 합계라 기록하지 않는다. */
  unconvertedUsdHoldings: boolean;
}

export function stockTotals(
  holdings: { currency: string | null; quantity: number; lastPrice: number; purchaseAmount: number; marketValue?: number }[],
  fxRate: number | null
): StockTotals {
  const t: StockTotals = { totalPurchaseKrw: 0, totalMarketKrw: 0, unconvertedUsdHoldings: false };
  for (const h of holdings) {
    const pv = toKrw(h.purchaseAmount, h.currency, fxRate);
    const mv = toKrw(holdingValue(h), h.currency, fxRate);
    if (pv === null || mv === null) {
      t.unconvertedUsdHoldings = true;
      continue;
    }
    t.totalPurchaseKrw += pv;
    t.totalMarketKrw += mv;
  }
  return t;
}

// ---- 예수금 ----

/** 계좌 하나의 예수금. `null` = 모름. `*AsOf`가 있으면 이번에 받은 값이 아니라 그 시각에 마지막으로 받은 값. */
export interface AccountCash<B extends string = string> {
  broker: B;
  /** 계좌 목록부터 못 받았고 남겨 둔 값도 없으면 빈 글자. */
  accountId: string;
  krw: number | null;
  usd: number | null;
  krwAsOf: string | null;
  usdAsOf: string | null;
  /** 해외 조회가 성공했고 달러 줄이 없었다 — `usd`가 null이어도 모르는 것이 아니다. */
  usdNone?: boolean;
}

export type LiveCash<B extends string = string> = Pick<AccountCash<B>, 'broker' | 'accountId' | 'krw' | 'usd' | 'usdNone'>;

/** 저장된 마지막 예수금 한 줄(cash-balances.json). */
export interface KnownCash<B extends string = string> {
  broker: B;
  accountId: string;
  krw: { amount: number; fetchedAt: string } | null;
  usd: { amount: number; fetchedAt: string } | null;
}

/**
 * 해외 잔고를 받았는데(`failedMarkets` 없음) 달러가 null이면 "달러 줄 없음"인 증권사.
 * 토스는 null이 조회 실패이고, 키움은 둘을 구분할 수 없어 넣지 않는다.
 */
const USD_ROW_OPTIONAL: readonly string[] = ['kis', 'nh', 'ls', 'db'];

/** 달러 예수금이 null인 것이 "모름"이 아니라 "없음"인가. */
export function isUsdCashNone(broker: string, got: { cashBalanceUsd?: number | null; failedMarkets?: string[] }): boolean {
  return (got.cashBalanceUsd ?? null) === null && USD_ROW_OPTIONAL.includes(broker) && !got.failedMarkets?.length;
}

/** 보유 조회 결과(실패면 null) → 그 계좌의 예수금. */
export function liveCashOf<B extends string>(
  broker: B,
  accountId: string,
  p: { cashBalanceKrw?: number | null; cashBalanceUsd?: number | null; failedMarkets?: string[] } | null
): LiveCash<B> {
  return {
    broker,
    accountId,
    krw: p?.cashBalanceKrw ?? null,
    usd: p?.cashBalanceUsd ?? null,
    ...(p && isUsdCashNone(broker, p) ? { usdNone: true } : {}),
  };
}

export const MAX_LAST_CASH_AGE_MS = 30 * 24 * 60 * 60_000;
/**
 * 키움의 달러는 하루만 — 달러를 다 써서 줄이 사라진 것과 조회 실패를 구분할 수 없어(둘 다 null) 없어진 달러를 오래 더하지 않게 한다.
 * 이 값을 쓰는 동안은 화면에 시각이 붙고 총자산은 기록하지 않는다.
 */
export const MAX_LAST_KIWOOM_USD_AGE_MS = 24 * 60 * 60_000;

/** 이번 조회(`live` — 실패한 계좌는 둘 다 null)의 빈 곳을 마지막으로 받은 값으로 채운다. `listFailed`는 계좌 목록부터 실패한 증권사. */
export function resolveCash<B extends string>(live: LiveCash<B>[], known: KnownCash<B>[], listFailed: B[], now: number = Date.now()): AccountCash<B>[] {
  const fresh = (a: KnownCash['krw'] | undefined, maxAge = MAX_LAST_CASH_AGE_MS) => (a && now - new Date(a.fetchedAt).getTime() <= maxAge ? a : null);
  const fill = (l: LiveCash<B>): AccountCash<B> => {
    const k = known.find((r) => r.broker === l.broker && r.accountId === l.accountId);
    const krw = l.krw === null ? fresh(k?.krw) : null;
    const usd = l.usd === null && !l.usdNone ? fresh(k?.usd, l.broker === 'kiwoom' ? MAX_LAST_KIWOOM_USD_AGE_MS : undefined) : null;
    return { ...l, krw: l.krw ?? krw?.amount ?? null, usd: l.usd ?? usd?.amount ?? null, krwAsOf: krw?.fetchedAt ?? null, usdAsOf: usd?.fetchedAt ?? null };
  };
  const unlisted = listFailed.flatMap((broker): LiveCash<B>[] => {
    const ids = known.filter((r) => r.broker === broker).map((r) => r.accountId);
    return (ids.length ? ids : ['']).map((accountId) => ({ broker, accountId, krw: null, usd: null }));
  });
  return [...live, ...unlisted].map(fill);
}

export interface CashSummary<B extends string = string> {
  /** 아는 원화 예수금 합 — 하나도 모르면 null. */
  krw: number | null;
  usd: number | null;
  /** 원화 예수금을 모르는 계좌가 있는 증권사. */
  krwUnknown: B[];
  /** 원화는 알지만 달러 예수금을 모르는 계좌가 있는 증권사. */
  usdUnknown: B[];
  /** 예수금을 주는 API가 없는 증권사(보유가 있는 CSV 증권사). */
  unsupported: B[];
  /** 마지막으로 받은 값을 쓴 증권사와 그중 가장 오래된 시각. */
  staleKrw: Partial<Record<B, string>>;
  staleUsd: Partial<Record<B, string>>;
}

export function summarizeCash<B extends string>(cash: AccountCash<B>[], unsupported: B[]): CashSummary<B> {
  const sum = (vs: (number | null)[]) => {
    const got = vs.filter((v): v is number => v !== null);
    return got.length ? got.reduce((a, b) => a + b, 0) : null;
  };
  const brokersOf = (list: AccountCash<B>[]) => [...new Set(list.map((c) => c.broker))];
  const oldest = (key: 'krwAsOf' | 'usdAsOf') => {
    const out: Partial<Record<B, string>> = {};
    for (const c of cash) {
      const at = c[key];
      const cur = out[c.broker];
      if (at && (!cur || at < cur)) out[c.broker] = at;
    }
    return out;
  };
  return {
    krw: sum(cash.map((c) => c.krw)),
    usd: sum(cash.map((c) => c.usd)),
    krwUnknown: brokersOf(cash.filter((c) => c.krw === null)),
    usdUnknown: brokersOf(cash.filter((c) => c.krw !== null && c.usd === null && !c.usdNone)),
    unsupported,
    staleKrw: oldest('krwAsOf'),
    staleUsd: oldest('usdAsOf'),
  };
}

// ---- 총자산 = 주식 평가금액 + 증권사 예수금 + 직접 입력 자산 − 대출 ----

export interface TotalAssets<B extends string = string> {
  stockKrw: number;
  /** 원화 환산 예수금 — 하나도 모르면 null. */
  cashKrw: number | null;
  /** 직접 입력 자산 합(대출 제외)·대출 합 — 아직 못 받았으면 null. */
  manualKrw: number | null;
  loanKrw: number | null;
  /** 아는 것만 더한 총자산 — 직접 입력 자산을 못 받았으면 null(대출이 빠진 큰 값을 보이지 않게). */
  totalKrw: number | null;
  cash: CashSummary<B>;
  usdUnconverted: boolean;
}

export function totalAssets<B extends string>(i: {
  stockKrw: number;
  cash: CashSummary<B>;
  manualAssets: { kind: string; amountKrw: number }[] | null;
  fxRate: number | null;
}): TotalAssets<B> {
  const { krw, usd } = i.cash;
  const usdUnconverted = !!usd && !i.fxRate;
  const usdKrw = usd === null || usdUnconverted ? null : usd * (i.fxRate ?? 0);
  const cashKrw = krw === null && usdKrw === null ? null : (krw ?? 0) + (usdKrw ?? 0);
  const sumOf = (loan: boolean) => i.manualAssets?.filter((a) => (a.kind === 'LOAN') === loan).reduce((s, a) => s + a.amountKrw, 0) ?? null;
  const manualKrw = sumOf(false);
  const loanKrw = sumOf(true);
  const totalKrw = manualKrw === null || loanKrw === null ? null : i.stockKrw + (cashKrw ?? 0) + manualKrw - loanKrw;
  return { stockKrw: i.stockKrw, cashKrw, manualKrw, loanKrw, totalKrw, cash: i.cash, usdUnconverted };
}

/**
 * 오늘 순자산 기록에 남길 총자산. `undefined` = 이번엔 온전히 모름(주식 합계가 그대로일 때만 같은 날 앞서 남긴 값을 둔다 — db/portfolioSnapshots.ts
 * upsertSnapshot), `null` = 예수금도 직접 입력 자산도 없어 총자산이 주식과 같음(남기지 않는다 — 나중에 자산을 넣은 날부터 시작하게).
 * 주식 쪽이 온전한지는 부르는 쪽(화면 overviewStore.ts, 백엔드 dailyNetWorth.ts)이 먼저 본다.
 */
export function snapshotTotal(t: TotalAssets, manualCount: number): number | null | undefined {
  const { cash } = t;
  if (t.totalKrw === null || t.usdUnconverted || cash.krwUnknown.length || cash.usdUnknown.length) return undefined;
  if (Object.keys(cash.staleKrw).length || Object.keys(cash.staleUsd).length) return undefined;
  return t.cashKrw === null && manualCount === 0 ? null : Math.round(t.totalKrw);
}

/** 순자산 기록 한 줄 — 주식 합계가 온전한지 확인한 뒤에만 부른다. `manualAssets`가 null(못 받음)이면 총자산은 모르는 것으로 둔다. */
export function snapshotOf(i: {
  date: string;
  totals: StockTotals;
  cash: CashSummary;
  fxRate: number | null;
  manualAssets: { kind: string; amountKrw: number }[] | null;
}): { date: string; totalMarketValueKrw: number; totalPurchaseAmountKrw: number; totalProfitLossKrw: number; totalAssetsKrw: number | null | undefined } {
  const { totalMarketKrw, totalPurchaseKrw } = i.totals;
  const total = totalAssets({ stockKrw: totalMarketKrw, cash: i.cash, manualAssets: i.manualAssets, fxRate: i.fxRate });
  return {
    date: i.date,
    totalMarketValueKrw: totalMarketKrw,
    totalPurchaseAmountKrw: totalPurchaseKrw,
    totalProfitLossKrw: totalMarketKrw - totalPurchaseKrw,
    totalAssetsKrw: snapshotTotal(total, i.manualAssets?.length ?? 0),
  };
}

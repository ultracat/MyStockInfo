import { api } from '../../api';
import { effectiveRate, pickLiveRate } from '../../fx';
import { stockTotals, type StockTotals } from '../../../../backend/src/shared/netWorth';
import { decideShown, holdingsFailureMessage, holdingsFallbackLines, holdingsFallbackMessage, loadAllHoldings, resetAllHoldingsCache, type AllHoldings } from '../../allHoldings';
import { subscribeCredentialChange, type CredentialChange } from '../../brokerSession';
import { API_BROKER_IDS } from '../../brokers';
import type { FxFallback } from '../../fxLoader';
import { localToday } from '../../format';
import { resolveCash, snapshotOf, summarizeCash, type CashSummary } from '../../calc/totalAssets';
import type { AccountLabel, BrokerId, DividendRecord, ManualAsset, SnapshotRecord, StoredTrade } from '../../types';
import type { HoldingGaps } from '../../calc/timeWeighted';
import { type FlatHolding, type IndexCloses, type MonthlyCloses } from '../../calc/overview';

/**
 * 대시보드 데이터의 **공용 저장소**(2026-11-17) — 전 증권사·전 계좌 보유종목, 배당, 매매내역, 환율, 순자산 기록, 월별 종가, 배당 지급월
 * 평균 환율, 지수 월말 종가, 계좌 별칭. 대시보드(Overview.tsx)와 분석(Analysis.tsx)이 같은 데이터를 쓰는데 예전엔 화면마다
 * `useOverviewData`가 따로 전부 받았다(분석을 처음 열면 대시보드가 받은 걸 처음부터 또 받음). 이제 이 모듈이 한 벌만 들고 있고
 * 화면은 `useSyncExternalStore`로 구독한다(useOverviewData.ts).
 *
 * 규칙:
 * - `reload()`는 진행 중인 받기가 있으면 그걸 같이 기다린다(두 화면이 동시에 다시 보여도 한 번만). `maxAgeMs` 안에 받았으면 다시 안 받는다.
 * - `forceRefresh`(새로고침 버튼)는 백엔드 30초 캐시를 건너뛴다 — 진행 중인 일반 받기가 있으면 끝난 뒤 한 번 더 받는다.
 * - `afterInflight`(시트·파일을 반영한 뒤, 숨은 동안 데이터가 바뀐 화면)는 진행 중인 받기에 합류하지 않는다 — 그 받기는 바뀌기 전 저장소를
 *   이미 읽었을 수 있다. 끝난 뒤 한 번 더 받고, 여러 번 불러도 그 한 번으로 묶인다. 증권사 캐시는 건너뛰지 않는다(새로고침이 아니다).
 * - 월별 종가·월평균 환율은 화면을 막지 않게 뒤에서 채운다(늦게 온 옛 응답은 버림 — 요청 번호). 순자산 기록은 받을 때마다 오늘 날짜로 덮어쓴다.
 * - 실패해도 이전 값을 지운 채 비우지 않는다(`error`만 채움). 증권사가 **모두** 실패해 보유를 모를 때도 같다 — 이전 보유가 없으면
 *   `lastLoadedAt`을 null로 둔다(화면은 0원 대신 오류를 보인다).
 * - 데스크톱 대시보드만 첫 받기 동안 저장된 보유를 먼저 보인다(`showStoredFirst` → `storedView`). 새로 받으면 바뀌고, 모두 실패하면 남는다.
 *   저장된 값으로는 순자산을 기록하지 않는다(기록은 `fetchAll`이 다 받은 뒤에만).
 */
export interface OverviewState {
  /** 한 번도 다 받지 못했으면 true(첫 화면 "불러오는 중"). */
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  /** 지금 보이는 보유를 받은 시각 — null이면 주식 합계를 모른다(0원이 아니다). */
  lastLoadedAt: Date | null;
  /**
   * 지금 보이는 보유가 이 PC에 **저장된 보유**다(데스크톱 대시보드의 첫 화면 — `showStoredFirst`). `at`은 증권사에서 마지막으로 받은 시각(증권사마다
   * 다르면 가장 오래된 것), null이면 모름. 이때 `lastLoadedAt`은 null이고 순자산은 기록하지 않는다. 휴대폰·분석 화면은 만들지 않는다.
   */
  storedView: { at: Date | null } | null;
  holdings: FlatHolding[];
  /** 보유를 다 받지 못한 증권사·계좌 — 시간가중 수익률이 "보유 0"과 "모름"을 가르는 데 쓴다. */
  holdingGaps: HoldingGaps;
  totalPurchaseKrw: number;
  totalMarketKrw: number;
  unconvertedUsdHoldings: boolean;
  /** 증권사 예수금 합계와 빠진 곳(총자산용, calc/totalAssets.ts). */
  cash: CashSummary;
  dividends: DividendRecord[];
  trades: StoredTrade[];
  accountLabels: AccountLabel[];
  netWorthSnapshots: SnapshotRecord[];
  manualFxRate: number | null;
  liveFxRate: number | null;
  monthlyClosePrices: MonthlyCloses;
  loadingClosePrices: boolean;
  monthlyAvgFxRates: Record<string, { rate: number; sampleCount: number } | null>;
  indexCloses: IndexCloses;
  /** 대체 보유(휴대폰 — 시트의 PC 행)로 채운 증권사 → PC 내보낸 시각. 데스크톱은 늘 빈 객체(allHoldings.ts). */
  fallbackBrokers: Partial<Record<BrokerId, string>>;
  /** 마지막 조회 값(휴대폰 — 기기에 남겨 둔 실시간 행)으로 채운 증권사 → 그 조회 시각. 데스크톱은 늘 빈 객체(allHoldings.ts). */
  lastLiveBrokers: Partial<Record<BrokerId, string>>;
  /** 실시간 환율 대신 대체 환율(PC 기준 또는 마지막 조회)을 썼으면 그 시각·출처. */
  fxFallback: FxFallback | null;
  /** PC 기준으로 채운 증권사 안내(holdingsFallbackMessage) — 없으면 null. */
  fallbackNotice: string | null;
  /** 같은 안내를 증권사마다 한 줄씩(holdingsFallbackLines — 휴대폰 대시보드용, 데스크톱은 쓰지 않음). */
  fallbackNoticeLines: string[];
}

const INITIAL: OverviewState = {
  loading: true,
  refreshing: false,
  error: null,
  lastLoadedAt: null,
  storedView: null,
  holdings: [],
  holdingGaps: { failedBrokers: [], failedAccounts: [], partialAccounts: [] },
  totalPurchaseKrw: 0,
  totalMarketKrw: 0,
  unconvertedUsdHoldings: false,
  cash: summarizeCash([], []),
  dividends: [],
  trades: [],
  accountLabels: [],
  netWorthSnapshots: [],
  manualFxRate: null,
  liveFxRate: null,
  monthlyClosePrices: {},
  loadingClosePrices: false,
  monthlyAvgFxRates: {},
  indexCloses: {},
  fallbackBrokers: {},
  lastLiveBrokers: {},
  fxFallback: null,
  fallbackNotice: null,
  fallbackNoticeLines: [],
};

let state: OverviewState = INITIAL;
const listeners = new Set<() => void>();

function set(patch: Partial<OverviewState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function getOverviewState(): OverviewState {
  return state;
}

export function subscribeOverview(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** 테스트용 — 저장소를 처음 상태로. */
export function resetOverviewStore(): void {
  state = INITIAL;
  inflight = null;
  resetAllHoldingsCache();
  closeRequestId = 0;
  fxRequestId = 0;
  gaps = NO_GAPS;
  shownCash = { rows: [], unsupported: [] };
  needsReload = false;
  credentialChanges = [];
  lastCapture = null;
  captureQueue = Promise.resolve();
  listeners.forEach((l) => l());
}

// ---- 뒤에서 채우는 것(화면을 막지 않음) ----------------------------------------------------------------------------------

let closeRequestId = 0;
async function loadMonthlyClosePrices(heldSymbols: Set<string>, allTrades: StoredTrade[]) {
  const requestId = ++closeRequestId;
  const tradedSymbols = [...new Set(allTrades.map((t) => t.symbol))].filter((s) => heldSymbols.has(s));
  if (tradedSymbols.length === 0) {
    if (requestId === closeRequestId) set({ monthlyClosePrices: {}, loadingClosePrices: false });
    return;
  }
  set({ loadingClosePrices: true });
  // 13개월 — 분석 화면이 12월에 "올해" 수익률을 내려면 지난해 12월 말 종가가 있어야 한다(없으면 지금 가격으로 평가돼 틀린다).
  const closePrices = await api.getMonthlyClosePrices(tradedSymbols, 13).catch(() => ({}));
  if (requestId === closeRequestId) set({ monthlyClosePrices: closePrices, loadingClosePrices: false });
}

let fxRequestId = 0;
async function loadMonthlyAvgFxRates(divs: DividendRecord[]) {
  const requestId = ++fxRequestId;
  const months = [...new Set(divs.filter((d) => d.currency === 'USD').map((d) => d.paidDate.slice(0, 7)))];
  if (months.length === 0) {
    if (requestId === fxRequestId) set({ monthlyAvgFxRates: {} });
    return;
  }
  const rates = await api.getMonthlyAvgUsdKrwRates(months).catch(() => ({}));
  if (requestId === fxRequestId) set({ monthlyAvgFxRates: rates });
}

// ---- 순자산 기록 ----------------------------------------------------------------------------------------------------------

/** 오늘 기록한 주식 합계와 그때의 예수금·환율 — 직접 입력 자산만 바뀌었을 때 증권사를 다시 부르지 않고 총자산을 고쳐 적는다. */
let lastCapture: { date: string; totals: StockTotals; cash: CashSummary; fxRate: number | null } | null = null;

/** `manualAssets`가 null(못 받음)이면 총자산은 모르는 것으로 두고 주식만 적는다. */
async function capture(c: NonNullable<typeof lastCapture>, manualAssets: ManualAsset[] | null): Promise<void> {
  await api.capturePortfolioSnapshot(snapshotOf({ ...c, manualAssets }));
}

// 기록은 한 줄로 선다 — 받기가 읽어 둔 저장 전 자산 목록이 저장 뒤의 기록을 나중에 덮어쓰지 않게(계획 읽기 → 기록 → 이력 읽기가 한 묶음).
let captureQueue: Promise<void> = Promise.resolve();
function enqueueCapture(job: () => Promise<void>): Promise<void> {
  captureQueue = captureQueue.then(job, job);
  return captureQueue;
}

/** 직접 입력 자산을 저장한 뒤 — 오늘 이미 온전히 기록했으면 그 기록의 총자산만 새로 계산한다. 실패하면 다음 받기가 다시 적는다. */
export function recaptureTotalAssets(manualAssets: ManualAsset[]): Promise<void> {
  return enqueueCapture(async () => {
    if (!lastCapture || lastCapture.date !== localToday()) return;
    try {
      await capture(lastCapture, manualAssets);
      set({ netWorthSnapshots: await api.listPortfolioSnapshots() });
    } catch {
      // 화면의 총자산은 이미 새 값이다
    }
  });
}

// ---- 지금 보이는 보유 -------------------------------------------------------------------------------------------------------

type Gaps = Pick<AllHoldings, 'failedBrokers' | 'failedAccounts' | 'partialAccounts'>;
const NO_GAPS: Gaps = { failedBrokers: [], failedAccounts: [], partialAccounts: [] };

/**
 * **지금 보이는 보유**를 받을 때 빠진 증권사·계좌. 그 뒤의 받기가 모두 실패해 이 보유를 계속 보여도 "합계에서 빠졌습니다"를 거두지 않는다
 * (토스만 빠진 합계를 남긴 채 다음에 모두 실패하면 토스까지 들어 있는 것처럼 보였다).
 */
let gaps: Gaps = NO_GAPS;
let shownCash: { rows: AllHoldings['cash']; unsupported: BrokerId[] } = { rows: [], unsupported: [] };
/** 키가 바뀌어 보이는 값이 온전하지 않다 — 방금 받았어도(`maxAgeMs`) 다시 받는다. */
let needsReload = false;
/** 지금까지의 키 변경 — 받는 도중에 바뀌었으면 옛 계좌의 행이 섞여 있을 수 있어 다 받은 뒤 다시 버린다. */
let credentialChanges: CredentialChange[] = [];

const withoutBroker = (g: Gaps, b: BrokerId): Gaps => ({
  failedBrokers: g.failedBrokers.filter((x) => x !== b),
  failedAccounts: g.failedAccounts.filter((x) => x.broker !== b),
  partialAccounts: g.partialAccounts.filter((x) => x.broker !== b),
});

/** 키를 저장·삭제했다 — 앞서 받은 그 증권사의 보유·예수금은 다른 계좌의 것일 수 있어 버린다. 다시 받을 때까지 빠졌다고 알린다. */
function applyCredentialChange({ broker, configured }: CredentialChange): void {
  needsReload = true;
  lastCapture = null;
  // 저장된 보유에도 옛 계좌의 행이 있을 수 있다 — 통째로 버리고 다시 받는다
  if (!state.lastLoadedAt && !state.storedView) return;
  if (broker === null || state.storedView) {
    gaps = NO_GAPS;
    shownCash = { rows: [], unsupported: [] };
    set({ loading: true, lastLoadedAt: null, storedView: null, error: null, holdings: [], ...stockTotals([], null), cash: summarizeCash([], []) });
    return;
  }
  const holdings = state.holdings.filter((h) => h.broker !== broker);
  gaps = withoutBroker(gaps, broker);
  shownCash = { ...shownCash, rows: shownCash.rows.filter((c) => c.broker !== broker) };
  if (configured) {
    gaps = { ...gaps, failedBrokers: [...gaps.failedBrokers, broker] };
    shownCash.rows.push({ broker, accountId: '', krw: null, usd: null, krwAsOf: null, usdAsOf: null });
  }
  // 버린 보유는 "0주"가 아니라 모르는 것이다(시간가중 수익률 calc/timeWeighted.ts)
  const known = state.holdingGaps;
  set({
    holdings,
    holdingGaps: known.failedBrokers.includes(broker) ? known : { ...known, failedBrokers: [...known.failedBrokers, broker] },
    ...stockTotals(holdings, effectiveRate(state.manualFxRate, state.liveFxRate)),
    cash: summarizeCash(shownCash.rows, shownCash.unsupported),
    error: holdingsFailureMessage(gaps),
  });
}
subscribeCredentialChange((c) => {
  credentialChanges.push(c);
  applyCredentialChange(c);
});

// ---- 저장된 보유 먼저 보이기(데스크톱 대시보드) ------------------------------------------------------------------------------

/**
 * 첫 받기가 끝날 때까지 이 PC에 저장된 보유를 보인다 — 증권사를 부르지 않는다(달러 보유가 있고 수동 환율이 없을 때 환율만 받는다).
 * 새로 받은 값이 먼저 왔거나 그 사이 키가 바뀌었으면 버린다. 순자산은 기록하지 않고 `lastLoadedAt`도 두지 않는다("받은 값"이 아니다).
 * 휴대폰은 부르지 않는다(자기 대체 보유가 있다). 실패하면 예전처럼 "불러오는 중"이 보일 뿐이다.
 */
export async function showStoredFirst(): Promise<void> {
  const settled = () => state.lastLoadedAt !== null || state.storedView !== null;
  if (settled()) return;
  const changesBefore = credentialChanges.length;
  try {
    const [stored, manualFxRate, known, dividends, trades, accountLabels, netWorthSnapshots] = await Promise.all([
      api.getStoredHoldings(),
      api.getFxRate().then((r) => r.usdKrwRate ?? null, () => null),
      api.listCashBalances().catch(() => []),
      api.listDividends(),
      api.listTradesStore(),
      api.listAccountLabels().catch(() => []),
      api.listPortfolioSnapshots().catch(() => []),
    ]);
    if (!stored.rows.length) return;
    const needLive = effectiveRate(manualFxRate, null) === null && stored.rows.some((h) => h.currency === 'USD');
    const liveFxRate = needLive ? await api.getUsdKrwRate().then(pickLiveRate, () => null) : null;
    if (settled() || credentialChanges.length !== changesBefore) return;
    const brokers = [...new Set(stored.rows.map((h) => h.broker))];
    // 예수금도 마지막으로 받은 값 — 모두 시각이 붙거나 "받지 못해"로 보인다
    const cashBrokers = [...new Set([...known.map((k) => k.broker), ...brokers.filter((b) => API_BROKER_IDS.includes(b))])];
    set({
      storedView: { at: stored.fetchedAt ? new Date(stored.fetchedAt) : null },
      holdings: stored.rows,
      ...stockTotals(stored.rows, effectiveRate(manualFxRate, liveFxRate)),
      cash: summarizeCash(resolveCash([], known, cashBrokers), brokers.filter((b) => !API_BROKER_IDS.includes(b))),
      manualFxRate,
      liveFxRate,
      dividends,
      trades,
      accountLabels,
      netWorthSnapshots,
      loadingClosePrices: true, // 월별 종가는 새로 받은 뒤(실패하면 fillStoredView가) 채운다
    });
    if (!inflight) fillStoredView();
  } catch {
    // 첫 받기가 끝나면 보인다
  }
}

/** 받기가 모두 실패해 저장된 보유가 남았으면 월별 종가·월평균 환율을 그 보유로 채운다(받기에 성공하면 fetchAll이 한다). */
function fillStoredView(): void {
  if (!state.storedView || !state.loadingClosePrices) return;
  void loadMonthlyClosePrices(new Set(state.holdings.filter((h) => h.quantity > 0).map((h) => h.symbol)), state.trades);
  void loadMonthlyAvgFxRates(state.dividends);
}

/**
 * 저장된 보유를 보이는 중 API 증권사가 **모두** 실패했으면 그 증권사들의 저장된 행을 남긴다 — CSV 증권사 보유는 이 PC에서 늘 읽혀 `holdingsUnknown`이
 * 아니지만, 그것만으로 바꾸면 합계가 확 줄어든다. CSV 증권사 행은 새로 읽은 것으로 바꾼다(`mergeStored`). 하나라도 성공했거나 저장된 보유에 API 증권사가 없으면 null(평소 규칙 — 받은 것만 합치고 빠진 곳을 알린다).
 */
function decideStored(all: AllHoldings): ReturnType<typeof decideShown> | null {
  if (!state.storedView || !all.apiAllFailed) return null;
  if (!state.holdings.some((h) => API_BROKER_IDS.includes(h.broker))) return null;
  const brokers = [...new Set(state.holdings.filter((h) => keepsStoredRow(h, all)).map((h) => h.broker))];
  // 저장된 보유가 없는 증권사까지 "앞서 받은 보유를 보여 줍니다"라고 하지 않는다
  const failed = [...new Set([...all.failedBrokers, ...all.failedAccounts.map((f) => f.broker)])];
  const missing = { ...NO_GAPS, failedBrokers: failed.filter((b) => !brokers.includes(b)) };
  const decided = decideShown({ ...all, holdingsUnknown: true }, { brokers, gaps: missing, at: state.storedView.at });
  return decided.state === 'kept' ? decided : null;
}

/** API 증권사(모두 실패했다)와 이번에 로컬 저장소를 읽지 못한 CSV 증권사는 보이던 행을 둔다. */
const keepsStoredRow = (h: FlatHolding, all: AllHoldings) => API_BROKER_IDS.includes(h.broker) || all.failedBrokers.includes(h.broker);

/**
 * 남긴 저장된 보유에 CSV 증권사(KB 동기화 포함)의 새 행을 합친다 — 안 그러면 CSV를 가져와도 API 증권사가 하나라도 성공할 때까지 화면에 안 보인다.
 * 환율을 새로 못 받았으면 보이던 환율을 쓴다. 월별 종가는 받기가 끝난 뒤 `fillStoredView`가 새 종목까지 다시 채운다.
 */
function mergeStored(all: AllHoldings, flat: FlatHolding[]): Partial<OverviewState> {
  const holdings = [...state.holdings.filter((h) => keepsStoredRow(h, all)), ...flat.filter((h) => !API_BROKER_IDS.includes(h.broker))];
  const { manualFxRate, liveFxRate } = effectiveRate(all.manualFxRate, all.liveFxRate) === null ? state : all;
  return { holdings, ...stockTotals(holdings, effectiveRate(manualFxRate, liveFxRate)), manualFxRate, liveFxRate, loadingClosePrices: true };
}

/** 저장된 보유를 보이지 않는 화면(분석)의 오류 문구 — 저장된 보유만 있을 때 "앞서 받은 보유를 보여 줍니다"라고 하지 않는다. */
export function errorWithoutStored(s: Pick<OverviewState, 'error' | 'storedView'>): string | null {
  return s.error && s.storedView ? '보유를 불러오지 못해 분석을 보여 줄 수 없습니다. 새로고침을 눌러 다시 받으세요.' : s.error;
}

// ---- 한 번 받기 -----------------------------------------------------------------------------------------------------------

async function fetchAll(opts: { forceRefresh?: boolean; skipCache?: boolean }): Promise<void> {
  needsReload = false;
  const changesBefore = credentialChanges.length;
  // 보유·환율은 리밸런싱·보고서와 같은 `loadAllHoldings`(allHoldings.ts — 진행 중 공유, 30초 재사용, 새로고침이면 건너뜀) 한 경로로(2026-11-18).
  // 환율을 같이 받아 합계에 바로 쓴다(렌더 시점 state를 읽으면 첫 진입에 달러가 "환율 미적용"으로 빠졌다 — 예전 버그).
  const [all, divs, allTrades, labels] = await Promise.all([
    loadAllHoldings(opts),
    api.listDividends(),
    api.listTradesStore(),
    api.listAccountLabels().catch(() => state.accountLabels),
  ]);
  const manualRate = all.manualFxRate;
  const resolvedLiveFxRate = all.liveFxRate;
  const resolvedFxRate = effectiveRate(manualRate, resolvedLiveFxRate);

  const flat: FlatHolding[] = all.lines.map((r) => ({
    broker: r.broker,
    accountId: r.accountId,
    symbol: r.symbol,
    name: r.name,
    currency: r.currency,
    quantity: r.quantity,
    lastPrice: r.lastPrice,
    purchaseAmount: r.purchaseAmount,
    marketValue: r.marketValue,
    previousClose: r.previousClose,
    dailyProfitLossAmount: r.dailyProfitLossAmount,
  }));
  const totals = stockTotals(flat, resolvedFxRate);
  const cash = summarizeCash(all.cash, all.cashUnsupported);
  // 증권사나 계좌 하나가 실패해도 나머지는 보여 주고 알린다. 합계가 줄어든 값이라 그날 순자산 기록은 남기지 않는다.
  const shown = state.lastLoadedAt && { brokers: [...new Set(state.holdings.map((h) => h.broker))], gaps, at: state.lastLoadedAt };
  const decided = decideStored(all) ?? decideShown(all, shown);
  // 받는 도중에 키가 바뀌었으면 이 결과에는 옛 계좌가 섞였을 수 있다 — 화면에 넣은 뒤 그 증권사를 버리고 기록하지 않는다
  const changed = credentialChanges.slice(changesBefore);
  shownCash = { rows: [...all.cash], unsupported: all.cashUnsupported };
  // 모두 실패했다 — 빈 보유로 바꾸지 않고 앞서 받은 값을 시각과 함께 둔다
  if (decided.state === 'kept') {
    set({
      ...(state.storedView ? mergeStored(all, flat) : {}),
      cash,
      dividends: divs,
      trades: allTrades,
      accountLabels: labels,
      error: decided.message,
    });
    changed.forEach(applyCredentialChange);
    void loadMonthlyAvgFxRates(divs);
    return;
  }

  gaps = all.holdingsUnknown ? NO_GAPS : { failedBrokers: all.failedBrokers, failedAccounts: all.failedAccounts, partialAccounts: all.partialAccounts };
  set({
    holdings: flat,
    holdingGaps: { failedBrokers: all.failedBrokers, failedAccounts: all.failedAccounts, partialAccounts: all.partialAccounts },
    ...totals,
    cash,
    manualFxRate: manualRate,
    liveFxRate: resolvedLiveFxRate,
    dividends: divs,
    trades: allTrades,
    accountLabels: labels,
    lastLoadedAt: all.holdingsUnknown ? null : new Date(),
    storedView: null,
    error: decided.message,
    fallbackBrokers: all.fallbackBrokers,
    lastLiveBrokers: all.lastLiveBrokers,
    fxFallback: all.fxFallback,
    fallbackNotice: holdingsFallbackMessage(all),
    fallbackNoticeLines: holdingsFallbackLines(all),
  });
  changed.forEach(applyCredentialChange);
  // PC 기준 값(휴대폰 대체 보유·환율)이나 마지막 조회 값이 섞인 합계는 오늘 순자산이 아니다
  const usedPcBasis =
    Object.keys(all.fallbackBrokers).length > 0 || Object.keys(all.lastLiveBrokers).length > 0 || all.fxFallback !== null;

  const heldSymbols = new Set(flat.filter((h) => h.quantity > 0).map((h) => h.symbol));
  void loadMonthlyClosePrices(heldSymbols, allTrades);
  void loadMonthlyAvgFxRates(divs);
  // 지수 월말 종가(백엔드 4시간 캐시) — 실패하면 이전 값
  void api
    .getIndexMonthly(13)
    .then((r) => set({ indexCloses: r }))
    .catch(() => {});
  // 순자산 기록 — 오늘 날짜로 덮어쓴다(서버 upsert). 실패해도 이력 조회는 따로 한다.
  void enqueueCapture(async () => {
    lastCapture = null;
    try {
      if (changed.length) throw new Error('받는 도중 키가 바뀜 — 기록 건너뜀');
      if (decided.message) throw new Error('일부 증권사·계좌 실패 — 기록 건너뜀');
      // 환율이 없어 달러 보유가 합계에서 빠졌으면 그 값도 줄어든 합계다 — 순자산 기록을 남기지 않는다.
      if (totals.unconvertedUsdHoldings) throw new Error('환율 없음 — 기록 건너뜀');
      if (usedPcBasis) throw new Error('PC 기준 값 포함 — 기록 건너뜀');
      lastCapture = { date: localToday(), totals, cash, fxRate: resolvedFxRate };
      const planner = await api.getPlanner().catch(() => null);
      await capture(lastCapture, planner?.manualAssets ?? null);
    } catch {
      // 기존 이력은 그대로 보여 준다
    }
    try {
      set({ netWorthSnapshots: await api.listPortfolioSnapshots() });
    } catch {
      // 카드가 "기록 없음"으로 남을 뿐
    }
  });
}

let inflight: { promise: Promise<void>; force: boolean } | null = null;

/**
 * 받기 — 진행 중이면 같이 기다리고, `maxAgeMs` 안에 받은 적이 있으면 건너뛴다. 실패는 `error`에 담고 던지지 않는다.
 * `forceRefresh`면 진행 중인 일반 받기가 끝난 뒤 캐시를 건너뛰고 한 번 더 받는다. `afterInflight`면 부를 때 진행 중이던 받기가 끝난 뒤
 * 한 번 더 받는다(그 사이 다른 요청이 새로 시작한 받기가 있으면 그것에 합류).
 */
export async function reloadOverview(opts: { forceRefresh?: boolean; maxAgeMs?: number; afterInflight?: boolean } = {}): Promise<void> {
  const force = !!opts.forceRefresh;
  const atCall = inflight;
  while (inflight) {
    const freshEnough = !opts.afterInflight || inflight !== atCall;
    if (freshEnough && (!force || inflight.force)) return inflight.promise;
    await inflight.promise.catch(() => {});
  }
  if (!force && !needsReload && opts.maxAgeMs !== undefined && state.lastLoadedAt && Date.now() - state.lastLoadedAt.getTime() < opts.maxAgeMs) return;
  const promise = (async () => {
    set({ refreshing: !state.loading });
    try {
      // 나이 제한 없이 부른 받기(데이터가 바뀐 뒤 등)는 보유 30초 재사용도 건너뛴다
      await fetchAll({ forceRefresh: force, skipCache: opts.maxAgeMs === undefined });
    } catch (e) {
      // 보이는 보유에 빠진 증권사가 있었으면 그 안내도 남긴다
      set({ error: [(e as Error).message, holdingsFailureMessage(gaps)].filter(Boolean).join('\n') });
    } finally {
      set({ loading: false, refreshing: false });
      inflight = null;
      fillStoredView();
    }
  })();
  inflight = { promise, force };
  return promise;
}

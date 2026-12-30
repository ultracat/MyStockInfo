import { api } from './api';
import { API_BROKER_IDS, BROKER_LABELS } from './brokers';
import { fxFallbackOf, loadUsdKrwRates, type FxFallback } from './fxLoader';
import { effectiveRate } from './fx';
import { marketLabel } from './calc/portfolio';
import { resolveCash, type AccountCash } from './calc/totalAssets';
import { pcBasisText } from './format';
import { lastLiveText, type FallbackSource } from './lastLive';
import { subscribeCredentialChange } from './brokerSession';
import { subscribeDataChange } from './pageActivity';
import type { BrokerId, StoredHolding } from './types';
import { ipNotAllowedHint, isIpNotAllowed, objectParticle } from './brokerErrors';

/** 모든 증권사·계좌의 보유 한 줄(원래 통화 기준) — 리밸런싱·보고서가 쓴다. */
export interface HoldingLine {
  broker: BrokerId;
  accountId: string;
  symbol: string;
  name: string;
  currency: string | null;
  quantity: number;
  lastPrice: number;
  purchaseAmount: number;
  marketValue: number;
  profitLossAmount: number;
  /** 전일 종가·증권사 일간 손익 — 실시간 조회로 받은 줄에만(로컬 저장소·PC 기준 행에는 없다). "오늘 손익"(calc/todayPnl.ts)이 쓴다. */
  previousClose?: number | null;
  dailyProfitLossAmount?: number | null;
}

/**
 * 모든 증권사·계좌의 보유 종목을 모은다 — **대시보드·분석(`overview/overviewStore.ts`)·리밸런싱·보고서·배당수익률 카드가 모두 이 한 경로**(2026-11-18 —
 * 예전엔 대시보드가 같은 규칙을 따로 갖고 있어 고칠 때 두 곳을 맞춰야 했다): API 증권사는 계좌마다 실시간
 * 조회, CSV 전용(KB·삼성·미래에셋)은 로컬 저장소. 계좌 하나가 실패해도 나머지는 보여 준다. 모의투자 계좌는 받지 않는다(옵션 없이 부름).
 * 환율(수동 우선, fxLoader.ts)도 같이 받아 돌려준다 — 호출부가 원화로 합칠 때 쓴다.
 */
// 리밸런싱·보고서·배당수익률 카드가 각자 부르므로 진행 중인 요청을 같이 쓰고 30초 동안 결과를 재사용한다(새로고침이면 건너뜀) — 2026-11-17 UI 점검.
/**
 * 해외 잔고를 받았는데(`failedMarkets` 없음) 달러가 null이면 "달러 줄 없음"인 증권사 — 백엔드 db/cashBalances.ts의 USD_ROW_OPTIONAL과 같다.
 * 토스는 null이 조회 실패이고, 키움은 둘을 구분할 수 없어 넣지 않는다.
 */
const USD_ROW_OPTIONAL: readonly BrokerId[] = ['kis', 'nh', 'ls', 'db'];

export interface AllHoldings {
  lines: HoldingLine[];
  /** 수동 우선 적용 환율(`effectiveRate`). */
  fxRate: number | null;
  /** 설정의 수동 환율·실시간 환율 따로(대시보드가 안내 문구에 씀). */
  manualFxRate: number | null;
  liveFxRate: number | null;
  /** 계좌 목록·보유 조회가 실패한 증권사 — 나머지는 그대로 보여 주고 화면이 알린다. */
  failedBrokers: BrokerId[];
  /** 실패한 증권사·계좌의 첫 오류 문구(원인 안내용 — 예: 허용 IP 밖). 없을 수 있다. */
  failedReasons?: Partial<Record<BrokerId, string>>;
  /**
   * 계좌 목록은 받았지만 그 계좌의 보유 조회만 실패한 것(2026-11-26) — 예전엔 조용히 빠져 대시보드 합계가 줄어든 채
   * 순자산 기록에 남았다. 증권사 전체가 실패하면 `failedBrokers`에만 들어간다.
   */
  failedAccounts: { broker: BrokerId; accountId: string }[];
  /** 보유는 받았지만 일부 시장(해외 잔고)만 못 받은 계좌 — 그 시장 종목이 합계에서 빠져 있다(PortfolioOverview.failedMarkets). */
  partialAccounts: { broker: BrokerId; accountId: string; markets: string[] }[];
  /**
   * 대체 보유(휴대폰 — 시트의 PC 행)로 채운 증권사와 그 PC 내보낸 시각. 데스크톱은 늘 빈 객체. 이 증권사는 `failedBrokers`·`failedAccounts`에 없다
   * (합계에 들어가 있다). 실패 원인은 `failedReasons`에 남는다(허용 IP 안내용).
   */
  fallbackBrokers: Partial<Record<BrokerId, string>>;
  /** `fallbackBrokers`의 시각이 내보낸 시각이 아니라 PC가 증권사에서 받은 시각인 증권사(표시가 "조회"/"내보냄"으로 다르다). */
  pcFetchedBrokers: BrokerId[];
  /**
   * 대체 보유 중 "마지막 조회 값"(휴대폰 — 그 증권사에서 마지막으로 직접 받아 기기에 남겨 둔 실시간 행)으로 채운 증권사와 그 조회 시각.
   * `fallbackBrokers`(PC 기준)와 겹치지 않는다 — 한 증권사는 실시간·마지막 조회·PC 기준 중 하나만 합계에 들어간다. 데스크톱은 늘 빈 객체.
   */
  lastLiveBrokers: Partial<Record<BrokerId, string>>;
  /** 실패가 있고 보유를 하나도 못 받았다(성공한 API 증권사도 없음) — 주식 합계 0원은 "없음"이 아니라 "모름"이다. */
  holdingsUnknown: boolean;
  /** API 증권사 계좌별 예수금(모의투자 제외) — 이번에 못 받은 계좌는 마지막으로 받은 값, 그것도 없으면 null(calc/totalAssets.ts). */
  cash: AccountCash[];
  /** 보유는 있지만 예수금을 주는 API가 없는 증권사(CSV 전용·KB). */
  cashUnsupported: BrokerId[];
  /** `fxRate`가 대체 환율(PC 기준 또는 마지막 조회)이면 그 시각·출처, 아니면 null. */
  fxFallback: FxFallback | null;
}

/** 대체 보유를 부르는 이유 — 이 기기에 키가 없음, 또는 이번 조회에서 그 증권사 **전체**가 실패(허용 IP 막힘·밀려남·네트워크 등). */
export type HoldingsFallbackReason = 'no-key' | 'failed';

/**
 * 증권사 하나의 대체 보유 — PC가 내보낸 시각과 그때의 보유 행(계좌 id는 시트 그대로 — 토스는 표시용 계좌번호).
 * `source: 'last-live'`면 PC 행이 아니라 이 기기가 그 증권사에서 마지막으로 직접 받은 행이고 `exportedAt`은 그 조회 시각이다
 * ("PC 기준"이 아니라 "마지막 조회"로 표시 — lastLive.ts). `'pc-fetched'`면 PC 행이고 `exportedAt`은 PC가 증권사에서 받은 시각이다. 무엇을 줄지(우선순위)는 공급자가 정한다.
 */
export interface HoldingsFallback {
  exportedAt: string;
  rows: StoredHolding[];
  source?: FallbackSource;
}

export type HoldingsFallbackProvider = (broker: BrokerId, reason: HoldingsFallbackReason) => HoldingsFallback | null;

let fallbackProvider: HoldingsFallbackProvider | null = null;

/**
 * 대체 보유 공급자 주입(휴대폰 boot.ts — 데스크톱은 부르지 않는다). 바꾸면 30초 재사용 캐시를 비운다.
 * 규칙(4단계 계획 작업 5): 키 없는 API 증권사 → 'no-key', 키가 있어도 그 증권사 **전체**가 실패 → 'failed'. 계좌 하나만 실패하면 대체하지 않는다
 * (같은 증권사의 실시간 행과 PC 행이 같은 계좌를 두 번 합계에 넣을 수 있다 — 토스는 계좌 id 모양도 다르다).
 */
export function setHoldingsFallback(provider: HoldingsFallbackProvider | null): void {
  fallbackProvider = provider;
  resetAllHoldingsCache();
}

/** 공급자에게 대체 보유를 묻는다(보유 화면 useHoldings도 쓴다). 공급자가 없거나 행이 없으면 null. 공급자 오류는 없는 것으로. */
export function holdingsFallbackFor(broker: BrokerId, reason: HoldingsFallbackReason): HoldingsFallback | null {
  if (!fallbackProvider) return null;
  try {
    const fb = fallbackProvider(broker, reason);
    return fb && fb.rows.length > 0 ? fb : null;
  } catch {
    return null;
  }
}

/**
 * 증권사 **전체** 실패인지 — 계좌 목록부터 실패했거나, 계좌가 있는데 하나도 못 받았다. 대체 보유('failed')는 이때만
 * (계좌 일부만 실패하면 실시간 행과 PC 행이 섞인다). 대시보드(fetchAllHoldings)와 보유 화면(useHoldings)이 같이 쓴다.
 */
export function isWholeBrokerFailure(r: { listFailed: boolean; accounts: number; succeeded: number }): boolean {
  return r.listFailed || (r.accounts > 0 && r.succeeded === 0);
}

/**
 * 보유 화면용 — 고른 계좌 조회가 실패했을 때, 공급자(휴대폰)가 PC 행을 갖고 있으면 그 증권사의 계좌를 모두 조회해 보고
 * **전부** 실패면 PC 행을 돌려준다. 공급자가 없으면(데스크톱) 조회하지 않고 null.
 */
export async function failedFallbackAfterProbe(
  broker: BrokerId,
  accountIds: string[],
  fetchOne: (accountId: string) => Promise<unknown>
): Promise<HoldingsFallback | null> {
  const fb = holdingsFallbackFor(broker, 'failed');
  if (!fb) return null;
  const rs = await Promise.allSettled(accountIds.map((id) => fetchOne(id)));
  const succeeded = rs.filter((r) => r.status === 'fulfilled').length;
  return isWholeBrokerFailure({ listFailed: false, accounts: accountIds.length, succeeded }) ? fb : null;
}

/** PC 행을 보이는 중 실시간 복귀를 확인하는 최소 간격 — 오프라인 동안 다시 보일 때·새로고침마다 계좌 수만큼 호출하지 않게. */
export const LIVE_PROBE_COOLDOWN_MS = 60_000;

/**
 * 보유 화면이 PC 행(대체 보유)을 보이는 중 실시간으로 돌아갈지 — 화면 상태는 건드리지 않고 뒤에서 확인만 한다.
 * 계좌 목록이 받아진 것만으로는 복귀로 보지 않는다(KIS·DB의 계좌 목록은 자격증명만 읽고, 토스는 짧게 캐시한다). 실제 계좌 조회가
 * 증권사 전체 실패(isWholeBrokerFailure)가 아니어야 'live'. 'cooldown' = 지난 확인에서 LIVE_PROBE_COOLDOWN_MS가 안 지나 부르지 않음.
 */
export async function probeLiveRecovery(o: {
  configured: boolean;
  lastProbeAt: number | null;
  now: number;
  listAccounts: () => Promise<{ id: string; paper?: boolean }[]>;
  getPortfolio: (accountId: string) => Promise<unknown>;
}): Promise<'live' | 'fallback' | 'cooldown'> {
  if (!o.configured) return 'fallback'; // 키가 없으면 부를 것도 없다(쿨다운과 무관 — 설정에서 키를 넣고 돌아오면 바로 확인하게)
  if (o.lastProbeAt !== null && o.now - o.lastProbeAt < LIVE_PROBE_COOLDOWN_MS) return 'cooldown';
  let ids: string[];
  try {
    ids = (await o.listAccounts()).filter((a) => !a.paper).map((a) => a.id);
  } catch {
    return 'fallback';
  }
  const rs = await Promise.allSettled(ids.map((id) => o.getPortfolio(id)));
  const succeeded = rs.filter((r) => r.status === 'fulfilled').length;
  return isWholeBrokerFailure({ listFailed: false, accounts: ids.length, succeeded }) || ids.length === 0 ? 'fallback' : 'live';
}

/**
 * PC 기준으로 채운 증권사 안내 — "토스증권 — PC 기준 · 12월 22일 오후 3:05 조회"(PC의 조회 시각을 모르면 "내보냄"), 그 증권사가 허용 IP 막힘으로 실패했으면 IP 안내를 덧붙인다.
 * 없으면 null(데스크톱은 늘 null).
 */
export function holdingsFallbackMessage(
  all: Pick<AllHoldings, 'fallbackBrokers'> & Partial<Pick<AllHoldings, 'failedReasons' | 'lastLiveBrokers' | 'pcFetchedBrokers'>>,
  now: number = Date.now()
): string | null {
  const lines = holdingsFallbackLines(all, now);
  return lines.length ? lines.join(' ') : null;
}

/**
 * 같은 안내를 증권사마다 한 줄씩(휴대폰 대시보드가 줄마다 그린다 — 한 문단으로 이으면 증권사 경계가 안 보였다). 없으면 빈 배열.
 * 마지막 조회 값으로 채운 증권사는 "토스증권 — 마지막 조회 14:05 (3시간 전)"(PC 기준 줄 뒤에).
 */
export function holdingsFallbackLines(
  all: Pick<AllHoldings, 'fallbackBrokers'> & Partial<Pick<AllHoldings, 'failedReasons' | 'lastLiveBrokers' | 'pcFetchedBrokers'>>,
  now: number = Date.now()
): string[] {
  const hintOf = (b: BrokerId) => (isIpNotAllowed(all.failedReasons?.[b]) ? ` ${ipNotAllowedHint(b)}` : '');
  return [
    ...(Object.entries(all.fallbackBrokers) as [BrokerId, string][]).map(([b, at]) => `${BROKER_LABELS[b]} — ${pcBasisText(at, now, all.pcFetchedBrokers?.includes(b) ? 'fetched' : 'exported')}${hintOf(b)}`),
    ...(Object.entries(all.lastLiveBrokers ?? {}) as [BrokerId, string][]).map(([b, at]) => `${BROKER_LABELS[b]} — ${lastLiveText(at, now)}${hintOf(b)}`),
  ];
}

/** 계산·보고서에 쓸 보유(리밸런싱·보고서·배당수익률) — 모두 실패해 보유를 모르면 null(빈 보유로 계산하면 0원이나 틀린 금액이 나온다). `unknownOutcome`은 그때의 문장 끝. */
export function holdingsForCalc(all: AllHoldings, unknownOutcome = '불러오지 못해 계산하지 않았습니다.'): { lines: HoldingLine[] | null; error: string | null } {
  return all.holdingsUnknown
    ? { lines: null, error: holdingsFailureMessage(all, unknownOutcome) }
    : { lines: all.lines, error: holdingsFailureMessage(all) };
}

type LoadGaps = Pick<AllHoldings, 'failedBrokers' | 'failedAccounts' | 'partialAccounts'>;

/** 화면에 지금 보이는 보유 — `gaps`는 그것을 받을 때 빠진 증권사·계좌, `at`은 받은 시각. */
export interface ShownHoldings {
  brokers: BrokerId[];
  gaps: LoadGaps;
  at: Date;
}

/**
 * 새로 받은 결과로 화면을 바꿀지 — 앞서 받은 보유를 계속 들고 있는 화면(대시보드·분석의 overviewStore, 종목별 수익)이 같이 쓴다.
 * - `new`: 받은 것으로 바꾼다(일부가 빠졌으면 `message`가 그 안내).
 * - `kept`: 모두 실패했다 — 앞서 받은 보유를 시각과 함께 그대로 둔다. 실패한 증권사의 보유뿐일 때만(그 사이 없어진 증권사의 보유가 남지 않게).
 *   보이는 보유에 처음부터 없던 증권사는 계속 "합계에서 빠졌습니다"로 알린다.
 * - `unknown`: 모두 실패했고 보여 줄 것이 없다 — 0원으로 보이지 않는다.
 */
export function decideShown(all: AllHoldings, shown: ShownHoldings | null): { state: 'new' | 'kept' | 'unknown'; message: string | null } {
  if (!all.holdingsUnknown) return { state: 'new', message: holdingsFailureMessage(all) };
  const unknown = { state: 'unknown' as const, message: holdingsFailureMessage(all, '불러오지 못했습니다.') };
  if (!shown) return unknown;
  const brokersIn = (g: Pick<LoadGaps, 'failedBrokers' | 'failedAccounts'>) => new Set<BrokerId>([...g.failedBrokers, ...g.failedAccounts.map((f) => f.broker)]);
  const failing = brokersIn(all);
  if (!shown.brokers.every((b) => failing.has(b))) return unknown;
  const missing = new Set([...brokersIn(shown.gaps)].filter((b) => !shown.brokers.includes(b)));
  const reasonsOf = (pick: (b: BrokerId) => boolean) => Object.fromEntries(Object.entries(all.failedReasons ?? {}).filter(([b]) => pick(b as BrokerId)));
  const kept = holdingsFailureMessage(
    {
      failedBrokers: all.failedBrokers.filter((b) => !missing.has(b)),
      failedAccounts: all.failedAccounts.filter((f) => !missing.has(f.broker)),
      failedReasons: reasonsOf((b) => !missing.has(b)),
    },
    `불러오지 못해 앞서 받은 보유를 보여 줍니다 — ${lastLiveText(shown.at.toISOString())}.`
  );
  if (!kept) return unknown;
  const left = holdingsFailureMessage({ ...shown.gaps, failedReasons: reasonsOf((b) => missing.has(b)) });
  return { state: 'kept', message: left ? `${kept}\n${left}` : kept };
}

/** 일부 증권사·계좌를 못 받았을 때 화면에 띄울 문구(합계에서 빠졌다는 안내) — 다 받았으면 null. `outcome`은 그래서 어떻게 했는지(문장 끝). */
export function holdingsFailureMessage(
  all: Pick<AllHoldings, 'failedBrokers' | 'failedAccounts'> & Partial<Pick<AllHoldings, 'partialAccounts' | 'failedReasons' | 'fallbackBrokers' | 'lastLiveBrokers'>>,
  outcome = '불러오지 못해 합계에서 빠졌습니다.'
): string | null {
  const parts = all.failedBrokers.map((b) => BROKER_LABELS[b]);
  const accountCounts = new Map<BrokerId, number>();
  for (const f of all.failedAccounts) accountCounts.set(f.broker, (accountCounts.get(f.broker) ?? 0) + 1);
  for (const [b, n] of accountCounts) parts.push(`${BROKER_LABELS[b]} 계좌 ${n}개`);
  // 해외 잔고만 실패한 계좌 — "토스증권 계좌 1개의 미국 잔고"(순자산 기록도 이 문구가 있으면 건너뛴다, overviewStore.ts)
  const partialCounts = new Map<string, { broker: BrokerId; markets: string; n: number }>();
  for (const p of all.partialAccounts ?? []) {
    const markets = p.markets.map(marketLabel).join('·');
    const key = `${p.broker}|${markets}`;
    const cur = partialCounts.get(key) ?? { broker: p.broker, markets, n: 0 };
    cur.n++;
    partialCounts.set(key, cur);
  }
  for (const { broker, markets, n } of partialCounts.values()) parts.push(`${BROKER_LABELS[broker]} 계좌 ${n}개의 ${markets} 잔고`);
  if (!parts.length) return null;
  const subject = parts.join('·');
  let msg = `${subject}${objectParticle(subject)} ${outcome}`;
  // 원인을 알 수 있으면 덧붙인다 — 허용 IP 밖(토스: 휴대폰 모바일 데이터 등)은 문구만으로는 이유를 알 수 없었다(2026-12-22 실기기).
  // PC 기준으로 채운 증권사의 안내는 holdingsFallbackMessage가 한다(여기 넣으면 두 번 나온다).
  for (const [b, reason] of Object.entries(all.failedReasons ?? {}) as [BrokerId, string][]) {
    if (all.fallbackBrokers?.[b] || all.lastLiveBrokers?.[b]) continue;
    if (isIpNotAllowed(reason)) msg += ` ${ipNotAllowedHint(b)}`;
  }
  return msg;
}

let cached: { at: number; value: AllHoldings } | null = null;
let pending: Promise<AllHoldings> | null = null;
// 비운 횟수 — 비우기 전에 시작한 받기는 끝나도 캐시에 쓰지 않는다(다시 연결 직전에 409로 실패한 결과가 비운 뒤 캐시에 남지 않게).
let generation = 0;

/** 캐시를 비운다 — 다시 연결(brokerReconnect.ts)·테스트. 진행 중이던 받기는 그걸 기다리던 호출부에만 결과를 주고 캐시에는 쓰지 않는다. */
export function resetAllHoldingsCache(): void {
  cached = null;
  pending = null;
  generation++;
}
// 키를 바꾸면 30초 안에도 옛 계좌의 보유를 다시 쓰지 않는다
subscribeCredentialChange(resetAllHoldingsCache);
// 가져오기·수정·환율 변경 뒤에도 마찬가지 — 화면마다 `skipCache`를 챙기지 않아도 되게 여기서 버린다
subscribeDataChange(resetAllHoldingsCache);

/**
 * `forceRefresh`: 백엔드 캐시까지 건너뜀(새로고침 버튼). `skipCache`: 이 모듈의 30초 재사용만 건너뜀 — 데이터가 바뀐 뒤(CSV 가져오기 등)
 * 다시 받을 때. 진행 중인 받기가 있으면 그건 같이 기다린다(방금 시작한 받기는 바뀐 데이터를 이미 본다).
 */
export function loadAllHoldings(opts: { forceRefresh?: boolean; skipCache?: boolean } = {}): Promise<AllHoldings> {
  if (!opts.forceRefresh && !opts.skipCache && cached && Date.now() - cached.at < 30_000) return Promise.resolve(cached.value);
  if (pending && !opts.forceRefresh) return pending;
  const gen = generation;
  const p: Promise<AllHoldings> = fetchAllHoldings({ forceRefresh: opts.forceRefresh })
    .then((value) => {
      // 모두 실패한 결과는 다시 쓰지 않는다 — 다음 화면이나 "다시 시도"가 바로 다시 받게
      if (gen === generation && !value.holdingsUnknown) cached = { at: Date.now(), value };
      return value;
    })
    .finally(() => {
      // 그 사이 비웠거나 새로고침이 새 받기를 시작했으면 그건 건드리지 않는다
      if (pending === p) pending = null;
    });
  pending = p;
  return p;
}

async function fetchAllHoldings(opts: { forceRefresh?: boolean }): Promise<AllHoldings> {
  const [rates, brokers] = await Promise.all([loadUsdKrwRates(opts), api.listBrokers()]);
  const { manual, live } = rates;
  const lines: HoldingLine[] = [];
  const failedBrokers: BrokerId[] = [];
  const failedReasons: Partial<Record<BrokerId, string>> = {};
  const fallbackBrokers: Partial<Record<BrokerId, string>> = {};
  const pcFetchedBrokers: BrokerId[] = [];
  const lastLiveBrokers: Partial<Record<BrokerId, string>> = {};
  const noteReason = (b: BrokerId, e: unknown) => {
    if (!failedReasons[b]) failedReasons[b] = (e as Error)?.message ?? String(e);
  };
  const failedAccounts: { broker: BrokerId; accountId: string }[] = [];
  const partialAccounts: { broker: BrokerId; accountId: string; markets: string[] }[] = [];

  const liveCash: Parameters<typeof resolveCash>[0] = [];
  const cashListFailed: BrokerId[] = [];
  let apiSucceeded = false;

  type Row = Omit<HoldingLine, 'broker'>;
  // API 증권사 하나 — 계좌 목록이 실패하면 listFailed, 계좌가 있는데 **모두** 실패하면 wholeFailed(둘 다 대체 보유 후보).
  // 계좌 일부만 실패하면 받은 것만. 계좌 실패는 이 증권사 몫으로 따로 모아, 대체하면 버리고 아니면 결과에 넣는다.
  const loadApiBroker = async (
    b: BrokerId
  ): Promise<{ rows: Row[]; listFailed: boolean; wholeFailed: boolean; failed: string[]; partial: typeof partialAccounts }> => {
    let accounts;
    try {
      accounts = await api.listAccounts(b, opts);
    } catch (e) {
      noteReason(b, e);
      cashListFailed.push(b);
      return { rows: [], listFailed: true, wholeFailed: isWholeBrokerFailure({ listFailed: true, accounts: 0, succeeded: 0 }), failed: [], partial: [] };
    }
    const failed: string[] = [];
    const ps = await Promise.all(
      accounts.map((a) =>
        api.getPortfolio(b, a.id, opts).catch((e: unknown) => {
          noteReason(b, e);
          failed.push(a.id);
          return null;
        })
      )
    );
    accounts.forEach((a, i) => {
      const p = ps[i];
      const usd = p?.cashBalanceUsd ?? null;
      const usdNone = p !== null && usd === null && USD_ROW_OPTIONAL.includes(b) && !p.failedMarkets?.length;
      liveCash.push({ broker: b, accountId: a.id, krw: p?.cashBalanceKrw ?? null, usd, ...(usdNone ? { usdNone } : {}) });
    });
    const got = ps.filter((p): p is NonNullable<typeof p> => p !== null);
    return {
      rows: got.flatMap((p) => p.positions.map((pos) => ({ ...pos, accountId: p.accountId }))),
      listFailed: false,
      wholeFailed: isWholeBrokerFailure({ listFailed: false, accounts: accounts.length, succeeded: got.length }),
      failed,
      partial: got.filter((p) => p.failedMarkets?.length).map((p) => ({ broker: b, accountId: p.accountId, markets: p.failedMarkets! })),
    };
  };

  /** 대체 보유가 있으면 그 행(휴대폰만 — 공급자가 없으면 늘 null). */
  const takeFallback = (b: BrokerId, reason: HoldingsFallbackReason): Row[] | null => {
    const fb = holdingsFallbackFor(b, reason);
    if (!fb) return null;
    // 마지막 조회 값과 PC 기준은 따로 적는다(표시 문구가 다르다) — 한 증권사는 둘 중 하나에만 들어간다.
    if (fb.source === 'last-live') lastLiveBrokers[b] = fb.exportedAt;
    else {
      fallbackBrokers[b] = fb.exportedAt;
      if (fb.source === 'pc-fetched') pcFetchedBrokers.push(b);
    }
    return fb.rows;
  };

  await Promise.all(
    brokers.map(async (b) => {
      const isApi = API_BROKER_IDS.includes(b.id);
      let rows: Row[];
      if (!b.configured) {
        // 키 없는 API 증권사 — 휴대폰은 시트의 PC 행으로(데스크톱은 공급자가 없어 예전처럼 건너뜀)
        if (!isApi) return;
        const fb = takeFallback(b.id, 'no-key');
        if (!fb) return;
        rows = fb;
        cashListFailed.push(b.id); // 키가 없어 예수금은 모른다
      } else if (isApi) {
        const r = await loadApiBroker(b.id);
        if (!r.wholeFailed) apiSucceeded = true;
        const fb = r.wholeFailed ? takeFallback(b.id, 'failed') : null;
        if (fb) {
          rows = fb; // 그 증권사의 실시간 행은 하나도 없다 — 섞이지 않는다
        } else {
          rows = r.rows;
          // 예전과 같은 분류: 계좌 목록부터 실패 = 증권사 실패, 계좌 조회 실패 = 계좌 실패
          if (r.listFailed) failedBrokers.push(b.id);
          for (const id of r.failed) failedAccounts.push({ broker: b.id, accountId: id });
          partialAccounts.push(...r.partial);
        }
      } else {
        rows = await api.listHoldingsStore({ broker: b.id }).catch(() => {
          failedBrokers.push(b.id);
          return [];
        });
      }
      for (const r of rows) {
        lines.push({
          broker: b.id,
          accountId: r.accountId ?? '',
          symbol: r.symbol,
          name: r.name,
          currency: r.currency,
          quantity: r.quantity,
          lastPrice: r.lastPrice,
          purchaseAmount: r.purchaseAmount,
          marketValue: r.marketValue,
          profitLossAmount: r.profitLossAmount,
          previousClose: r.previousClose ?? null,
          dailyProfitLossAmount: r.dailyProfitLossAmount ?? null,
        });
      }
    })
  );
  // 마지막으로 받은 예수금은 필요할 때만 읽는다. 백엔드가 위 조회의 성공한 값을 이미 저장한 뒤다.
  const needKnownCash = cashListFailed.length > 0 || liveCash.some((c) => c.krw === null || c.usd === null);
  const knownCash = needKnownCash ? await api.listCashBalances().catch(() => []) : [];
  return {
    lines,
    holdingsUnknown: lines.length === 0 && !apiSucceeded && failedBrokers.length + failedAccounts.length > 0,
    cash: resolveCash(liveCash, Array.isArray(knownCash) ? knownCash : [], cashListFailed),
    cashUnsupported: brokers.map((b) => b.id).filter((id) => !API_BROKER_IDS.includes(id) && lines.some((l) => l.broker === id)),
    fxRate: effectiveRate(manual, live),
    manualFxRate: manual,
    liveFxRate: live,
    failedBrokers,
    failedReasons,
    failedAccounts,
    partialAccounts,
    fallbackBrokers,
    pcFetchedBrokers,
    lastLiveBrokers,
    fxFallback: fxFallbackOf(rates),
  };
}

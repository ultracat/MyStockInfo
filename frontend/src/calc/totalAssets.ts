import { BROKER_LABELS } from '../brokers';
import { lastLiveText } from '../lastLive';
import type { BrokerId, CashBalanceRecord, ManualAsset, ManualAssetKind } from '../types';

// 총자산 = 주식 평가금액 + 증권사 예수금 + 직접 입력 자산 − 대출 — 순수 함수, 테스트 frontend/test/totalAssets.test.ts.
//
// 규칙:
// - **모르는 금액은 0으로 세지 않는다** — 합계에서 빼고 어느 증권사가 빠졌는지 문구(`cashNotes`)로 알린다.
// - 이번 조회가 예수금을 못 주면 마지막으로 받은 값을 시각과 함께 쓴다(`resolveCash`). 30일이 넘은 값은 모르는 것으로 본다.
// - 순자산 기록에 남길 총자산(`snapshotTotal`)은 **전부 지금 받은 값일 때만** — 하루만 예수금이 빠지거나 옛 값이 섞이면 그래프가 거짓으로 튄다.
//   CSV 증권사 예수금은 매일 똑같이 빠지므로 막지 않는다. 조회는 됐는데 달러 줄이 없는 계좌(`usdNone`)는 달러가 없는 것이다.

/** 계좌 하나의 예수금. `null` = 모름. `*AsOf`가 있으면 이번에 받은 값이 아니라 그 시각에 마지막으로 받은 값. */
export interface AccountCash {
  broker: BrokerId;
  /** 계좌 목록부터 못 받았고 남겨 둔 값도 없으면 빈 글자. */
  accountId: string;
  krw: number | null;
  usd: number | null;
  krwAsOf: string | null;
  usdAsOf: string | null;
  /** 해외 조회가 성공했고 달러 줄이 없었다 — `usd`가 null이어도 모르는 것이 아니다. */
  usdNone?: boolean;
}

export const MAX_LAST_CASH_AGE_MS = 30 * 24 * 60 * 60_000;
/**
 * 키움의 달러는 하루만 — 달러를 다 써서 줄이 사라진 것과 조회 실패를 구분할 수 없어(둘 다 null) 없어진 달러를 오래 더하지 않게 한다.
 * 이 값을 쓰는 동안은 화면에 시각이 붙고 총자산은 기록하지 않는다.
 */
export const MAX_LAST_KIWOOM_USD_AGE_MS = 24 * 60 * 60_000;

type LiveCash = Pick<AccountCash, 'broker' | 'accountId' | 'krw' | 'usd' | 'usdNone'>;

/** 이번 조회(`live` — 실패한 계좌는 둘 다 null)의 빈 곳을 마지막으로 받은 값으로 채운다. `listFailed`는 계좌 목록부터 실패한 증권사. */
export function resolveCash(live: LiveCash[], known: CashBalanceRecord[], listFailed: BrokerId[], now: number = Date.now()): AccountCash[] {
  const fresh = (a: CashBalanceRecord['krw'] | undefined, maxAge = MAX_LAST_CASH_AGE_MS) => (a && now - new Date(a.fetchedAt).getTime() <= maxAge ? a : null);
  const fill = (l: LiveCash): AccountCash => {
    const k = known.find((r) => r.broker === l.broker && r.accountId === l.accountId);
    const krw = l.krw === null ? fresh(k?.krw) : null;
    const usd = l.usd === null && !l.usdNone ? fresh(k?.usd, l.broker === 'kiwoom' ? MAX_LAST_KIWOOM_USD_AGE_MS : undefined) : null;
    return { ...l, krw: l.krw ?? krw?.amount ?? null, usd: l.usd ?? usd?.amount ?? null, krwAsOf: krw?.fetchedAt ?? null, usdAsOf: usd?.fetchedAt ?? null };
  };
  const unlisted = listFailed.flatMap((broker): LiveCash[] => {
    const ids = known.filter((r) => r.broker === broker).map((r) => r.accountId);
    return (ids.length ? ids : ['']).map((accountId) => ({ broker, accountId, krw: null, usd: null }));
  });
  return [...live, ...unlisted].map(fill);
}

export interface CashSummary {
  /** 아는 원화 예수금 합 — 하나도 모르면 null. */
  krw: number | null;
  usd: number | null;
  /** 원화 예수금을 모르는 계좌가 있는 증권사. */
  krwUnknown: BrokerId[];
  /** 원화는 알지만 달러 예수금을 모르는 계좌가 있는 증권사. */
  usdUnknown: BrokerId[];
  /** 예수금을 주는 API가 없는 증권사(보유가 있는 CSV 증권사). */
  unsupported: BrokerId[];
  /** 마지막으로 받은 값을 쓴 증권사와 그중 가장 오래된 시각. */
  staleKrw: Partial<Record<BrokerId, string>>;
  staleUsd: Partial<Record<BrokerId, string>>;
}

export function summarizeCash(cash: AccountCash[], unsupported: BrokerId[]): CashSummary {
  const sum = (vs: (number | null)[]) => {
    const got = vs.filter((v): v is number => v !== null);
    return got.length ? got.reduce((a, b) => a + b, 0) : null;
  };
  const brokersOf = (list: AccountCash[]) => [...new Set(list.map((c) => c.broker))];
  const oldest = (key: 'krwAsOf' | 'usdAsOf') => {
    const out: Partial<Record<BrokerId, string>> = {};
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

const names = (brokers: BrokerId[]) => brokers.map((b) => BROKER_LABELS[b]).join('·');

/** 예수금 합계에서 빠진 것·마지막으로 받은 값을 쓴 것을 알리는 문구. `krwOnly`면 달러 이야기는 뺀다(리밸런싱). */
export function cashNotes(c: CashSummary, opts: { krwOnly?: boolean; usdUnconverted?: boolean } = {}, now: number = Date.now()): string[] {
  const notes: string[] = [];
  if (c.krwUnknown.length) notes.push(`예수금을 받지 못해 일부 또는 전부 빠졌습니다: ${names(c.krwUnknown)}`);
  if (c.unsupported.length) notes.push(`예수금을 알 수 없어 뺐습니다: ${names(c.unsupported)}`);
  if (!opts.krwOnly && c.usdUnknown.length) notes.push(`달러 예수금을 알 수 없어 뺐습니다: ${names(c.usdUnknown)}`);
  if (!opts.krwOnly && opts.usdUnconverted) notes.push('환율이 없어 달러 예수금을 뺐습니다.');
  const stale: Partial<Record<BrokerId, string>> = { ...c.staleKrw };
  if (!opts.krwOnly) {
    for (const [b, at] of Object.entries(c.staleUsd) as [BrokerId, string][]) if (!stale[b] || at < stale[b]) stale[b] = at;
  }
  for (const [b, at] of Object.entries(stale) as [BrokerId, string][]) notes.push(`${BROKER_LABELS[b]} 예수금 — ${lastLiveText(at, now)}`);
  return notes;
}

export interface TotalAssets {
  stockKrw: number;
  /** 원화 환산 예수금 — 하나도 모르면 null. */
  cashKrw: number | null;
  /** 직접 입력 자산 합(대출 제외)·대출 합 — 아직 못 받았으면 null. */
  manualKrw: number | null;
  loanKrw: number | null;
  /** 아는 것만 더한 총자산 — 직접 입력 자산을 못 받았으면 null(대출이 빠진 큰 값을 보이지 않게). */
  totalKrw: number | null;
  cash: CashSummary;
  usdUnconverted: boolean;
}

export function totalAssets(i: { stockKrw: number; cash: CashSummary; manualAssets: ManualAsset[] | null; fxRate: number | null }): TotalAssets {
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
 * 오늘 순자산 기록에 남길 총자산. `undefined` = 이번엔 온전히 모름(주식 합계가 그대로일 때만 같은 날 앞서 남긴 값을 둔다 — 백엔드 upsertSnapshot),
 * `null` = 예수금도 직접 입력 자산도 없어 총자산이 주식과 같음(남기지 않는다 — 나중에 자산을 넣은 날부터 시작하게).
 * 주식 쪽이 온전한지는 부르는 쪽(overviewStore.ts)이 먼저 본다.
 */
export function snapshotTotal(t: TotalAssets, manualCount: number): number | null | undefined {
  const { cash } = t;
  if (t.totalKrw === null || t.usdUnconverted || cash.krwUnknown.length || cash.usdUnknown.length) return undefined;
  if (Object.keys(cash.staleKrw).length || Object.keys(cash.staleUsd).length) return undefined;
  return t.cashKrw === null && manualCount === 0 ? null : Math.round(t.totalKrw);
}

export const MANUAL_ASSET_LABELS: Record<ManualAssetKind, string> = {
  DEPOSIT: '예금·적금',
  CASH: '현금',
  REAL_ESTATE: '부동산',
  OTHER: '기타 자산',
  LOAN: '대출',
};

export interface ManualAssetDraft {
  id: string | null;
  name: string;
  kind: ManualAssetKind;
  amount: string;
}

/** 입력칸 → 새 목록. 틀리면 `error`. 금액이 바뀌었거나 새 항목이면 기준일을 오늘로 한다. */
export function applyManualAssetDraft(list: ManualAsset[], d: ManualAssetDraft, today: string, newId: string): { list: ManualAsset[] } | { error: string } {
  const name = d.name.trim();
  if (!name || name.length > 50) return { error: '이름을 50자 이내로 입력하세요.' };
  const text = d.amount.replace(/[,\s]/g, '');
  const amountKrw = Math.round(Number(text));
  if (!text || !Number.isFinite(amountKrw) || amountKrw < 0 || amountKrw > 1e13) return { error: '금액을 0 이상의 숫자로 입력하세요. 대출도 빼기 기호 없이 적습니다.' };
  const prev = list.find((a) => a.id === d.id);
  const next: ManualAsset = { id: prev?.id ?? newId, name, kind: d.kind, amountKrw, updatedOn: prev && prev.amountKrw === amountKrw ? prev.updatedOn : today };
  return { list: prev ? list.map((a) => (a === prev ? next : a)) : [...list, next] };
}

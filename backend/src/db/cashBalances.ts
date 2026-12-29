import { appStore } from '../core/platform';
import type { BrokerId } from '../brokerIds';

/**
 * 계좌별 예수금의 **마지막으로 받은 값**(`cash-balances.json`, 2026-12-30) — 실시간 조회가 예수금을 못 주면(null·계좌 조회 실패) 대시보드 총자산이
 * "마지막 조회 14:05"로 대신 보인다. API 증권사만(모의투자 제외). 보유 조회 라우트(core/routes/brokers.ts)가 성공할 때마다 쓰고,
 * 계좌 목록에서 사라진 계좌와 키를 저장·삭제한 증권사는 지운다. 다시 받으면 되는 값이라 손상되면 비운다('reset').
 */
export interface CashAmount {
  amount: number;
  /** 증권사에서 받은 시각(ISO). */
  fetchedAt: string;
}

export interface CashBalanceRecord {
  broker: BrokerId;
  accountId: string;
  krw: CashAmount | null;
  usd: CashAmount | null;
}

function store() {
  return appStore<CashBalanceRecord[]>('cash-balances.json', [], { onCorrupt: 'reset' });
}

export function listCashBalances(): CashBalanceRecord[] {
  return store().read();
}

/**
 * 해외 잔고를 받았는데 달러 줄이 없으면 "달러 예수금 없음"인 증권사(해외 조회 실패는 `failedMarkets`로 따로 온다). 토스·키움은 null이
 * 조회 실패일 수 있어 앞의 값을 남긴다.
 */
const USD_ROW_OPTIONAL: readonly BrokerId[] = ['kis', 'nh', 'ls', 'db'];

/** 성공한 보유 조회의 예수금을 남긴다 — 통화마다 따로, 못 받은 통화는 앞의 값을 그대로 둔다. */
export function recordCashBalance(
  broker: BrokerId,
  accountId: string,
  got: { cashBalanceKrw: number | null; cashBalanceUsd: number | null; failedMarkets?: string[] },
  now: Date = new Date()
): void {
  const at = now.toISOString();
  const amountOf = (v: number | null): CashAmount | null => (typeof v === 'number' && Number.isFinite(v) ? { amount: v, fetchedAt: at } : null);
  const krw = amountOf(got.cashBalanceKrw);
  const usd = amountOf(got.cashBalanceUsd);
  const usdGone = usd === null && USD_ROW_OPTIONAL.includes(broker) && !got.failedMarkets?.length;
  store().update((cur) => {
    const prev = cur.find((r) => r.broker === broker && r.accountId === accountId);
    const next: CashBalanceRecord = { broker, accountId, krw: krw ?? prev?.krw ?? null, usd: usd ?? (usdGone ? null : (prev?.usd ?? null)) };
    const rest = cur.filter((r) => r !== prev);
    return next.krw || next.usd ? [...rest, next] : rest;
  });
}

/** 계좌 목록을 받았다 — 목록에 없는 계좌의 값을 지운다. 빈 목록은 무시한다(knownAccounts.ts와 같은 규칙). */
export function pruneCashBalances(broker: BrokerId, accountIds: string[]): void {
  if (accountIds.length === 0) return;
  if (store().read().some((r) => r.broker === broker && !accountIds.includes(r.accountId))) {
    store().update((cur) => cur.filter((r) => r.broker !== broker || accountIds.includes(r.accountId)));
  }
}

/** 키를 저장·삭제했다 — 다른 계좌의 값일 수 있어 그 증권사 값을 모두 지운다. */
export function clearCashBalances(broker: BrokerId): void {
  if (store().read().some((r) => r.broker === broker)) store().update((cur) => cur.filter((r) => r.broker !== broker));
}

import { fetchTossAccounts, fetchTossTransactions, type TossTransaction } from './tossClient';
import { withCache } from '../responseCache';

// 토스증권 계좌의 **실제 투자원금** — 거래내역(`GET /api/v1/transactions`)에서 계좌 밖과 오간 현금만 모은다.
// 분류(공식 스펙 v1.2.28의 TransactionType + 실제 응답 관찰, 2026-11-09):
// - 원금으로 센다: `DEPOSIT`/`WITHDRAWAL` 중 **종목·상품이 없는 것**(`assetClass === null`, 은행 이체).
// - 원금이 아니다: 종목이 붙은 `DEPOSIT`(국내 ETF 분배금·외화세금환급 — 배당 동기화가 쓰는 것), 종목이 붙은
//   `WITHDRAWAL`(전부 tax>0 — 분배금 등의 세금 출금으로 보임), 채권(`BOND`) 원리금·세금, `INTEREST`, `FEE`.
// - `EXCHANGE_IN`/`EXCHANGE_OUT`(환전)은 계좌 안에서 통화만 바뀌는 것이라 원금이 아니다.
// - `SECURITIES_TRANSFER_IN`/`OUT`(타사 이관 입고·출고, 주식배당)은 **금액이 null**이라 원금에 넣을 수 없다 —
//   건수만 센다 — 쓰는 쪽은 그만큼 입금 기준 수익이 부풀 수 있음을 알 수 있다.
// - 미결제·취소 거래는 건너뛴다(취소 거래만 목록에 남고 원거래는 빠지므로 — 배당 동기화와 같은 이유).

/**
 * One calendar year of external cash flows (bank transfers in/out of the account), by settlement-date year. Amounts are numbers in their own currency.
 *
 * 연도별(결제일 기준) 계좌 밖과 오간 현금 — 금액은 각 통화 그대로의 숫자.
 */
export interface CashFlowYear {
  /** Year, "YYYY". / 연도. */
  year: string;
  /** KRW deposited (bank transfers in). / 원화 입금. */
  depositKrw: number;
  /** KRW withdrawn (bank transfers out). / 원화 출금. */
  withdrawalKrw: number;
  /** USD deposited. / 달러 입금. */
  depositUsd: number;
  /** USD withdrawn. / 달러 출금. */
  withdrawalUsd: number;
}

/**
 * Invested-principal summary of one Toss account: only cash that crossed the account boundary (bank deposits/withdrawals without a symbol).
 * Dividends, ETF distributions, tax refunds, FX exchanges, bond flows, interest and fees are excluded; unsettled and cancelled transactions are skipped.
 * Securities transfers in/out carry no amount, so they are only counted (`transferIn`/`transferOut`).
 *
 * 토스증권 계좌 하나의 실제 투자원금 요약 — 종목 없는 입출금(은행 이체)만 센다. 배당·분배금·세금환급·환전·채권·이자·수수료는 빼고,
 * 미결제·취소 거래는 건너뛴다. 타사 이관 입고·출고는 금액이 없어 건수만 센다.
 */
export interface CashFlowSummary {
  /** Earliest settlement date (YYYY-MM-DD) of a counted transaction, or null if none. / 센 거래 중 가장 이른 결제일. */
  firstDate: string | null;
  /** Total KRW deposited. / 원화 입금 합계. */
  depositKrw: number;
  /** Total KRW withdrawn. / 원화 출금 합계. */
  withdrawalKrw: number;
  /** Total USD deposited. / 달러 입금 합계. */
  depositUsd: number;
  /** Total USD withdrawn. / 달러 출금 합계. */
  withdrawalUsd: number;
  /**
   * Net principal in KRW: KRW net deposits + USD net deposits converted at each transaction's own exchange rate. Null if any USD transaction has no rate.
   *
   * 달러 입출금을 그 거래의 환율로 원화 환산한 순입금(KRW 순입금 + USD 순입금×환율). 환율 없는 달러 거래가 있으면 null.
   */
  netPrincipalKrw: number | null;
  /** Per-year breakdown, ascending by year. / 연도별 내역(오름차순). */
  byYear: CashFlowYear[];
  /**
   * Monthly net deposits in KRW (deposits +, withdrawals −), months with zero omitted, ascending — for a deposit-based annualized return (XIRR).
   * USD transactions without a rate are left out.
   *
   * 월별 순입금(원화 환산, 입금 + / 출금 −) — 입금 기준 연환산 수익률(XIRR) 계산용. 환율 없는 달러 거래는 빠진다.
   */
  byMonth: Array<{ month: string; netKrw: number }>;
  /** Number of securities transfers in (no amount available). / 타사 이관 입고 건수(금액 없음). */
  transferIn: number;
  /** Number of securities transfers out (no amount available). / 타사 이관 출고 건수(금액 없음). */
  transferOut: number;
}

/** 월별 순입금 맵 → 정렬된 목록(0원인 달은 뺀다). NH·키움 요약도 같이 쓴다. */
export function monthRows(months: Map<string, number>): Array<{ month: string; netKrw: number }> {
  return [...months.entries()]
    .filter(([, v]) => Math.round(v) !== 0)
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([month, v]) => ({ month, netKrw: Math.round(v) }));
}

export function summarizeTossCashFlows(txns: TossTransaction[]): CashFlowSummary {
  const years = new Map<string, CashFlowYear>();
  const s: CashFlowSummary = {
    firstDate: null, depositKrw: 0, withdrawalKrw: 0, depositUsd: 0, withdrawalUsd: 0,
    netPrincipalKrw: 0, byYear: [], byMonth: [], transferIn: 0, transferOut: 0,
  };
  const months = new Map<string, number>();
  let usdKrw = 0;
  let usdUnconvertible = false;
  for (const t of txns) {
    if (!t.settled || t.isCancellation) continue;
    if (t.transactionType === 'SECURITIES_TRANSFER_IN') { s.transferIn++; continue; }
    if (t.transactionType === 'SECURITIES_TRANSFER_OUT') { s.transferOut++; continue; }
    const isDep = t.transactionType === 'DEPOSIT';
    if (!(isDep || t.transactionType === 'WITHDRAWAL') || t.assetClass !== null || t.symbol) continue;
    if (t.currency !== 'KRW' && t.currency !== 'USD') continue;
    const amount = Number(t.amount ?? t.netAmount);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    const y = t.settlementDate.slice(0, 4);
    let row = years.get(y);
    if (!row) years.set(y, (row = { year: y, depositKrw: 0, withdrawalKrw: 0, depositUsd: 0, withdrawalUsd: 0 }));
    if (!s.firstDate || t.settlementDate < s.firstDate) s.firstDate = t.settlementDate;
    const sign = isDep ? 1 : -1;
    const m = t.settlementDate.slice(0, 7);
    if (t.currency === 'KRW') {
      if (isDep) { s.depositKrw += amount; row.depositKrw += amount; } else { s.withdrawalKrw += amount; row.withdrawalKrw += amount; }
      months.set(m, (months.get(m) ?? 0) + sign * amount);
    } else {
      if (isDep) { s.depositUsd += amount; row.depositUsd += amount; } else { s.withdrawalUsd += amount; row.withdrawalUsd += amount; }
      const fx = Number(t.exchangeRate);
      if (Number.isFinite(fx) && fx > 0) {
        usdKrw += sign * amount * fx;
        months.set(m, (months.get(m) ?? 0) + sign * amount * fx);
      } else usdUnconvertible = true;
    }
  }
  s.netPrincipalKrw = usdUnconvertible ? null : s.depositKrw - s.withdrawalKrw + usdKrw;
  s.byYear = [...years.values()].sort((a, b) => (a.year < b.year ? -1 : 1));
  s.byMonth = monthRows(months);
  return s;
}

/**
 * Cash-flow summary of one Toss account, keyed by `accountSeq`. Account aliases are not known here; your code attaches them.
 *
 * 계좌별 요약 — 계좌 별칭(`label`)은 모른다(쓰는 쪽이 붙인다).
 */
export interface TossAccountCashFlowsBase extends CashFlowSummary {
  /** Toss account sequence number, as a string. / 토스 계좌 순번(문자열). */
  accountSeq: string;
  /** Account number as returned by Toss, or null. / 토스가 준 계좌번호(없으면 null). */
  accountNo: string | null;
}

/**
 * Fetches the invested-principal summary of every Toss account: lists the accounts, then pages through each account's full transaction history
 * (deposit, withdrawal and securities-transfer types) and summarizes it. Cached for 1 hour because it reads the whole history; pass `forceRefresh` to bypass.
 * Throws if the transaction list cannot be fetched completely.
 *
 * 모든 토스 계좌의 입출금 요약 — 거래내역 전체 기간을 받으므로 1시간 캐시.
 */
export function fetchTossCashFlows(opts: { forceRefresh?: boolean } = {}): Promise<TossAccountCashFlowsBase[]> {
  return withCache(
    'toss:cash-flows',
    3600_000,
    async () => {
      const accounts = await fetchTossAccounts();
      const out: TossAccountCashFlowsBase[] = [];
      for (const a of accounts) {
        const txns = await fetchTossTransactions(a.accountSeq, {
          types: ['DEPOSIT', 'WITHDRAWAL', 'SECURITIES_TRANSFER_IN', 'SECURITIES_TRANSFER_OUT'],
        });
        out.push({ accountSeq: String(a.accountSeq), accountNo: a.accountNo ?? null, ...summarizeTossCashFlows(txns) });
      }
      return out;
    },
    opts
  );
}

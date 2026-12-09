import { fetchTossAccounts, fetchTossTransactions, type TossTransaction } from './tossClient';
import type { DividendSyncKind } from '../types';

type TossAccount = Awaited<ReturnType<typeof fetchTossAccounts>>[number];

// 토스증권 배당 후보 — 공식 거래내역 API(`GET /api/v1/transactions`)에서 배당을 골라 낸다.
// 계좌의 배당 기록 전체를 이 결과로 바꿔 쓰는 쪽이 있으므로, 목록이 잘리면 던진다(연속조회 상한).
//
// 아래 분류 규칙은 독립적으로 기록한 배당 내역을 API 응답과 한 건씩 대조해 확인한 것이다
// (2026-11-09, 전부 설명됨, 날짜 차이 0일):
// - `DIVIDEND`: 일반 배당. 저장 금액은 세후(`netAmount`), 세금은 `tax`(배당 기록의 `amount`는 세후 기준).
//   미국 배당은 현지 원천징수가 이미 빠진 금액이라 tax=0, amount=netAmount.
// - **국내 ETF 분배금은 `DIVIDEND`가 아니라 `DEPOSIT`(symbol 있음, KRW)로 온다.**
// - **종목이 붙은 USD `DEPOSIT`은 "외화세금환급"**(토스 앱 라벨로 확인 — 미국 ETF 배당의
//   원천징수분이 이듬해 원금반환 재분류로 돌려받는 돈, 배당 회차마다 1건). 배당 후보에
//   넣되 메모 `외화세금환급`을 붙인다(쓰는 쪽이 메모로 가를 수 있게).
// - **우선주 배당은 보통주 코드·보통주 ISIN으로 온다**(123455 → 123450). 저장 코드는 보유·매매한
//   같은 회사 코드를 따른다(`tossHeldShareClass`).

export const TAX_REFUND_MEMO = '외화세금환급';

export interface TossDividendCandidate {
  symbol: string;
  currency: 'KRW' | 'USD';
  /** 세후(실수령). */
  amount: number;
  tax: number;
  paidDate: string;
  kind: DividendSyncKind;
  memo: string | null;
}

export interface ClassifyResult {
  candidates: TossDividendCandidate[];
  skipped: { unsettled: number; cancellation: number; other: number };
}

/** 거래내역 → 배당 기록 후보. 미결제(`settled=false`)는 결제된 뒤 동기화 때 들어오고, 취소 거래는
 *  원거래가 목록에서 이미 빠지므로(문서) 둘 다 건너뛴다. 종목 없는 입금(은행 입금)도 건너뛴다. */
export function classifyTossTransactions(txns: TossTransaction[]): ClassifyResult {
  const candidates: TossDividendCandidate[] = [];
  const skipped = { unsettled: 0, cancellation: 0, other: 0 };
  for (const t of txns) {
    if (!t.settled) { skipped.unsettled++; continue; }
    if (t.isCancellation) { skipped.cancellation++; continue; }
    const currency = t.currency === 'KRW' || t.currency === 'USD' ? t.currency : null;
    const amount = Number(t.netAmount);
    if (!currency || !t.symbol || !Number.isFinite(amount) || amount <= 0) { skipped.other++; continue; }

    let kind: DividendSyncKind | null = null;
    if (t.transactionType === 'DIVIDEND') kind = 'dividend';
    else if (t.transactionType === 'DEPOSIT') kind = currency === 'KRW' ? 'etfDistribution' : 'taxRefund';
    if (!kind) { skipped.other++; continue; }

    const tax = Number(t.tax);
    candidates.push({
      symbol: t.symbol,
      currency,
      amount,
      tax: Number.isFinite(tax) && tax > 0 ? tax : 0,
      paidDate: t.settlementDate,
      kind,
      memo: kind === 'taxRefund' ? TAX_REFUND_MEMO : null,
    });
  }
  return { candidates, skipped };
}

/** 국내 6자리 코드는 앞 5자리가 같으면 같은 회사의 보통주/우선주다(123450 / 123455). */
function companyKey(symbol: string): string {
  const s = symbol.toUpperCase();
  return /^\d{6}$/.test(s) ? `${s.slice(0, 5)}*` : s;
}

/**
 * Picks the symbol to store for a Toss dividend. Toss pays preferred-share dividends under the common-share code, so among symbols of the same company
 * (domestic 6-digit codes sharing the first 5 digits): if exactly one appears in `positionSymbols` (held/traded), that one is used; if more than one does,
 * the API symbol is returned without looking at `recordedSymbols`; if none does, `recordedSymbols` is checked the same way (exactly one → that one,
 * none or more than one → the API symbol). Non-6-digit symbols are returned unchanged. Pure function.
 *
 * 저장할 종목 코드를 고른다. 토스는 우선주 배당을 보통주 코드로 주므로, 같은 회사 코드(국내 6자리, 앞 5자리가 같음) 가운데
 *  **보유·매매한** 코드가 딱 하나면 그 코드를 쓴다. 보유·매매에 둘 이상이면 배당 기록은 보지 않고 API 코드를 그대로 쓴다.
 *  보유·매매에 하나도 없을 때만 배당 기록에서 같은 방법으로 찾고(딱 하나면 그 코드), 없거나 둘 이상이면 API 코드를 그대로 쓴다.
 */
export function tossHeldShareClass(
  apiSymbol: string,
  positionSymbols: ReadonlySet<string>,
  recordedSymbols: ReadonlySet<string> = new Set()
): string {
  if (!/^\d{6}$/.test(apiSymbol)) return apiSymbol;
  for (const pool of [positionSymbols, recordedSymbols]) {
    const sameCompany = [...pool].filter((s) => companyKey(s) === companyKey(apiSymbol));
    if (sameCompany.length === 1) return sameCompany[0];
    if (sameCompany.length > 1) return apiSymbol; // 보통주·우선주를 둘 다 다룸 — 어느 쪽인지 알 수 없다
  }
  return apiSymbol;
}

/**
 * Fetches dividend candidates for every Toss account: refreshes the account list, pages through each account's DIVIDEND and DEPOSIT transactions and classifies them
 * (dividends, domestic ETF distributions, USD tax refunds). Amounts are after tax. `skipped` counts unsettled and cancelled transactions. Not cached.
 * Throws if any transaction list cannot be fetched completely, so a truncated list is never returned. Account aliases, share-class fixes and storage are up to your code.
 *
 * 모든 토스 계좌의 배당 후보를 API에서 받는다(계좌마다 DIVIDEND·DEPOSIT 거래내역을 받아 배당·국내 ETF 분배금·달러 세금환급으로 분류).
 *  금액은 세후. 하나라도 끝까지 받지 못하면 던진다. 로컬 저장소는 모른다(계좌 별칭·우선주 코드 보정·종목명·기록 교체는 쓰는 쪽이 한다).
 */
export async function fetchTossDividendCandidates(): Promise<{
  accounts: TossAccount[];
  perAccount: Array<{ account: TossAccount; candidates: TossDividendCandidate[]; skipped: number }>;
}> {
  const accounts = await fetchTossAccounts({ forceRefresh: true });
  const perAccount: Array<{ account: TossAccount; candidates: TossDividendCandidate[]; skipped: number }> = [];
  for (const account of accounts) {
    const txns = await fetchTossTransactions(account.accountSeq, { types: ['DIVIDEND', 'DEPOSIT'] });
    const { candidates, skipped } = classifyTossTransactions(txns);
    perAccount.push({ account, candidates, skipped: skipped.unsettled + skipped.cancellation });
  }
  return { accounts, perAccount };
}

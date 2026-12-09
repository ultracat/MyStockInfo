// DB증권 배당 후보 — 토스·한투·NH·키움과 같은 모양(그 계좌 배당 전체를 돌려주므로 쓰는 쪽이 통째로 바꿔 쓸 수 있다). 원화는 국내 계좌 거래내역 입출금
// (CDPCQ04700, xingFamily.classifyLedgerDividends), 달러는 해외 거래내역(CAZCQ01600)의 "배당금입금(외화)"(세전)·"배당세출금(외화)"
// (원천세) 두 줄을 같은 날·같은 종목끼리 짝지어 세후 = 입금 − 세출금(⚠ 가정, 공식 예시 근거). NH처럼 **원화·달러 모두 동기화 소유**.
// 해외 조회가 실패하면 동기화를 통째로 실패시킨다(일부만 받은 채 교체하면 달러 배당이 지워진다).
// ⚠ 실키 미검증 — `npm run check:db`가 판정한다.
import { classifyLedgerDividends, xNum, xStr, ymdDash, type LedgerDividend } from '../xingFamily';
import { kstToday } from '../util/kstDate';
import type { DbResponses } from './dbSpec.gen';
import { fetchDbLedger, fetchDbOverseasLedger, getDbAccountId } from './dbClient';

type Elem<V> = V extends readonly (infer E)[] ? E : V;
type OverseasLedgerRow = Elem<NonNullable<DbResponses['CAZCQ01600']['Out']>>;

/** 센트 단위 반올림 — 여러 줄을 더한 부동소수 오차(0.1 + 0.2)를 없앤다. */
const cents = (v: number) => Math.round(v * 100) / 100;

/** 해외 배당 — 입금·세출금 두 줄을 (거래일, 종목)으로 합친다. 금액은 외화 거래금액(`FcurrTrdAmt`, 없으면 `AstkBnsAmt`). USD만. */
export function classifyDbOverseasDividends(rows: OverseasLedgerRow[]): LedgerDividend[] {
  const groups = new Map<string, { symbol: string; name: string; paidDate: string; gross: number; tax: number }>();
  for (const r of rows) {
    const summary = xStr(r.SmryNm);
    if (!summary.includes('배당') || /취소|정정/.test(summary) || xStr(r.CrcyCode).toUpperCase() !== 'USD') continue;
    const symbol = xStr(r.SymCode) || xStr(r.AstkIsuNo).replace(/\.US$/i, '');
    const paidDate = ymdDash(r.TrdDt);
    if (!symbol || !paidDate) continue;
    const key = `${paidDate}|${symbol}`;
    const g = groups.get(key) ?? { symbol, name: xStr(r.AstkHanglIsuNm) || symbol, paidDate, gross: 0, tax: 0 };
    const amt = Math.abs(xNum(r.FcurrTrdAmt)) || Math.abs(xNum(r.AstkBnsAmt));
    if (/세출금|세금|원천/.test(summary)) g.tax += amt;
    else if (summary.includes('입금')) g.gross += amt;
    groups.set(key, g);
  }
  return [...groups.values()]
    .filter((g) => g.gross > 0)
    .map((g) => ({ symbol: g.symbol, name: g.name, currency: 'USD' as const, amount: cents(g.gross - g.tax), tax: cents(g.tax), paidDate: g.paidDate, kind: 'dividend' as const }));
}

const SYNC_FROM = '2015-01-01';

/**
 * One DB Securities dividend candidate returned by `fetchDbDividendCandidates`: symbol, name, currency (KRW or USD), after-tax `amount`, withheld
 * `tax`, `paidDate` (YYYY-MM-DD) and `kind`.
 *
 * DB증권 배당 후보 한 건(`fetchDbDividendCandidates`의 `candidates`).
 */
export type DbDividendCandidate = LedgerDividend;

/**
 * Fetches the DB Securities account id and dividend candidates from the domestic ledger (KRW) and the overseas ledger (USD) since 2015-01-01,
 * bypassing caches. `isTaxDeferred(accountId)` marks tax-deferred accounts (applied to KRW rows). Returns `{ accountId, candidates }`; it does
 * not touch local storage. Unverified with real keys.
 *
 * 계좌번호와 원화(국내 거래내역)·달러(해외 거래내역) 배당 후보를 API에서 받는다 — 로컬 저장소는 모른다(기록 교체는 쓰는 쪽이 한다).
 */
export async function fetchDbDividendCandidates(isTaxDeferred: (accountId: string) => boolean): Promise<{ accountId: string; candidates: DbDividendCandidate[] }> {
  const accountId = await getDbAccountId();
  const today = kstToday();
  const [domestic, overseas] = await Promise.all([
    fetchDbLedger(SYNC_FROM, today, '1', { forceRefresh: true }),
    fetchDbOverseasLedger(SYNC_FROM, today, { forceRefresh: true }),
  ]);
  const candidates: DbDividendCandidate[] = [...classifyLedgerDividends(domestic, { taxDeferred: isTaxDeferred(accountId) }), ...classifyDbOverseasDividends(overseas)];
  return { accountId, candidates };
}

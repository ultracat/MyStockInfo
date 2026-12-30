import { fetchTossDividendCandidates, tossHeldShareClass, type DividendSyncKind } from '@ultracat/korea-broker-api';
import { listDividends, replaceSyncedDividends, type NewDividendInput } from '../db/dividends';
import { listAccountLabels } from '../db/accountLabels';
import { rememberTossDividendAccount, resolveTossDividendAccounts, type TossAccountRef } from '../db/tossDividendAccounts';
import { listHoldings } from '../db/holdingsStore';
import { listTrades } from '../db/tradesStore';
import { resolveStockNames } from '../stockNameResolver';
import type { DividendSyncResult } from '../dividendSyncTypes';

// 토스증권 배당 동기화 — 분류 규칙(DIVIDEND·DEPOSIT·우선주 코드)은 증권사 모듈(brokers/src/toss/tossDividendSync.ts)에 있고,
// 여기는 그 후보를 **로컬 배당 기록에 덮어쓰는** 앱 쪽이다: 토스 계좌의 배당 기록은 동기화할 때마다 API 내용으로 통째로 교체된다
// (2026-11-09 사용자 결정). 그래서 토스 배당 행은 화면 수정·CSV/Sheets 가져오기 대상이 아니다(rowOwnership.ts의 `isDividendSyncOwned`).

let inFlight: Promise<DividendSyncResult> | null = null;

/** 모든 토스 계좌의 배당·국내 ETF 분배금·외화세금환급으로 그 계좌의 배당 기록을 통째로 교체한다.
 *  동시 호출은 실제 동기화 하나로 합친다(in-flight 공유). */
export function syncTossDividends(): Promise<DividendSyncResult> {
  if (!inFlight) inFlight = runSync().finally(() => { inFlight = null; });
  return inFlight;
}

async function runSync(): Promise<DividendSyncResult> {
  const { accounts, perAccount: fetched } = await fetchTossDividendCandidates();
  const result: DividendSyncResult = {
    broker: 'toss',
    added: 0,
    removed: 0,
    unchanged: 0,
    total: 0,
    byKind: { dividend: 0, etfDistribution: 0, taxRefund: 0 },
    skipped: 0,
  };

  // 우선주 코드 보정용 — 사용자가 토스에서 실제로 보유·매매한 코드, 그다음 기존 배당 기록의 코드.
  const allDividends = listDividends();
  const tossHoldings = listHoldings({ broker: 'toss' });
  const tossTrades = listTrades({ broker: 'toss' });
  const positionSymbols = new Set<string>([...tossHoldings.map((h) => h.symbol), ...tossTrades.map((t) => t.symbol)]);
  const recordedSymbols = new Set<string>(allDividends.filter((d) => d.broker === 'toss').map((d) => d.symbol));

  // 종목명: 이미 아는 이름(배당·보유·매매 기록) → 토스/KIS/KB 자동조회 → 그래도 없으면 심볼.
  const knownNames = new Map<string, string>();
  for (const r of [...tossHoldings, ...tossTrades, ...allDividends]) {
    if (r.name && r.name !== r.symbol && !knownNames.has(r.symbol.toUpperCase())) knownNames.set(r.symbol.toUpperCase(), r.name);
  }

  const refs: TossAccountRef[] = accounts.map((a) => ({ seq: String(a.accountSeq), accountNo: a.accountNo }));
  const labelNumbers = new Map(listAccountLabels('toss').flatMap((l) => (l.accountNumber ? [[l.accountId, l.accountNumber] as const] : [])));
  const names = resolveTossDividendAccounts(refs, labelNumbers);

  const perAccount: Array<{ ref: TossAccountRef; accountId: string; aliases: Set<string>; rows: Array<NewDividendInput & { kind: DividendSyncKind }> }> = [];
  for (const { account: acc, candidates, skipped } of fetched) {
    const seq = String(acc.accountSeq);
    // 배당 기록의 계좌 칸은 토스 accountSeq·API 계좌번호·별칭의 표시용 번호(예전 것 포함) 중 무엇으로든 적혀 있을 수 있다 —
    // 전부 같은 계좌로 보고 교체한다. 새 기록은 사람이 읽는 번호(표시용 번호 > API 계좌번호)로 쓴다.
    const { accountId, aliases } = names.get(seq)!;

    result.skipped += skipped;
    perAccount.push({
      ref: { seq, accountNo: acc.accountNo },
      accountId,
      aliases,
      rows: candidates.map((c) => ({
        broker: 'toss',
        accountId,
        symbol: tossHeldShareClass(c.symbol, positionSymbols, recordedSymbols),
        name: '',
        currency: c.currency,
        amount: c.amount,
        tax: c.tax,
        paidDate: c.paidDate,
        memo: c.memo,
        kind: c.kind,
      })),
    });
  }

  const unknown = [
    ...new Set(perAccount.flatMap((a) => a.rows.map((r) => r.symbol.toUpperCase())).filter((s) => !knownNames.has(s))),
  ];
  if (unknown.length > 0) {
    const { namesBySymbol } = await resolveStockNames(unknown).catch(() => ({ namesBySymbol: {} as Record<string, string> }));
    for (const [s, n] of Object.entries(namesBySymbol)) knownNames.set(s, n);
  }

  for (const { ref, accountId: name, aliases, rows } of perAccount) {
    const r = replaceSyncedDividends(
      'toss',
      // 계좌 칸이 빈 토스 기록은 토스 계좌가 하나뿐일 때만 그 계좌 것으로 본다.
      ({ accountId }) => (accountId ? aliases.has(accountId) : accounts.length === 1),
      rows.map(({ kind: _kind, ...row }) => ({ ...row, name: knownNames.get(row.symbol.toUpperCase()) ?? row.symbol }))
    );
    rememberTossDividendAccount(ref, name);
    result.added += r.added;
    result.removed += r.removed;
    result.unchanged += r.unchanged;
    result.total += rows.length;
    for (const row of rows) result.byKind[row.kind]++;
  }
  return result;
}

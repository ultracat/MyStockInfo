import { fetchTossDividendCandidates, tossHeldShareClass } from '@ultracat/korea-broker-api';
import { listDividends } from '../db/dividends';
import { tossDisplayNumbers } from '../db/accountLabels';
import { replaceTossDividends } from '../db/tossDividends';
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

  const symbolOf = (symbol: string) => tossHeldShareClass(symbol, positionSymbols, recordedSymbols);
  const unknown = [
    ...new Set(fetched.flatMap((a) => a.candidates.map((c) => symbolOf(c.symbol).toUpperCase())).filter((s) => !knownNames.has(s))),
  ];
  if (unknown.length > 0) {
    const { namesBySymbol } = await resolveStockNames(unknown).catch(() => ({ namesBySymbol: {} as Record<string, string> }));
    for (const [s, n] of Object.entries(namesBySymbol)) knownNames.set(s, n);
  }

  const bySeq = new Map(fetched.map((f) => [String(f.account.accountSeq), f]));
  const replaced = replaceTossDividends(
    accounts.map((a) => ({
      seq: String(a.accountSeq),
      accountNo: a.accountNo,
      rows: (bySeq.get(String(a.accountSeq))?.candidates ?? []).map((c) => {
        const symbol = symbolOf(c.symbol);
        return {
          broker: 'toss' as const,
          symbol,
          name: knownNames.get(symbol.toUpperCase()) ?? symbol,
          currency: c.currency,
          amount: c.amount,
          tax: c.tax,
          paidDate: c.paidDate,
          memo: c.memo,
        };
      }),
    })),
    tossDisplayNumbers()
  );
  Object.assign(result, replaced);
  for (const { candidates, skipped } of fetched) {
    result.skipped += skipped;
    result.total += candidates.length;
    for (const c of candidates) result.byKind[c.kind]++;
  }
  return result;
}

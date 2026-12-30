// 월간·연간 보고서(보고서 화면) — 순수 함수, 테스트 frontend/test/report.test.ts.
// 기간(YYYY-MM 또는 YYYY)에 들어가는 배당·매매·실현손익과 순자산 기록(일별 스냅샷)을 모은다. 보유 현황은 "작성 시점" 값이다
// (과거 시점의 보유를 재구성하지 않는다 — 보고서에 그렇게 적는다).
import type { DividendRecord, SnapshotRecord, StoredTrade } from '../types';
import type { RealizedSale } from './realizedGains';
import { estimateOverseasCapitalGainsTax } from './realizedGains';

export interface ReportInput {
  period: string; // YYYY-MM | YYYY
  dividends: DividendRecord[];
  trades: StoredTrade[];
  sales: RealizedSale[];
  /** 환율이 없어 실현손익을 계산하지 못한 종목(computeRealizedSales의 excludedSymbols). */
  excludedSymbols?: string[];
  snapshots: SnapshotRecord[];
  rateFor: (month: string) => number | null;
}

export interface Report {
  period: string;
  kind: 'month' | 'year';
  netWorth: { start: SnapshotRecord | null; end: SnapshotRecord | null; changeKrw: number | null };
  dividends: {
    totalKrw: number;
    count: number;
    unconvertedUsd: number;
    byMonth: Array<{ month: string; krw: number }>;
    topSymbols: Array<{ symbol: string; name: string; krw: number }>;
  };
  trades: { buyKrw: number; sellKrw: number; buyCount: number; sellCount: number; unconvertedUsd: number };
  realized: { totalKrw: number; overseasKrw: number; domesticKrw: number; /** 연간만. 환율이 없어 뺀 종목이 있으면 null. */ estimatedOverseasTaxKrw: number | null; count: number; overseasCount: number; /** 이 기간에 팔았지만 환율이 없어 뺀 종목 이름. */ excluded: string[] };
}

/**
 * 보고서를 보이고 PDF로 저장해도 되는가 — `doneKey`는 조회가 끝난(실패 포함) 달 목록(쉼표로 이은 것).
 * 월평균이 없는 달은 보유와 함께 오는 작성일 환율로 환산하므로 그런 달이 있으면 보유 조회도 끝나야 한다.
 */
export function reportRatesReady(usdMonths: string[], rates: Record<string, { rate: number } | null>, doneKey: string | null, holdingsDone: boolean): boolean {
  if (!usdMonths.length) return true;
  return doneKey === usdMonths.join(',') && (holdingsDone || usdMonths.every((m) => rates[m]));
}

export function buildReport(input: ReportInput, isTaxAdvantaged: (broker: string, accountId: string) => boolean): Report {
  const { period, rateFor } = input;
  const kind = period.length === 4 ? 'year' : 'month';
  const inPeriod = (date: string) => date.startsWith(period);
  const toKrw = (amount: number, currency: string, month: string): number | null => {
    if (currency !== 'USD') return amount;
    const r = rateFor(month);
    return r ? amount * r : null;
  };

  // 순자산 — 기간 안 첫 기록과 마지막 기록
  const snaps = input.snapshots.filter((s) => inPeriod(s.date)).sort((a, b) => (a.date < b.date ? -1 : 1));
  const start = snaps[0] ?? null;
  const end = snaps[snaps.length - 1] ?? null;

  // 배당
  let divTotal = 0;
  let divUnconverted = 0;
  let divCount = 0;
  const byMonth = new Map<string, number>();
  const bySymbol = new Map<string, { name: string; krw: number }>();
  for (const d of input.dividends) {
    if (!inPeriod(d.paidDate)) continue;
    divCount++;
    const month = d.paidDate.slice(0, 7);
    const v = toKrw(d.amount, d.currency, month);
    if (v === null) {
      divUnconverted += d.amount;
      continue;
    }
    divTotal += v;
    byMonth.set(month, (byMonth.get(month) ?? 0) + v);
    const cur = bySymbol.get(d.symbol) ?? { name: d.name, krw: 0 };
    cur.krw += v;
    bySymbol.set(d.symbol, cur);
  }

  // 매매
  const tr = { buyKrw: 0, sellKrw: 0, buyCount: 0, sellCount: 0, unconvertedUsd: 0 };
  for (const t of input.trades) {
    if (!inPeriod(t.executedAt)) continue;
    const v = toKrw(t.amount, t.currency, t.executedAt.slice(0, 7));
    if (t.side === 'BUY') tr.buyCount++;
    else tr.sellCount++;
    if (v === null) {
      tr.unconvertedUsd += t.amount;
      continue;
    }
    if (t.side === 'BUY') tr.buyKrw += v;
    else tr.sellKrw += v;
  }

  // 환율이 없어 뺀 종목 중 이 기간·일반 계좌에서 판 것 — 있으면 해외 손익은 일부뿐이고 세금은 알 수 없다
  const missing = new Set(input.excludedSymbols ?? []);
  const excluded = [
    ...new Map(
      input.trades
        .filter((t) => t.side === 'SELL' && missing.has(t.symbol) && inPeriod(t.executedAt) && !isTaxAdvantaged(t.broker, t.accountId))
        .map((t) => [t.symbol, t.name || t.symbol])
    ).values(),
  ];

  // 실현손익 — 일반 계좌만(ISA·연금은 과세 체계가 달라 실현손익 화면과 같이 뺀다)
  const sales = input.sales.filter((s) => inPeriod(s.date) && !isTaxAdvantaged(s.broker, s.accountId));
  const overseas = sales.filter((s) => s.currency !== 'KRW').reduce((s, x) => s + x.gainKrw, 0);
  const domestic = sales.filter((s) => s.currency === 'KRW').reduce((s, x) => s + x.gainKrw, 0);

  return {
    period,
    kind,
    netWorth: { start, end, changeKrw: start && end ? Math.round(end.totalMarketValueKrw - start.totalMarketValueKrw) : null },
    dividends: {
      totalKrw: Math.round(divTotal),
      count: divCount,
      unconvertedUsd: divUnconverted,
      byMonth: [...byMonth.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([month, krw]) => ({ month, krw: Math.round(krw) })),
      topSymbols: [...bySymbol.entries()]
        .map(([symbol, v]) => ({ symbol, name: v.name, krw: Math.round(v.krw) }))
        .sort((a, b) => b.krw - a.krw)
        .slice(0, 10),
    },
    trades: { ...tr, buyKrw: Math.round(tr.buyKrw), sellKrw: Math.round(tr.sellKrw) },
    realized: {
      totalKrw: Math.round(overseas + domestic),
      overseasKrw: Math.round(overseas),
      domesticKrw: Math.round(domestic),
      // 해외 양도세는 연 단위라 연간 보고서에만
      estimatedOverseasTaxKrw: kind === 'year' && !excluded.length ? estimateOverseasCapitalGainsTax(overseas) : null,
      count: sales.length,
      overseasCount: sales.filter((s) => s.currency !== 'KRW').length,
      excluded,
    },
  };
}

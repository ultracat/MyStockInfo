// 포트폴리오 점검 — 비중 몇 가지를 사용자가 정한 기준과 견준다. 분석 화면, 순수 함수, 테스트 frontend/test/portfolioCheck.test.ts.
//
// - 기준은 사용자의 참고 값이다(planner.json `checkLimits`). 문구는 사실만 적고 사고팔라고 하지 않는다.
// - **모르는 것은 통과가 아니다** — 보유·환율·현재가·섹터·예수금·유의사항 중 필요한 것을 모르면 'unknown'. 단 아는 것만으로 이미 기준을 넘었으면 'check'다.
// - 비중의 분모는 모든 계좌의 주식 평가금액(예수금 줄만 주식 + 예수금). 모의투자 계좌는 보유 목록(loadAllHoldings)에 처음부터 없다.
import { BROKER_LABELS } from '../brokers';
import type { CheckLimits } from '../types';
import { lookThrough } from './insights';
import { holdingValue, type FlatHolding, type SectorWeights, type ToKrw } from './overview';
import type { HoldingGaps } from './timeWeighted';
import { totalAssets, type CashSummary } from './totalAssets';

export type CheckId = keyof CheckLimits;
/** pass = 통과, check = 기준을 벗어남, unknown = 확인할 수 없음, none = 기준을 정하지 않음. */
export type CheckState = 'pass' | 'check' | 'unknown' | 'none';

export interface CheckRow {
  id: CheckId;
  label: string;
  /** 지금 비중(%, 소수 첫째 자리) — 모르면 null. */
  pct: number | null;
  /** 아는 것만으로 센 값이라 실제는 더 클 수 있다. */
  atLeast: boolean;
  limit: number | null;
  state: CheckState;
  text: string;
}

export const CHECK_LABELS: Record<CheckId, string> = {
  top1: '가장 큰 종목',
  top3: '상위 3종목',
  top5: '상위 5종목',
  sector: '가장 큰 섹터',
  currency: '가장 큰 통화',
  broker: '가장 큰 증권사',
  cash: '예수금',
  lookThrough: 'ETF 속까지 센 가장 큰 종목',
  warning: '매수 유의사항 종목',
  unclassified: '섹터를 모르는 보유',
};
export const CHECK_IDS = Object.keys(CHECK_LABELS) as CheckId[];
/** 이 항목만 기준보다 작으면 "확인"이다. */
export const isMinimum = (id: CheckId) => id === 'cash';

export interface CheckInput {
  holdings: FlatHolding[];
  holdingGaps: HoldingGaps;
  toKrw: ToKrw;
  limits: CheckLimits;
  /** null = 받는 중. */
  sectors: { weights: SectorWeights; available: boolean } | null;
  cash: CashSummary;
  fxRate: number | null;
  /** 이미 받아 둔 ETF 구성 종목 — 없으면 null. */
  etfs: Record<string, Array<{ symbol: string; name: string; weight: number }>> | null;
  /** null = 받는 중. */
  warnings: { bySymbol: Record<string, unknown[]>; checked: number } | null;
}

/** 소수 첫째 자리로. 0이 아니면 적어도 0.1 — "0.0%인데 기준 0%를 넘음"처럼 보이지 않게. */
const shown = (pct: number) => (pct > 0 ? Math.max(0.1, Math.round(pct * 10) / 10) : 0);
const pctText = (v: number) => `${v.toFixed(1)}%`;
const nameList = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} 외 ${names.length - 3}개` : names.join(', '));

interface Measured {
  /** 비중(%). null이면 `why`가 있다. */
  pct: number | null;
  /** "한 종목(가짜전자)이"처럼 비중 앞에 올 말. */
  subject?: string;
  /** 알지 못한 몫(%) — 더해서 기준을 넘을 수 있으면 통과로 보지 않는다. */
  unknownPct?: number;
  /** 알지 못한 까닭. `pct`가 있어도 있으면 "적어도"로 본다. */
  why?: string;
  note?: string;
}

function judge(id: CheckId, m: Measured, limit: number | null): CheckRow {
  const base = { id, label: CHECK_LABELS[id], limit };
  const unknown = (why: string): CheckRow => ({ ...base, pct: null, atLeast: false, state: 'unknown', text: why });
  if (m.pct === null) return unknown(m.why ?? '자료가 없습니다.');
  const pct = shown(m.pct);
  const fact = `${m.subject} ${pctText(pct)}입니다.`;
  const rule = limit === null ? '기준을 정하지 않았습니다.' : `정한 기준은 ${limit}%${isMinimum(id) ? ' 이상' : ''}입니다.`;
  const text = [fact, rule, m.why, m.note].filter(Boolean).join(' ');
  const row = { ...base, pct, atLeast: !!m.why, text };
  if (limit === null) return { ...row, state: 'none' };
  if (isMinimum(id)) return { ...row, state: pct < limit ? 'check' : 'pass' };
  if (pct > limit) return { ...row, state: 'check' };
  // 아는 몫만으로는 기준 안이지만 모르는 몫을 더하면 넘을 수 있다
  if (m.why && shown(m.pct + (m.unknownPct ?? 100)) > limit) return { ...row, state: 'unknown' };
  return { ...row, state: 'pass' };
}

export function portfolioCheck(i: CheckInput): CheckRow[] {
  const held = i.holdings.filter((h) => h.quantity > 0);
  const { failedBrokers, failedAccounts, partialAccounts } = i.holdingGaps;
  const noRate = new Set(held.filter((h) => i.toKrw(1, h.currency) === null).map((h) => h.symbol)).size;
  const noPrice = new Set(held.filter((h) => !(holdingValue(h) > 0)).map((h) => h.symbol)).size;
  // 전체 평가금액을 모르면 어떤 비중도 알 수 없다
  const blocked =
    failedBrokers.length || failedAccounts.length || partialAccounts.length
      ? '보유를 받지 못한 증권사나 계좌가 있어 비중을 알 수 없습니다.'
      : noRate
        ? `환율이 없는 종목이 ${noRate}개 있어 비중을 알 수 없습니다.`
        : noPrice
          ? `현재가를 모르는 종목이 ${noPrice}개 있어 비중을 알 수 없습니다.`
          : null;
  const rows = (measure: (id: CheckId) => Measured) => CHECK_IDS.map((id) => judge(id, measure(id), i.limits[id]));
  if (blocked) return rows(() => ({ pct: null, why: blocked }));

  const values = held.map((h) => ({ ...h, valueKrw: i.toKrw(holdingValue(h), h.currency)! }));
  const total = values.reduce((s, h) => s + h.valueKrw, 0);
  if (!(total > 0)) return rows(() => ({ pct: null, why: '보유 종목이 없습니다.' }));
  const pctOf = (v: number) => (v / total) * 100;
  const sumBy = (keyOf: (h: FlatHolding) => string) => {
    const m = new Map<string, number>();
    for (const h of values) m.set(keyOf(h), (m.get(keyOf(h)) ?? 0) + h.valueKrw);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };

  const stocks = sumBy((h) => h.symbol);
  const nameOf = (symbol: string) => values.find((h) => h.symbol === symbol)?.name || symbol;
  const top = (n: number) => pctOf(stocks.slice(0, n).reduce((s, [, v]) => s + v, 0));
  const currencies = sumBy((h) => (h.currency === 'USD' ? '달러' : '원화'));
  const brokers = sumBy((h) => BROKER_LABELS[h.broker] ?? h.broker);

  // 섹터 — 분류 못 한 몫은 따로 센다
  const sectorValues = new Map<string, number>();
  let unclassified = 0;
  if (i.sectors)
    for (const h of values) {
      let known = 0;
      for (const p of i.sectors.weights[h.symbol] ?? []) {
        if (p.sector === null) continue;
        known += p.weight;
        sectorValues.set(p.sector, (sectorValues.get(p.sector) ?? 0) + h.valueKrw * p.weight);
      }
      unclassified += h.valueKrw * Math.max(0, 1 - known);
    }
  const unclassifiedPct = pctOf(unclassified) < 1e-6 ? 0 : pctOf(unclassified);
  const [bigSector] = [...sectorValues.entries()].sort((a, b) => b[1] - a[1]);
  const sectorMissing = !i.sectors ? '섹터 분류를 받는 중입니다.' : !i.sectors.available ? '섹터 분류를 받지 못했습니다. 토스증권 키가 필요합니다.' : null;

  const measureCash = (): Measured => {
    const c = i.cash;
    const t = totalAssets({ stockKrw: total, cash: c, manualAssets: [], fxRate: i.fxRate });
    const missing = [...new Set([...c.krwUnknown, ...c.usdUnknown, ...c.unsupported])];
    if (missing.length) return { pct: null, why: `예수금을 알 수 없는 증권사가 있습니다: ${missing.map((b) => BROKER_LABELS[b]).join(', ')}.` };
    if (t.usdUnconverted) return { pct: null, why: '환율이 없어 달러 예수금을 더하지 못했습니다.' };
    if (t.cashKrw === null) return { pct: null, why: '예수금을 받지 못했습니다.' };
    const stale = Object.keys(c.staleKrw).length + Object.keys(c.staleUsd).length > 0;
    return {
      pct: (Math.max(0, t.cashKrw) / (total + Math.max(0, t.cashKrw))) * 100,
      subject: '주식과 예수금을 더한 금액 중 예수금이',
      note: stale ? '일부 증권사의 예수금은 마지막으로 받은 값입니다.' : undefined,
    };
  };
  const measureLookThrough = (): Measured => {
    if (!i.etfs) return { pct: null, why: '대시보드의 "ETF 포함 실질 보유 비중" 카드를 펼치면 받은 구성 종목으로 계산합니다.' };
    const count = Object.keys(i.etfs).filter((s) => stocks.some(([symbol]) => symbol === s)).length;
    if (!count) return { pct: null, why: '구성 종목을 받은 국내 ETF가 없습니다.' };
    const [first] = lookThrough(values.map((h) => ({ symbol: h.symbol, name: h.name, valueKrw: h.valueKrw })), i.etfs).rows;
    return { pct: first.pct, subject: `ETF ${count}개를 펼치면 한 종목(${first.name})이`, note: '미국 ETF와 비중 상위 30개 밖은 펼치지 못합니다.' };
  };
  const measureWarnings = (): Measured => {
    if (!i.warnings) return { pct: null, why: '매수 유의사항을 받는 중입니다.' };
    const { bySymbol, checked } = i.warnings;
    const flagged = stocks.filter(([s]) => bySymbol[s]?.length);
    const missing = stocks.length - checked;
    if (missing > 0 && !flagged.length) return { pct: null, why: checked ? `${missing}종목의 매수 유의사항을 확인하지 못했습니다.` : '매수 유의사항을 확인하지 못했습니다. 토스증권 키가 필요합니다.' };
    return {
      pct: pctOf(flagged.reduce((s, [, v]) => s + v, 0)),
      subject: flagged.length ? `매수 유의사항이 있는 종목(${nameList(flagged.map(([s]) => nameOf(s)))})이` : '매수 유의사항이 있는 종목이',
      why: missing > 0 ? `${missing}종목은 확인하지 못했습니다.` : undefined,
    };
  };

  return rows((id): Measured => {
    switch (id) {
      case 'top1':
        return { pct: top(1), subject: `한 종목(${nameOf(stocks[0][0])})이` };
      case 'top3':
        return { pct: top(3), subject: '상위 3종목이 합쳐서' };
      case 'top5':
        return { pct: top(5), subject: '상위 5종목이 합쳐서' };
      case 'sector':
        if (sectorMissing) return { pct: null, why: sectorMissing };
        if (!bigSector) return { pct: null, why: '섹터를 아는 종목이 없습니다.' };
        return {
          pct: pctOf(bigSector[1]),
          subject: `한 섹터(${bigSector[0]})가`,
          unknownPct: unclassifiedPct,
          why: unclassifiedPct > 0 ? `섹터를 모르는 보유 ${pctText(shown(unclassifiedPct))}는 넣지 않았습니다.` : undefined,
        };
      case 'currency':
        return { pct: pctOf(currencies[0][1]), subject: `한 통화(${currencies[0][0]})가` };
      case 'broker':
        return { pct: pctOf(brokers[0][1]), subject: `한 증권사(${brokers[0][0]})가` };
      case 'cash':
        return measureCash();
      case 'lookThrough':
        return measureLookThrough();
      case 'warning':
        return measureWarnings();
      case 'unclassified':
        if (sectorMissing) return { pct: null, why: sectorMissing };
        return { pct: unclassifiedPct, subject: '섹터를 모르는 보유(미국 지수 ETF·채권 등)가' };
    }
  });
}

/** 입력칸 글자 → 기준. 비우면 null(기준 없음), 틀리면 undefined. */
export function parseLimit(text: string): number | null | undefined {
  const t = text.replace(/[%\s]/g, '');
  if (!t) return null;
  const v = Number(t);
  return Number.isFinite(v) && v >= 0 && v <= 100 ? Math.round(v * 10) / 10 : undefined;
}

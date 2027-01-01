import fs from 'node:fs';
import path from 'node:path';
import { kstToday } from '@ultracat/korea-broker-api/util';
import type { BrokerId } from '../brokerIds';
import { listAccountTaxTypes } from '../db/accountTaxTypes';
import { listCashBalances } from '../db/cashBalances';
import { DIVIDENDS_FILE, listDividends } from '../db/dividends';
import type { StoredHolding } from '../db/holdingsStore';
import { getPlanner } from '../db/planner';
import { getSettings } from '../db/settings';
import { listTrades, TRADES_FILE } from '../db/tradesStore';
import { getHideAmounts } from '../desktopSettings';
import { lastKnownUsdKrwRate } from '../exchangeRateResolver';
import { getCachedRate } from '../fx/eximbankCache';
import { getDataDir } from '../paths';
import { effectiveRate, holdingValue, resolveCash, summarizeCash, toKrw, totalAssets } from '../shared/netWorth';
import { computeRealizedSales, type RealizedSale } from '../shared/realizedSales';
import { storedCurrentHoldings } from '../storedCurrentHoldings';
import { storedUpcomingDividends } from '../upcomingDividends';
import { bandRank, blurOf, returnBand, shareBand } from './coarse';
import { loadPrivacy, sealOutput, type Privacy } from './privacy';
import { getAiSettings } from './settings';

// AI 연결의 도구 다섯 — **저장된 값만** 읽는다. 증권사·환율 조회, 토큰 발급, 저장을 일으키는 함수를 부르지 않는다
// (`getUpcomingDividends`·`resolveUsdKrwRate`·월평균 환율 조회 금지 — test/aiConnection.test.ts가 바깥 요청과 파일 변경이 없는지 본다).
//
// 비중만 보내기(`weightsOnly`): 금액·수량·주당 금액을 빼고, 몫은 5% 구간으로, 수익률은 정수로만 낸다. 정확한 비중은 금액이나 다름없다 — 이유와
// 방법은 coarse.ts. 새 칸을 넣을 때: 몫이면 `share`로, 순서는 구간·이름순으로(크기순 금지), 다른 도구의 값과 견줘 구간이 좁혀지지 않는지 본다.

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint: true; destructiveHint: false; idempotentHint: true; openWorldHint: false };
}

const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const NO_ARGS = { type: 'object', properties: {}, additionalProperties: false };
const YEAR_ARG = {
  type: 'object',
  properties: { year: { type: 'integer', minimum: 1990, maximum: 2100, description: '연도. 없으면 올해.' } },
  additionalProperties: false,
};
const STORED = ' 앱에 저장된 마지막 값이며 실시간 시세가 아닙니다(asOf 참고).';

export const TOOLS: ToolDefinition[] = [
  { name: 'get_portfolio_summary', title: '포트폴리오 요약', description: `전체 수익률과 주식·현금·기타 자산·대출의 비중.${STORED}`, inputSchema: NO_ARGS, annotations },
  { name: 'get_holdings', title: '보유 종목', description: `보유 종목을 종목별로 합친 목록 — 비중, 수익률, 들고 있는 계좌.${STORED}`, inputSchema: NO_ARGS, annotations },
  { name: 'get_dividends', title: '배당', description: '한 해에 받은 배당(세후)의 월별·종목별 내역과 앞으로 3개월의 배당 일정. 일정의 status: confirmed=확정, estimated=발표된 일정, projected=지난 일정으로 짐작.', inputSchema: YEAR_ARG, annotations },
  { name: 'get_realized_gains', title: '실현손익', description: '연도별 매도 실현손익 — 일반 계좌 해외·국내, 절세 계좌로 나눔(이동평균법, 월평균 환율을 쓴 참고용 추정치 — 세금 신고 자료가 아님).', inputSchema: NO_ARGS, annotations },
  { name: 'get_allocation', title: '자산 배분', description: `통화·증권사·계좌·계좌 세금 유형별 주식 비중.${STORED}`, inputSchema: NO_ARGS, annotations },
];

export class ToolInputError extends Error {}

/** 금액을 빼는가 — 사용자가 고른 값이거나, 앱 화면에서 금액 가리기가 켜져 있으면 늘. 도구를 부를 때마다 다시 본다. */
export const isWeightsOnly = (): boolean => getAiSettings().weightsOnly || getHideAmounts();

const won = (v: number) => Math.round(v);
const money = (v: number, currency: string) => (currency === 'USD' ? Math.round(v * 100) / 100 : Math.round(v));
const percent = (part: number, whole: number): number | null => {
  if (!(whole > 0)) return null;
  const v = Math.round((part / whole) * 1000) / 10;
  return v === 0 ? 0 : v; // -0 방지
};

/** 몫 하나 — 비중만 보내기면 구간 글자(`<이름>Band`), 아니면 숫자(`<이름>Percent`). */
const share = (weightsOnly: boolean, name: string, part: number, whole: number) =>
  weightsOnly ? { [`${name}Band`]: shareBand(part, whole) } : { [`${name}Percent`]: percent(part, whole) };
const returnOf = (weightsOnly: boolean, gain: number, cost: number): number | null => {
  const v = percent(gain, cost);
  return v === null || !weightsOnly ? v : Math.round((gain / cost) * 100) || 0;
};
/** 비중만 보내기에서 곱하는 비밀 배율(coarse.ts) — 종목은 이름표와 수량으로 정해져, 수량이 바뀌면 배율도 바뀐다. 금액 보내기면 1. */
function blurrer(weightsOnly: boolean): (key: string, size?: number) => number {
  if (!weightsOnly) return () => 1;
  const { blurSeed } = getAiSettings();
  return (key, size) => blurOf(blurSeed, size === undefined ? key : `${key}|${Number(size.toFixed(6))}`);
}
const BAND_NOTE = '비중과 전체 수익률은 사용자의 금액을 지키려고 일부러 최대 10%쯤 흐린 뒤 5% 너비 등의 구간으로 보냅니다. 실제와 보통 한 구간까지 다를 수 있고, 대출 비율은 더 다를 수 있습니다. 같은 구간 안의 순서는 크기와 상관없습니다.';
/** 구간이면 구간·이름순, 숫자면 큰 것부터. */
const bySize = (weightsOnly: boolean, whole: number) => (a: { name: string; size: number }, b: { name: string; size: number }) =>
  (weightsOnly ? bandRank(shareBand(b.size, whole)) - bandRank(shareBand(a.size, whole)) : b.size - a.size) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

// ---- 환율 — 이미 가진 값만 ----

const compact = (d: Date) => d.toISOString().slice(0, 10).replaceAll('-', '');

/** 지금 환율: 수동 → 이 실행에서 마지막으로 받은 값 → 최근 14일 안에 저장된 수출입은행 값. 없으면 null(달러를 합계에서 뺀다). */
function currentUsdRate(): { rate: number | null; asOf: string | null } {
  const manual = effectiveRate(getSettings().usdKrwRate, null);
  if (manual !== null) return { rate: manual, asOf: null };
  const live = lastKnownUsdKrwRate();
  if (live) return { rate: live.rate, asOf: live.at };
  const day = new Date(`${kstToday()}T00:00:00Z`);
  for (let i = 0; i < 14; i++, day.setUTCDate(day.getUTCDate() - 1)) {
    const c = getCachedRate(compact(day));
    if (c.hit && c.rate) return { rate: c.rate, asOf: day.toISOString().slice(0, 10) };
  }
  return { rate: null, asOf: null };
}

/** 그 달 평일의 저장된 환율이 **모두** 있을 때만 평균 — 일부 날짜만으로 낸 평균은 화면과 다른 값이 된다. */
function cachedMonthlyRate(month: string): number | null {
  const today = compact(new Date(`${kstToday()}T00:00:00Z`));
  const rates: number[] = [];
  for (const d = new Date(`${month}-01T00:00:00Z`); d.toISOString().slice(0, 7) === month; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6 || compact(d) > today) continue;
    const c = getCachedRate(compact(d));
    if (!c.hit && compact(d) === today) continue; // 오늘 값은 고시 전이면 아직 없다 — 있으면 화면처럼 넣는다
    if (!c.hit) return null;
    if (c.rate) rates.push(c.rate);
  }
  return rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null;
}

/** 화면과 같은 규칙(월평균, 없으면 지금 환율) — 대신 쓴 달이 있었는지도 알려 준다. */
function monthlyRates() {
  const now = currentUsdRate().rate;
  const memo = new Map<string, number | null>();
  let substituted = false;
  return {
    rateFor(month: string): number | null {
      if (!memo.has(month)) {
        const avg = /^\d{4}-\d{2}$/.test(month) ? cachedMonthlyRate(month) : null;
        if (avg === null && now !== null) substituted = true;
        memo.set(month, avg ?? now);
      }
      return memo.get(month)!;
    },
    notes: () => (substituted ? ['월평균 환율이 저장돼 있지 않은 달은 지금 환율로 계산했습니다.'] : []),
  };
}

/** 저장 파일이 마지막으로 바뀐 시각 — 배당·매매 기록의 기준 시각. */
function savedAt(file: string): string | null {
  try {
    return fs.statSync(path.join(getDataDir(), file)).mtime.toISOString();
  } catch {
    return null;
  }
}

// ---- 보유 ----

const UNKNOWN_HOLDINGS = '저장된 보유 목록이 지금 계좌의 것인지 확인되지 않았습니다. MyStock에서 대시보드를 한 번 연 뒤 다시 물어보세요.';

async function loadHoldings(weightsOnly: boolean) {
  const blur = blurrer(weightsOnly);
  const { rows, fetchedAt, csvAsOf, unknown } = await storedCurrentHoldings();
  const fx = currentUsdRate();
  // 배율은 종목의 전체 수량으로 — 계좌별로 나눠 묶는 도구도 같은 값을 쓴다
  const quantities = new Map<string, number>();
  for (const h of rows) quantities.set(stockKey(h), (quantities.get(stockKey(h)) ?? 0) + h.quantity);
  const stockBlur = (h: StoredHolding) => blur(stockKey(h), quantities.get(stockKey(h)));
  const valued = rows.flatMap((h) => {
    const value = toKrw(holdingValue(h), h.currency, fx.rate);
    const cost = toKrw(h.purchaseAmount, h.currency, fx.rate);
    return value === null || cost === null ? [] : [{ h, value: value * stockBlur(h), cost: cost * stockBlur(h) }];
  });
  const notes = [
    ...(unknown ? [UNKNOWN_HOLDINGS] : []),
    ...(valued.length < rows.length ? ['저장된 환율이 없어 달러 종목은 비중과 합계에서 뺐습니다.'] : []),
    ...(csvAsOf ? [`CSV로 관리하는 증권사의 종목은 asOf가 아니라 ${csvAsOf.slice(0, 10)}(csvAsOf, 가장 오래된 것)에 마지막으로 바뀐 값일 수 있습니다.`] : []),
    ...(weightsOnly ? [BAND_NOTE] : []),
  ];
  const totalValue = valued.reduce((s, v) => s + v.value, 0);
  const totalCost = valued.reduce((s, v) => s + v.cost, 0);
  return { rows, valued, fx, blur, stockBlur, asOf: fetchedAt, csvAsOf, notes, totalValue, totalCost };
}

const stockKey = (h: Pick<StoredHolding, 'symbol' | 'currency'>) => `${h.symbol}|${h.currency ?? 'KRW'}`;

async function portfolioSummary(weightsOnly: boolean): Promise<Record<string, unknown>> {
  const { rows, valued, fx, blur, asOf, csvAsOf, notes, totalValue, totalCost } = await loadHoldings(weightsOnly);
  const known = listCashBalances();
  const cash = summarizeCash(resolveCash(known.map((k) => ({ broker: k.broker, accountId: k.accountId, krw: null, usd: null })), known, []), []);
  const total = totalAssets({ stockKrw: totalValue, cash, manualAssets: getPlanner().manualAssets, fxRate: fx.rate });
  const cashKrw = (total.cashKrw ?? 0) * blur('cash:');
  const manualKrw = (total.manualKrw ?? 0) * blur('other:');
  const loanKrw = (total.loanKrw ?? 0) * blur('loan:');
  const gross = totalValue + cashKrw + manualKrw;
  const cashTimes = known.flatMap((k) => [k.krw?.fetchedAt, k.usd?.fetchedAt]).filter((t): t is string => !!t).sort();
  return {
    asOf,
    csvAsOf,
    cashAsOf: cashTimes[0] ?? null,
    stockCount: new Set(rows.map(stockKey)).size,
    ...(weightsOnly ? { stockReturnBand: returnBand(totalValue, totalCost, valued.filter((v) => v.cost > 0).map((v) => v.value / v.cost - 1)) } : { stockReturnPercent: percent(totalValue - totalCost, totalCost) }),
    composition: {
      ...share(weightsOnly, 'stock', totalValue, gross),
      ...share(weightsOnly, 'cash', total.cashKrw === null ? NaN : cashKrw, total.cashKrw === null ? 0 : gross), // 모르는 것을 0으로 보내지 않는다(null)
      ...share(weightsOnly, 'otherAssets', manualKrw, gross),
      ...share(weightsOnly, 'loanToAssets', loanKrw, gross),
    },
    ...(weightsOnly
      ? {}
      : {
          stockValueKrw: won(totalValue),
          stockCostKrw: won(totalCost),
          stockProfitKrw: won(totalValue - totalCost),
          cashKrw: total.cashKrw === null ? null : won(total.cashKrw),
          otherAssetsKrw: won(manualKrw),
          loansKrw: won(loanKrw),
          totalAssetsKrw: total.totalKrw === null ? null : won(total.totalKrw),
          usdKrwRate: fx.rate,
          usdKrwRateAsOf: fx.asOf,
        }),
    notes: [
      ...notes,
      '현금은 API로 연결한 계좌에서 마지막으로 받은 예수금이며, 받지 못한 계좌는 빠져 있습니다.',
      ...(total.usdUnconverted ? ['저장된 환율이 없어 달러 예수금을 뺐습니다.'] : []),
      ...(valued.length === 0 ? ['저장된 보유 종목이 없습니다.'] : []),
    ],
  };
}

async function holdings(weightsOnly: boolean, privacy: Privacy): Promise<Record<string, unknown>> {
  const { rows, fx, stockBlur, asOf, csvAsOf, notes, totalValue } = await loadHoldings(weightsOnly);
  const groups = new Map<string, StoredHolding[]>();
  for (const h of rows) groups.set(stockKey(h), [...(groups.get(stockKey(h)) ?? []), h]);
  const list = [...groups.values()].map((hs) => {
    const currency = hs[0].currency ?? 'KRW';
    const sum = (of: (h: StoredHolding) => number) => hs.reduce((s, h) => s + of(h), 0);
    const value = sum(holdingValue);
    const cost = sum((h) => h.purchaseAmount);
    const quantity = sum((h) => h.quantity);
    const valueKrw = toKrw(value, currency, fx.rate);
    const accounts = new Map<string, number>();
    for (const h of hs) {
      const name = privacy.accountName(h.broker, h.accountId);
      accounts.set(name, (accounts.get(name) ?? 0) + h.quantity);
    }
    const size = valueKrw === null ? -1 : valueKrw * stockBlur(hs[0]);
    const name = privacy.text(hs[0].name);
    return {
      name,
      size,
      row: {
        name,
        symbol: privacy.symbol(hs[0].symbol),
        currency,
        ...share(weightsOnly, 'weight', size, valueKrw === null ? 0 : totalValue),
        returnPercent: returnOf(weightsOnly, value - cost, cost),
        ...(weightsOnly
          ? { accounts: [...accounts.keys()].sort() }
          : {
              quantity,
              lastPrice: hs[0].lastPrice,
              averagePrice: quantity > 0 ? money(cost / quantity, 'USD') : null,
              cost: money(cost, currency),
              value: money(value, currency),
              profit: money(value - cost, currency),
              accounts: [...accounts].map(([account, q]) => ({ account, quantity: q })),
            }),
      },
    };
  });
  list.sort(bySize(weightsOnly, totalValue));
  const MAX = 300;
  return {
    asOf,
    csvAsOf,
    holdings: list.slice(0, MAX).map((x) => x.row),
    notes: [...notes, ...(list.length > MAX ? ['종목이 많아 비중이 큰 300개만 보냈습니다.'] : []), ...(weightsOnly ? [] : ['cost·value·profit은 종목의 통화(currency) 기준입니다.'])],
  };
}

async function allocation(weightsOnly: boolean, privacy: Privacy): Promise<Record<string, unknown>> {
  const { valued, asOf, csvAsOf, notes, totalValue } = await loadHoldings(weightsOnly);
  const taxTypes = new Map(listAccountTaxTypes().map((t) => [`${t.broker}|${t.accountId}`, t.taxType]));
  const TAX_NAMES = { GENERAL: '일반', ISA: 'ISA', PENSION_SAVINGS: '연금저축', IRP: 'IRP' } as const;
  const by = (nameOf: (h: StoredHolding) => string) => {
    const sums = new Map<string, number>();
    for (const { h, value } of valued) sums.set(nameOf(h), (sums.get(nameOf(h)) ?? 0) + value);
    return [...sums]
      .map(([name, size]) => ({ name, size }))
      .sort(bySize(weightsOnly, totalValue))
      .map(({ name, size }) => ({ name, ...share(weightsOnly, 'weight', size, totalValue), ...(weightsOnly ? {} : { valueKrw: won(size) }) }));
  };
  return {
    asOf,
    csvAsOf,
    byCurrency: by((h) => h.currency ?? 'KRW'),
    byBroker: by((h) => privacy.accountName(h.broker, null).replace(/ 계좌$/, '')),
    byAccount: by((h) => privacy.accountName(h.broker, h.accountId)),
    byAccountTaxType: by((h) => TAX_NAMES[taxTypes.get(`${h.broker}|${h.accountId}`) ?? 'GENERAL']),
    notes: [...notes, '주식만의 비중입니다(현금·직접 입력 자산 제외).'],
  };
}

// ---- 배당 ----

async function dividends(weightsOnly: boolean, privacy: Privacy, year: number): Promise<Record<string, unknown>> {
  const fx = monthlyRates();
  const blur = blurrer(weightsOnly);
  const months = new Map<string, number>();
  const stocks = new Map<string, { name: string; symbol: string | null; krw: number }>();
  let total = 0;
  let skipped = false;
  const rows = listDividends().filter((d) => d.paidDate.startsWith(`${year}-`));
  // 배당 기록에는 수량이 없다 — 수량이 바뀌면 함께 바뀌는 '그날 그 종목이 준 금액'으로 배율을 정한다
  const paidKey = (d: (typeof rows)[number]) => `dividend|${d.symbol}|${d.currency}|${d.paidDate}`;
  const paid = new Map<string, number>();
  for (const d of rows) paid.set(paidKey(d), (paid.get(paidKey(d)) ?? 0) + d.amount);
  for (const d of rows) {
    const month = d.paidDate.slice(0, 7);
    const received = d.currency === 'USD' ? toKrw(d.amount, 'USD', fx.rateFor(month)) : d.amount;
    if (received === null) {
      skipped = true;
      continue;
    }
    const krw = received * blur(`dividend|${d.symbol}|${d.currency}`, paid.get(paidKey(d)));
    total += krw;
    months.set(month, (months.get(month) ?? 0) + krw);
    const s = stocks.get(d.symbol) ?? { name: privacy.text(d.name), symbol: privacy.symbol(d.symbol), krw: 0 };
    stocks.set(d.symbol, { ...s, krw: s.krw + krw });
  }
  const amount = (krw: number) => (weightsOnly ? {} : { amountKrw: won(krw) });
  const stored = await storedUpcomingDividends(3);
  const upcoming = new Map<string, Record<string, unknown> & { quantity?: number; grossAmount?: number }>();
  for (const i of stored?.items ?? []) {
    const key = [i.symbol, i.currency, i.payDate, i.recordDate, i.status, weightsOnly ? '' : i.perShare].join('|');
    const prev = upcoming.get(key);
    upcoming.set(key, {
      name: privacy.text(i.name), symbol: privacy.symbol(i.symbol), status: i.status, payDate: i.payDate, recordDate: i.recordDate,
      ...(weightsOnly
        ? {}
        : {
            currency: i.currency,
            perShare: i.perShare,
            quantity: (prev?.quantity ?? 0) + i.quantity,
            grossAmount: money((prev?.grossAmount ?? 0) + i.grossAmount, i.currency),
          }),
    });
  }
  return {
    year,
    asOf: savedAt(DIVIDENDS_FILE),
    ...(weightsOnly ? {} : { totalKrw: won(total) }),
    byMonth: Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).map((month) => ({
      month, ...share(weightsOnly, 'share', months.get(month) ?? 0, total), ...amount(months.get(month) ?? 0),
    })),
    byStock: [...stocks.values()]
      .map((v) => ({ ...v, size: v.krw }))
      .sort(bySize(weightsOnly, total))
      .slice(0, 50)
      .map(({ name, symbol, krw }) => ({ name, symbol, ...share(weightsOnly, 'share', krw, total), ...amount(krw) })),
    upcoming: [...upcoming.values()].slice(0, 100),
    upcomingAsOf: stored?.builtAt ?? null,
    notes: [
      '받은 배당은 세후 금액 기준이고, 월별·종목별 몫은 그해 합계에서 차지하는 비율입니다.',
      ...(weightsOnly ? [BAND_NOTE] : []),
      ...(weightsOnly ? [] : ['upcoming의 grossAmount는 세전입니다.']),
      ...(stored ? [] : ['저장된 배당 일정이 없습니다(한국투자증권 키가 있어야 합니다).']),
      ...(skipped ? ['저장된 환율이 없어 달러 배당을 뺐습니다.'] : []),
      ...fx.notes(),
    ],
  };
}

// ---- 실현손익 ----

function realizedGains(weightsOnly: boolean): Record<string, unknown> {
  const fx = monthlyRates();
  // 화면과 같은 나누기(RealizedGains.tsx) — ISA·연금저축·IRP는 과세가 달라 일반 계좌와 섞지 않고, 둘을 더한 합계도 내지 않는다
  const taxTypes = new Map(listAccountTaxTypes().map((t) => [`${t.broker}|${t.accountId}`, t.taxType]));
  const isGeneral = (s: RealizedSale<BrokerId>) => (taxTypes.get(`${s.broker}|${s.accountId}`) ?? 'GENERAL') === 'GENERAL';
  const { sales, excludedSymbols } = computeRealizedSales<BrokerId>(listTrades(), fx.rateFor);
  const part = (rows: RealizedSale<BrokerId>[]) => {
    const proceeds = rows.reduce((s, r) => s + r.proceedsKrw, 0);
    const cost = rows.reduce((s, r) => s + r.costKrw, 0);
    return {
      returnPercent: returnOf(weightsOnly, proceeds - cost, cost),
      ...(weightsOnly ? {} : { proceedsKrw: won(proceeds), costKrw: won(cost), gainKrw: won(proceeds - cost), saleCount: rows.length }),
    };
  };
  const years = [...new Set(sales.map((s) => Number(s.date.slice(0, 4))))].filter(Number.isInteger).sort((a, b) => b - a);
  return {
    asOf: savedAt(TRADES_FILE),
    years: years.map((year) => {
      const rows = sales.filter((s) => s.date.startsWith(`${year}-`));
      const general = rows.filter(isGeneral);
      return {
        year,
        generalOverseas: part(general.filter((s) => s.currency !== 'KRW')),
        generalDomestic: part(general.filter((s) => s.currency === 'KRW')),
        taxAdvantaged: part(rows.filter((s) => !isGeneral(s))),
      };
    }),
    notes: [
      'general…은 일반 계좌, taxAdvantaged는 ISA·연금저축·IRP 계좌의 매도입니다. 매도가 없으면 returnPercent가 null입니다.',
      '이동평균법으로 계산한 참고용 추정치입니다. 앱에 매수 기록이 없는 매도는 빠집니다.',
      ...(excludedSymbols.length ? ['저장된 환율이 없는 외화 종목을 뺐습니다.'] : []),
      ...fx.notes(),
    ],
  };
}

// ---- 부르는 곳 ----

function yearOf(args: Record<string, unknown>): number {
  if (args.year === undefined) return Number(kstToday().slice(0, 4));
  if (!Number.isInteger(args.year) || (args.year as number) < 1990 || (args.year as number) > 2100) throw new ToolInputError('year는 1990~2100 사이의 정수여야 합니다.');
  return args.year as number;
}

export const isKnownTool = (name: string): boolean => TOOLS.some((t) => t.name === name);

/** 도구 하나를 실행해 JSON 글로 돌려준다. */
export async function runTool(name: string, args: Record<string, unknown>): Promise<string> {
  const allowed = name === 'get_dividends' ? ['year'] : [];
  if (Object.keys(args).some((k) => !allowed.includes(k))) throw new ToolInputError('이 도구가 받지 않는 인자가 있습니다.');
  const weightsOnly = isWeightsOnly();
  const privacy = loadPrivacy();
  const result = await (async () => {
    switch (name) {
      case 'get_portfolio_summary':
        return portfolioSummary(weightsOnly);
      case 'get_holdings':
        return holdings(weightsOnly, privacy);
      case 'get_dividends':
        return dividends(weightsOnly, privacy, yearOf(args));
      case 'get_realized_gains':
        return realizedGains(weightsOnly);
      case 'get_allocation':
        return allocation(weightsOnly, privacy);
      default:
        throw new ToolInputError('없는 도구입니다.');
    }
  })();
  // 읽는 사이에 금액 가리기를 켰으면 금액이 든 결과를 버리고 다시 만든다
  if (!weightsOnly && isWeightsOnly()) return runTool(name, args);
  return JSON.stringify(sealOutput({ mode: weightsOnly ? 'weights-only' : 'amounts', ...result }, privacy, weightsOnly));
}

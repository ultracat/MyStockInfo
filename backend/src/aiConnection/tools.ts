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
import { loadPrivacy, sealOutput, type Privacy } from './privacy';
import { getAiSettings } from './settings';

// AI 연결의 도구 다섯 — **저장된 값만** 읽는다. 증권사·환율 조회, 토큰 발급, 저장을 일으키는 함수를 부르지 않는다
// (`getUpcomingDividends`·`resolveUsdKrwRate`·월평균 환율 조회 금지 — test/aiConnection.test.ts가 바깥 요청과 파일 변경이 없는지 본다).
//
// 비중만 보내기(`weightsOnly`): 금액·수량·주당 금액을 빼고 비율만 낸다. 지켜야 할 성질은 하나 — **모든 수량·금액을 같은 배수로 늘려도 결과가
// 한 글자도 달라지지 않는다**(그러면 결과에서 금액의 크기를 알아낼 수 없다. 테스트가 배수를 바꿔 본다). 비율은 소수 첫째 자리까지만 —
// 자세하면 공개된 주가와 맞춰 수량의 비를 정수로 되짚기 쉬워진다. 세금 공제처럼 고정 금액과 견준 값은 이 성질을 깨므로 넣지 않는다.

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
  { name: 'get_portfolio_summary', title: '포트폴리오 요약', description: `전체 평가·수익률과 주식·현금·기타 자산의 비중.${STORED}`, inputSchema: NO_ARGS, annotations },
  { name: 'get_holdings', title: '보유 종목', description: `보유 종목을 종목별로 합친 목록 — 비중, 수익률, 들고 있는 계좌.${STORED}`, inputSchema: NO_ARGS, annotations },
  { name: 'get_dividends', title: '배당', description: '한 해에 받은 배당(세후)의 월별·종목별 내역과 앞으로 3개월의 배당 일정. 일정의 status: confirmed=확정, estimated=발표된 일정, projected=지난 일정으로 짐작.', inputSchema: YEAR_ARG, annotations },
  { name: 'get_realized_gains', title: '실현손익', description: '연도별 매도 실현손익(이동평균법, 월평균 환율을 쓴 참고용 추정치 — 세금 신고 자료가 아님).', inputSchema: NO_ARGS, annotations },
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
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6 || compact(d) >= today) continue;
    const c = getCachedRate(compact(d));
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

async function loadHoldings() {
  const { rows, fetchedAt, unknown } = await storedCurrentHoldings();
  const fx = currentUsdRate();
  const valued = rows.flatMap((h) => {
    const value = toKrw(holdingValue(h), h.currency, fx.rate);
    const cost = toKrw(h.purchaseAmount, h.currency, fx.rate);
    return value === null || cost === null ? [] : [{ h, value, cost }];
  });
  const notes = [
    ...(unknown ? [UNKNOWN_HOLDINGS] : []),
    ...(valued.length < rows.length ? ['저장된 환율이 없어 달러 종목은 비중과 합계에서 뺐습니다.'] : []),
  ];
  const totalValue = valued.reduce((s, v) => s + v.value, 0);
  const totalCost = valued.reduce((s, v) => s + v.cost, 0);
  return { rows, valued, fx, asOf: fetchedAt, notes, totalValue, totalCost };
}

const stockKey = (h: Pick<StoredHolding, 'symbol' | 'currency'>) => `${h.symbol}|${h.currency ?? 'KRW'}`;

async function portfolioSummary(weightsOnly: boolean): Promise<Record<string, unknown>> {
  const { rows, valued, fx, asOf, notes, totalValue, totalCost } = await loadHoldings();
  const known = listCashBalances();
  const cash = summarizeCash(resolveCash(known.map((k) => ({ broker: k.broker, accountId: k.accountId, krw: null, usd: null })), known, []), []);
  const total = totalAssets({ stockKrw: totalValue, cash, manualAssets: getPlanner().manualAssets, fxRate: fx.rate });
  const cashKrw = total.cashKrw ?? 0;
  const manualKrw = total.manualKrw ?? 0;
  const loanKrw = total.loanKrw ?? 0;
  const gross = totalValue + cashKrw + manualKrw;
  const cashTimes = known.flatMap((k) => [k.krw?.fetchedAt, k.usd?.fetchedAt]).filter((t): t is string => !!t).sort();
  return {
    asOf,
    cashAsOf: cashTimes[0] ?? null,
    stockCount: new Set(rows.map(stockKey)).size,
    stockReturnPercent: percent(totalValue - totalCost, totalCost),
    composition: {
      stockPercent: percent(totalValue, gross),
      cashPercent: total.cashKrw === null ? null : percent(cashKrw, gross), // 모르는 것을 0으로 보내지 않는다
      otherAssetsPercent: percent(manualKrw, gross),
      loanToAssetsPercent: percent(loanKrw, gross),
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
  const { rows, fx, asOf, notes, totalValue } = await loadHoldings();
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
    return {
      order: valueKrw ?? -1,
      row: {
        name: privacy.text(hs[0].name),
        symbol: privacy.symbol(hs[0].symbol),
        currency,
        weightPercent: valueKrw === null ? null : percent(valueKrw, totalValue),
        returnPercent: percent(value - cost, cost),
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
  // 큰 비중부터, 같으면 이름순 — 순서가 부를 때마다 달라지지 않게
  list.sort((a, b) => b.order - a.order || (a.row.name < b.row.name ? -1 : 1));
  const MAX = 300;
  return {
    asOf,
    holdings: list.slice(0, MAX).map((x) => x.row),
    notes: [...notes, ...(list.length > MAX ? ['종목이 많아 비중이 큰 300개만 보냈습니다.'] : []), ...(weightsOnly ? [] : ['cost·value·profit은 종목의 통화(currency) 기준입니다.'])],
  };
}

async function allocation(weightsOnly: boolean, privacy: Privacy): Promise<Record<string, unknown>> {
  const { valued, asOf, notes, totalValue } = await loadHoldings();
  const taxTypes = new Map(listAccountTaxTypes().map((t) => [`${t.broker}|${t.accountId}`, t.taxType]));
  const TAX_NAMES = { GENERAL: '일반', ISA: 'ISA', PENSION_SAVINGS: '연금저축', IRP: 'IRP' } as const;
  const by = (nameOf: (h: StoredHolding) => string) => {
    const sums = new Map<string, number>();
    for (const { h, value } of valued) sums.set(nameOf(h), (sums.get(nameOf(h)) ?? 0) + value);
    return [...sums]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .map(([name, value]) => ({ name, weightPercent: percent(value, totalValue), ...(weightsOnly ? {} : { valueKrw: won(value) }) }));
  };
  return {
    asOf,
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
  const months = new Map<string, number>();
  const stocks = new Map<string, { name: string; symbol: string | null; krw: number }>();
  let total = 0;
  let skipped = false;
  for (const d of listDividends()) {
    if (!d.paidDate.startsWith(`${year}-`)) continue;
    const month = d.paidDate.slice(0, 7);
    const krw = d.currency === 'USD' ? toKrw(d.amount, 'USD', fx.rateFor(month)) : d.amount;
    if (krw === null) {
      skipped = true;
      continue;
    }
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
      month, sharePercent: percent(months.get(month) ?? 0, total), ...amount(months.get(month) ?? 0),
    })),
    byStock: [...stocks.values()]
      .sort((a, b) => b.krw - a.krw || (a.name < b.name ? -1 : 1))
      .slice(0, 50)
      .map(({ name, symbol, krw }) => ({ name, symbol, sharePercent: percent(krw, total), ...amount(krw) })),
    upcoming: [...upcoming.values()].slice(0, 100),
    upcomingAsOf: stored?.builtAt ?? null,
    notes: [
      '받은 배당은 세후 금액 기준이고 sharePercent는 그해 합계에서 차지하는 몫입니다.',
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
  const { sales, excludedSymbols } = computeRealizedSales<BrokerId>(listTrades(), fx.rateFor);
  const part = (rows: RealizedSale<BrokerId>[]) => {
    const proceeds = rows.reduce((s, r) => s + r.proceedsKrw, 0);
    const cost = rows.reduce((s, r) => s + r.costKrw, 0);
    return {
      returnPercent: percent(proceeds - cost, cost),
      ...(weightsOnly ? {} : { proceedsKrw: won(proceeds), costKrw: won(cost), gainKrw: won(proceeds - cost), saleCount: rows.length }),
    };
  };
  const years = [...new Set(sales.map((s) => Number(s.date.slice(0, 4))))].filter(Number.isInteger).sort((a, b) => b - a);
  return {
    asOf: savedAt(TRADES_FILE),
    years: years.map((year) => {
      const rows = sales.filter((s) => s.date.startsWith(`${year}-`));
      return { year, ...part(rows), domesticListed: part(rows.filter((s) => s.currency === 'KRW')), overseasListed: part(rows.filter((s) => s.currency !== 'KRW')) };
    }),
    notes: [
      '이동평균법으로 계산한 참고용 추정치입니다. 앱에 매수 기록이 없는 매도는 빠집니다.',
      ...(excludedSymbols.length ? ['저장된 환율이 없어 달러 종목을 뺐습니다.'] : []),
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

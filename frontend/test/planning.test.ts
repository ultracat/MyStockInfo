import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RealizedValue, ReportTradesSection } from '../src/pages/report/ReportTradesSection';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendarEntries, calendarGrid, monthsFrom, projectionRows, rowsKrw, shiftMonth } from '../src/calc/projection';
import { countedInIsa, isaContributionRoom, isaStatuses, pensionStatus, withAccountPlan } from '../src/calc/taxAccounts';
import { rebalance } from '../src/calc/rebalance';
import { flowsFromMonthlyNet, xirr } from '../src/calc/xirr';
import { dividendYields, fxEffect, lookThrough, usdCostBasis } from '../src/calc/insights';
import { buildReport, reportRatesReady } from '../src/calc/report';
import type { DividendRecord, StoredHolding, StoredTrade, TaxLimits, UpcomingDividend } from '../src/types';
import type { RealizedSale } from '../src/calc/realizedGains';
import { computeRealizedSales } from '../src/calc/realizedGains';

// 2026-11-17 추가 기능(12개월 예상·달력, ISA·연금 한도, 리밸런싱, XIRR, 환율 효과·ETF 겹침·배당수익률, 보고서)의 계산 — 값은 전부 지어낸 것.

let seq = 0;
const rec = (p: Partial<DividendRecord>): DividendRecord =>
  ({ id: `r${++seq}`, broker: 'kis', accountId: '1', symbol: 'A', name: 'A', currency: 'KRW', amount: 1000, tax: null, paidDate: '2026-11-10', memo: null, ...p }) as DividendRecord;
const up = (p: Partial<UpcomingDividend>): UpcomingDividend =>
  ({ status: 'projected', broker: 'kis', accountId: '1', symbol: 'A', name: 'A', currency: 'KRW', payDate: '2026-12-15', recordDate: null, quantity: 1, perShare: null, grossAmount: 1000, tax: null, source: 'history', ...p }) as UpcomingDividend;
const trade = (p: Partial<StoredTrade>): StoredTrade =>
  ({ id: `t${++seq}`, broker: 'toss', accountId: '1', symbol: 'X', name: 'X', side: 'BUY', quantity: 10, price: 10, amount: 100, currency: 'USD', executedAt: '2026-01-10', commission: null, tax: null, ...p }) as StoredTrade;

// ---- 12개월 예상·달력 ----
test('monthsFrom·shiftMonth: 해를 넘기고 거꾸로도', () => {
  assert.deepEqual(monthsFrom('2026-11-17', 3), ['2026-11', '2026-12', '2027-01']);
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
});

test('projectionRows: n칸 모두 채우고, 이번 달 받은 것 + 기간 안 예상(세후)만', () => {
  const r = projectionRows([up({}), up({ payDate: '2028-01-05' })], [rec({}), rec({ paidDate: '2025-11-10' })], '2026-11-17', 12);
  assert.equal(r.received.length, 12);
  assert.deepEqual(r.received[0], { month: '2026-11', totalKrw: 1000, totalUsd: 0, count: 1 });
  assert.deepEqual(r.expected, [{ month: '2026-12', totalKrw: 846, totalUsd: 0, count: 1 }]);
  assert.deepEqual(rowsKrw([{ month: '2026-12', totalKrw: 100, totalUsd: 2, count: 1 }], () => 1000), { krw: 2100, unconvertedUsd: 0 });
  assert.deepEqual(rowsKrw([{ month: '2026-12', totalKrw: 0, totalUsd: 2, count: 1 }], () => null), { krw: 0, unconvertedUsd: 2 });
});

test('달력: 2026-11은 일요일 시작 30일(5주), 날짜별 받은·다가오는 배당', () => {
  const g = calendarGrid('2026-11');
  assert.equal(g.length % 7, 0);
  assert.equal(g[0], '2026-11-01');
  assert.equal(g.filter(Boolean).length, 30);
  const m = calendarEntries([rec({ paidDate: '2026-11-10' })], [up({ payDate: '2026-11-20', tax: 0 }), up({ payDate: null })], '2026-11');
  assert.deepEqual([...m.keys()].sort(), ['2026-11-10', '2026-11-20']);
  assert.equal(m.get('2026-11-20')![0].net, 1000); // 세금 0(ISA 등)이면 세전 그대로
});

// ---- ISA·연금 ----
const LIMITS: TaxLimits = { isaGeneral: 2_000_000, isaSeomin: 4_000_000, isaAnnualContribution: 20_000_000, isaTotalContribution: 100_000_000, productiveAnnualContribution: 20_000_000, productiveTotalContribution: 200_000_000, pensionSavings: 6_000_000, pensionTotal: 9_000_000 };
const sale = (p: Partial<RealizedSale>): RealizedSale =>
  ({ date: '2026-03-01', broker: 'kis', accountId: 'isa', symbol: 'A', name: 'A', quantity: 1, currency: 'KRW', proceedsKrw: 0, costKrw: 0, gainKrw: 1_500_000, ...p }) as RealizedSale;

test('ISA: 가입일부터의 매매 + 배당(세전)이 한도를 넘는 몫 × 9.9%, 평가손익은 따로', () => {
  const holdings = [{ broker: 'kis', accountId: 'isa', currency: 'KRW', profitLossAmount: 300_000 } as StoredHolding];
  const plans = [{ broker: 'kis' as const, accountId: 'isa', isaType: 'GENERAL' as const, openedOn: '2025-01-01', contributions: { '2026': 5_000_000 } }];
  const [s] = isaStatuses(
    [{ broker: 'kis', accountId: 'isa', taxType: 'ISA' }],
    plans,
    LIMITS,
    [sale({}), sale({ date: '2024-06-01', gainKrw: 9_000_000 })], // 가입 전 매도는 빠진다
    [rec({ accountId: 'isa', amount: 800_000, tax: 0 })],
    holdings,
    (d) => d.accountId,
    () => null,
    '2026',
    '2026-11'
  );
  assert.equal(s.netIncomeKrw, 2_300_000);
  assert.equal(s.overKrw, 300_000);
  assert.equal(s.estimatedTaxKrw, 29_700);
  assert.equal(s.unrealizedKrw, 300_000);
  assert.equal(s.contribution.contributedKrw, 5_000_000);
  assert.equal(s.contribution.roomKrw, 35_000_000); // 2년 차 한도 4,000만 − 500만
});

const room = (openedOn: string | undefined, contributions: Record<string, number>, year = '2026', isaType?: 'PRODUCTIVE', others: { openedOn?: string; contributions: Record<string, number> }[] = []) =>
  isaContributionRoom({ openedOn, contributions, isaType }, LIMITS, year, others);

test('ISA 납입 한도: 못 채운 몫이 넘어오고, 경과 연수는 달력 연도로 센다', () => {
  // 2025-12-31 가입 → 2026년은 1년 지난 것으로 본다
  const r = room('2025-12-31', { '2025': 5_000_000, '2026': 10_000_000 });
  assert.deepEqual([r.status, r.yearLimitKrw, r.carriedOverKrw, r.roomKrw, r.totalRoomKrw], ['OK', 35_000_000, 15_000_000, 25_000_000, 85_000_000]);
  assert.deepEqual(r.missingYears, []);
  // 가입한 해는 이월 없음
  assert.deepEqual([room('2026-05-01', {}).yearLimitKrw, room('2026-05-01', {}).carriedOverKrw], [20_000_000, 0]);
});

test('ISA 납입 한도: 경과 4년·총 1억에서 멈추고, 넘게 적으면 남은 금액 0과 넘은 몫', () => {
  assert.equal(room('2016-03-14', {}).roomKrw, 100_000_000);
  assert.equal(room('2016-03-14', { '2020': 90_000_000 }).roomKrw, 10_000_000);
  const over = room('2025-01-01', { '2025': 20_000_000, '2026': 25_000_000 });
  assert.deepEqual([over.roomKrw, over.overKrw], [0, 5_000_000]);
  // 다음 해 납입액은 고른 해의 한도에서 빼지 않는다
  assert.equal(room('2025-01-01', { '2027': 1_000_000 }).roomKrw, 40_000_000);
});

test('ISA 납입 한도: 가입한 해보다 앞에 적은 납입액은 빼고 알린다 — 다른 생산적금융 ISA는 그 계좌의 가입한 해부터', () => {
  const r = room('2026-01-05', { '2025': 20_000_000, '2026': 0 });
  assert.deepEqual([r.roomKrw, r.totalRoomKrw, r.ignoredYears], [20_000_000, 100_000_000, ['2025']]);
  assert.deepEqual(room('2026-01-05', { '2025': 0 }).ignoredYears, []);
  const other = (openedOn?: string) => [{ openedOn, contributions: { '2027': 5_000_000, '2028': 1_000_000 } }];
  assert.equal(room('2027-01-01', {}, '2028', 'PRODUCTIVE', other('2028-03-01')).roomKrw, 39_000_000);
  // 이 계좌보다 먼저 연 계좌의 납입액은 그대로 뺀다, 가입일을 모르면 전부 뺀다
  assert.equal(room('2028-03-01', {}, '2028', 'PRODUCTIVE', other('2027-01-01')).roomKrw, 14_000_000);
  assert.equal(room('2028-03-01', {}, '2028', 'PRODUCTIVE', other()).roomKrw, 14_000_000);
});

test('ISA 납입 한도: 적지 않은 해는 0으로 세되 어느 해인지 알린다(적은 0은 빼고)', () => {
  assert.deepEqual(room('2023-01-01', { '2024': 0, '2026': 1 }).missingYears, ['2023', '2025']);
});

test('ISA 납입 한도: 가입일이 없거나 고른 해가 가입 전이면 연 한도만, 나머지는 null', () => {
  for (const r of [room(undefined, { '2026': 1 }), room('2027-01-02', {})]) {
    assert.equal(r.annualLimitKrw, 20_000_000);
    assert.deepEqual([r.yearLimitKrw, r.carriedOverKrw, r.roomKrw, r.totalRoomKrw], [null, null, null, null]);
  }
  assert.equal(room(undefined, {}).status, 'NEED_OPENED');
  assert.equal(room('2027-01-02', {}).status, 'NOT_OPENED');
  assert.equal(isaContributionRoom(undefined, LIMITS, '2026').status, 'NEED_OPENED');
});

test('생산적금융 ISA 납입 한도: 경과 9년·총 2억, 다른 생산적금융 ISA 납입액도 빼고, 2027년 전 가입일은 계산하지 않는다', () => {
  assert.equal(room('2027-01-01', {}, '2030', 'PRODUCTIVE').roomKrw, 80_000_000);
  assert.equal(room('2027-01-01', {}, '2045', 'PRODUCTIVE').roomKrw, 200_000_000);
  assert.equal(room('2027-01-01', {}, '2028', 'PRODUCTIVE', [{ openedOn: '2027-05-01', contributions: { '2027': 5_000_000, '2028': 1_000_000 } }]).roomKrw, 34_000_000);
  const early = room('2026-12-31', {}, '2027', 'PRODUCTIVE');
  assert.deepEqual([early.status, early.roomKrw], ['BEFORE_START', null]);
});

test('생산적금융 ISA: 비과세 한도도 초과분 세금도 없고, 일반 ISA 납입액은 서로 섞지 않는다', () => {
  const s = isaStatuses(
    [{ broker: 'kis', accountId: 'isa', taxType: 'ISA' }, { broker: 'kis', accountId: 'old', taxType: 'ISA' }],
    [
      { broker: 'kis', accountId: 'isa', isaType: 'PRODUCTIVE', openedOn: '2027-01-01', contributions: { '2027': 1_000_000 } },
      { broker: 'kis', accountId: 'old', openedOn: '2027-01-01', contributions: { '2027': 7_000_000 } },
    ],
    LIMITS,
    [],
    [rec({ accountId: 'isa', amount: 50_000_000, tax: 0, paidDate: '2027-04-10' })],
    [],
    (d) => d.accountId,
    () => null,
    '2027',
    '2027-05'
  );
  assert.deepEqual([s[0].netIncomeKrw, s[0].limitKrw, s[0].overKrw, s[0].estimatedTaxKrw], [50_000_000, null, 0, 0]);
  assert.deepEqual(s.map((x) => x.contribution.roomKrw), [19_000_000, 13_000_000]);
});

test('연금: 연금저축은 600만원까지, IRP 합쳐 900만원까지 공제', () => {
  const accounts = [
    { broker: 'kb', accountId: 'p', taxType: 'PENSION_SAVINGS' as const },
    { broker: 'kb', accountId: 'i', taxType: 'IRP' as const },
  ];
  let plans = withAccountPlan([], { broker: 'kb', accountId: 'p', contributions: { '2026': 7_000_000 } });
  plans = withAccountPlan(plans, { broker: 'kb', accountId: 'i', contributions: { '2026': 2_000_000 } });
  const s = pensionStatus(accounts, plans, LIMITS, '2026');
  assert.equal(s.deductibleKrw, 8_000_000); // 600 + 200
  assert.equal(s.totalRoom, 1_000_000);
  assert.equal(s.savingsRoom, 0);
  assert.equal(s.creditLowIncome, 1_320_000);
  plans = withAccountPlan(plans, { broker: 'kb', accountId: 'i', contributions: { '2026': 5_000_000 } });
  assert.equal(pensionStatus(accounts, plans, LIMITS, '2026').deductibleKrw, 9_000_000);
});

// ---- 리밸런싱 ----
test('리밸런싱: 목표 종목끼리만, 합이 100이 아니면 비례, 매수만 배분은 부족분 비율', () => {
  const h = (symbol: string, value: number, currency = 'KRW', price = 100) => ({ symbol, name: symbol, currency, quantity: value / price, lastPrice: price, marketValue: value });
  const r = rebalance([h('A', 600), h('B', 200), h('C', 200), h('U', 1, 'USD', 1)], [{ symbol: 'A', name: 'A', weight: 25 }, { symbol: 'B', name: 'B', weight: 25 }], null, 400);
  assert.equal(r.baseKrw, 1200); // A+B 800 + 추가 400
  assert.deepEqual(r.unconverted, ['U']);
  const a = r.rows.find((x) => x.symbol === 'A')!;
  const b = r.rows.find((x) => x.symbol === 'B')!;
  assert.equal(a.targetPct, 50);
  assert.equal(a.diffKrw, 0);
  assert.equal(b.diffKrw, 400);
  assert.equal(b.diffShares, 4);
  assert.equal(b.buyOnlyKrw, 400);
  assert.equal(r.rows.find((x) => x.symbol === 'C')!.targetPct, null); // 목표 없음 = 유지
});

// ---- XIRR ----
test('XIRR: 1년 뒤 10% → 0.10, 흐름 한쪽뿐이면 null', () => {
  const r = xirr([{ date: '2025-01-01', amount: -1000 }, { date: '2026-01-01', amount: 1100 }])!;
  assert.ok(Math.abs(r - 0.1) < 1e-4);
  assert.equal(xirr([{ date: '2025-01-01', amount: -1000 }]), null);
  const flows = flowsFromMonthlyNet([{ month: '2025-01', netKrw: 1000 }], 1100, '2026-01-15');
  assert.deepEqual(flows, [{ date: '2025-01-15', amount: -1000 }, { date: '2026-01-15', amount: 1100 }]);
});

// ---- 분석 ----
test('환율 효과: 원화 손익 = 주가 효과 + 환율 효과, 내역으로 수량이 안 맞으면 뺀다', () => {
  const trades = [trade({ executedAt: '2026-01-10', quantity: 10, amount: 100 }), trade({ symbol: 'Y', quantity: 5, amount: 50 })];
  const holdings = [
    { symbol: 'X', name: 'X', currency: 'USD', quantity: 10, lastPrice: 12, purchaseAmount: 100 },
    { symbol: 'Y', name: 'Y', currency: 'USD', quantity: 9, lastPrice: 10, purchaseAmount: 90 },
  ];
  const r = fxEffect(holdings, trades, () => 1300, 1400);
  assert.deepEqual(r.unknown, ['Y']);
  const [x] = r.rows;
  assert.equal(x.purchaseFx, 1300);
  assert.equal(x.priceEffectKrw, 28_000); // (120 − 100) × 1400
  assert.equal(x.fxEffectKrw, 10_000); // 100 × (1400 − 1300)
  assert.equal(x.totalKrw, 120 * 1400 - 100 * 1300);
  const sold = usdCostBasis([...trades, trade({ side: 'SELL', quantity: 5, amount: 60 })], () => 1300).get('X')!;
  assert.deepEqual([sold.qty, sold.costUsd], [5, 50]);
});

test('ETF 겹침: 직접 + ETF 몫 합치기, 상위 밖은 ETF 기타', () => {
  const r = lookThrough(
    [{ symbol: 'S', name: 'S', valueKrw: 100 }, { symbol: 'E', name: 'E', valueKrw: 1000 }],
    { E: [{ symbol: 'S', name: 'S', weight: 30 }, { symbol: 'T', name: 'T', weight: 50 }] }
  );
  const s = r.rows.find((x) => x.symbol === 'S')!;
  assert.deepEqual([s.directKrw, s.viaEtfKrw, s.totalKrw], [100, 300, 400]);
  assert.equal(r.etfOtherKrw, 200);
  assert.equal(r.totalKrw, 1100);
});

test('배당수익률: 최근 12개월(세전)/매입·평가, 전년 대비', () => {
  const rows = dividendYields(
    [{ symbol: 'A', name: 'A', costKrw: 10_000, valueKrw: 20_000 }],
    [rec({ paidDate: '2026-06-01', amount: 846, tax: 154 }), rec({ paidDate: '2025-06-01', amount: 500, tax: 0 }), rec({ symbol: 'Z' })],
    () => null,
    '2026-11-17'
  );
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].trailingKrw, rows[0].priorKrw, rows[0].yoc, rows[0].currentYield, rows[0].growth], [1000, 500, 10, 5, 100]);
});

// ---- 보고서 ----
test('보고서: 기간 안 배당·매매·실현손익(세제혜택 계좌 제외)·순자산 변화', () => {
  const r = buildReport(
    {
      period: '2026',
      dividends: [rec({ paidDate: '2026-03-01' }), rec({ paidDate: '2025-12-31' }), rec({ currency: 'USD', amount: 2, paidDate: '2026-04-01' })],
      trades: [trade({ executedAt: '2026-02-01' }), trade({ side: 'SELL', executedAt: '2026-05-01', currency: 'KRW', amount: 5000 })],
      sales: [sale({ accountId: 'gen', currency: 'USD', gainKrw: 3_000_000 }), sale({})],
      snapshots: [
        { date: '2026-01-02', totalMarketValueKrw: 1000, totalPurchaseAmountKrw: 0, totalProfitLossKrw: 0 },
        { date: '2026-11-17', totalMarketValueKrw: 1500, totalPurchaseAmountKrw: 0, totalProfitLossKrw: 0 },
      ],
      rateFor: () => 1000,
    },
    (_b, a) => a === 'isa'
  );
  assert.equal(r.dividends.totalKrw, 3000);
  assert.equal(r.dividends.count, 2);
  assert.deepEqual([r.trades.buyKrw, r.trades.sellKrw], [100_000, 5000]);
  assert.equal(r.realized.overseasKrw, 3_000_000);
  assert.equal(r.realized.estimatedOverseasTaxKrw, 110_000);
  assert.equal(r.netWorth.changeKrw, 500);
});

// ---- 2차 리뷰(2026-12-30) ----
test('ISA: 국내 상장 주식은 차익을 빼고 차손만 넣는다. ETF·이름을 모르는 종목은 그대로 넣는다', () => {
  const held = (name: string, profitLossAmount: number) => ({ broker: 'kis', accountId: 'isa', symbol: '000001', name, currency: 'KRW', profitLossAmount }) as StoredHolding;
  const [s] = isaStatuses(
    [{ broker: 'kis', accountId: 'isa', taxType: 'ISA' }],
    [],
    LIMITS,
    [
      sale({ symbol: '000001', name: '가짜보통주', gainKrw: 7_000_000 }),
      sale({ symbol: '000002', name: '가짜우', gainKrw: -400_000 }),
      sale({ symbol: '000003', name: 'KODEX 가짜지수', gainKrw: 1_000_000 }),
      sale({ symbol: '000004', name: null, gainKrw: 100_000 }),
    ],
    [],
    [held('가짜보통주', 5_000_000), held('가짜우', -300_000), held('TIGER 가짜', 200_000)],
    (d) => d.accountId,
    () => null,
    '2026',
    '2026-12'
  );
  assert.deepEqual([s.realizedKrw, s.exemptGainKrw, s.netIncomeKrw, s.overKrw], [700_000, 7_000_000, 700_000, 0]);
  assert.deepEqual([s.unrealizedKrw, s.exemptUnrealizedKrw], [-100_000, 5_000_000]);
});

test('리밸런싱: 환율이 없으면 가진 달러 종목은 목표까지 빼고, 갖고 있지 않은 종목의 목표는 남긴다', () => {
  const h = (symbol: string, value: number, currency = 'KRW') => ({ symbol, name: symbol, currency, quantity: 1, lastPrice: value, marketValue: value });
  const w = (symbol: string, weight: number) => ({ symbol, name: symbol, weight });
  const holdings = [h('A', 500), h('B', 500), h('U', 1, 'USD')];
  const targets = [w('A', 25), w('B', 25), w('U', 50)];
  const r = rebalance(holdings, targets, null);
  assert.deepEqual(r.unconverted, ['U']);
  assert.deepEqual(r.rows.map((x) => [x.symbol, x.targetPct, x.diffKrw]), [['A', 50, 0], ['B', 50, 0]]); // 팔아서 U를 사라고 하지 않는다
  assert.equal(r.targetSum, 50);
  assert.equal(r.allTargetSum, 100); // 저장한 목표는 100% — "100%가 아님" 경고를 띄우지 않는다
  assert.equal(rebalance(holdings, targets, 1000).rows.find((x) => x.symbol === 'U')!.diffKrw, 0);
  assert.ok(rebalance([h('A', 500)], [w('A', 50), w('N', 50)], null).rows.some((x) => x.symbol === 'N' && x.diffKrw === 250));
});

test('보고서: 환율이 없어 뺀 종목이 있으면 세금은 모름이고, 이 기간·일반 계좌에서 판 것만 적는다', () => {
  const t = (symbol: string, side: 'BUY' | 'SELL', executedAt: string, accountId = '1') =>
    ({ id: symbol + side + executedAt, broker: 'toss', accountId, symbol, name: `가짜${symbol}`, side, quantity: 1, price: 10, amount: 10, currency: 'USD', commission: 0, tax: 0, executedAt }) as StoredTrade;
  const trades = [t('U', 'BUY', '2026-01-02'), t('U', 'SELL', '2026-02-02'), t('H', 'BUY', '2026-01-02'), t('I', 'SELL', '2026-02-02', 'isa'), t('O', 'SELL', '2025-02-02')];
  const { sales, excludedSymbols } = computeRealizedSales(trades, () => null);
  const report = (rateFor: (m: string) => number | null, x: { sales: RealizedSale[]; excludedSymbols: string[] }) =>
    buildReport({ period: '2026', dividends: [], trades, snapshots: [], rateFor, ...x }, (_b, a) => a === 'isa');
  const r = report(() => null, { sales, excludedSymbols });
  assert.deepEqual(r.realized.excluded, ['가짜U']);
  assert.equal(r.realized.estimatedOverseasTaxKrw, null);
  assert.equal(r.trades.unconvertedUsd, 40);
  const html = renderToStaticMarkup(createElement('div', null, createElement(RealizedValue, { report: r }), createElement(ReportTradesSection, { report: r })));
  assert.match(html, /계산하지 못한 종목: 가짜U/);
  assert.match(html, /해외주식 양도소득세[^]*?알 수 없음/);
  assert.match(html, /1종목 제외/);
  assert.match(html, /뺀 달러 매매: [^<]*40/);
  const ok = report(() => 1000, computeRealizedSales(trades, () => 1000));
  assert.deepEqual([ok.realized.excluded.length, ok.realized.estimatedOverseasTaxKrw], [0, 0]);
  assert.doesNotMatch(renderToStaticMarkup(createElement(ReportTradesSection, { report: ok })), /알 수 없음|환율이 없어/);
});

test('보고서: 월평균 환율 조회가 끝나야 저장할 수 있고, 빈 달이 있으면 작성일 환율도 기다린다', () => {
  const months = ['2026-01', '2026-02'];
  const full = { '2026-01': { rate: 1000 }, '2026-02': { rate: 1000 } };
  assert.equal(reportRatesReady([], {}, null, false), true);
  assert.equal(reportRatesReady(months, {}, null, true), false);
  assert.equal(reportRatesReady(months, full, '2026-01', true), false); // 달이 늘어 다시 받는 중
  assert.equal(reportRatesReady(months, full, '2026-01,2026-02', false), true);
  assert.equal(reportRatesReady(months, { ...full, '2026-02': null }, '2026-01,2026-02', false), false);
  assert.equal(reportRatesReady(months, {}, '2026-01,2026-02', true), true); // 실패 — 작성일 환율로 환산하고 적는다
});

test('ISA: 차익을 빼는 것은 상장 주식 모양의 코드뿐 — ETN(H)·펀드·예금의 이익은 넣는다', () => {
  const counted = (name: string, symbol: string) => countedInIsa({ name, symbol, currency: 'KRW' }, 1);
  assert.equal(counted('가짜전자', '000010'), false);
  assert.equal(counted('가짜우선주', '00001K'), false);
  for (const [n, s] of [['가짜 레버리지 WTI원유 선물 ETN(H)', '500000'], ['가짜 미국지수 ETF(H)', '400000'], ['가짜글로벌증권투자신탁(주식)', 'K55301B12345'], ['가짜코리아인덱스펀드 C-e', '000020'], ['가짜은행 정기예금', 'DEP001']])
    assert.equal(counted(n, s), true, n);
});

test('환율 효과: 평가금액은 증권사 값(marketValue)을 먼저 쓴다 — 대시보드 달러 손익과 같게', () => {
  const holdings = [{ symbol: 'X', name: 'X', currency: 'USD', quantity: 10, lastPrice: 100, purchaseAmount: 900, marketValue: 997 }];
  const r = fxEffect(holdings, [trade({ quantity: 10, price: 90, amount: 900 })], () => 1300, 1400);
  assert.equal(r.rows[0].totalKrw, 997 * 1400 - 900 * 1300);
});

test('XIRR: 흐름이 모두 같은 날이면 null — 지난 시간이 없어 연 수익률도 없다(손익 0원이 +4950%로 보였다)', () => {
  assert.equal(xirr([{ date: '2026-04-10', amount: -1000 }, { date: '2026-04-10', amount: 1000 }]), null);
});

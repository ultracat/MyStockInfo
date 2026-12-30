import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buyableLater,
  brokerDividendSums,
  brokerLines,
  buildAvgCostMap,
  grandTotal,
  investedAsOf,
  investedFailures,
  investedOfPortfolios,
  quantityBySymbol,
  replaceBrokerLabels,
  excludeReceived,
  sortUpcoming,
  upcomingLoadNotice,
  upcomingMonthlyRows,
} from '../src/calc/dividends';
import type { BuyableDividend, DividendRecord, StoredTrade, UpcomingDividend } from '../src/types';

let seq = 0;
const trade = (symbol: string, side: 'BUY' | 'SELL', quantity: number, executedAt: string): StoredTrade => ({
  broker: 'toss', accountId: 'a', id: `t${++seq}`, symbol, name: null, side, quantity, price: 0, amount: 0,
  currency: 'KRW', commission: null, tax: null, executedAt,
});

test('평단가: 여러 계좌의 같은 종목은 가중평균, 수량 0·통화 없는 행은 뺀다', () => {
  const m = buildAvgCostMap([
    { symbol: 'A', currency: 'KRW', quantity: 10, purchaseAmount: 1000 },
    { symbol: 'A', currency: 'KRW', quantity: 30, purchaseAmount: 6000 },
    { symbol: 'B', currency: 'USD', quantity: 0, purchaseAmount: 50 },
    { symbol: 'C', currency: null, quantity: 5, purchaseAmount: 50 },
  ]);
  assert.deepEqual(m.get('A'), { avgCost: 175, currency: 'KRW', quantity: 40 });
  assert.equal(m.has('B'), false);
  assert.equal(m.has('C'), false);
});

test('연도 말 투자금: 그때까지의 매매로 수량을 다시 세고 오늘 평단가를 곱한다', () => {
  const costs = new Map([
    ['A', { avgCost: 100, currency: 'KRW', quantity: 20 }],
    ['U', { avgCost: 10, currency: 'USD', quantity: 5 }],
  ]);
  const trades = [
    trade('A', 'BUY', 10, '2024-03-01'),
    trade('A', 'BUY', 10, '2025-03-01'), // 2024년 말엔 아직 없다
    trade('U', 'BUY', 5, '2024-06-01'),
    trade('Z', 'BUY', 99, '2024-01-01'), // 지금 안 갖고 있는 종목은 대상 아님
  ];
  assert.deepEqual(investedAsOf(costs, trades, '2024-12-31'), { krw: 1000, usd: 50 });
  assert.deepEqual(investedAsOf(costs, trades, '2025-12-31'), { krw: 2000, usd: 50 });
});

test('연도 말 투자금: 중복 저장으로 재구성 수량이 부풀어도 오늘 수량을 넘지 않는다(실사례 방지)', () => {
  const costs = new Map([['N', { avgCost: 10, currency: 'USD', quantity: 448 }]]);
  const dup = [trade('N', 'BUY', 448, '2024-01-01'), trade('N', 'BUY', 448, '2024-01-01'), trade('N', 'BUY', 448, '2024-01-01')];
  assert.deepEqual(investedAsOf(costs, dup, '2024-12-31'), { krw: 0, usd: 4480 });
});

test('연도 말 투자금: 매수 기록보다 많이 판 매도는 가진 만큼만 뺀다', () => {
  const costs = new Map([['A', { avgCost: 100, currency: 'KRW', quantity: 10 }]]);
  const trades = [trade('A', 'SELL', 5, '2024-01-01'), trade('A', 'BUY', 10, '2024-02-01'), trade('A', 'SELL', 3, '2024-03-01')];
  assert.deepEqual(investedAsOf(costs, trades, '2024-12-31'), { krw: 700, usd: 0 });
});

// ---- 배당금 화면 요약(calc/dividends.ts, 2026-11-17)

const rec = (p: Partial<DividendRecord>): DividendRecord =>
  ({ id: `r${++seq}`, broker: 'toss', accountId: null, symbol: 'A', name: 'A', currency: 'KRW', amount: 100, tax: null, paidDate: '2026-03-10', memo: null, ...p }) as DividendRecord;

test('예상 배당: 확정은 세전−세금, 나머지는 국내 15.4%·미국 15% 원천징수 가정, 증권사·연도 필터', () => {
  const up = (p: Partial<UpcomingDividend>): UpcomingDividend =>
    ({ status: 'projected', broker: 'kis', accountId: '1', symbol: 'A', name: 'A', currency: 'KRW', payDate: '2026-12-20', recordDate: null, quantity: 1, perShare: null, grossAmount: 1000, tax: null, source: 'history', ...p }) as UpcomingDividend;
  const rows = upcomingMonthlyRows(
    [up({}), up({ currency: 'USD', grossAmount: 10 }), up({ tax: 100, status: 'confirmed' }), up({ broker: 'toss' }), up({ payDate: '2027-01-05' })],
    'kis',
    2026
  );
  assert.deepEqual(rows, [{ month: '2026-12', totalKrw: 846 + 900, totalUsd: 8.5, count: 3 }]);
});

test('다가오는 배당: 받은 기록이 있는 것만 뺀다 — 같은 증권사라도 계좌가 다르면 남기고, 계좌 칸이 빈 기록은 증권사 단위', () => {
  const up = (p: Partial<UpcomingDividend>): UpcomingDividend =>
    ({ status: 'estimated', broker: 'kb', accountId: '111-11', symbol: 'A', name: 'A', currency: 'KRW', payDate: '2026-11-17', recordDate: null, quantity: 1, perShare: null, grossAmount: 1000, tax: null, source: 'ksd-schedule', ...p }) as UpcomingDividend;
  const items = [up({}), up({ accountId: '222-22' }), up({ broker: 'kis', accountId: '333-33' }), up({ payDate: '2026-12-17' })];
  const left = excludeReceived(items, [{ broker: 'kb', accountId: '111-11', symbol: 'A', paidDate: '2026-11-17' }], []);
  assert.deepEqual(left.map((i) => `${i.broker}/${i.accountId}/${i.payDate}`), ['kb/222-22/2026-11-17', 'kis/333-33/2026-11-17', 'kb/111-11/2026-12-17']);
  const byBroker = excludeReceived(items, [{ broker: 'kb', accountId: null, symbol: 'A', paidDate: '2026-11-17' }], []);
  assert.deepEqual(byBroker.map((i) => `${i.broker}/${i.accountId}`), ['kis/333-33', 'kb/111-11']);
  // 입금일이 예상 지급일과 3일 안으로 어긋나도 같은 배당, 7일 뒤(주간 분배)는 다른 배당
  assert.equal(excludeReceived([up({})], [{ broker: 'kb', accountId: '111-11', symbol: 'A', paidDate: '2026-11-19' }], []).length, 0);
  assert.equal(excludeReceived([up({})], [{ broker: 'kb', accountId: '111-11', symbol: 'A', paidDate: '2026-11-10' }], []).length, 1);
  assert.equal(excludeReceived([up({})], [{ broker: 'kb', accountId: '111-11', symbol: 'B', paidDate: '2026-11-17' }], []).length, 1, '다른 종목');
});

test('다가오는 배당 순서: 지급일(미정은 뒤) → 증권사 순서 → 계좌 → 종목명', () => {
  const up = (p: Partial<UpcomingDividend>): UpcomingDividend =>
    ({ status: 'estimated', broker: 'kb', accountId: 'a', symbol: 'A', name: 'A', currency: 'KRW', payDate: '2026-12-05', recordDate: null, quantity: 1, perShare: null, grossAmount: 1, tax: null, source: 'ksd-schedule', ...p }) as UpcomingDividend;
  const out = sortUpcoming([
    up({ accountId: 'b', payDate: '2026-12-01' }),
    up({ accountId: 'a', payDate: null, name: '가' }),
    up({ accountId: 'a', payDate: '2026-12-20', name: '나' }),
    up({ accountId: 'a', payDate: '2026-12-20', name: '가' }),
    up({ broker: 'toss', accountId: 'z', payDate: '2026-12-31' }),
  ]);
  assert.deepEqual(
    out.map((i) => `${i.broker}/${i.accountId}/${i.payDate}/${i.name}`),
    ['kb/b/2026-12-01/A', 'kb/a/2026-12-20/가', 'kb/a/2026-12-20/나', 'toss/z/2026-12-31/A', 'kb/a/null/가']
  );
});

test('매수 기한이 남은 배당: 목록에 이미 있는 배당은 빼고 매수일 → 종목명 순', () => {
  const b = (p: Partial<BuyableDividend>): BuyableDividend =>
    ({ symbol: 'A', name: 'A', currency: 'KRW', recordDate: '2026-12-31', payDate: '2027-04-16', lastBuyDate: '2026-12-28', lastBuyCertain: true, perShare: null, ...p });
  const shown = [{ symbol: 'C', recordDate: '2026-12-15', lastBuyDate: '2026-12-11' }] as UpcomingDividend[];
  const out = buyableLater([b({ name: '나' }), b({ symbol: 'B', name: '가' }), b({ symbol: 'C', recordDate: '2026-12-15', lastBuyDate: '2026-12-11' }), b({ symbol: 'C', name: '다', recordDate: '2026-12-17', lastBuyDate: '2026-12-15' })], shown);
  assert.deepEqual(out.map((d) => `${d.name}/${d.lastBuyDate}`), ['다/2026-12-15', '가/2026-12-28', '나/2026-12-28']);
});

test('증권사별 줄: 달러가 있으면 원화/달러/합계(환산) 3줄, 배당은 지급월 환율, 투자금은 오늘 환율', () => {
  const sums = brokerDividendSums(
    [rec({ amount: 100 }), rec({ currency: 'USD', amount: 2, paidDate: '2026-03-01' }), rec({ broker: 'kb', amount: 50 })],
    (m) => (m === '2026-03' ? 1000 : null)
  );
  const lines = brokerLines(sums, { toss: { krw: 10000, usd: 10 }, kb: { krw: 0, usd: 0 } }, 1500, () => '-');
  assert.deepEqual(
    lines.map((l) => [l.label, l.invested, l.dividend, l.yieldText]),
    [
      ['토스증권', '10,000원', '100원', '1.00%'],
      ['　달러', '$10.00', '$2.00', '20.00%'],
      ['　합계(환산)', '25,000원', '2,100원', '8.40%'],
      ['KB증권', '0원', '50원', '-'],
    ]
  );
  // 투자금이 없는 증권사가 있으면 총합계는 "일부 조회 실패"
  assert.equal(grandTotal(sums, { toss: { krw: 10000, usd: 10 } }, 1500, false).investedText, '일부 조회 실패');
  assert.deepEqual(grandTotal(sums, { toss: { krw: 10000, usd: 10 }, kb: { krw: 0, usd: 0 } }, 1500, false), {
    hasAny: true, dividendText: '2,150원', investedText: '25,000원', yieldText: '8.60%',
  });
  // 환율이 없는 달의 달러 배당이 있으면 배당 합계는 "환율 미적용"
  const noFx = brokerDividendSums([rec({ currency: 'USD', amount: 2 })], () => null);
  assert.equal(grandTotal(noFx, { toss: { krw: 1, usd: 0 } }, null, false).dividendText, '환율 미적용');
});

test('증권사별 줄: 투자금을 못 받았으면 합계(환산)도 0원이 아니라 이유를 적는다', () => {
  const sums = brokerDividendSums([rec({ currency: 'USD', amount: 2 })], () => 1000);
  for (const text of ['조회 실패', '불러오는 중...']) {
    assert.deepEqual(brokerLines(sums, {}, 1500, () => text).map((l) => [l.invested, l.yieldText]), [[text, '-'], [text, '-'], [text, '-']]);
  }
});

test('투자금 실패: 배당이 없는 증권사도 이름과 이유를 알린다', () => {
  assert.deepEqual(investedFailures({}), []);
  assert.deepEqual(investedFailures({ toss: '가짜 오류' }), [{ broker: 'toss', text: '토스증권: 가짜 오류' }]);
});

test('계좌번호: 새로 받은 증권사만 바꾸고 나머지는 전에 받은 것을 둔다', () => {
  const l = (broker: 'toss' | 'kis', accountNumber: string) => ({ broker, accountId: '1', accountNumber });
  const prev = [l('toss', '123-45-678901'), l('kis', '123-45-678902')];
  assert.deepEqual(replaceBrokerLabels(prev, 'kis', [l('kis', '123-45-678903')]), [prev[0], l('kis', '123-45-678903')]);
});

test('보유수량: 전체면 증권사 합, 특정 증권사면 그 증권사만', () => {
  const cost = (quantity: number) => ({ avgCost: 1, currency: 'KRW', quantity });
  const m = { toss: new Map([['A', cost(2)]]), kis: new Map([['A', cost(3)], ['B', cost(1)]]) };
  assert.deepEqual([...quantityBySymbol(m, 'ALL')], [['A', 5], ['B', 1]]);
  assert.deepEqual([...quantityBySymbol(m, 'toss')], [['A', 2]]);
});

test('다가오는 배당: 못 받은 것을 "없습니다"로 보이지 않는다', () => {
  const s = { items: [] as unknown[], available: true, builtAt: null as string | null, refreshing: false };
  assert.match(upcomingLoadNotice(s)!, /^배당 일정을 받지 못했습니다/);
  assert.match(upcomingLoadNotice({ ...s, items: [1] })!, /일부 받지 못했습니다/);
  assert.equal(upcomingLoadNotice({ ...s, refreshing: true }), null);
  assert.equal(upcomingLoadNotice({ ...s, items: null }), null);
  assert.equal(upcomingLoadNotice({ ...s, available: false }), null);
  const built = { ...s, builtAt: '2026-12-30T00:00:00Z' };
  assert.equal(upcomingLoadNotice({ ...built, failed: [] }), null);
  const f = (n: number) => Array.from({ length: n }, (_, i) => ({ symbol: `F${i}`, name: `가짜펀드${i}` }));
  assert.match(upcomingLoadNotice({ ...built, failed: f(1) })!, /종목: 가짜펀드0\. 내일/);
  assert.match(upcomingLoadNotice({ ...built, failed: f(5) })!, /가짜펀드2 외 2종목/);
});

test('다가오는 배당: 토스 기록은 표시용 번호·API 계좌번호로 적혀 있어도 같은 계좌로 알아본다', () => {
  const up = (accountId: string): UpcomingDividend =>
    ({ status: 'confirmed', broker: 'toss', accountId, symbol: '000001', name: '가짜전자', currency: 'KRW', payDate: '2026-12-31', recordDate: null, quantity: 1, perShare: null, grossAmount: 1000, tax: null, source: 'ksd-schedule' }) as UpcomingDividend;
  const got = (accountId: string) => [{ broker: 'toss' as const, accountId, symbol: '000001', paidDate: '2026-12-31' }];
  const labels = [
    { broker: 'toss' as const, accountId: '1', accountNumber: '123-45-678901' }, // 별칭의 표시용 번호
    { broker: 'toss' as const, accountId: '1', accountNumber: '12345678901' }, // 증권사가 준 번호
  ];
  assert.deepEqual(excludeReceived([up('1'), up('2')], got('123-45-678901'), labels).map((i) => i.accountId), ['2']);
  assert.deepEqual(excludeReceived([up('1'), up('2')], got('12345678901'), labels).map((i) => i.accountId), ['2']);
});

test('투자금: 일부 시장 잔고를 못 받은 증권사는 부분합 대신 실패로 — 총합계·수익률도 내지 않는다', () => {
  const p = (krw: number, usd: number | null, failedMarkets?: string[]) => ({ totalPurchaseAmountKrw: krw, totalPurchaseAmountUsd: usd, failedMarkets });
  assert.deepEqual(investedOfPortfolios([p(100, null), p(200, 10)]), { invested: { krw: 300, usd: 10 }, error: null });
  const failed = investedOfPortfolios([p(100, null, ['US']), p(200, 10)]);
  assert.equal(failed.invested, null);
  assert.match(failed.error!, /미국/);
  // 받은 배당이 없는 증권사가 실패해도 나머지 합계를 총합처럼 보이지 않는다
  assert.equal(grandTotal(new Map(), { toss: { krw: 100, usd: 0 } }, 1400, false, true).investedText, '일부 조회 실패');
  assert.equal(grandTotal(new Map(), { toss: { krw: 100, usd: 0 } }, 1400, false).investedText, '100원');
});

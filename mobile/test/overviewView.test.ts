import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FlatHolding } from '@frontend/calc/overview';
import type { DividendRecord } from '@frontend/types';
import { brokerSlices, summaryTiles, unconvertedNotice, unconvertedUsdCount, type OverviewTileInput } from '../src/view/overview';

// 모바일 대시보드 계산 — 계좌·종목·금액은 가짜 값.

const ACCOUNT = '123-45-678901';
const FX = 1400;
const toKrw = (amount: number, currency: string | null) => (currency === 'USD' ? amount * FX : amount);
const noFx = (amount: number, currency: string | null) => (currency === 'USD' ? null : amount);
const rateFor = () => FX;

function holding(over: Partial<FlatHolding>): FlatHolding {
  return {
    broker: 'toss',
    accountId: ACCOUNT,
    symbol: '000001',
    name: '가짜전자',
    currency: 'KRW',
    quantity: 10,
    lastPrice: 12_000,
    purchaseAmount: 100_000,
    ...over,
  };
}

function dividend(over: Partial<DividendRecord>): DividendRecord {
  return {
    id: 'd1',
    broker: 'toss',
    accountId: ACCOUNT,
    symbol: '000001',
    name: '가짜전자',
    paidDate: '2026-04-15',
    amount: 3_000,
    currency: 'KRW',
    memo: null,
    tax: null,
    ...over,
  };
}

const HOLDINGS = [
  holding({}),
  holding({ broker: 'kis', accountId: '987-65-432109', symbol: '000002', name: '가짜화학', lastPrice: 5_000, purchaseAmount: 60_000 }),
  holding({ symbol: 'FAKE', name: 'Fake Corp', currency: 'USD', quantity: 2, lastPrice: 50, purchaseAmount: 80 }),
];
const DIVIDENDS = [
  dividend({}),
  dividend({ id: 'd2', symbol: 'FAKE', name: 'Fake Corp', paidDate: '2026-06-10', amount: 1.5, currency: 'USD' }),
  dividend({ id: 'd3', paidDate: '2025-12-10', amount: 9_999 }), // 지난해 — 올해 배당에는 빠지고 보유 배당(누적)에는 들어간다
];

// 데스크톱 overviewStore가 내는 합계 — KRW 2종목 + USD 1종목을 환율로 환산: 매입 272,000원, 평가 310,000원, 손익 +38,000원(+13.97%).
// 보유 배당(누적) 3,000 + 1.5×1400 + 9,999 = 15,099원, 올해 배당 3,000 + 2,100 = 5,100원(매입 대비 1.88%).
const INPUT: OverviewTileInput = {
  holdings: HOLDINGS,
  dividends: DIVIDENDS,
  accountLabels: [],
  totalPurchaseKrw: 100_000 + 60_000 + 80 * FX,
  totalMarketKrw: 120_000 + 50_000 + 100 * FX,
  dividendFxRateFor: rateFor,
  monthlyAvgFxRates: { '2026-06': { rate: FX } }, // PC 시트에서 받은 월평균(가짜)
};

test('summaryTiles: 데스크톱 Overview 상단 타일과 같은 식(총 평가금액·평가손익·올해 배당)', () => {
  assert.deepEqual(summaryTiles(INPUT, 2026), [
    { label: '총 평가금액', value: '310,000원', sub: '매입 대비 +13.97%', tone: 'flat' },
    { label: '평가손익', value: '+38,000원', sub: '수익률 +13.97% · 배당 포함 +53,099원', tone: 'good' },
    { label: '올해 배당', value: '5,100원', sub: '투자금 대비 1.88%', tone: 'flat' },
  ]);
});

// 2026-12-22 실기기: 같은 배당 기록인데 폰 "올해 배당"이 PC "올해 받은 배당금"보다 조금 작았다. 계산 함수는 같다(yearDividendTotal) —
// 다른 것은 달러 환율 입력이었다. PC는 한국수출입은행 지급월 평균 환율, 폰은 그 키가 없어 현재 환율. 이제 PC가 월평균을 시트 FxMonthly로
// 내보내고 폰의 월평균 라우트가 그 값을 돌려주므로(sheets/fxMonthlyRoute.ts) 같은 환율 함수 → 같은 금액. 월평균을 못 받은 달만 표시한다.
test('summaryTiles: PC와 같은 월평균 환율을 받으면 올해 배당이 PC와 같고 표시가 없다, 못 받은 달이 있으면 표시', () => {
  const monthlyAvg: Record<string, { rate: number }> = { '2026-06': { rate: 1_500 } };
  const pcRateFor = (month: string) => monthlyAvg[month]?.rate ?? FX; // useOverviewData와 같은 식
  const pc = summaryTiles({ ...INPUT, dividendFxRateFor: pcRateFor, monthlyAvgFxRates: monthlyAvg }, 2026)[2];
  assert.equal(pc.value, '5,250원'); // 3,000 + 1.5 × 1,500
  assert.equal(pc.sub, '투자금 대비 1.93%');
  // 시트에 그 달이 없으면 현재 환율 → 금액이 다르고 그렇다고 적는다
  const missing = summaryTiles({ ...INPUT, dividendFxRateFor: () => FX, monthlyAvgFxRates: {} }, 2026)[2];
  assert.equal(missing.value, '5,100원');
  assert.equal(missing.sub, '투자금 대비 1.88% · 일부 달러 배당은 현재 환율로 환산');
  // 그 해 달러 배당이 없으면 붙이지 않는다
  assert.equal(summaryTiles(INPUT, 2025)[2].sub, '투자금 대비 3.68%');
});

test('summaryTiles: 배당 기록이 없으면 "0원" 대신 "-"와 배당 화면과 같은 안내, 평가손익에 "배당 포함"을 붙이지 않는다', () => {
  const tiles = summaryTiles({ ...INPUT, dividends: [] }, 2026);
  assert.deepEqual(tiles[1], { label: '평가손익', value: '+38,000원', sub: '수익률 +13.97%', tone: 'good' });
  assert.deepEqual(tiles[2], {
    label: '올해 배당',
    value: '-',
    sub: '배당 기록이 없습니다. 설정에서 Google Sheets를 연결하거나 파일에서 가져오면 PC의 배당 기록이 보입니다.',
    tone: 'flat',
  });
});

test('summaryTiles: 환율이 없어 빠진 달러 배당이 있으면 그 타일에 데스크톱 문구 "일부 배당은 환율이 없어 빠짐"', () => {
  const tiles = summaryTiles({ ...INPUT, dividendFxRateFor: () => null }, 2026);
  // 달러 배당(1.5달러)이 빠져 보유 배당 12,999원, 올해 배당 3,000원(매입 대비 1.10%)
  assert.equal(tiles[1].sub, '수익률 +13.97% · 배당 포함 +50,999원 · 일부 배당은 환율이 없어 빠짐');
  assert.deepEqual(tiles[2], { label: '올해 배당', value: '3,000원', sub: '투자금 대비 1.10% · 일부 배당은 환율이 없어 빠짐', tone: 'flat' });
  // 다른 해에는 달러 배당이 없으니 올해 배당 타일엔 붙지 않는다(보유 배당은 누적이라 그대로 붙음)
  const lastYear = summaryTiles({ ...INPUT, dividendFxRateFor: () => null }, 2025);
  assert.equal(lastYear[2].sub, '투자금 대비 3.68%');
  assert.match(lastYear[1].sub ?? '', /일부 배당은 환율이 없어 빠짐$/);
});

test('summaryTiles: 손실이면 critical, 매입이 0이면 비율 없음', () => {
  const loss = summaryTiles({ ...INPUT, totalPurchaseKrw: 100_000, totalMarketKrw: 90_000 }, 2026);
  assert.equal(loss[1].tone, 'critical');
  assert.equal(loss[1].value, '-10,000원');
  const empty = summaryTiles({ ...INPUT, holdings: [], dividends: [], totalPurchaseKrw: 0, totalMarketKrw: 0 }, 2026);
  assert.equal(empty[0].sub, null);
  assert.equal(empty[1].sub, '수익률 -');
});

test('brokerSlices: 증권사별 원화 평가액 합, 큰 순, 색은 SERIES_COLORS 순서, 라벨은 증권사 이름', () => {
  const slices = brokerSlices(HOLDINGS, toKrw);
  assert.deepEqual(slices, [
    { label: '토스증권', value: 120_000 + 100 * FX, color: 'var(--series-1)' },
    { label: '한국투자증권', value: 50_000, color: 'var(--series-2)' },
  ]);
});

test('brokerSlices: 환율이 없으면 달러 종목은 빼고, 0 이하는 조각을 만들지 않는다', () => {
  const slices = brokerSlices([...HOLDINGS, holding({ broker: 'nh', quantity: 0 })], noFx);
  assert.deepEqual(
    slices.map((s) => [s.label, s.value]),
    [
      ['토스증권', 120_000],
      ['한국투자증권', 50_000],
    ],
  );
});

test('brokerSlices: 6곳을 넘으면 상위 5 + 기타(회색)', () => {
  const brokers = ['toss', 'kis', 'nh', 'kiwoom', 'ls', 'db', 'kb'] as const;
  const slices = brokerSlices(
    brokers.map((b, i) => holding({ broker: b, lastPrice: 1_000 * (10 - i) })),
    toKrw,
  );
  assert.equal(slices.length, 6);
  assert.deepEqual(slices[5], { label: '기타 2곳', value: 10 * (5_000 + 4_000), color: 'var(--baseline)' });
});

test('unconvertedUsdCount·unconvertedNotice: 환산 못 한 달러 종목 수와 "환율 미적용" 문구', () => {
  assert.equal(unconvertedUsdCount(HOLDINGS, toKrw), 0);
  assert.equal(unconvertedUsdCount(HOLDINGS, noFx), 1);
  // 수량 0(전량 매도 뒤 남은 줄)은 세지 않는다
  assert.equal(unconvertedUsdCount([...HOLDINGS, holding({ symbol: 'FAKE2', currency: 'USD', quantity: 0 })], noFx), 1);
  assert.equal(unconvertedNotice(0), null);
  assert.equal(
    unconvertedNotice(2),
    '환율 미적용 — 환율을 가져오지 못해 달러 종목 2개(환산 못 함)를 합계에서 뺐습니다.',
  );
});

test('brokerSlices: 증권사가 준 평가금액(marketValue)이 있으면 그것으로 — 가운데 총 평가금액과 같은 출처(2026-12-22 실기기 불일치)', () => {
  const slices = brokerSlices([holding({ quantity: 10, lastPrice: 1_000, marketValue: 10_050 })], toKrw);
  assert.deepEqual(
    slices.map((s) => s.value),
    [10_050],
  );
});

// ---- 오늘 손익(전일 대비) — 계산은 @frontend/calc/todayPnl(frontend/test/todayPnl.test.ts), 여기선 휴대폰 문구만.

test('todaySummary: 합계·등락률·색, 빠진 보유가 있으면 "일부 제외" 안내', async () => {
  const { todayPnl } = await import('@frontend/calc/todayPnl');
  const { todaySummary } = await import('../src/view/overview');
  const toKrw = (a: number, c: string | null) => (c === 'USD' ? a * 1400 : a);
  const live = { symbol: '005930', name: '삼성전자', currency: 'KRW', quantity: 10, lastPrice: 60000, previousClose: 59000 };
  const pcRow = { symbol: '035420', name: 'NAVER', currency: 'KRW', quantity: 5, lastPrice: 200000 }; // PC 기준 행 — 전일 종가 없음
  assert.deepEqual(todaySummary(todayPnl([live], toKrw)), { text: '+10,000원', rateText: '+1.69%', tone: 'good', note: null });
  assert.deepEqual(todaySummary(todayPnl([{ ...live, previousClose: 61000 }, pcRow], toKrw)), {
    text: '-10,000원',
    rateText: '-1.64%',
    tone: 'critical',
    note: '일부 제외 — 1종목은 전일 종가 없음',
  });
  assert.equal(todaySummary(todayPnl([{ ...live, previousClose: 60000 }], toKrw)).tone, 'flat');
});

test('todaySummary: 전일 종가가 있는 보유가 하나도 없으면(전부 PC 기준 행) 0원이 아니라 "—"와 이유', async () => {
  const { todayPnl, TODAY_PNL_EMPTY_TEXT } = await import('@frontend/calc/todayPnl');
  const { todaySummary } = await import('../src/view/overview');
  const p = todayPnl([{ symbol: '035420', name: 'NAVER', currency: 'KRW', quantity: 5, lastPrice: 200000 }], (a) => a);
  assert.deepEqual(todaySummary(p), { text: '—', rateText: null, tone: 'flat', note: TODAY_PNL_EMPTY_TEXT });
});

test('todayRowText: 상위 종목 줄 — 값이 없으면 "오늘 —", 일부 계좌만 든 종목은 "일부"', async () => {
  const { todayRowText } = await import('../src/view/overview');
  assert.deepEqual(todayRowText(undefined), { text: '오늘 —', tone: 'flat' });
  assert.deepEqual(todayRowText({ symbol: 'A', name: 'A', changeKrw: null, rate: null, partial: false }), { text: '오늘 —', tone: 'flat' });
  assert.deepEqual(todayRowText({ symbol: 'A', name: 'A', changeKrw: 1200, rate: 0.0041, partial: false }), { text: '오늘 +1,200원 (+0.41%)', tone: 'good' });
  assert.deepEqual(todayRowText({ symbol: 'A', name: 'A', changeKrw: -500, rate: null, partial: true }), { text: '오늘 -500원 · 일부', tone: 'critical' });
});

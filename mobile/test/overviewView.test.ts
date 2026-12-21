import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FlatHolding } from '@frontend/calc/overview';
import { formatKrwValue, formatRatePct, formatSignedKrw } from '@frontend/format';
import type { DividendRecord } from '@frontend/types';
import { emptyReason } from '../src/view/holdings';
import { brokerSlices, summaryTiles, unconvertedNotice, unconvertedUsdCount } from '../src/view/overview';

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

test('summaryTiles: 데스크톱 Overview 상단 타일과 같은 식(총자산·평가손익·올해 배당)', () => {
  // 데스크톱 overviewStore가 내는 합계 — KRW 2종목 + USD 1종목을 환율로 환산
  const totalPurchaseKrw = 100_000 + 60_000 + 80 * FX;
  const totalMarketKrw = 120_000 + 50_000 + 100 * FX;
  const tiles = summaryTiles(
    { holdings: HOLDINGS, dividends: DIVIDENDS, accountLabels: [], totalPurchaseKrw, totalMarketKrw, dividendFxRateFor: rateFor },
    2026,
  );
  const pl = totalMarketKrw - totalPurchaseKrw;
  const held = 3_000 + 1.5 * FX + 9_999;
  const year = 3_000 + 1.5 * FX;
  assert.deepEqual(tiles, [
    { label: '총자산', value: formatKrwValue(totalMarketKrw), sub: `매입 대비 ${formatRatePct(pl / totalPurchaseKrw)}`, tone: 'flat' },
    {
      label: '평가손익',
      value: formatSignedKrw(pl),
      sub: `수익률 ${formatRatePct(pl / totalPurchaseKrw)} · 배당 포함 ${formatSignedKrw(pl + held)}`,
      tone: 'good',
    },
    { label: '올해 배당', value: formatKrwValue(year), sub: `투자금 대비 ${formatRatePct(year / totalPurchaseKrw, false)}`, tone: 'flat' },
  ]);
  assert.equal(tiles[0].value, '310,000원');
  assert.equal(tiles[1].value, '+38,000원');
});

test('summaryTiles: 손실이면 critical, 매입이 0이면 비율 없음', () => {
  const loss = summaryTiles(
    { holdings: [], dividends: [], accountLabels: [], totalPurchaseKrw: 100_000, totalMarketKrw: 90_000, dividendFxRateFor: rateFor },
    2026,
  );
  assert.equal(loss[1].tone, 'critical');
  assert.equal(loss[1].value, '-10,000원');
  const empty = summaryTiles(
    { holdings: [], dividends: [], accountLabels: [], totalPurchaseKrw: 0, totalMarketKrw: 0, dividendFxRateFor: rateFor },
    2026,
  );
  assert.equal(empty[0].sub, null);
  assert.equal(empty[1].sub, `수익률 - · 배당 포함 ${formatSignedKrw(0)}`);
  assert.equal(empty[2].sub, '투자금 대비 -');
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
  assert.equal(unconvertedNotice(0), null);
  assert.equal(
    unconvertedNotice(2),
    '환율 미적용 — 환율을 가져오지 못해 달러 종목 2개(환산 못 함)를 합계에서 뺐습니다.',
  );
});

test('빈 상태: 키 없음 → noKeys, 증권사 하나만 실패해도 받은 보유가 있으면 화면은 그대로(오류는 한 줄)', () => {
  assert.equal(emptyReason([], false, null, 0), 'noKeys');
  assert.equal(emptyReason(['toss', 'kis'], false, '한국투자증권를 불러오지 못해 합계에서 빠졌습니다.', 3), null);
  assert.equal(emptyReason(['toss'], false, '토스증권를 불러오지 못해 합계에서 빠졌습니다.', 0), 'error');
});

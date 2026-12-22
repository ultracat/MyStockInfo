import {
  ACCOUNT_LABELS_SHEET_HEADER,
  DIVIDENDS_SHEET_HEADER,
  FX_MONTHLY_SHEET_HEADER,
  HOLDINGS_SHEET_HEADER,
  SNAPSHOTS_SHEET_HEADER,
  TRADES_SHEET_HEADER,
} from '@mystock/backend/core';
import type { SheetSnapshot } from '../sheets/sheetsClient';

// 개발용 데모 데이터(dev 서버 `?demo=1`에서만 — demoBoot.ts가 동적 import, 배포 번들에는 없다). **전부 가짜**: 계좌번호는 123-45-678901 꼴,
// 종목은 잘 알려진 공개 종목에 지어낸 수량·가격. PC가 내보낸 "휴대폰용 시트"인 척하는 스냅숏을 만들어 실제 가져오기 경로(sheetImport)로 반영한다.
// 증권사 구성: 토스(키 있음 — 데모 fetch가 늘 실패 → "PC 기준" 대체, 실패 사유), 한국투자증권(키 없음 → 시트 행 "PC 기준"),
// KB·삼성증권(CSV 전용 — 로컬 보유). 배당은 올해 달마다(달러 포함), FxMonthly는 한 달을 일부러 빼서 "현재 환율로 환산" 표시도 보인다.

export const DEMO_SPREADSHEET_ID = 'demo-sheet-000000000000';

interface DemoHolding {
  broker: string;
  accountId: string;
  symbol: string;
  name: string;
  quantity: number;
  avg: number;
  last: number;
  currency: 'KRW' | 'USD';
}

const TOSS = '111-22-333333';
const KIS = '123-45-678901';
const KB = '234-56-789012';
const SAMSUNG = '345-67-890123';

const HOLDINGS: DemoHolding[] = [
  { broker: 'toss', accountId: TOSS, symbol: '005930', name: '삼성전자', quantity: 120, avg: 61_200, last: 72_400, currency: 'KRW' },
  { broker: 'toss', accountId: TOSS, symbol: 'SPY', name: 'SPDR S&P 500 ETF', quantity: 9, avg: 512.3, last: 598.1, currency: 'USD' },
  { broker: 'toss', accountId: TOSS, symbol: '035720', name: '카카오', quantity: 80, avg: 52_300, last: 41_150, currency: 'KRW' },
  { broker: 'kis', accountId: KIS, symbol: '000660', name: 'SK하이닉스', quantity: 25, avg: 142_000, last: 198_500, currency: 'KRW' },
  { broker: 'kis', accountId: KIS, symbol: 'QQQ', name: 'Invesco QQQ Trust', quantity: 4, avg: 455.2, last: 521.7, currency: 'USD' },
  { broker: 'kis', accountId: KIS, symbol: '005930', name: '삼성전자', quantity: 30, avg: 70_100, last: 72_400, currency: 'KRW' },
  { broker: 'kb', accountId: KB, symbol: '069500', name: 'KODEX 200', quantity: 150, avg: 33_800, last: 36_920, currency: 'KRW' },
  { broker: 'kb', accountId: KB, symbol: '360750', name: 'TIGER 미국S&P500', quantity: 210, avg: 17_400, last: 20_315, currency: 'KRW' },
  { broker: 'samsung', accountId: SAMSUNG, symbol: '035420', name: 'NAVER', quantity: 12, avg: 201_000, last: 187_300, currency: 'KRW' },
  { broker: 'samsung', accountId: SAMSUNG, symbol: 'AAPL', name: 'Apple Inc. (아주 긴 이름 말줄임 확인용 가짜 설명)', quantity: 6, avg: 182.4, last: 231.9, currency: 'USD' },
  { broker: 'samsung', accountId: SAMSUNG, symbol: 'MSFT', name: 'Microsoft', quantity: 3, avg: 402.5, last: 436.8, currency: 'USD' },
  { broker: 'samsung', accountId: SAMSUNG, symbol: '012330', name: '현대모비스', quantity: 5, avg: 231_000, last: 244_500, currency: 'KRW' },
];

/** PC가 내보낸 USD/KRW(Meta) — 실시간 환율을 못 받으면 "환율: PC 기준"으로 쓰인다. */
const PC_USD_KRW = 1385.5;

function tab(header: string[], rows: Array<Record<string, string>>): string[][] {
  return [header, ...rows.map((r) => header.map((h) => r[h] ?? ''))];
}

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 결정적 의사 난수(데모가 열 때마다 같은 모양). */
function wave(i: number): number {
  return Math.sin(i * 0.21) * 0.6 + Math.sin(i * 0.047) * 1.4 + Math.sin(i * 1.3) * 0.25;
}

export function demoSnapshot(now: Date = new Date()): SheetSnapshot {
  const year = now.getFullYear();
  const thisMonth = now.getMonth() + 1;
  const exportedAt = new Date(now.getTime() - 2 * 3600_000).toISOString();

  const holdings = HOLDINGS.map((h) => {
    const purchase = h.quantity * h.avg;
    const market = h.quantity * h.last;
    return {
      broker: h.broker,
      accountId: h.accountId,
      symbol: h.symbol,
      quantity: String(h.quantity),
      averagePurchasePrice: String(h.avg),
      lastPrice: String(h.last),
      purchaseAmount: String(Math.round(purchase * 100) / 100),
      marketValue: String(Math.round(market * 100) / 100),
      profitLossAmount: String(Math.round((market - purchase) * 100) / 100),
      profitLossRate: String(Math.round(((market - purchase) / purchase) * 10_000) / 100),
      currency: h.currency,
      market: h.currency === 'USD' ? 'US' : 'KR',
    };
  });

  const trades = HOLDINGS.map((h, i) => ({
    broker: h.broker,
    accountId: h.accountId,
    symbol: h.symbol,
    name: h.name,
    side: 'BUY',
    quantity: String(h.quantity),
    price: String(h.avg),
    amount: String(Math.round(h.quantity * h.avg * 100) / 100),
    currency: h.currency,
    executedAt: `${year - 1}-0${(i % 9) + 1}-15`,
    id: `demo-t${i}`,
  }));

  // 올해 1월 ~ 이번 달 — 달마다 원화 배당 몇 건 + 분기마다 달러 배당(세후, 세금 함께).
  const dividends: Array<Record<string, string>> = [];
  const usdMonths: string[] = [];
  for (let m = 1; m <= thisMonth; m++) {
    const month = `${year}-${pad(m)}`;
    dividends.push({ broker: 'kb', accountId: KB, symbol: '069500', currency: 'KRW', amount: String(18_000 + m * 1_250), paidDate: `${month}-02`, tax: '2900' });
    if (m % 3 === 1)
      dividends.push({ broker: 'toss', accountId: TOSS, symbol: '005930', currency: 'KRW', amount: String(30_000 + m * 400), paidDate: `${month}-20`, tax: '4600' });
    if (m % 2 === 0)
      dividends.push({ broker: 'kb', accountId: KB, symbol: '360750', currency: 'KRW', amount: String(9_500 + m * 300), paidDate: `${month}-05`, tax: '1450' });
    if (m % 3 === 0) {
      dividends.push({ broker: 'samsung', accountId: SAMSUNG, symbol: 'AAPL', currency: 'USD', amount: '1.27', paidDate: `${month}-14`, tax: '0.23' });
      dividends.push({ broker: 'toss', accountId: TOSS, symbol: 'SPY', currency: 'USD', amount: String(13.4 + m * 0.1), paidDate: `${month}-28`, tax: '2.37' });
      usdMonths.push(month);
    }
  }
  // 지난해 기록도 조금(연도 선택이 보이게)
  dividends.push({ broker: 'kb', accountId: KB, symbol: '069500', currency: 'KRW', amount: '21000', paidDate: `${year - 1}-11-02`, tax: '3200' });
  dividends.push({ broker: 'toss', accountId: TOSS, symbol: 'SPY', currency: 'USD', amount: '12.9', paidDate: `${year - 1}-12-28`, tax: '2.28' });

  // 월평균 환율 — 마지막 달러 달 하나는 일부러 뺀다("일부 달러 배당은 현재 환율로 환산").
  const fxMonths = [`${year - 1}-12`, ...usdMonths.slice(0, -1)];
  const fxMonthly = fxMonths.map((month, i) => ({ month, usdKrwRate: String(1350 + i * 11.5) }));

  // 순자산 — 오늘까지 하루 하나, 420일.
  const snapshots: Array<Record<string, string>> = [];
  for (let i = 419; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const k = 419 - i;
    const invested = 36_000_000 + Math.floor(k / 30) * 300_000;
    const market = Math.round(invested * (1.02 + k * 0.00028 + wave(k) * 0.018));
    snapshots.push({
      date: ymd(d),
      totalMarketValueKrw: String(market),
      totalPurchaseAmountKrw: String(invested),
      totalProfitLossKrw: String(market - invested),
    });
  }

  const accountLabels: Array<Record<string, string>> = [
    { broker: 'toss', accountId: '1', label: '토스 데모', accountNumber: TOSS },
    { broker: 'kis', accountId: KIS, label: '한투 데모' },
    { broker: 'kb', accountId: KB, label: 'KB 연금(데모)' },
    { broker: 'samsung', accountId: SAMSUNG, label: '삼성 데모' },
  ];

  return {
    tabs: {
      meta: [
        ['key', 'value'],
        ['schemaVersion', '1'],
        ['exportedAt', exportedAt],
        ['usdKrwRate', String(PC_USD_KRW)],
        ['appVersion', '0.0.0-demo'],
      ],
      holdings: tab(HOLDINGS_SHEET_HEADER, holdings),
      trades: tab(TRADES_SHEET_HEADER, trades),
      dividends: tab(DIVIDENDS_SHEET_HEADER, dividends),
      accountLabels: tab(ACCOUNT_LABELS_SHEET_HEADER, accountLabels),
      snapshots: tab(SNAPSHOTS_SHEET_HEADER, snapshots),
      fxMonthly: tab(FX_MONTHLY_SHEET_HEADER, fxMonthly),
    },
  };
}

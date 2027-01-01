import { buildPortfolioFromStored } from '@frontend/calc/portfolio';
import type { BrokerAccount, BrokerId, PortfolioOverview, StoredHolding, UpcomingDividend, WatchlistEntry } from '@frontend/types';
import {
  ACCOUNT_LABELS_SHEET_HEADER,
  DIVIDENDS_SHEET_HEADER,
  FX_MONTHLY_SHEET_HEADER,
  HOLDINGS_SHEET_HEADER,
  META_HOLDINGS_FETCHED_PREFIX,
  SNAPSHOTS_SHEET_HEADER,
  TRADES_SHEET_HEADER,
  WATCHLIST_SHEET_HEADER,
} from '@mystock/backend/core';
import type { SheetSnapshot } from '../sheets/sheetsClient';

// 예시 데이터 — "예시 데이터로 둘러보기"(demoBoot.ts, **배포 번들에 들어간다**)와 개발용 데모(devDemo.ts, dev 서버에서만)가 같이 쓴다.
// **전부 가짜**: 계좌번호는 123-45-678901 꼴, 종목은 잘 알려진 공개 종목에 지어낸 수량·가격. 실제 사용자 데이터를 여기에 넣지 않는다.
// 모양은 PC가 내보낸 "휴대폰용 시트" 스냅숏 — 실제 가져오기 경로(sheetImport)로 메모리 저장소에 넣는다(배당·순자산·계좌 별칭·CSV 전용 증권사 보유).
// 증권사 구성: 토스·한국투자증권(예시 모드에선 demoTransport.ts가 "키 있음 + 실시간 조회"처럼 답한다 / 개발용 데모에선 PC 기준 대체),
// KB·삼성증권(CSV 전용 — 로컬 보유). 배당은 최근 14개월 달마다(달러 포함), FxMonthly는 한 달을 일부러 빼서 개발용 데모에서 "현재 환율로 환산" 표시도 보인다.

interface DemoHolding {
  broker: string;
  accountId: string;
  symbol: string;
  name: string;
  quantity: number;
  avg: number;
  last: number;
  currency: 'KRW' | 'USD';
  /** 오늘 등락률(%) — 예시 모드의 실시간 보유에 전일 종가를 붙여 "오늘 손익"이 보이게(토스·한국투자증권 행만). */
  day?: number;
}

/** 토스는 내부 계좌 id(accountSeq)와 표시용 계좌번호가 다르다 — 시트 행은 표시 번호, 배당·별칭·실시간 조회는 내부 id. */
const TOSS_SEQ = '1';
const TOSS = '111-22-333333';
const KIS = '123-45-678901';
const KB = '234-56-789012';
const SAMSUNG = '345-67-890123';

const HOLDINGS: DemoHolding[] = [
  { broker: 'toss', accountId: TOSS, symbol: '005930', name: '삼성전자', quantity: 120, avg: 61_200, last: 72_400, currency: 'KRW', day: 1.26 },
  { broker: 'toss', accountId: TOSS, symbol: 'SPY', name: 'SPDR S&P 500 ETF', quantity: 9, avg: 512.3, last: 598.1, currency: 'USD', day: 0.42 },
  { broker: 'toss', accountId: TOSS, symbol: '035720', name: '카카오', quantity: 80, avg: 52_300, last: 41_150, currency: 'KRW', day: -0.84 },
  { broker: 'kis', accountId: KIS, symbol: '000660', name: 'SK하이닉스', quantity: 25, avg: 142_000, last: 198_500, currency: 'KRW', day: 2.11 },
  { broker: 'kis', accountId: KIS, symbol: 'QQQ', name: 'Invesco QQQ Trust', quantity: 4, avg: 455.2, last: 521.7, currency: 'USD', day: 0.67 },
  { broker: 'kis', accountId: KIS, symbol: '005930', name: '삼성전자', quantity: 30, avg: 70_100, last: 72_400, currency: 'KRW', day: 1.26 },
  { broker: 'kb', accountId: KB, symbol: '069500', name: 'KODEX 200', quantity: 150, avg: 33_800, last: 36_920, currency: 'KRW' },
  { broker: 'kb', accountId: KB, symbol: '360750', name: 'TIGER 미국S&P500', quantity: 210, avg: 17_400, last: 20_315, currency: 'KRW' },
  { broker: 'samsung', accountId: SAMSUNG, symbol: '035420', name: 'NAVER', quantity: 12, avg: 201_000, last: 187_300, currency: 'KRW' },
  { broker: 'samsung', accountId: SAMSUNG, symbol: 'AAPL', name: 'Apple', quantity: 6, avg: 182.4, last: 231.9, currency: 'USD' },
  { broker: 'samsung', accountId: SAMSUNG, symbol: 'MSFT', name: 'Microsoft', quantity: 3, avg: 402.5, last: 436.8, currency: 'USD' },
  { broker: 'samsung', accountId: SAMSUNG, symbol: '012330', name: '현대모비스', quantity: 5, avg: 231_000, last: 244_500, currency: 'KRW' },
];

/** 관심종목(예시) — 가격은 지어낸 값. 목표가에 닿은 것·남은 것·없는 것이 하나 이상 있게. */
const WATCHLIST: { symbol: string; name: string; market: string; currency: 'KRW' | 'USD'; last: number; day: number; above?: number; below?: number }[] = [
  { symbol: '005380', name: '현대차', market: 'KOSPI', currency: 'KRW', last: 218_500, day: 0.92, above: 250_000, below: 200_000 },
  { symbol: 'NVDA', name: 'NVIDIA', market: 'NASDAQ', currency: 'USD', last: 137.4, day: -1.35, below: 140 },
  { symbol: '051910', name: 'LG화학', market: 'KOSPI', currency: 'KRW', last: 312_000, day: -0.48 },
  { symbol: 'KO', name: 'Coca-Cola', market: 'NYSE', currency: 'USD', last: 63.2, day: 0.21, above: 70 },
];

/** 예시 모드의 `/watchlist` 응답 — 저장된 목록(안쪽 코어가 준 것)에 지어낸 현재가를 붙인다. */
export function demoWatchPrices(entries: WatchlistEntry[]): WatchlistEntry[] {
  return entries.map((e) => {
    const w = WATCHLIST.find((x) => x.symbol === e.symbol);
    return { ...e, lastPrice: w?.last ?? null, changeRate: w ? w.day / 100 : null };
  });
}

/** 예시 USD/KRW — 시트 Meta 값이자 예시 모드의 "지금 환율". */
export const DEMO_USD_KRW = 1385.5;

function tab(header: string[], rows: Array<Record<string, string>>): string[][] {
  return [header, ...rows.map((r) => header.map((h) => r[h] ?? ''))];
}

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 결정적 의사 난수(데모가 열 때마다 같은 모양). */
function wave(i: number): number {
  return Math.sin(i * 0.21) * 0.6 + Math.sin(i * 0.047) * 1.4 + Math.sin(i * 1.3) * 0.25;
}

/** 받은 배당을 만드는 달 수(이번 달 포함). */
export const DEMO_DIVIDEND_MONTHS = 14;

export function demoSnapshot(now: Date = new Date()): SheetSnapshot {
  const year = now.getFullYear();
  const thisMonth = now.getMonth() + 1;
  const exportedAt = new Date(now.getTime() - 2 * 3600_000).toISOString();
  const fetchedAt = new Date(now.getTime() - 2 * 3600_000 - 60_000).toISOString();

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

  const trades: Array<Record<string, string>> = HOLDINGS.map((h, i) => ({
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
  // 최근 14개월의 나눠 산 매수와 일부 매도 — 매매내역 화면이 달마다 채워져 보이게.
  for (let back = DEMO_DIVIDEND_MONTHS - 1; back >= 0; back--) {
    const first = new Date(now.getFullYear(), now.getMonth() - back, 1);
    for (const [n, h] of [HOLDINGS[back % HOLDINGS.length], HOLDINGS[(back * 5 + 3) % HOLDINGS.length]].entries()) {
      const date = `${first.getFullYear()}-${pad(first.getMonth() + 1)}-${n === 0 ? '01' : '12'}`;
      if (date > ymd(now)) continue;
      const price = h.currency === 'USD' ? Math.round(h.avg * (1 + wave(back) * 0.03) * 100) / 100 : Math.round((h.avg * (1 + wave(back) * 0.03)) / 50) * 50;
      const quantity = 1 + ((back + n * 2) % 4);
      const sell = n === 1 && back % 3 === 0;
      trades.push({
        broker: h.broker,
        accountId: h.accountId,
        symbol: h.symbol,
        name: h.name,
        side: sell ? 'SELL' : 'BUY',
        quantity: String(quantity),
        price: String(price),
        amount: String(Math.round(quantity * price * 100) / 100),
        currency: h.currency,
        executedAt: date,
        id: `demo-m${back}-${n}`,
      });
    }
  }

  // 최근 14개월(13개월 전 ~ 이번 달) — 달마다 원화 배당 몇 건 + 분기마다 달러 배당(세후, 세금 함께).
  // 달력 연도가 아니라 "최근"으로 만든다: 연초에 열어도 지난해가 달마다 채워져 있고, 이번 달 1일 지급분이 있어 1월 1일에도 "올해 배당"이 0이 아니다.
  const dividends: Array<Record<string, string>> = [];
  const usdMonths: string[] = [];
  for (let back = DEMO_DIVIDEND_MONTHS - 1; back >= 0; back--) {
    const first = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const m = first.getMonth() + 1;
    const month = `${first.getFullYear()}-${pad(m)}`;
    dividends.push({ broker: 'kb', accountId: KB, symbol: '069500', currency: 'KRW', amount: String(18_000 + m * 1_250), paidDate: `${month}-01`, tax: '2900' });
    if (m % 3 === 1)
      dividends.push({ broker: 'toss', accountId: TOSS, symbol: '005930', currency: 'KRW', amount: String(30_000 + m * 400), paidDate: `${month}-10`, tax: '4600' });
    if (m % 2 === 0)
      dividends.push({ broker: 'kb', accountId: KB, symbol: '360750', currency: 'KRW', amount: String(9_500 + m * 300), paidDate: `${month}-05`, tax: '1450' });
    if (m % 3 === 0) {
      dividends.push({ broker: 'samsung', accountId: SAMSUNG, symbol: 'AAPL', currency: 'USD', amount: '1.27', paidDate: `${month}-14`, tax: '0.23' });
      dividends.push({ broker: 'toss', accountId: TOSS, symbol: 'SPY', currency: 'USD', amount: String(Math.round((13.4 + m * 0.1) * 100) / 100), paidDate: `${month}-28`, tax: '2.37' });
      usdMonths.push(month);
    }
  }
  // 아직 오지 않은 날짜의 배당은 뺀다(이번 달 뒤쪽 날짜).
  const today = ymd(now);
  for (let i = dividends.length - 1; i >= 0; i--) if (dividends[i].paidDate > today) dividends.splice(i, 1);

  // 월평균 환율 — 마지막 달러 달 하나는 일부러 뺀다("일부 달러 배당은 현재 환율로 환산").
  const fxMonths = usdMonths.slice(0, -1);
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
    { broker: 'toss', accountId: TOSS_SEQ, label: '예시 종합', accountNumber: TOSS },
    { broker: 'kis', accountId: KIS, label: '예시 ISA' },
    { broker: 'kb', accountId: KB, label: '예시 연금' },
    { broker: 'samsung', accountId: SAMSUNG, label: '예시 해외' },
  ];

  return {
    tabs: {
      meta: [
        ['key', 'value'],
        ['schemaVersion', '1'],
        ['exportedAt', exportedAt],
        ['usdKrwRate', String(DEMO_USD_KRW)],
        ['appVersion', '0.0.0-demo'],
        // 진짜 PC처럼 API 증권사(예시: 토스·한국투자증권)의 조회 시각도 — 내보내기 조금 전.
        ...DEMO_LIVE_BROKERS.map((b) => [`${META_HOLDINGS_FETCHED_PREFIX}${b}`, fetchedAt]),
      ],
      holdings: tab(HOLDINGS_SHEET_HEADER, holdings),
      trades: tab(TRADES_SHEET_HEADER, trades),
      dividends: tab(DIVIDENDS_SHEET_HEADER, dividends),
      accountLabels: tab(ACCOUNT_LABELS_SHEET_HEADER, accountLabels),
      snapshots: tab(SNAPSHOTS_SHEET_HEADER, snapshots),
      fxMonthly: tab(FX_MONTHLY_SHEET_HEADER, fxMonthly),
      watchlist: tab(
        WATCHLIST_SHEET_HEADER,
        WATCHLIST.map((w, i) => ({
          order: String(i + 1),
          symbol: w.symbol,
          name: w.name,
          market: w.market,
          currency: w.currency,
          addedAt: `${year - 1}-0${i + 1}-10T03:00:00.000Z`,
          targetAbove: w.above === undefined ? '' : String(w.above),
          targetBelow: w.below === undefined ? '' : String(w.below),
        })),
      ),
    },
  };
}

// ---------- 예시 모드의 "실시간" 응답(demoTransport.ts) — 토스·한국투자증권을 키 있는 증권사처럼 보인다 ----------

/** 예시 모드에서 키가 있는 것처럼 보이는 증권사. */
export const DEMO_LIVE_BROKERS: readonly BrokerId[] = ['toss', 'kis'];

const liveAccountId = (h: DemoHolding) => (h.broker === 'toss' ? TOSS_SEQ : h.accountId);

export function demoAccounts(broker: string): BrokerAccount[] {
  if (broker === 'toss') return [{ id: TOSS_SEQ, accountNumber: TOSS, accountType: '종합' }];
  if (broker === 'kis') return [{ id: KIS, accountNumber: KIS, accountType: 'ISA' }];
  return [];
}

/** 그 계좌의 보유(증권사 실시간 조회 응답 모양) — 없는 계좌면 null. */
export function demoOverview(broker: string, accountId: string, now: Date = new Date()): PortfolioOverview | null {
  const rows: StoredHolding[] = HOLDINGS.filter((h) => h.broker === broker && liveAccountId(h) === accountId).map((h) => {
    const purchase = Math.round(h.quantity * h.avg * 100) / 100;
    const market = Math.round(h.quantity * h.last * 100) / 100;
    return {
      broker: h.broker as BrokerId,
      accountId,
      symbol: h.symbol,
      name: h.name,
      market: h.currency === 'USD' ? 'US' : 'KR',
      currency: h.currency,
      quantity: h.quantity,
      lastPrice: h.last,
      averagePurchasePrice: h.avg,
      purchaseAmount: purchase,
      marketValue: market,
      profitLossAmount: Math.round((market - purchase) * 100) / 100,
      profitLossRate: (market - purchase) / purchase,
      commission: null,
      tax: null,
      memo: null,
      updatedAt: now.toISOString(),
    };
  });
  if (rows.length === 0 || !DEMO_LIVE_BROKERS.includes(broker as BrokerId)) return null;
  const overview = buildPortfolioFromStored(broker as BrokerId, accountId, rows);
  // 전일 종가(실시간 응답에만 있는 값) — "오늘 손익(전일 대비)"이 채워지게. 가격 단위에 맞춰 반올림한다.
  const previousClose = (symbol: string): number | null => {
    const h = HOLDINGS.find((x) => x.broker === broker && x.symbol === symbol);
    if (!h || h.day === undefined) return null;
    const prev = h.last / (1 + h.day / 100);
    return h.currency === 'USD' ? Math.round(prev * 100) / 100 : Math.round(prev / 50) * 50;
  };
  return {
    ...overview,
    positions: overview.positions.map((pos) => ({ ...pos, previousClose: previousClose(pos.symbol) })),
    cashBalanceKrw: broker === 'toss' ? 350_000 : 120_000,
    cashBalanceUsd: null,
  };
}

/** 다가오는 배당(예시) — 다음 달부터 11개월(월별 배당의 "예상" 막대가 달마다 보이게). 금액은 세전, 지어낸 주당 금액 × 예시 수량. */
export function demoUpcoming(now: Date = new Date()): UpcomingDividend[] {
  const day = (monthsAhead: number, d: number) => ymd(new Date(now.getFullYear(), now.getMonth() + monthsAhead, d));
  const item = (
    h: DemoHolding,
    status: UpcomingDividend['status'],
    source: UpcomingDividend['source'],
    perShare: number,
    payDate: string,
  ): UpcomingDividend => ({
    status,
    broker: h.broker as BrokerId,
    accountId: liveAccountId(h),
    symbol: h.symbol,
    name: h.name,
    currency: h.currency,
    payDate,
    recordDate: null,
    quantity: h.quantity,
    perShare,
    grossAmount: Math.round(h.quantity * perShare * 100) / 100,
    tax: null,
    source,
  });
  const by = (broker: string, symbol: string) => HOLDINGS.find((h) => h.broker === broker && h.symbol === symbol)!;
  return [
    ...Array.from({ length: 11 }, (_, i) => item(by('kb', '069500'), 'projected', 'history', 130, day(i + 1, 2))),
    item(by('kis', '005930'), 'confirmed', 'kis-account', 361, day(1, 17)),
    item(by('toss', '005930'), 'estimated', 'ksd-schedule', 361, day(1, 17)),
    ...[1, 4, 7, 10].map((m) => item(by('toss', 'SPY'), 'projected', 'history', 1.75, day(m, 28))),
    ...[2, 5, 8, 11].map((m) => item(by('samsung', 'AAPL'), 'projected', 'history', 0.25, day(m, 14))),
    item(by('kis', '000660'), 'estimated', 'ksd-schedule', 375, day(2, 24)),
  ];
}

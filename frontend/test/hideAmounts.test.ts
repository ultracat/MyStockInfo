import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as format from '../src/format';
import { AMOUNT_MASK, isHidingAmounts, setHideAmounts, subscribeHideAmounts } from '../src/format';
import { HIDE_AMOUNTS_KEY, isHideAmountsShortcut, parseHideAmounts, restoreHideAmounts, toggleHideAmounts } from '../src/hideAmounts';
import HoldingsTable from '../src/components/HoldingsTable';
import { AmountTile } from '../src/pages/holdings/StatTiles';
import { IsaContributionTable } from '../src/pages/realized/IsaContributionTable';
import { AfterSaleView } from '../src/pages/realized/AfterSaleView';
import { afterSale, saleGroups } from '../src/calc/afterSale';
import { isaStatuses } from '../src/calc/taxAccounts';
import type { TaxAccountPlan } from '../src/types';
import DailyPriceChart from '../src/pages/watchlist/DailyPriceChart';
import { WatchTradesSection } from '../src/pages/watchlist/WatchSections';
import { myTradeSummary } from '../src/calc/watchDetail';
import { formatTradeAmount } from '../src/calc/trades';
import { memosMissingHideDep } from './hideAmountsMemoScan';

// 금액 가리기 — 포맷터가 빠짐없이 가리는지, 포맷터를 거치지 않는 길이 새로 생기지 않는지. 금액·종목은 모두 가짜 값.

afterEach(() => setHideAmounts(false));

/** 가려져야 하는 숫자 — 어떤 모양(쉼표·축약·달러)으로든 화면 글자에 남으면 샌 것이다. */
const SECRET = 987_654;
const LEAKS = [/987/, /98\.8/, /654/];

function assertMasked(text: string, what: string): void {
  assert.ok(text.includes(AMOUNT_MASK), `${what}: 가린 표시가 없다 — ${text}`);
  for (const leak of LEAKS) assert.doesNotMatch(text, leak, `${what}: 숫자가 남았다 — ${text}`);
}

// format.ts가 내보내는 것 전부를 둘 중 하나로 분류한다 — 새 포맷터를 추가하면 여기 넣어야 테스트가 통과한다.
/** 금액·수량을 글자로 만드는 것 — 가리기가 켜지면 반드시 가려진다. */
const MONEY: Record<string, () => string> = {
  krw: () => format.krw.format(SECRET),
  krw2dp: () => format.krw2dp.format(SECRET),
  krwCompact: () => format.krwCompact.format(SECRET),
  usdFmt: () => format.usdFmt.format(SECRET),
  usd4dp: () => format.usd4dp.format(SECRET),
  usdCompact: () => format.usdCompact.format(SECRET),
  qtyFmt: () => format.qtyFmt.format(SECRET),
  formatMoneyIn: () => [format.formatMoneyIn(SECRET, 'KRW'), format.formatMoneyIn(SECRET, 'USD'), format.formatMoneyIn(SECRET, 'JPY'), format.formatMoneyIn(SECRET, null)].join(' | '),
  formatKrw: () => format.formatKrw(SECRET),
  formatKrwValue: () => format.formatKrwValue(SECRET),
  formatSignedKrw: () => `${format.formatSignedKrw(SECRET)} | ${format.formatSignedKrw(-SECRET)}`,
  formatDividendMeta: () => format.formatDividendMeta(3, SECRET),
  maskAmount: () => format.maskAmount(String(SECRET)),
};
/** 금액이 아닌 것(비율·날짜·상태) 또는 일부러 가리지 않는 것(`plain`·`formatPriceIn` — 공개 시세). */
const NOT_MONEY = new Set([
  'AMOUNT_MASK',
  'isHidingAmounts',
  'setHideAmounts',
  'subscribeHideAmounts',
  'plain',
  'formatPriceIn',
  'ratioOf',
  'formatRatePct',
  'formatLocalDate',
  'formatLocalDateTime',
  'formatMonthDayTime',
  'PC_BASIS_STALE_MS',
  'pcBasisText',
  'localToday',
  'currentYear',
  'recentYears',
]);

test('format.ts의 모든 export가 "금액"이나 "금액 아님"으로 분류돼 있다', () => {
  const unclassified = Object.keys(format).filter((name) => !(name in MONEY) && !NOT_MONEY.has(name));
  assert.deepEqual(unclassified, [], '새 포맷터는 이 테스트의 MONEY(가려짐) 또는 NOT_MONEY에 넣는다');
  const gone = [...Object.keys(MONEY), ...NOT_MONEY].filter((name) => !(name in format));
  assert.deepEqual(gone, []);
});

test('가리기를 켜면 금액·수량 포맷터가 전부 가려지고, 끄면 원래 글자로 돌아온다', () => {
  const shown = Object.fromEntries(Object.entries(MONEY).map(([name, run]) => [name, run()]));
  for (const [name, text] of Object.entries(shown)) assert.ok(!text.includes(AMOUNT_MASK), `${name}: 꺼져 있는데 가려졌다`);

  setHideAmounts(true);
  for (const [name, run] of Object.entries(MONEY)) assertMasked(run(), name);

  setHideAmounts(false);
  for (const [name, run] of Object.entries(MONEY)) assert.equal(run(), shown[name], name);
});

test('가려도 단위·부호·건수는 남고, 포맷터 메서드를 떼어 넘겨도 가려진다', () => {
  setHideAmounts(true);
  assert.equal(format.formatKrwValue(SECRET), `${AMOUNT_MASK}원`);
  assert.equal(format.formatSignedKrw(-SECRET), `${AMOUNT_MASK}원`);
  assert.equal(format.formatSignedKrw(SECRET), `+${AMOUNT_MASK}원`);
  assert.equal(format.formatDividendMeta(3, SECRET), `배당 3건 · 보유 ${AMOUNT_MASK}주`);
  const detached = format.krwCompact.format; // 차트가 `formatCompact={krwCompact.format}`처럼 넘긴다
  assert.equal(detached(SECRET), AMOUNT_MASK);
});

test('비율·비중·날짜와 공개 시세(plain·formatPriceIn)는 가리지 않는다', () => {
  setHideAmounts(true);
  assert.equal(format.formatRatePct(0.1234), '+12.34%');
  assert.equal(format.formatLocalDate(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(format.formatPriceIn(71_500, 'KRW'), '71,500원');
  assert.equal(format.formatPriceIn(58, 'USD'), '$58.00');
  assert.equal(format.plain.krw.format(1_350), '1,350');
});

test('setHideAmounts: 값이 바뀔 때만 구독자에게 알린다', () => {
  let calls = 0;
  const off = subscribeHideAmounts(() => calls++);
  setHideAmounts(true);
  setHideAmounts(true);
  assert.equal(calls, 1);
  setHideAmounts(false);
  assert.equal(calls, 2);
  off();
  setHideAmounts(true);
  assert.equal(calls, 2);
});

// ---- 저장·단축키 -------------------------------------------------------------------------------------------------------

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

test('parseHideAmounts: "1"만 켜짐', () => {
  assert.equal(parseHideAmounts('1'), true);
  for (const raw of ['0', '', 'true', null]) assert.equal(parseHideAmounts(raw), false);
});

test('toggleHideAmounts → restoreHideAmounts: 켠 상태가 저장되고 다음 실행에서 복원된다', () => {
  const store = fakeStorage();
  assert.equal(restoreHideAmounts(store), false);
  assert.equal(toggleHideAmounts(store), true);
  assert.equal(store.data.get(HIDE_AMOUNTS_KEY), '1');

  setHideAmounts(false); // 앱을 다시 켠 것처럼
  assert.equal(restoreHideAmounts(store), true);
  assert.equal(isHidingAmounts(), true);

  assert.equal(toggleHideAmounts(store), false);
  assert.equal(store.data.get(HIDE_AMOUNTS_KEY), '0');
  assert.equal(restoreHideAmounts(store), false);
});

test('저장소를 못 써도(막힌 환경) 토글은 동작한다', () => {
  const broken = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
  };
  assert.equal(restoreHideAmounts(broken), false);
  assert.equal(toggleHideAmounts(broken), true);
  assert.equal(isHidingAmounts(), true);
  assert.equal(toggleHideAmounts(null), false);
});

test('isHideAmountsShortcut: ⌘⇧H / Ctrl+Shift+H만', () => {
  const key = (over: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; key: string }>) => ({
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    key: 'h',
    ...over,
  });
  assert.equal(isHideAmountsShortcut(key({ metaKey: true, shiftKey: true, key: 'H' })), true);
  assert.equal(isHideAmountsShortcut(key({ ctrlKey: true, shiftKey: true })), true);
  assert.equal(isHideAmountsShortcut(key({ metaKey: true })), false); // ⌘H = macOS 앱 숨기기
  assert.equal(isHideAmountsShortcut(key({ shiftKey: true })), false);
  assert.equal(isHideAmountsShortcut(key({ metaKey: true, shiftKey: true, altKey: true })), false);
  assert.equal(isHideAmountsShortcut(key({ metaKey: true, shiftKey: true, key: 'k' })), false);
});

// ---- 주요 화면 부품 ----------------------------------------------------------------------------------------------------

function holdingsHtml(): string {
  return renderToStaticMarkup(
    createElement(HoldingsTable, {
      rows: [
        {
          symbol: '000001',
          name: '가짜전자',
          market: 'KRX',
          currency: 'KRW',
          quantity: 987,
          averagePurchasePrice: 9_876,
          lastPrice: 12_300,
          purchaseAmount: 987_654,
          marketValue: 1_987_654,
          profitLossAmount: 654_987,
          profitLossRate: 0.2345,
          commission: 0,
          tax: 0,
          weight: 0.4321,
          dividendAmount: 98_765,
        },
      ],
      fxRate: null,
      sort: { key: 'market', asc: false },
      onSortChange: () => {},
    }),
  );
}

test('HoldingsTable: 가리면 수량·평균가·매입·평가·손익·배당이 가려지고 종목명·손익률·비중·현재가는 보인다', () => {
  const shown = holdingsHtml();
  assert.match(shown, /987,654원/);
  assert.match(shown, /1,987,654원/);

  setHideAmounts(true);
  const hidden = holdingsHtml();
  assertMasked(hidden, 'HoldingsTable');
  assert.match(hidden, /가짜전자/);
  assert.match(hidden, /\+23\.45%/);
  assert.match(hidden, /43\.2%/);
  assert.match(hidden, /12,300원/); // 현재가는 공개 시세
});

test('AmountTile(보유 종목 위 합계 타일): 원화·달러·환산 합계가 모두 가려진다', () => {
  setHideAmounts(true);
  const html = renderToStaticMarkup(
    createElement(AmountTile, { label: '평가금액', krwAmount: 987_654, usdAmount: 987.65, hasUsd: true, fxRate: 1_000, signed: true }),
  );
  assertMasked(html, 'AmountTile');
  assert.match(html, /평가금액/);
});

/** 종가 100~110원, 내 평균 매수가·체결가는 `mine` — 가짜 값. */
function dailyChartHtml(mine: number | null): string {
  const candles = Array.from({ length: 11 }, (_, i) => ({ date: `2026-01-${String(i + 10)}`, open: 100 + i, high: 100 + i, low: 100 + i, close: 100 + i, volume: 1, currency: 'KRW' }));
  return renderToStaticMarkup(
    createElement(DailyPriceChart, {
      candles,
      ma: [],
      currency: 'KRW',
      targets: { above: null, below: null },
      marks: mine === null ? [] : [{ date: '2026-01-12', side: 'BUY', quantity: 1, price: mine }],
      avgBuy: mine,
    }),
  );
}

test('일봉 차트: 가리면 내 평균 매수가 선·축과 매수 표시 위치로 매수가를 읽을 수 없다', () => {
  assert.match(dailyChartHtml(97), /내 평균 매수가/);
  assert.notEqual(dailyChartHtml(97), dailyChartHtml(113));
  setHideAmounts(true);
  // 매수가가 달라도(범위 안·위·아래) 그림이 똑같다 — 선, 축 범위, ↑↓ 글자, ▲ 높이 어디에도 매수가가 남지 않는다
  const hidden = dailyChartHtml(97);
  assert.doesNotMatch(hidden, /평균 매수가/);
  assert.match(hidden, /var\(--series-1\)" stroke="var\(--surface-1\)/, '매수한 날 표시는 남는다');
  for (const price of [105, 113, 500, 1]) assert.equal(dailyChartHtml(price), hidden);
});

test('관심종목 상세 "내 매매 기록": 체결가도 가린다(한 번만 샀으면 체결가 = 평균 매수가)', () => {
  setHideAmounts(true);
  const trade = (side: 'BUY' | 'SELL', executedAt: string) => ({ symbol: '000001', currency: 'KRW', side, quantity: 1, price: 987_654, executedAt });
  const mine = myTradeSummary([trade('BUY', '2026-01-02'), trade('SELL', '2026-01-03')] as never, '000001', 'KRW', 100);
  assertMasked(renderToStaticMarkup(createElement(WatchTradesSection, { loading: false, mine, currency: 'KRW' })), 'WatchTradesSection');
});

test('ISA 납입 한도 표: 가리면 납입액 칸(지난 해 포함)·한도·이월·남은 금액이 모두 가려진다', () => {
  const plan: TaxAccountPlan = { broker: 'kis', accountId: '123-45-678901', openedOn: '2025-03-02', contributions: { '2025': 1_987_654, '2026': 2_987_654 } };
  const limits = { isaGeneral: 2_000_000, isaSeomin: 4_000_000, isaAnnualContribution: 20_000_000, isaTotalContribution: 100_000_000, productiveAnnualContribution: 20_000_000, productiveTotalContribution: 200_000_000, pensionSavings: 6_000_000, pensionTotal: 9_000_000 };
  const isa = isaStatuses([{ broker: 'kis', accountId: plan.accountId, taxType: 'ISA' }], [plan], limits, [], [], [], (d) => d.accountId, () => null, '2026', '2026-11');
  const html = () =>
    renderToStaticMarkup(createElement(IsaContributionTable, { isa, planFor: () => plan, onSave: () => {}, labelOf: () => '가짜 계좌', accountLabels: [], year: '2026' }));
  for (const v of [/value="1987654"/, /value="2987654"/, /38,012,346원/, /18,012,346원/, /35,024,692원/, /95,024,692원/]) assert.match(html(), v);
  setHideAmounts(true);
  const hidden = html();
  assertMasked(hidden, 'IsaContributionTable');
  assert.doesNotMatch(hidden, /\d,\d{3},\d{3}/);
});

test('판 뒤 주가: 가리면 판 가격·수량·차이가 가려지고 지금 주가와 변화율은 보인다 — 가정한 차이라 손익 색을 쓰지 않는다', () => {
  const sell = (symbol: string, currency: string, price: number) => ({ broker: 'kis', accountId: '1', id: symbol, symbol, name: `가짜${symbol}`, side: 'SELL', quantity: 987.654, price, amount: 987.654 * price, currency, commission: null, tax: null, executedAt: '2026-03-02' });
  const groups = saleGroups([sell('000001', 'KRW', 987_654), sell('FAKE', 'USD', 98.7654), sell('000002', 'KRW', 987_654)] as never, 2026, 'ALL');
  const quote = (symbol: string, price: number, currency: 'KRW' | 'USD') => [symbol, { symbol, price, currency, tradedAt: null, source: 'kis' as const }] as const;
  const result = afterSale(groups, new Map([quote('000001', 1_100_000, 'KRW'), quote('FAKE', 90, 'USD'), quote('000002', 200_000, 'KRW')]), new Map(), 1_350, 0);
  const html = () => renderToStaticMarkup(createElement(AfterSaleView, { result, usdRate: 1_350, fxSettled: true, at: 0, fetchedAt: 0 }));
  assert.match(html(), /987,654원/);
  assert.doesNotMatch(html(), /text-good|text-critical/);
  setHideAmounts(true);
  assertMasked(html(), 'AfterSaleView');
  for (const v of [/1,100,000원/, /\+11\.38%/, /200,000원/, /1,350/, /가짜000002/]) assert.match(html(), v);
});

test('계산 모듈이 만든 글자(매매내역 금액)도 가려진다', () => {
  setHideAmounts(true);
  assertMasked(`${formatTradeAmount(987_654, 'KRW')} ${formatTradeAmount(987.65, 'USD')}`, 'formatTradeAmount');
});

// ---- 소스 검사: 포맷터를 거치지 않는 길 ---------------------------------------------------------------------------------

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.tsx?$/.test(e.name) ? [path] : [];
  });
}

const FILES = [...sources('frontend/src'), ...sources('mobile/src')].map((f) => relative(ROOT, join(ROOT, f)).split('\\').join('/'));

function linesMatching(pattern: RegExp): { file: string; line: string }[] {
  return FILES.flatMap((file) =>
    readFileSync(join(ROOT, file), 'utf8')
      .split('\n')
      .filter((line) => pattern.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line))
      .map((line) => ({ file, line: line.trim() })),
  );
}

test('소스: Intl.NumberFormat은 format.ts에서만 만든다(화면이 따로 만들면 가리기를 건너뛴다)', () => {
  const found = linesMatching(/Intl\.NumberFormat\(/).filter((m) => m.file !== 'frontend/src/format.ts');
  assert.deepEqual(found, []);
});

test('소스: 숫자에 toLocaleString을 쓰지 않는다(날짜만 허용)', () => {
  const found = linesMatching(/\.toLocaleString\(/).filter((m) => !/new Date\([^)]*\)[^;]*\.toLocaleString\(/.test(m.line));
  assert.deepEqual(found, []);
});

// 가리지 않는 포맷터(`plain.*`·`formatPriceIn`)를 쓰는 파일 — 공개 값(시세·환율·시가총액·거래량·주당 배당)과 입력칸 글자뿐.
// 새 파일을 넣을 때는 그 값이 "내 돈"(보유 금액·수량·손익·배당 받은 돈)이 아닌지 확인한다.
const PLAIN_ALLOWED = new Set([
  'frontend/src/calc/watchlist.ts', // 목표가(시세)
  'frontend/src/format.ts',
  'frontend/src/components/HoldingsTable.tsx', // 현재가
  'frontend/src/components/KisStockInsights.tsx', // 공개 종목 정보(NAV·EPS·시가총액)
  'frontend/src/components/PriceChart.tsx', // 월별 종가
  'frontend/src/components/UpcomingDividends.tsx', // 주당 배당
  'frontend/src/pages/Dashboard.tsx', // 적용 환율
  'frontend/src/pages/Watchlist.tsx', // 관심종목 시세
  'mobile/src/view/watchlist.ts', // 관심종목 시세·목표가
  'frontend/src/pages/analysis/SimulationCard.tsx', // 입력칸 글자(가리면 저장 값이 깨진다)
  'frontend/src/pages/dividends/DividendGrowthCard.tsx', // 주당 배당
  'frontend/src/pages/overview/InsightCards.tsx', // 환율
  'frontend/src/pages/realized/AfterSaleView.tsx', // 현재가·적용 환율
  'frontend/src/pages/realized/TaxFilingCard.tsx', // 결제일 환율
  'frontend/src/pages/watchlist/DailyPriceChart.tsx', // 일봉 시세·거래량
  'frontend/src/pages/watchlist/WatchSections.tsx', // 해외 종목 EPS·BPS·52주
  'frontend/src/pages/watchlist/watchUi.tsx', // 관심종목 시세·목표가
  'mobile/src/view/sheets.ts', // PC 기준 환율
]);

test('소스: 가리지 않는 포맷터는 허용 목록의 파일만 쓴다', () => {
  const users = new Set(linesMatching(/\bplain\.(krw|krw2dp|krwCompact|usd|usd4dp|usdCompact|qty)\b|\bformatPriceIn\(/).map((m) => m.file));
  assert.deepEqual([...users].filter((f) => !PLAIN_ALLOWED.has(f)), []);
  assert.deepEqual([...PLAIN_ALLOWED].filter((f) => !users.has(f)), [], '더 쓰지 않는 파일은 목록에서 뺀다');
});

// toFixed로 직접 만든 글자 — 비율(%)이거나 maskAmount()로 감쌌거나, 아래 파일(금액이 아닌 좌표·배수·지표 값)이어야 한다.
const TOFIXED_ALLOWED = new Set([
  'frontend/src/format.ts', // formatRatePct
  'frontend/src/components/KisStockInsights.tsx', // PER·PBR 배수
  'frontend/src/pages/Rebalance.tsx', // 목표 비중(%) 입력칸 초안
  'frontend/src/pages/analysis/AnalysisCards.tsx', // 베타·상관계수·유효 종목 수
  'mobile/src/view/watchlist.ts', // 관심종목 시세·목표가
  'frontend/src/pages/analysis/SimulationCard.tsx', // SVG 좌표
  'frontend/src/pages/watchlist/CompareChart.tsx', // SVG 좌표
  'frontend/src/pages/watchlist/DailyPriceChart.tsx', // SVG 좌표·시세 축
  'frontend/src/pages/watchlist/IndicatorChart.tsx', // SVG 좌표
  'frontend/src/pages/watchlist/WatchDetail.tsx', // 지표 값(RSI)
  'frontend/src/pages/watchlist/WatchSections.tsx', // PER·PBR
  'frontend/src/pages/watchlist/watchUi.tsx', // 시가총액
]);

test('소스: toFixed로 만든 글자는 비율이거나 maskAmount로 감싼다', () => {
  const found = linesMatching(/\.toFixed\(/).filter((m) => !TOFIXED_ALLOWED.has(m.file) && !/%|maskAmount\(/.test(m.line));
  assert.deepEqual(found, []);
});

test('소스: 수량을 포맷터 없이 "주"에 바로 붙이지 않는다', () => {
  const found = linesMatching(/\$\{[^}]*(quantity|Qty|shares)[^}]*\}주|\{[^}]*\.(quantity|shares)\}주/i).filter((m) => !/qtyFmt\.format|krw\.format|maskAmount\(/.test(m.line));
  assert.deepEqual(found, []);
});

// 켜고 끌 때 화면을 다시 만들지 않는다(다시 만들면 화면마다 증권사를 다시 조회한다) — 받아 둔 데이터로 다시 그리기만 한다.
test('셸: 가리기를 켜고 꺼도 화면을 다시 만들지 않는다(key에 넣지 않음) — 다시 그리기만', () => {
  const app = readFileSync(join(ROOT, 'frontend/src/App.tsx'), 'utf8');
  const shell = readFileSync(join(ROOT, 'mobile/src/Shell.tsx'), 'utf8');
  assert.match(app, /<PageSlot key=\{id\}[^>]*hidingAmounts=\{hidingAmounts\}/, 'PageSlot은 memo라 값을 prop으로 넘겨야 숨겨 둔 화면도 다시 그린다');
  assert.match(shell, /<TabSlot key=\{id\}/);
  for (const src of [app, shell]) {
    assert.match(src, /const hidingAmounts = useHideAmounts\(\);/);
    assert.doesNotMatch(src, /key=\{[^}]*hidingAmounts/);
  }
  for (const main of ['frontend/src/main.tsx', 'mobile/src/main.tsx']) {
    const src = readFileSync(join(ROOT, main), 'utf8');
    assert.ok(src.indexOf('restoreHideAmounts();') > 0 && src.indexOf('restoreHideAmounts();') < src.search(/\.render\(/), `${main}: 그리기 전에 복원`);
  }
});

test('소스: memo로 감싼 부품은 PageSlot뿐이다(늘리면 그 부품이 useHideAmounts를 부르는지 확인하고 여기 넣는다)', () => {
  const found = linesMatching(/\bmemo\(/).map((m) => m.file);
  assert.deepEqual(found, ['frontend/src/App.tsx']);
});

test('소스: 가려지는 글자를 만들어 넣어 두는 곳은 useMemo가 아니라 useAmountMemo다(아니면 켜고 꺼도 옛 글자가 남는다)', () => {
  assert.deepEqual(memosMissingHideDep(ROOT, ['frontend/src', 'mobile/src']), []);
});

test('검사기 자체: 금액 글자를 만드는 useMemo만 잡아낸다', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hide-amounts-scan-'));
  try {
    mkdirSync(join(dir, 'frontend/src/calc'), { recursive: true });
    writeFileSync(join(dir, 'frontend/src/format.ts'), 'export const krw = { format: (v: number) => String(v) };\nexport const formatRatePct = (v: number) => `${v}%`;\n');
    writeFileSync(join(dir, 'frontend/src/calc/rows.ts'), "import { krw } from '../format';\nconst won = (v: number) => `${krw.format(v)}원`;\nexport const rowsOf = (v: number[]) => v.map(won);\nexport const sumOf = (v: number[]) => v.length;\n");
    writeFileSync(
      join(dir, 'frontend/src/Page.tsx'),
      [
        "import { useMemo } from 'react';",
        "import { useAmountMemo } from './hideAmounts';",
        "import { formatRatePct } from './format';",
        "import { rowsOf, sumOf } from './calc/rows';",
        'export function Page({ v }: { v: number[] }) {',
        '  const stale = useMemo(() => rowsOf(v), [v]);', // 6행 — 잡혀야 한다
        '  const fresh = useAmountMemo(() => rowsOf(v), [v]);',
        '  const count = useMemo(() => sumOf(v), [v]);', // 금액 글자를 만들지 않는다
        '  const rate = useMemo(() => formatRatePct(v[0]), [v]);', // 비율은 가리지 않는다
        '  return [stale, fresh, count, rate].join();',
        '}',
      ].join('\n'),
    );
    assert.deepEqual(memosMissingHideDep(dir, ['frontend/src']), [{ file: 'frontend/src/Page.tsx', line: 6, uses: ['rowsOf'] }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

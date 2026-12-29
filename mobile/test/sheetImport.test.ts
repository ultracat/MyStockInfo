import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNT_LABELS_SHEET_HEADER,
  DIVIDENDS_SHEET_HEADER,
  FX_MONTHLY_SHEET_HEADER,
  HOLDINGS_SHEET_HEADER,
  PHONE_HOLDINGS_SHEET_HEADER,
  SNAPSHOTS_SHEET_HEADER,
  PHONE_SNAPSHOTS_SHEET_HEADER,
  TRADES_SHEET_HEADER,
  createMemoryPlatform,
  listAccountLabels,
  listDividends,
  listHoldings,
  listSnapshots,
  listTrades,
  replaceAllAccountLabels,
  replaceAllHoldings,
  replaceAllDividends,
  setPlatform,
  type SheetTab,
} from '@mystock/backend/core';
import { applySheetSnapshot, normalizeSheetDate, readSheetFallback, readSheetFxMonthly, SHEET_FALLBACK_FILE } from '../src/sheets/sheetImport';
import type { SheetSnapshot } from '../src/sheets/sheetsClient';

// 시트 → 폰 저장소 반영. 계좌·금액·종목은 가짜 값.

beforeEach(() => setPlatform(createMemoryPlatform()));

const EXPORTED_AT = '2026-12-22T06:05:00.000Z';
const meta = (over: Record<string, string> = {}): string[][] => [
  ['key', 'value'],
  ...Object.entries({ schemaVersion: '1', exportedAt: EXPORTED_AT, usdKrwRate: '1400.5', appVersion: '9.9.9', ...over }),
];

/** 헤더 이름으로 행을 만든다(빈 칸은 ''). */
function tab(header: string[], rows: Array<Record<string, string>>, order = header): string[][] {
  return [order, ...rows.map((r) => order.map((h) => r[h] ?? ''))];
}

const holding = (broker: string, accountId: string, symbol: string, extra: Record<string, string> = {}) => ({
  broker,
  accountId,
  symbol,
  quantity: '2',
  averagePurchasePrice: '100',
  lastPrice: '150',
  purchaseAmount: '200',
  marketValue: '300',
  currency: 'KRW',
  market: 'KR',
  ...extra,
});

function fullSheet(over: Partial<Record<SheetTab, string[][]>> = {}): SheetSnapshot {
  return {
    tabs: {
      meta: meta(),
      holdings: tab(HOLDINGS_SHEET_HEADER, [holding('kb', '123-45-678901', '000001'), holding('toss', '111-22-333333', '000002')]),
      trades: tab(TRADES_SHEET_HEADER, [
        { broker: 'kb', accountId: '123-45-678901', symbol: '000001', name: '가짜전자', side: 'BUY', quantity: '2', price: '100', amount: '200', currency: 'KRW', executedAt: '2026-01-02', id: 't1' },
        { broker: 'toss', accountId: '111-22-333333', symbol: '000002', name: '가짜화학', side: 'BUY', quantity: '2', price: '100', amount: '200', currency: 'KRW', executedAt: '2026-01-02', id: 't2' },
      ]),
      dividends: tab(DIVIDENDS_SHEET_HEADER, [
        { broker: 'toss', accountId: '111-22-333333', symbol: '000002', currency: 'KRW', amount: '50', paidDate: '2026-03-02', tax: '7' },
      ]),
      accountLabels: tab(ACCOUNT_LABELS_SHEET_HEADER, [
        { broker: 'toss', accountId: '1', label: '토스 가짜', accountNumber: '111-22-333333' },
        { broker: 'kb', accountId: '123-45-678901', label: '연금 가짜' },
      ]),
      snapshots: tab(SNAPSHOTS_SHEET_HEADER, [{ date: '2026-12-01', totalMarketValueKrw: '1000', totalPurchaseAmountKrw: '800', totalProfitLossKrw: '200' }]),
      fxMonthly: tab(FX_MONTHLY_SHEET_HEADER, [{ month: '2026-03', usdKrwRate: '1450.25' }]),
      ...over,
    },
  };
}

function seedLocal() {
  replaceAllHoldings(
    [
      { broker: 'kb', accountId: 'OLD', symbol: '000009', name: '옛 종목', quantity: 1, averagePurchasePrice: 1 },
      { broker: 'toss', accountId: '1', symbol: '000002', name: '가짜화학', quantity: 5, averagePurchasePrice: 1 },
    ],
    () => false,
  );
  replaceAllDividends([{ broker: 'kb', symbol: '000009', name: '옛 종목', currency: 'KRW', amount: 1, paidDate: '2025-01-01' }]);
}

test('정상 시트: 배당·별칭·스냅숏 통째 교체, CSV 증권사 보유·매매 교체, API 증권사 행은 로컬 실시간 행을 둔다', () => {
  seedLocal();
  const r = applySheetSnapshot(fullSheet());
  assert.deepEqual(r, { ok: true, exportedAt: EXPORTED_AT, usdKrwRate: 1400.5, skipped: [] });

  const holdings = listHoldings().map((h) => `${h.broker}:${h.accountId}:${h.symbol}:${h.quantity}`).sort();
  assert.deepEqual(holdings, ['kb:123-45-678901:000001:2', 'toss:1:000002:5']); // 옛 KB 행은 사라지고 토스 실시간 행은 그대로
  const kb = listHoldings({ broker: 'kb' })[0];
  assert.equal(kb.name, '가짜전자'); // 시트 Trades의 이름
  assert.equal(kb.profitLossAmount, 100);
  assert.equal(kb.marketValue, 300);

  assert.deepEqual(listTrades().map((t) => t.id), ['t1']); // API 증권사 매매는 받지 않는다
  const divs = listDividends();
  assert.equal(divs.length, 1);
  assert.equal(divs[0].accountId, '1'); // 토스 표시 번호 → 별칭의 accountSeq
  assert.equal(divs[0].name, '가짜화학');
  assert.equal(divs[0].tax, 7);
  assert.equal(listAccountLabels().length, 2);
  assert.equal(listSnapshots().length, 1);
});

test('API 증권사 보유 행은 (키 유무와 상관없이) 대체 저장소에 시트 계좌 번호 그대로', () => {
  applySheetSnapshot(fullSheet(), 'fake-sheet-id-0123456789');
  const fb = readSheetFallback();
  assert.ok(fb);
  assert.equal(fb.spreadsheetId, 'fake-sheet-id-0123456789', '어느 시트에서 받은 PC 행인지 — 다른 시트로 바꾸면 화면이 무시한다');
  assert.equal(fb.exportedAt, EXPORTED_AT);
  assert.equal(fb.usdKrwRate, 1400.5);
  assert.deepEqual(fb.holdings.map((h) => `${h.broker}:${h.accountId}:${h.symbol}`), ['toss:111-22-333333:000002']);
});

test('휴대폰용 시트의 보유 종목명을 먼저 쓴다 — 매매가 없는 보유도 코드만 보이지 않고, 이름 칸이 빈 행은 다음 출처로', () => {
  applySheetSnapshot(
    fullSheet({
      holdings: tab(PHONE_HOLDINGS_SHEET_HEADER, [
        holding('kb', '123-45-678901', '000001', { name: '' }),
        holding('kb', '123-45-678901', '000003', { name: '가짜중공업' }),
        holding('toss', '111-22-333333', '000002', { name: '가짜화학우' }),
      ]),
    }),
  );
  assert.deepEqual(listHoldings().map((h) => `${h.symbol}:${h.name}`).sort(), ['000001:가짜전자', '000003:가짜중공업']);
  assert.equal(readSheetFallback()?.holdings[0].name, '가짜화학우', '시트 Trades의 이름보다 보유 이름이 먼저');
  assert.equal(listDividends()[0].name, '가짜화학우');
});

test('보유 이름이 코드와 같으면(대소문자 무시) 매매 이름을 가리지 않는다', () => {
  applySheetSnapshot(
    fullSheet({
      holdings: tab(PHONE_HOLDINGS_SHEET_HEADER, [holding('kb', '123-45-678901', 'FAKE01', { name: 'fake01' })]),
      trades: tab(TRADES_SHEET_HEADER, [
        { broker: 'kb', accountId: '123-45-678901', symbol: 'FAKE01', name: '가짜전자', side: 'BUY', quantity: '2', price: '100', amount: '200', currency: 'KRW', executedAt: '2026-01-02', id: 't1' },
      ]),
    }),
  );
  assert.equal(listHoldings()[0].name, '가짜전자');
});

test('name 컬럼이 없는 옛 시트도 그대로 가져온다 — 매매 이름 → 심볼 순', () => {
  const r = applySheetSnapshot(
    fullSheet({ holdings: tab(HOLDINGS_SHEET_HEADER, [holding('kb', '123-45-678901', '000001'), holding('kb', '123-45-678901', '000003')]) }),
  );
  assert.deepEqual(r.ok && r.skipped, []);
  assert.deepEqual(listHoldings().map((h) => `${h.symbol}:${h.name}`).sort(), ['000001:가짜전자', '000003:000003']);
});

test('헤더 순서가 달라도 이름으로 읽는다', () => {
  const reversed = [...HOLDINGS_SHEET_HEADER].reverse();
  const r = applySheetSnapshot(fullSheet({ holdings: tab(HOLDINGS_SHEET_HEADER, [holding('samsung', 'S-1', 'AAPL', { market: 'US', currency: 'USD' })], reversed) }));
  assert.equal(r.ok, true);
  assert.deepEqual(listHoldings().map((h) => `${h.broker}:${h.symbol}:${h.currency}`), ['samsung:AAPL:USD']);
});

for (const [label, metaRows] of [
  ['Meta 탭 없음', undefined],
  ['exportedAt 빈칸(내보내는 중)', meta({ exportedAt: '' })],
  ['exportedAt 엉터리', meta({ exportedAt: 'yesterday' })],
  ['schemaVersion 다름', meta({ schemaVersion: '2' })],
  ['빈 Meta', []],
] as const) {
  test(`${label} → 아무것도 바꾸지 않는다`, () => {
    seedLocal();
    const before = { h: listHoldings(), d: listDividends() };
    const sheet = fullSheet();
    if (metaRows === undefined) delete sheet.tabs.meta;
    else sheet.tabs.meta = metaRows.map((r) => [...r]);
    assert.deepEqual(applySheetSnapshot(sheet), { ok: false, reason: 'meta' });
    assert.deepEqual(listHoldings(), before.h);
    assert.deepEqual(listDividends(), before.d);
    assert.equal(readSheetFallback(), null);
  });
}

test('없는 탭·빈 탭·헤더가 모자란 탭은 그 탭만 건너뛰고 이전 데이터를 둔다', () => {
  seedLocal();
  const sheet = fullSheet({ holdings: [], dividends: [['broker', 'symbol']] });
  delete sheet.tabs.trades;
  const r = applySheetSnapshot(sheet);
  assert.ok(r.ok);
  assert.deepEqual(r.skipped, [
    { tab: 'trades', reason: 'missing' },
    { tab: 'holdings', reason: 'missing' },
    { tab: 'dividends', reason: 'header' },
  ]);
  assert.equal(listHoldings().length, 2); // 옛 데이터 그대로
  assert.equal(listDividends()[0].symbol, '000009');
  assert.equal(readSheetFallback(), null);
  assert.equal(listSnapshots().length, 1); // 다른 탭은 반영
});

test('헤더만 있는 탭은 정말 빈 것 — 비운다', () => {
  seedLocal();
  const r = applySheetSnapshot(fullSheet({ dividends: [DIVIDENDS_SHEET_HEADER] }));
  assert.ok(r.ok);
  assert.deepEqual(listDividends(), []);
});

test('형식이 틀린 행이 하나라도 있으면 그 탭은 건너뛴다(행 번호 보고)', () => {
  seedLocal();
  const bad = tab(DIVIDENDS_SHEET_HEADER, [
    { broker: 'kb', symbol: '000001', currency: 'KRW', amount: '10', paidDate: '2026-01-01' },
    { broker: 'kb', symbol: '000001', currency: 'KRW', amount: 'abc', paidDate: '2026-01-01' },
  ]);
  const r = applySheetSnapshot(fullSheet({ dividends: bad }));
  assert.ok(r.ok);
  assert.deepEqual(r.skipped, [{ tab: 'dividends', reason: 'rows', rows: [2] }]);
  assert.equal(listDividends()[0].symbol, '000009');
});

test('환율 빈칸이면 null', () => {
  const r = applySheetSnapshot(fullSheet({ meta: meta({ usdKrwRate: '' }) }));
  assert.ok(r.ok);
  assert.equal(r.usdKrwRate, null);
});

test('별칭 탭을 건너뛰면 지난번 별칭으로 토스 번호를 되돌린다', () => {
  replaceAllAccountLabels([{ broker: 'toss', accountId: '7', accountNumber: '111-22-333333' }]);
  const r = applySheetSnapshot(fullSheet({ accountLabels: [['broker']] }));
  assert.ok(r.ok);
  assert.deepEqual(r.skipped, [{ tab: 'accountLabels', reason: 'header' }]);
  assert.equal(listDividends()[0].accountId, '7');
});

test('사람이 고친 날짜 칸(로캘 형식)도 받는다', () => {
  assert.equal(normalizeSheetDate('2026-01-05'), '2026-01-05');
  assert.equal(normalizeSheetDate('2026. 1. 5'), '2026-01-05');
  assert.equal(normalizeSheetDate('2026/1/5'), '2026-01-05');
  assert.equal(normalizeSheetDate('1/5/2026'), '1/5/2026');
  const divs = tab(DIVIDENDS_SHEET_HEADER, [{ broker: 'kb', symbol: '000001', currency: 'KRW', amount: '10', paidDate: '2026. 1. 5' }]);
  const r = applySheetSnapshot(fullSheet({ dividends: divs }));
  assert.ok(r.ok);
  assert.deepEqual(r.skipped, []);
  assert.equal(listDividends()[0].paidDate, '2026-01-05');
});

test('FxMonthly: PC 월평균 환율을 시트 ID와 함께 저장한다(숫자 칸·헤더 순서 무관)', () => {
  const r = applySheetSnapshot(
    fullSheet({ fxMonthly: tab(FX_MONTHLY_SHEET_HEADER, [{ usdKrwRate: '1400', month: '2026-01' }, { month: '2026-03', usdKrwRate: '1450.25' }], ['usdKrwRate', 'month']) }),
    'fake-sheet',
  );
  assert.ok(r.ok);
  assert.deepEqual(r.skipped, []);
  assert.deepEqual(readSheetFxMonthly(), { spreadsheetId: 'fake-sheet', exportedAt: EXPORTED_AT, rates: { '2026-01': 1400, '2026-03': 1450.25 } });
});

test('FxMonthly: 없는 탭(옛 PC)·틀린 행이면 그 탭만 건너뛰고 지난번 값을 둔다, 헤더만 있으면 비운다', () => {
  applySheetSnapshot(fullSheet(), 'fake-sheet');
  const before = readSheetFxMonthly();
  const old = fullSheet();
  delete old.tabs.fxMonthly;
  const r1 = applySheetSnapshot(old, 'fake-sheet');
  assert.ok(r1.ok);
  assert.deepEqual(r1.skipped, [{ tab: 'fxMonthly', reason: 'missing' }]);
  assert.deepEqual(readSheetFxMonthly(), before);

  const bad = applySheetSnapshot(
    fullSheet({ fxMonthly: tab(FX_MONTHLY_SHEET_HEADER, [{ month: '2026-01', usdKrwRate: '1400' }, { month: '2026/02', usdKrwRate: '1' }, { month: '2026-04', usdKrwRate: '-3' }]) }),
    'fake-sheet',
  );
  assert.ok(bad.ok);
  assert.deepEqual(bad.skipped, [{ tab: 'fxMonthly', reason: 'rows', rows: [2, 3] }]);
  assert.deepEqual(readSheetFxMonthly(), before);

  applySheetSnapshot(fullSheet({ fxMonthly: [FX_MONTHLY_SHEET_HEADER] }), 'fake-sheet');
  assert.deepEqual(readSheetFxMonthly()?.rates, {});
});

test('KB 계좌번호: 이 기기 KB 키의 번호와 표기만 다르면 그 표기로 받는다 — 보유·매매·배당·별칭 모두(폰 KB 동기화와 두 번 합산되지 않게)', () => {
  // 폰 KB 동기화가 하이픈 없는 번호로 써 둔 행
  replaceAllHoldings([{ broker: 'kb', accountId: '12345678901', symbol: '000001', name: '가짜전자', quantity: 2, averagePurchasePrice: 100 }], () => false);
  const sheet = fullSheet({
    dividends: tab(DIVIDENDS_SHEET_HEADER, [{ broker: 'kb', accountId: '123-45-678901', symbol: '000001', currency: 'KRW', amount: '50', paidDate: '2026-03-02' }]),
  });
  const r = applySheetSnapshot(sheet, 'fake-sheet-id-0123456789', { kbAccountId: '12345678901' });
  assert.equal(r.ok, true);
  assert.deepEqual(listHoldings({ broker: 'kb' }).map((h) => `${h.accountId}:${h.symbol}:${h.quantity}`), ['12345678901:000001:2']); // 한 계좌, 한 번
  assert.deepEqual(listTrades().map((t) => t.accountId), ['12345678901']);
  assert.deepEqual(listDividends().map((d) => d.accountId), ['12345678901']);
  assert.deepEqual(listAccountLabels('kb').map((l) => `${l.accountId}:${l.label}`), ['12345678901:연금 가짜']);
  assert.deepEqual(readSheetFallback()?.holdings.map((h) => h.accountId), ['111-22-333333']); // 다른 증권사는 그대로

  // KB 키가 없거나 다른 계좌면 시트 표기 그대로
  applySheetSnapshot(sheet, 'fake-sheet-id-0123456789', { kbAccountId: null });
  assert.deepEqual(listHoldings({ broker: 'kb' }).map((h) => h.accountId), ['123-45-678901']);
  applySheetSnapshot(sheet, 'fake-sheet-id-0123456789', { kbAccountId: '12345678902' });
  assert.deepEqual(listHoldings({ broker: 'kb' }).map((h) => h.accountId), ['123-45-678901']);
});

test('unchangedIf: 같은 내보내기(Meta 시각)면 저장소를 쓰지 않는다 — 배당 id도 그대로, 시각이 다르면 반영', () => {
  // 쓰기를 세는 저장소 — 먼저 한 번 반영해 두고(그때의 배당 id를 기억) 그 뒤의 쓰기만 센다
  let writes = 0;
  const p = createMemoryPlatform();
  setPlatform(p);
  applySheetSnapshot(fullSheet(), 'fake-sheet-id-0123456789');
  const ids = listDividends().map((d) => d.id);
  assert.ok(ids.length > 0);
  const realStore = p.store.bind(p);
  p.store = ((name: string, initial: unknown, opts?: unknown) => {
    const st = realStore(name, initial as never, opts as never);
    return { ...st, read: () => st.read(), write: (v: never) => (writes++, st.write(v)), update: (fn: never) => (writes++, st.update(fn)) };
  }) as typeof p.store;

  const r = applySheetSnapshot(fullSheet(), 'fake-sheet-id-0123456789', { unchangedIf: EXPORTED_AT });
  assert.deepEqual(r, { ok: true, exportedAt: EXPORTED_AT, usdKrwRate: 1400.5, skipped: [], unchanged: true });
  assert.equal(writes, 0);
  assert.deepEqual(listDividends().map((d) => d.id), ids);

  // 대체 보유 파일이 비워졌으면(손상 → 'reset') 같은 내보내기여도 다시 반영해 채운다
  realStore(SHEET_FALLBACK_FILE, null).write(null);
  const refill = applySheetSnapshot(fullSheet(), 'fake-sheet-id-0123456789', { unchangedIf: EXPORTED_AT });
  assert.equal(refill.ok && refill.unchanged, undefined);
  assert.equal(readSheetFallback()?.exportedAt, EXPORTED_AT);
  writes = 0;
  assert.equal(applySheetSnapshot(fullSheet(), 'fake-sheet-id-0123456789', { unchangedIf: EXPORTED_AT }).ok, true);
  assert.equal(writes, 0);

  const again = applySheetSnapshot(fullSheet(), 'fake-sheet-id-0123456789', { unchangedIf: '2026-12-21T00:00:00.000Z' });
  assert.equal(again.ok && again.unchanged, undefined);
  assert.ok(writes > 0);
  assert.notDeepEqual(listDividends().map((d) => d.id), ids); // 반영하면 통째 교체(새 id)
});

test('PC 조회 시각(Meta holdingsFetchedAt.*): 증권사별로 저장, 틀린 값·내보낸 시각보다 늦은 값·모르는 증권사는 버리고 가져오기는 그대로 된다', () => {
  const r = applySheetSnapshot(
    fullSheet({
      meta: meta({
        'holdingsFetchedAt.toss': '2026-12-19T01:00:00.000Z',
        'holdingsFetchedAt.kis': '어제',
        'holdingsFetchedAt.nh': '2026-12-22T06:05:00.001Z',
        'holdingsFetchedAt.kb': '2026-12-19T01:00:00.000Z', // PC가 쓰지 않는다 — KB는 견주지 않는다
        'holdingsFetchedAt.unknown': '2026-12-19T01:00:00.000Z',
      }),
    }),
  );
  assert.deepEqual(r, { ok: true, exportedAt: EXPORTED_AT, usdKrwRate: 1400.5, skipped: [] });
  assert.deepEqual(readSheetFallback()?.fetchedAt, { toss: '2026-12-19T01:00:00.000Z' });
  assert.equal(readSheetFallback()?.exportedAt, EXPORTED_AT);
  applySheetSnapshot(fullSheet()); // 옛 PC의 시트
  assert.deepEqual(readSheetFallback()?.fetchedAt, {});
});

test('스냅숏의 총자산: 새 PC의 시트에서는 받고, 빈칸·잘못된 값·옛 시트는 그 값만 없이 받는다', () => {
  const row = (date: string, totalAssetsKrw: string) => ({ date, totalMarketValueKrw: '1000', totalPurchaseAmountKrw: '800', totalProfitLossKrw: '200', totalAssetsKrw });
  const r = applySheetSnapshot(fullSheet({ snapshots: tab(PHONE_SNAPSHOTS_SHEET_HEADER, [row('2026-12-01', ''), row('2026-12-02', '5000'), row('2026-12-03', '?')]) }));
  assert.ok(r.ok && !r.skipped.some((s) => s.tab === 'snapshots'));
  assert.deepEqual(listSnapshots().map((s) => s.totalAssetsKrw), [undefined, 5000, undefined]);
  applySheetSnapshot(fullSheet());
  assert.equal('totalAssetsKrw' in listSnapshots()[0], false);
});

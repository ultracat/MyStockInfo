import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFallbackProviders } from '../src/sheets/fallbackProvider';
import { emitSheetApplied, onSheetApplied } from '../src/sheets/sheetEvents';
import type { SheetFallback } from '../src/sheets/sheetImport';

// "PC 기준" 공급자 — sheetFallback.json·googleSheets.json 상태를 화면 공용 코드에 넘기는 규칙. 값은 지어낸 것.
const AT = '2026-12-20T06:05:00.000Z';
const row = (broker: string, accountId: string) => ({ broker, accountId, symbol: '000010', name: '가짜', quantity: 1 });
const FILE = { spreadsheetId: 'fake-sheet-id-0123456789', exportedAt: AT, usdKrwRate: 1350, holdings: [row('toss', '123-45-678901'), row('kis', '12345678-01')] } as unknown as SheetFallback;

function make(file: SheetFallback | null, state: { spreadsheetId: string | null; exportedAt: string | null; usdKrwRate: number | null }) {
  return createFallbackProviders({ readFallback: () => file, readState: () => state });
}
const CONNECTED = { spreadsheetId: 'fake-sheet-id-0123456789', exportedAt: AT, usdKrwRate: 1350 };

test('연결돼 있으면 그 증권사의 PC 행과 내보낸 시각, 행이 없는 증권사는 null', () => {
  const p = make(FILE, CONNECTED);
  const toss = p.holdings('toss', 'no-key');
  assert.equal(toss?.exportedAt, AT);
  assert.deepEqual(toss?.rows.map((r) => r.accountId), ['123-45-678901']);
  assert.equal(p.holdings('nh', 'failed'), null);
  assert.deepEqual(p.usdKrwRate(), { rate: 1350, exportedAt: AT });
});

test('시트 연결이 없으면(ID 없음) 파일이 있어도 둘 다 쓰지 않는다', () => {
  const p = make(FILE, { ...CONNECTED, spreadsheetId: null });
  assert.equal(p.holdings('toss', 'no-key'), null);
  assert.equal(p.usdKrwRate(), null);
});

test('PC 행이 지금 연결된 시트에서 온 것이 아니면(다른 시트로 바꿈·ID가 없는 옛 파일) PC 행은 쓰지 않는다', () => {
  assert.equal(make(FILE, { ...CONNECTED, spreadsheetId: 'other-sheet-id-0123456789' }).holdings('toss', 'no-key'), null);
  const old = { ...FILE, spreadsheetId: undefined } as unknown as SheetFallback;
  assert.equal(make(old, CONNECTED).holdings('toss', 'no-key'), null);
});

test('파일이 없거나 모양이 틀리거나 환율이 비면 null', () => {
  assert.equal(make(null, CONNECTED).holdings('toss', 'no-key'), null);
  assert.equal(make({ exportedAt: AT } as unknown as SheetFallback, CONNECTED).holdings('toss', 'no-key'), null);
  assert.equal(make(FILE, { ...CONNECTED, usdKrwRate: null }).usdKrwRate(), null);
  assert.equal(make(FILE, { ...CONNECTED, usdKrwRate: 0 }).usdKrwRate(), null);
});

// 우선순위: 실시간(공급자를 부르지 않음 — frontend allHoldingsFallback.test.ts) > 마지막 조회 값(PC보다 새로울 때) > PC 기준
const lastRow = { ...row('toss', '1'), symbol: '000020' } as never;
function makeWithLast(
  file: SheetFallback | null,
  state: { spreadsheetId: string | null; exportedAt: string | null; usdKrwRate: number | null },
  last: { fetchedAt: string; rows: never[] } | null,
) {
  return createFallbackProviders({ readFallback: () => file, readState: () => state, readLastLive: (b) => (b === 'toss' ? last : null) });
}
const NEWER = '2026-12-21T01:00:00.000Z';
const OLDER = '2026-12-19T01:00:00.000Z';

test('마지막 조회 값이 PC가 내보낸 것보다 새로우면 그것을(source: last-live), 오래됐으면 PC 행을 — 둘을 섞지 않는다', () => {
  const newer = makeWithLast(FILE, CONNECTED, { fetchedAt: NEWER, rows: [lastRow] }).holdings('toss', 'failed');
  assert.deepEqual({ at: newer?.exportedAt, source: newer?.source, symbols: newer?.rows.map((r) => r.symbol) }, { at: NEWER, source: 'last-live', symbols: ['000020'] });
  const older = makeWithLast(FILE, CONNECTED, { fetchedAt: OLDER, rows: [lastRow] }).holdings('toss', 'failed');
  assert.deepEqual({ at: older?.exportedAt, source: older?.source, symbols: older?.rows.map((r) => r.symbol) }, { at: AT, source: undefined, symbols: ['000010'] });
  const same = makeWithLast(FILE, CONNECTED, { fetchedAt: AT, rows: [lastRow] }).holdings('toss', 'failed');
  assert.equal(same?.source, undefined, '같은 시각이면 PC 기준');
});

test('시트가 없어도(연결 안 함·그 증권사 PC 행 없음) 마지막 조회 값은 쓴다', () => {
  const noSheet = makeWithLast(null, { spreadsheetId: null, exportedAt: null, usdKrwRate: null }, { fetchedAt: OLDER, rows: [lastRow] });
  assert.equal(noSheet.holdings('toss', 'failed')?.source, 'last-live');
  assert.equal(noSheet.holdings('kis', 'failed'), null, '남겨 둔 값이 없는 증권사');
});

test('키가 없을 때(no-key)는 마지막 조회 값을 쓰지 않는다 — PC 기준만', () => {
  const p = makeWithLast(FILE, CONNECTED, { fetchedAt: NEWER, rows: [lastRow] });
  assert.equal(p.holdings('toss', 'no-key')?.source, undefined);
  assert.equal(p.holdings('toss', 'no-key')?.exportedAt, AT);
  assert.equal(makeWithLast(null, { ...CONNECTED, spreadsheetId: null }, { fetchedAt: NEWER, rows: [lastRow] }).holdings('toss', 'no-key'), null);
});

test('마지막 조회 값이 더 새롭고 그때 보유가 없었으면 더 옛 PC 행으로 내려가지 않는다(빈 행 — 공용 코드가 없음으로 본다)', () => {
  const got = makeWithLast(FILE, CONNECTED, { fetchedAt: NEWER, rows: [] }).holdings('toss', 'failed');
  assert.deepEqual({ source: got?.source, rows: got?.rows.length }, { source: 'last-live', rows: 0 });
});

test('시트 반영 신호: 구독한 것 모두 부르고, 하나가 던져도 나머지는 부르며, 해제하면 안 부른다', () => {
  const got: string[] = [];
  const offA = onSheetApplied(() => {
    got.push('a');
    throw new Error('x');
  });
  const offB = onSheetApplied(() => got.push('b'));
  emitSheetApplied();
  assert.deepEqual(got, ['a', 'b']);
  offA();
  offB();
  emitSheetApplied();
  assert.deepEqual(got, ['a', 'b']);
});

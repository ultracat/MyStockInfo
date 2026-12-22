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

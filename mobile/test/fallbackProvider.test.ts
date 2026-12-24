import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heldDividendTotal, type FlatHolding } from '@frontend/calc/overview';
import type { AccountLabel, DividendRecord } from '@frontend/types';
import { createFallbackProviders } from '../src/sheets/fallbackProvider';
import { emitSheetApplied, onSheetApplied } from '../src/sheets/sheetEvents';
import type { SheetFallback } from '../src/sheets/sheetImport';

// "PC 기준" 공급자 — sheetFallback.json·googleSheets.json 상태를 화면 공용 코드에 넘기는 규칙. 값은 지어낸 것.
const AT = '2026-12-20T06:05:00.000Z';
const row = (broker: string, accountId: string) => ({ broker, accountId, symbol: '000010', name: '가짜', quantity: 1 });
const FILE = { spreadsheetId: 'fake-sheet-id-0123456789', exportedAt: AT, usdKrwRate: 1350, holdings: [row('toss', '123-45-678901'), row('kis', '12345678-01')] } as unknown as SheetFallback;

function make(
  file: SheetFallback | null,
  state: { spreadsheetId: string | null; exportedAt: string | null; usdKrwRate: number | null },
  labels: AccountLabel[] = [],
) {
  return createFallbackProviders({ readFallback: () => file, readState: () => state, readLabels: () => labels });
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

// ---- PC 행의 계좌 id — 표시용 계좌번호를 별칭의 내부 id로(2026-12-24: 토스가 PC 기준일 때 "배당 포함 손익"에서 토스 배당이 통째로 빠졌다)
const TOSS_LABELS: AccountLabel[] = [
  { broker: 'toss', accountId: '1', label: '가짜 별칭', accountNumber: '123-45-678901' },
  { broker: 'kis', accountId: '12345678-01', label: '가짜 KIS' }, // 표시 번호가 따로 없는 증권사는 그대로
];
const dividend = (accountId: string | null): DividendRecord => ({
  id: 'd1',
  broker: 'toss',
  accountId,
  symbol: '000010',
  name: '가짜',
  currency: 'KRW',
  amount: 1000,
  paidDate: '2026-03-02',
  memo: null,
  tax: null,
});
const asFlat = (rows: Array<{ broker: string; accountId: string; symbol: string }>): FlatHolding[] =>
  rows.map((r) => ({ ...r, name: '가짜', currency: 'KRW', quantity: 1, lastPrice: 100, purchaseAmount: 100 }) as FlatHolding);

test('PC 행의 토스 표시 번호를 별칭의 accountSeq로 되돌린다 — 화면·다가오는 배당 둘 다, 다른 증권사는 그대로', () => {
  const p = make(FILE, CONNECTED, TOSS_LABELS);
  assert.deepEqual(p.holdings('toss', 'failed')?.rows.map((r) => r.accountId), ['1']);
  assert.deepEqual(p.holdings('kis', 'no-key')?.rows.map((r) => r.accountId), ['12345678-01']);
  assert.deepEqual(p.upcoming('toss'), { asOf: AT, rows: [{ ...row('toss', '1') }] });
  assert.equal(p.upcoming('nh'), null);
  assert.equal(make(FILE, { ...CONNECTED, spreadsheetId: null }, TOSS_LABELS).upcoming('toss'), null);
  // 별칭이 없으면(옛 시트 등) 표시 번호 그대로 — 합계는 맞고 배당·별칭만 안 붙는다
  assert.deepEqual(make(FILE, CONNECTED).holdings('toss', 'failed')?.rows.map((r) => r.accountId), ['123-45-678901']);
});

test('회귀: 토스가 PC 기준이어도 "배당 포함 손익"에 토스 배당이 들어간다(배당 기록은 accountSeq, PC 행은 표시 번호)', () => {
  const dividends = [dividend('1')];
  // 고치기 전 모양 — 표시 번호 그대로면 키가 안 맞아 0
  const raw = make(FILE, CONNECTED).holdings('toss', 'failed')!.rows;
  assert.equal(heldDividendTotal(asFlat(raw), dividends, TOSS_LABELS, () => null).totalKrw, 0);
  // 공급자가 내부 id로 되돌린 행 — 실시간 행(accountSeq)일 때와 같은 값
  const rows = make(FILE, CONNECTED, TOSS_LABELS).holdings('toss', 'failed')!.rows;
  assert.equal(heldDividendTotal(asFlat(rows), dividends, TOSS_LABELS, () => null).totalKrw, 1000);
  assert.equal(heldDividendTotal(asFlat([{ broker: 'toss', accountId: '1', symbol: '000010' }]), dividends, TOSS_LABELS, () => null).totalKrw, 1000);
  // 계좌 별칭도 같은 id로 찾는다
  assert.equal(TOSS_LABELS.find((l) => l.broker === 'toss' && l.accountId === rows[0].accountId)?.label, '가짜 별칭');
});

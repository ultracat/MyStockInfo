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
  return createFallbackProviders({ readFallback: () => file, readState: () => state, isValidSource: (id) => id !== undefined && id === state.spreadsheetId, readLabels: () => labels });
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
  return createFallbackProviders({ readFallback: () => file, readState: () => state, isValidSource: (id) => id !== undefined && id === state.spreadsheetId, readLabels: () => [], readLastLive: (b) => (b === 'toss' ? last : null) });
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

// ---- 환율: 실시간이 없을 때 — 마지막 조회 환율과 PC 환율 중 새로운 쪽(보유와 같은 규칙)
test('환율: 마지막 조회 환율과 PC 환율 중 더 새로운 것 — 같은 시각이면 PC, 시트가 없어도 마지막 조회 환율은 쓴다', () => {
  const rate = (last: { rate: number; fetchedAt: string } | null, state = CONNECTED as Parameters<typeof make>[1]) =>
    createFallbackProviders({ readFallback: () => null, readState: () => state, isValidSource: () => false, readLabels: () => [], readLastRate: () => last }).usdKrwRate();
  const pc = { rate: 1350, exportedAt: AT };
  assert.deepEqual(rate({ rate: 1390, fetchedAt: NEWER }), { rate: 1390, exportedAt: NEWER, source: 'last-live' });
  assert.deepEqual(rate({ rate: 1390, fetchedAt: OLDER }), pc);
  assert.deepEqual(rate({ rate: 1390, fetchedAt: AT }), pc);
  assert.deepEqual(rate(null), pc);
  const noSheet = { spreadsheetId: null, exportedAt: null, usdKrwRate: null };
  assert.deepEqual(rate({ rate: 1390, fetchedAt: OLDER }, noSheet), { rate: 1390, exportedAt: OLDER, source: 'last-live' });
  assert.equal(rate(null, noSheet), null);
});

// ---- PC 값의 시각은 내보낸 시각이 아니라 PC가 증권사에서 받은 시각(2026-12-25)
const PC_FETCHED = '2026-12-18T01:00:00.000Z';
const STALE_FILE = { ...FILE, fetchedAt: { toss: PC_FETCHED } } as SheetFallback;

test('회귀: PC가 며칠 전 행을 방금 다시 내보냈어도, 폰이 그 뒤 직접 받은 값을 밀어내지 않는다', () => {
  const last = { fetchedAt: OLDER, rows: [lastRow] }; // PC 조회 < 폰 조회 < PC 내보냄
  assert.equal(makeWithLast(STALE_FILE, CONNECTED, last).holdings('toss', 'failed')?.source, 'last-live');
  const older = makeWithLast(STALE_FILE, CONNECTED, { fetchedAt: '2026-12-17T01:00:00.000Z', rows: [lastRow] }).holdings('toss', 'failed');
  assert.deepEqual([older?.source, older?.exportedAt], ['pc-fetched', PC_FETCHED], 'PC 조회가 더 새로우면 PC 행, 시각은 PC의 조회 시각');
});

test('PC 조회 시각: 키 없는 증권사 표시와 다가오는 배당의 기준 시각도, 시각이 없는 증권사는 내보낸 시각', () => {
  const p = make(STALE_FILE, CONNECTED);
  assert.deepEqual([p.holdings('toss', 'no-key')?.exportedAt, p.holdings('toss', 'no-key')?.source], [PC_FETCHED, 'pc-fetched']);
  assert.equal(p.upcoming('toss')?.asOf, PC_FETCHED);
  assert.deepEqual([p.holdings('kis', 'no-key')?.exportedAt, p.holdings('kis', 'no-key')?.source], [AT, undefined]);
  assert.equal(p.upcoming('kis')?.asOf, AT);
});

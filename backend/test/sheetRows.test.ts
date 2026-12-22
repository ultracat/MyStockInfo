import { resetDataDir } from './setup';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cellsToRecords, dividendsRowToInput, missingColumns } from '../src/sheetRows';
import { HOLDINGS_SHEET_HEADER } from '../src/google/sheetSchemas';
import { parseDividendImportRow, parseHoldingImportRow, parseTradeImportRow } from '../src/importRows';
import { listAccountLabels, replaceAllAccountLabels, upsertAccountLabel } from '../src/db/accountLabels';
import { listSnapshots, replaceAllSnapshots, upsertSnapshot } from '../src/db/portfolioSnapshots';

// 폰과 같이 쓰려고 코어로 옮긴 시트 행·검증 함수, 폰 전용 통째 교체 — 값은 가짜.

beforeEach(() => resetDataDir());

test('missingColumns: 순서·대소문자·공백과 무관하게 빠진 컬럼만', () => {
  const header = [...HOLDINGS_SHEET_HEADER].reverse().map((h) => ` ${h.toUpperCase()} `);
  assert.deepEqual(missingColumns(HOLDINGS_SHEET_HEADER, [header]), []);
  assert.deepEqual(missingColumns(['broker', 'memo'], [['broker']]), ['memo']);
  assert.deepEqual(missingColumns(['broker'], []), ['broker']); // 빈 탭(헤더도 없음)
});

test('cellsToRecords: 헤더 이름으로 컬럼을 찾고 빈 줄은 버린다', () => {
  const recs = cellsToRecords(['broker', 'symbol'], [['symbol', 'broker'], ['AAPL', 'kb'], ['', ''], ['MSFT', 'kb']]);
  assert.deepEqual(recs, [
    { broker: 'kb', symbol: 'AAPL' },
    { broker: 'kb', symbol: 'MSFT' },
  ]);
});

test('dividendsRowToInput: 토스 표시 번호를 역맵으로 되돌린다(없으면 그대로)', () => {
  const rev = new Map([['111-22-333333', '1']]);
  const rec = { broker: 'toss', accountId: '111-22-333333', symbol: 'AAPL', currency: 'USD', amount: '1.5', paidDate: '2026-01-02', memo: '', tax: '0.2' };
  assert.equal(dividendsRowToInput(rec, rev).accountId, '1');
  assert.equal(dividendsRowToInput({ ...rec, accountId: '999' }, rev).accountId, '999');
});

test('행 형식 검증: 예전 라우트와 같은 규칙', () => {
  assert.ok('input' in parseHoldingImportRow({ broker: 'kb', accountId: 'A', symbol: '5930', market: 'KR', currency: 'KRW', quantity: 1, averagePurchasePrice: 10 }));
  const ok = parseHoldingImportRow({ broker: 'kb', accountId: 'A', symbol: '5930', market: 'KR', currency: 'KRW', quantity: 1, averagePurchasePrice: 10 });
  assert.equal('input' in ok && ok.input.symbol, '005930');
  assert.ok('error' in parseHoldingImportRow({ broker: 'nope', accountId: 'A', symbol: 'X', currency: 'KRW', quantity: 1, averagePurchasePrice: 1 }));
  assert.ok('error' in parseTradeImportRow({ broker: 'kb', accountId: 'A', symbol: 'X', side: 'BUY', quantity: 1, price: 1, amount: 1, currency: 'KRW', executedAt: '2026/01/02' }));
  assert.ok('input' in parseDividendImportRow({ broker: 'kb', symbol: 'X', currency: 'KRW', amount: 1, paidDate: '2026-01-02' }));
});

test('replaceAllAccountLabels: 통째로 바꾸고 빈 항목은 버린다', () => {
  upsertAccountLabel('kb', 'OLD', { label: '옛 별칭' });
  replaceAllAccountLabels([
    { broker: 'kb', accountId: '123-45-678901', label: '연금' },
    { broker: 'toss', accountId: '1', accountNumber: '111-22-333333' },
    { broker: 'samsung', accountId: 'X', label: '' },
  ]);
  assert.deepEqual(listAccountLabels(), [
    { broker: 'kb', accountId: '123-45-678901', label: '연금' },
    { broker: 'toss', accountId: '1', accountNumber: '111-22-333333' },
  ]);
});

test('replaceAllSnapshots: 통째로 바꾸고 같은 날짜는 마지막 것', () => {
  upsertSnapshot({ date: '2025-01-01', totalMarketValueKrw: 1, totalPurchaseAmountKrw: 1, totalProfitLossKrw: 0 });
  replaceAllSnapshots([
    { date: '2026-01-02', totalMarketValueKrw: 10, totalPurchaseAmountKrw: 8, totalProfitLossKrw: 2 },
    { date: '2026-01-02', totalMarketValueKrw: 11, totalPurchaseAmountKrw: 8, totalProfitLossKrw: 3 },
  ]);
  assert.deepEqual(listSnapshots(), [{ date: '2026-01-02', totalMarketValueKrw: 11, totalPurchaseAmountKrw: 8, totalProfitLossKrw: 3 }]);
});

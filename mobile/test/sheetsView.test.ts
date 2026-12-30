import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatLocalDateTime } from '@frontend/format';
import { droppedHoldingsText, sheetsFxRow, sheetsSkippedText, sheetsTimeRows, shortSheetId } from '../src/view/sheets';

// 설정 Google 카드 문구.

test('sheetsTimeRows: 가져온 적 없음 / 두 시각 / PC 시각 없음', () => {
  assert.deepEqual(sheetsTimeRows({ lastImportAt: null, exportedAt: null }), []);
  const a = '2026-12-22T06:10:00.000Z';
  const b = '2026-12-22T06:05:00.000Z';
  assert.deepEqual(sheetsTimeRows({ lastImportAt: a, exportedAt: b }), [
    { label: '마지막 가져오기', value: formatLocalDateTime(a) },
    { label: 'PC 내보낸 시각', value: formatLocalDateTime(b) },
  ]);
  assert.equal(sheetsTimeRows({ lastImportAt: a, exportedAt: null })[1].value, '알 수 없음');
});

test('sheetsFxRow', () => {
  assert.equal(sheetsFxRow(null), null);
  assert.deepEqual(sheetsFxRow(1400.5), { label: 'PC 기준 환율', value: '1,400.5원' });
});

test('시트를 바꾸고 아직 못 가져왔으면 시각·환율 줄에 이전 시트라고 적는다', () => {
  const at = '2026-12-22T06:10:00.000Z';
  assert.deepEqual(sheetsTimeRows({ lastImportAt: at, exportedAt: at }, true).map((r) => r.label), ['이전 시트 · 마지막 가져오기', '이전 시트 · PC 내보낸 시각']);
  assert.equal(sheetsFxRow(1400.5, true)?.label, '이전 시트 · PC 기준 환율');
});

test('droppedHoldingsText', () => {
  assert.equal(droppedHoldingsText(0), null);
  assert.match(droppedHoldingsText(2) ?? '', /보유 2건/);
});

test('sheetsSkippedText', () => {
  assert.equal(sheetsSkippedText([]), null);
  assert.equal(
    sheetsSkippedText([
      { tab: 'trades', reason: 'missing' },
      { tab: 'holdings', reason: 'header' },
      { tab: 'dividends', reason: 'rows', rows: [1, 2, 3, 4, 5, 6, 7] },
    ]),
    '가져오지 않은 탭: 매매내역(탭 없음), 보유종목(헤더가 맞지 않음), 배당(1·2·3·4·5 외 2행 형식 오류) — 이 탭은 이전 데이터를 그대로 둡니다.',
  );
});

test('sheetsSkippedText: API 증권사 매매만 이전 것을 뒀으면 탭 전체를 안 가져왔다고 하지 않는다', () => {
  const api = { tab: 'trades', reason: 'apiRows', rows: [2, 3] } as const;
  const only = sheetsSkippedText([{ ...api, rows: [...api.rows] }]) ?? '';
  assert.doesNotMatch(only, /가져오지 않은 탭/);
  assert.match(only, /2·3행 형식 오류.*이전 것을 그대로.*나머지 매매내역은 새로/);
  assert.match(sheetsSkippedText([{ tab: 'holdings', reason: 'missing' }, { ...api, rows: [...api.rows] }]) ?? '', /^가져오지 않은 탭: 보유종목\(탭 없음\) — .*나머지 매매내역은 새로/);
});

test('shortSheetId', () => {
  assert.equal(shortSheetId('FAKE_sheet-id_0123456789abcdef'), '…abcdef');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatLocalDateTime } from '@frontend/format';
import { sheetsFxText, sheetsSkippedText, sheetsStatusText, shortSheetId } from '../src/view/sheets';

// 설정 Google 카드 문구.

test('sheetsStatusText: 가져온 적 없음 / 두 시각', () => {
  assert.equal(sheetsStatusText({ lastImportAt: null, exportedAt: null }), '아직 가져오지 않았습니다.');
  const a = '2026-12-22T06:10:00.000Z';
  const b = '2026-12-22T06:05:00.000Z';
  assert.equal(sheetsStatusText({ lastImportAt: a, exportedAt: b }), `마지막 가져오기: ${formatLocalDateTime(a)} · PC 내보낸 시각: ${formatLocalDateTime(b)}`);
});

test('sheetsFxText', () => {
  assert.equal(sheetsFxText(null), null);
  assert.equal(sheetsFxText(1400.5), 'PC 기준 환율: 1,400.5원');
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

test('shortSheetId', () => {
  assert.equal(shortSheetId('FAKE_sheet-id_0123456789abcdef'), '…abcdef');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filesToReport, RESET_HELP, storeRecoveryText } from '../src/view/recovery';
import { STORE_WRITE_MESSAGE } from '../src/sheets/sheetsSync';

const NONE = { sheetConnected: false, fromFile: false };
const SHEET = { sheetConnected: true, fromFile: false };
const FILE = { sheetConnected: false, fromFile: true };

test('비운 저장소가 없으면 안내도 없다', () => {
  assert.equal(storeRecoveryText([], SHEET), null);
});

test('비운 파일 이름과 다음에 할 일을 말한다 — 시트 연결 여부에 따라', () => {
  const connected = storeRecoveryText(['dividends.json'], SHEET)!;
  assert.match(connected, /dividends\.json/);
  assert.match(connected, /지금 가져오기/);
  assert.match(connected, /키는 그대로/);
  const alone = storeRecoveryText(['dividends.json'], NONE)!;
  assert.doesNotMatch(alone, /지금 가져오기/);
  assert.match(alone, /다시 조회/);
});

test('파일이 많으면 셋까지만 이름을 보이고 나머지는 수로', () => {
  const text = storeRecoveryText(['a.json', 'b.json', 'c.json', 'd.json', 'e.json'], NONE)!;
  assert.match(text, /a\.json, b\.json, c\.json 외 2개/);
  assert.doesNotMatch(text, /d\.json/);
});

test('폰에 없는 기능(백업·복원)을 안내하지 않는다', () => {
  for (const text of [storeRecoveryText(['a.json'], SHEET)!, storeRecoveryText(['a.json'], NONE)!, RESET_HELP, STORE_WRITE_MESSAGE]) {
    assert.doesNotMatch(text, /백업|복원/);
  }
});

test('시트 연결 정보를 잃었으면 시트를 다시 연결하라고 한다 — 다시 연결한 뒤에는 [지금 가져오기]', () => {
  const lost = storeRecoveryText(['googleSheets.json'], NONE)!;
  assert.match(lost, /시트를 다시 연결/);
  assert.doesNotMatch(lost, /다시 조회|지금 가져오기/);
  const again = storeRecoveryText(['googleSheets.json'], SHEET)!;
  assert.doesNotMatch(again, /다시 연결/);
  assert.match(again, /지금 가져오기/);
});

test('가져온 파일의 상태·값을 잃었으면 파일을 다시 가져오라고 한다', () => {
  for (const text of [
    storeRecoveryText(['phoneFile.json'], NONE)!,
    storeRecoveryText(['sheetFallback.json'], FILE)!,
    storeRecoveryText(['sheetFxMonthly.json'], FILE)!,
    storeRecoveryText(['dividends.json'], FILE)!, // 파일에서 받은 배당은 증권사 조회로 채워지지 않는다
  ]) {
    assert.match(text, /파일에서 가져오기/);
    assert.doesNotMatch(text, /다시 조회/);
  }
  const both = storeRecoveryText(['googleSheets.json', 'phoneFile.json'], NONE)!;
  assert.match(both, /시트를 다시 연결/);
  assert.match(both, /파일에서 가져오기/);
});

test('조용히 비운 캐시는 PC 값의 출처가 파일일 때만 알린다 — 시트면 다음 자동 가져오기가 채운다', () => {
  const caches = ['fx-cache.json', 'sheetFallback.json', 'sheetFxMonthly.json'];
  assert.deepEqual(filesToReport(['a.json'], caches, true), ['a.json', 'sheetFallback.json', 'sheetFxMonthly.json']);
  assert.deepEqual(filesToReport(['a.json'], caches, false), ['a.json']);
});

test('초기화 안내는 시트뿐 아니라 파일에서 가져온 기록도 지운다고 말한다', () => {
  assert.match(RESET_HELP, /시트나 파일에서 가져온/);
  assert.match(RESET_HELP, /관심종목/);
});

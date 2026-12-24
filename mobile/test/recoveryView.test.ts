import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RESET_HELP, storeRecoveryText } from '../src/view/recovery';
import { STORE_WRITE_MESSAGE } from '../src/sheets/sheetsSync';

test('비운 저장소가 없으면 안내도 없다', () => {
  assert.equal(storeRecoveryText([], true), null);
});

test('비운 파일 이름과 다음에 할 일을 말한다 — 시트 연결 여부에 따라', () => {
  const connected = storeRecoveryText(['dividends.json'], true)!;
  assert.match(connected, /dividends\.json/);
  assert.match(connected, /지금 가져오기/);
  assert.match(connected, /키는 그대로/);
  const alone = storeRecoveryText(['dividends.json'], false)!;
  assert.doesNotMatch(alone, /지금 가져오기/);
  assert.match(alone, /다시 조회/);
});

test('파일이 많으면 셋까지만 이름을 보이고 나머지는 수로', () => {
  const text = storeRecoveryText(['a.json', 'b.json', 'c.json', 'd.json', 'e.json'], false)!;
  assert.match(text, /a\.json, b\.json, c\.json 외 2개/);
  assert.doesNotMatch(text, /d\.json/);
});

test('폰에 없는 기능(백업·복원)을 안내하지 않는다', () => {
  for (const text of [storeRecoveryText(['a.json'], true)!, storeRecoveryText(['a.json'], false)!, RESET_HELP, STORE_WRITE_MESSAGE]) {
    assert.doesNotMatch(text, /백업|복원/);
  }
});

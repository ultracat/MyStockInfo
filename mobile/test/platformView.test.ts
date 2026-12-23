import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyRecordsText, secureStoreName, sheetsSupported } from '../src/view/platform';
import { DIVIDENDS_EMPTY_TEXT, NET_WORTH_EMPTY_TEXT } from '../src/view/overview';

test('Google Sheets는 iOS에서만 막는다', () => {
  assert.equal(sheetsSupported('ios'), false);
  assert.equal(sheetsSupported('android'), true);
  assert.equal(sheetsSupported('web'), true);
});

test('빈 기록 문구 — iOS에서는 시트 연결을 권하지 않는다', () => {
  for (const text of [DIVIDENDS_EMPTY_TEXT, NET_WORTH_EMPTY_TEXT]) {
    assert.equal(emptyRecordsText('android', text), text);
    assert.doesNotMatch(emptyRecordsText('ios', text), /Google Sheets/);
  }
  assert.equal(emptyRecordsText('ios', DIVIDENDS_EMPTY_TEXT), '배당 기록이 없습니다. iOS에서는 아직 PC 기록을 받아 오지 못합니다.');
  assert.equal(emptyRecordsText('ios', '다른 안내'), '다른 안내');
});

test('키 저장 안내', () => {
  assert.match(secureStoreName('ios'), /키체인/);
  assert.match(secureStoreName('android'), /Keystore/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phoneFileName, phoneFilePassphraseProblem } from '../src/phoneFile';

test('휴대폰용 파일 암호 — 8자 이상이고 확인과 같아야 한다', () => {
  assert.match(phoneFilePassphraseProblem('', '') ?? '', /8자 이상/);
  assert.match(phoneFilePassphraseProblem('1234567', '1234567') ?? '', /8자 이상/);
  assert.match(phoneFilePassphraseProblem('12345678', '') ?? '', /일치하지/);
  assert.match(phoneFilePassphraseProblem('12345678', '12345679') ?? '', /일치하지/);
  assert.equal(phoneFilePassphraseProblem('12345678', '12345678'), null);
});

test('휴대폰용 파일 이름 — mystock-phone-YYYYMMDD.mystock', () => {
  assert.equal(phoneFileName('2026-12-24'), 'mystock-phone-20261224.mystock');
});

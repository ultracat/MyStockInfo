import { test } from 'node:test';
import assert from 'node:assert/strict';
import { secureStoreName } from '../src/view/platform';

test('키 저장 안내', () => {
  assert.match(secureStoreName('ios'), /키체인/);
  assert.match(secureStoreName('android'), /Keystore/);
});

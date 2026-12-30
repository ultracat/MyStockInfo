import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatImportResult } from '../src/importResult';

test('가져오기 결과: 중복이라 건너뛴 수를 알린다', () => {
  assert.equal(formatImportResult({ added: 1, failed: [], skipped: 0, duplicates: 2 }), '1건 추가됨 · 중복 2건은 건너뜀');
  assert.equal(formatImportResult({ added: 1, failed: [], skipped: 0, duplicates: 0 }), '1건 추가됨');
});

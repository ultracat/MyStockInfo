import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatImportResult } from '../src/importResult';

test('가져오기 결과: 중복이라 건너뛴 수를 알린다', () => {
  assert.equal(formatImportResult({ added: 1, failed: [], skipped: 0, duplicates: 2 }), '1건 추가됨 · 중복 2건은 건너뜀');
  assert.equal(formatImportResult({ added: 1, failed: [], skipped: 0, duplicates: 0 }), '1건 추가됨');
});

test('가져오기 결과: 복사한 행이 새 id를 받았으면 다시 내보내라고 알린다', () => {
  assert.match(formatImportResult({ added: 2, failed: [], skipped: 0, duplicates: 0, newIds: 1 }), /^2건 추가됨 · id가 겹친 1건은 다른 id로 저장.*다시 내보내/);
  assert.equal(formatImportResult({ added: 2, failed: [], skipped: 0, newIds: 0 }), '2건 추가됨');
});

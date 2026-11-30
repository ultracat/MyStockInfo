import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { standaloneDataDir } from '../src/paths';

test('단독 실행 데이터 폴더는 빌드 레이아웃과 무관하게 backend/data', () => {
  assert.equal(standaloneDataDir(), path.resolve(__dirname, '..', 'data'));
});

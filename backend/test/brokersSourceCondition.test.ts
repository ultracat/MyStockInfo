import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

// 테스트는 개발용 조건(@ultracat/source)으로 증권사 패키지의 **소스**를 본다 — 빌드하지 않은 수정도 바로 검사되고,
// 오래된 dist를 조용히 검사하는 일이 없다. 실행·패키징본은 조건 없이 dist(brokersPackage.test.ts).
test('테스트 실행 중 패키지 이름은 소스 입구로 해석된다', () => {
  assert.ok(require.resolve('@ultracat/korea-broker-api').endsWith(path.join('brokers', 'src', 'index.ts')));
  assert.ok(require.resolve('@ultracat/korea-broker-api/util').endsWith(path.join('brokers', 'src', 'util', 'index.ts')));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { latestOnly } from '../src/latestOnly';

test('latestOnly: 여러 번 부르면 마지막에 부른 것의 결과만 반영한다(늦게 온 옛 응답은 버림)', async () => {
  const release: Array<(v: string) => void> = [];
  const got: string[] = [];
  const reload = latestOnly(() => new Promise<string>((r) => release.push(r)), (v) => got.push(v));
  const a = reload();
  const b = reload();
  release[1]('새 값');
  release[0]('옛 값');
  await Promise.all([a, b]);
  assert.deepEqual(got, ['새 값']);
});

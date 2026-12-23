import { test } from 'node:test';
import assert from 'node:assert/strict';
import { iosTextSizes } from '../src/view/textScale';

// iOS Dynamic Type 배율 → CSS 글자 크기.

test('iosTextSizes: 배율을 %로, 본문은 200%·좁은 곳은 130%까지', () => {
  assert.deepEqual(iosTextSizes(1), { text: '100%', compact: '100%' });
  assert.deepEqual(iosTextSizes(33 / 17), { text: '194%', compact: '130%' }); // accessibility-large
  assert.deepEqual(iosTextSizes(53 / 17), { text: '200%', compact: '130%' });
  assert.deepEqual(iosTextSizes(14 / 17), { text: '82%', compact: '82%' });
  assert.deepEqual(iosTextSizes(0.5), { text: '80%', compact: '80%' });
});

test('iosTextSizes: 값이 이상하면 100%', () => {
  for (const bad of [undefined, null, '2', Number.NaN, Infinity, 0, -1]) assert.deepEqual(iosTextSizes(bad), { text: '100%', compact: '100%' });
});

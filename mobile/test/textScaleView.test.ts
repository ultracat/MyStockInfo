import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iosTextScales } from '../src/view/textScale';

// iOS Dynamic Type 배율 → mobile.css에 곱할 값.

test('iosTextScales: 본문은 1.5배, 좁은 곳은 1.2배까지', () => {
  assert.deepEqual(iosTextScales(1), { text: 1, compact: 1 });
  assert.deepEqual(iosTextScales(23 / 17), { text: 1.35, compact: 1.2 }); // extra-extra-extra-large
  assert.deepEqual(iosTextScales(33 / 17), { text: 1.5, compact: 1.2 }); // accessibility-large
  assert.deepEqual(iosTextScales(14 / 17), { text: 0.82, compact: 0.82 });
  assert.deepEqual(iosTextScales(0.5), { text: 0.8, compact: 0.8 });
});

test('iosTextScales: 값이 이상하면 1', () => {
  for (const bad of [undefined, null, '2', Number.NaN, Infinity, 0, -1]) assert.deepEqual(iosTextScales(bad), { text: 1, compact: 1 });
});

test('mobile.css: 모든 font-size에 배율이 한 번 곱해진다(rem 기준, text-size-adjust 없음)', () => {
  const css = readFileSync(new URL('../src/mobile.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const sizes = [...css.matchAll(/font-size:\s*([^;]+);/g)].map((m) => m[1]);
  assert.ok(sizes.length > 0);
  for (const size of sizes) assert.match(size, /^(min\()?calc\([0-9.]+rem \* var\(--(compact-)?text-scale, 1\)\)(, [0-9.]+vw\))?$/);
  assert.doesNotMatch(css, /text-size-adjust/);
  assert.doesNotMatch(css, /(^|\n)(html|:root)[^{]*\{[^}]*font-size/); // 루트 글자를 키우면 rem에 두 번 곱해진다
});

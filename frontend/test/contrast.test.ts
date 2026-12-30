import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// 작은 글씨 대비 — WCAG AA 4.5:1. 데스크톱 styles.css와 모바일 mobile.css의 색 변수를 그대로 읽어 계산한다.

const ROOT = path.join(import.meta.dirname, '..', '..');
const FILES = ['frontend/src/styles.css', 'mobile/src/mobile.css'];

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `:root { color-scheme: … }` 블록마다 변수표(밝은·어두운·인쇄용). */
function palettes(css: string): Array<{ scheme: string; vars: Record<string, string> }> {
  return [...css.matchAll(/:root \{\s*color-scheme: (light|dark);([\s\S]*?)\}/g)].map((m) => ({
    scheme: m[1],
    vars: Object.fromEntries([...m[2].matchAll(/(--[\w-]+): (#[0-9a-f]{6});/g)].map((v) => [v[1], v[2]])),
  }));
}

test('contrast: 검정·흰색은 21:1', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
});

for (const file of FILES) {
  test(`${file}: 흐린 글자·파란 글자·빨간 글자는 카드·바탕에서, 흰 글자는 파란 버튼에서 4.5:1 이상`, () => {
    const all = palettes(fs.readFileSync(path.join(ROOT, file), 'utf-8'));
    assert.deepEqual([...new Set(all.map((p) => p.scheme))].sort(), ['dark', 'light']);
    for (const { scheme, vars } of all) {
      for (const text of ['--text-muted', '--text-secondary', '--accent-text', '--critical']) {
        for (const bg of ['--surface-1', '--surface-2']) {
          const ratio = contrast(vars[text], vars[bg]);
          assert.ok(ratio >= 4.5, `${scheme} ${text} / ${bg} = ${ratio.toFixed(2)}`);
        }
      }
      const button = contrast('#ffffff', vars['--accent-fill']);
      assert.ok(button >= 4.5, `${scheme} 흰 글자 / --accent-fill = ${button.toFixed(2)}`);
    }
  });
}

test('.cell-sub는 글자를 흐리게 하지 않는다 — 위 비율이 그대로 적용된다', () => {
  const css = fs.readFileSync(path.join(ROOT, 'frontend/src/styles.css'), 'utf-8');
  for (const m of css.matchAll(/\.cell-sub[^{}]*\{([^}]*)\}/g)) assert.doesNotMatch(m[1], /opacity/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// 대표 진입점(과 그 안쪽)은 node:fs 같은 Node 전용 모듈을 끌어오지 않는다 — 번들러·WebView에서 그대로 import하려고.
// Node 전용 코드(파일 저장소)는 '/stores' 하위 경로에만 둔다.
const PKG = path.join(__dirname, '..');
const SRC = path.join(PKG, 'src');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : e.name.endsWith('.ts') ? [p] : [];
  });
}

test("src/stores 밖의 소스는 'node:' 모듈을 import하지 않는다", () => {
  const bad = walk(SRC)
    .filter((f) => !path.relative(SRC, f).startsWith(`stores${path.sep}`))
    .filter((f) => /\bfrom\s+['"]node:|\brequire\(\s*['"]node:|\bimport\(\s*['"]node:/.test(fs.readFileSync(f, 'utf8')))
    .map((f) => path.relative(PKG, f));
  assert.deepEqual(bad, []);
});

test("대표 진입점 src/index.ts는 './stores'를 내보내지 않는다", () => {
  assert.ok(!fs.readFileSync(path.join(SRC, 'index.ts'), 'utf8').includes("'./stores'"));
});

test("package.json exports['./stores']가 /util과 같은 모양이다", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(PKG, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.exports['./stores'], {
    '@ultracat/source': './src/stores/index.ts',
    types: './dist/stores/index.d.ts',
    default: './dist/stores/index.js',
  });
  assert.deepEqual(pkg.typesVersions['*'].stores, ['dist/stores/index.d.ts']);
});

test("src 안에서 전역 fetch를 직접 부르는 곳은 주입 지점(util/fetchWithTimeout.ts) 한 곳뿐이다", () => {
  const direct = walk(SRC)
    .filter((f) => /\bglobalThis\.fetch\(|(?<![.\w])fetch\(/.test(fs.readFileSync(f, 'utf8').replace(/(?<!:)\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')))
    .map((f) => path.relative(SRC, f));
  assert.deepEqual(direct, [path.join('util', 'fetchWithTimeout.ts')]);
});

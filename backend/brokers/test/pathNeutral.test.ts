import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// 이 폴더는 앱 저장소 안(하위 폴더)에도, 라이브러리 저장소 루트에도 같은 내용으로 있다.
// 그래서 공유되는 파일 안에 바깥 위치(backend/brokers)를 적지 않는다 — 경로는 패키지 루트 기준으로만.
const PKG = path.join(__dirname, '..');
const TEXT = /\.(ts|cjs|js|mjs|json|md)$/;

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : TEXT.test(e.name) ? [p] : [];
  });
}

test('src·scripts·spec·test·docs·notes 아래 파일에 바깥 경로(backend/brokers)가 없다', () => {
  const bad = ['src', 'scripts', 'spec', 'test', 'docs', 'notes']
    .flatMap((d) => (fs.existsSync(path.join(PKG, d)) ? walk(path.join(PKG, d)) : []))
    .filter((f) => f !== __filename && fs.readFileSync(f, 'utf8').includes('backend/brokers'))
    .map((f) => path.relative(PKG, f));
  assert.deepEqual(bad, []);
});

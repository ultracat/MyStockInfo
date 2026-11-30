import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// 점검 스크립트(scripts/*.cjs)가 requireDist('…')·ctx.require('…')로 부르는 dist 경로가
// 소스에 대응 파일을 갖는지 — dist 레이아웃: 'brokers/src/x.js' → backend/brokers/src/x.ts, 'src/x.js' → backend/src/x.ts.
const ROOT = path.resolve(__dirname, '..', '..');
const SCRIPTS = path.join(ROOT, 'scripts');

function distRequires(): Array<{ file: string; ref: string }> {
  const out: Array<{ file: string; ref: string }> = [];
  const files = [...fs.readdirSync(SCRIPTS), ...fs.readdirSync(path.join(SCRIPTS, 'lib')).map((f) => path.join('lib', f))].filter((f) =>
    f.endsWith('.cjs')
  );
  for (const f of files) {
    const text = fs.readFileSync(path.join(SCRIPTS, f), 'utf8');
    for (const m of text.matchAll(/(?:requireDist|ctx\.require)\(\s*'([^']+)'/g)) out.push({ file: f, ref: m[1] });
    for (const m of text.matchAll(/require\(\s*path\.join\(\s*DIST\s*,\s*'([^']+)'/g)) out.push({ file: f, ref: m[1] });
  }
  return out;
}

test('점검 스크립트의 dist 경로가 전부 실제 소스에 대응한다', () => {
  const refs = distRequires();
  assert.ok(refs.length > 10, `dist 경로를 못 찾음(정규식 확인): ${refs.length}`);
  const bad: string[] = [];
  for (const { file, ref } of refs) {
    const rel = ref.replace(/\.js$/, '.ts');
    const known = rel.startsWith('brokers/src/') || rel.startsWith('src/');
    if (!known || !fs.existsSync(path.join(ROOT, 'backend', rel))) bad.push(`${file}: ${ref}`);
  }
  assert.deepEqual(bad, []);
});

test('모든 *-live-check.cjs가 증권사 모듈 설정(runLiveCheck 또는 brokerSetup)을 거친다', () => {
  const files = fs.readdirSync(SCRIPTS).filter((f) => f.endsWith('-live-check.cjs'));
  assert.ok(files.length >= 7, `점검 스크립트를 못 찾음: ${files.length}`);
  const bad = files.filter((f) => {
    const text = fs.readFileSync(path.join(SCRIPTS, f), 'utf8');
    return !text.includes('runLiveCheck(') && !text.includes('src/brokerSetup.js');
  });
  assert.deepEqual(bad, []);
});

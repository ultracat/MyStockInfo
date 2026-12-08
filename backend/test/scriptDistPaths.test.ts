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
    for (const m of text.matchAll(/(?:requireDist|ctx\.require|ctx\.appRequire)\(\s*'([^']+)'/g)) out.push({ file: f, ref: m[1] });
    for (const m of text.matchAll(/require\(\s*path\.join\(\s*DIST\s*,\s*'([^']+)'/g)) out.push({ file: f, ref: m[1] });
    for (const m of text.matchAll(/resolveBrokersDist\(\s*'([^']+)'/g)) out.push({ file: f, ref: m[1] });
  }
  return out;
}

test('점검 스크립트의 dist 경로가 전부 실제 소스에 대응한다', () => {
  const refs = distRequires();
  // 점검 본체는 증권사 패키지(live-check/*.cjs — 아래 별도 테스트)로 옮겼다. 여기 남는 건 앱 전용 점검·공용 실행기의 경로뿐이다.
  assert.ok(refs.length >= 3, `dist 경로를 못 찾음(정규식 확인): ${refs.length}`);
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
    return !text.includes('runLiveCheck(') && !text.includes('runBrokerCheck(') && !text.includes('src/brokerSetup.js');
  });
  assert.deepEqual(bad, []);
});

test('점검 스크립트의 brokers/src/… 경로는 백엔드가 쓰는 패키지 사본(backend/brokers/dist)으로 해석된다', () => {
  // 백엔드는 @ultracat/korea-broker-api(= backend/brokers/dist)를 쓴다. 점검 스크립트가 다른 사본을 부르면 모듈이 두 벌 생겨
  // configureBrokers 설정이 갈린다(설정 안 된 사본에서 BrokersNotConfiguredError).
  const { resolveBrokersDist } = require(path.join(SCRIPTS, 'lib', 'live-check.cjs')) as { resolveBrokersDist(rel: string): string };
  assert.equal(resolveBrokersDist('brokers/src/kis/kisClient.js'), path.join(ROOT, 'backend', 'brokers', 'dist', 'kis', 'kisClient.js'));
  assert.equal(resolveBrokersDist('src/brokerSetup.js'), path.join(ROOT, 'backend', 'dist', 'src', 'brokerSetup.js'));
});

test('증권사 패키지의 점검 모듈(live-check/*.cjs)이 부르는 ctx.require 경로가 증권사 소스에 있다', () => {
  const dir = path.join(ROOT, 'backend', 'brokers', 'scripts', 'live-check');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.cjs') && f !== 'core.cjs' && f !== 'cli.cjs');
  assert.ok(files.length >= 1, '점검 모듈을 못 찾음');
  const bad: string[] = [];
  for (const f of files) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    if (/ctx\.require\(\s*'(?:src|brokers)\//.test(text)) bad.push(`${f}: 앱 경로(src/·brokers/src/)를 부른다`);
    for (const m of text.matchAll(/ctx\.require\(\s*'([^']+)'/g)) {
      if (!fs.existsSync(path.join(ROOT, 'backend', 'brokers', 'src', `${m[1]}.ts`))) bad.push(`${f}: ${m[1]}`);
    }
  }
  assert.deepEqual(bad, []);
});

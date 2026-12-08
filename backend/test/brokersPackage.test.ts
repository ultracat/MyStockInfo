import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// 증권사 모듈은 workspace 패키지 @ultracat/korea-broker-api(backend/brokers)다. 실행·패키징본은 dist를 본다.
// 해석은 조건 없는 자식 프로세스로 검사한다 — 테스트 프로세스엔 개발용 조건(@ultracat/source)이 켜져 소스로 해석되기 때문.
const backendDir = path.join(__dirname, '..');
const pkgDir = path.join(backendDir, 'brokers');

function resolvePlain(spec: string): string {
  return execFileSync(process.execPath, ['-p', `require.resolve(${JSON.stringify(spec)})`], { cwd: backendDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

test('패키지 이름은 dist 입구로 해석된다', () => {
  assert.ok(resolvePlain('@ultracat/korea-broker-api').endsWith(path.join('brokers', 'dist', 'index.js')));
  assert.ok(resolvePlain('@ultracat/korea-broker-api/util').endsWith(path.join('brokers', 'dist', 'util', 'index.js')));
});

test('공개 입구 밖의 깊은 경로는 막힌다', () => {
  assert.throws(() => resolvePlain('@ultracat/korea-broker-api/src/config'), /ERR_PACKAGE_PATH_NOT_EXPORTED/);
});

test('dist에 주석이 없다(removeComments)', () => {
  const js = fs.readFileSync(path.join(pkgDir, 'dist', 'index.js'), 'utf8');
  assert.doesNotMatch(js, /^\s*\/\/|\/\*/m);
});

test('package.json: MIT·작성자 이름만·런타임 의존성 없음', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  assert.equal(pkg.name, '@ultracat/korea-broker-api');
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.author, 'ultracat');
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.publishConfig?.access, 'public');
  assert.equal(pkg.publishConfig?.provenance, undefined);
});

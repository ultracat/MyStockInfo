// 저장소 개발 도구 — npm run verify(CI와 같은 검사 한 번에)·smoke:pack(배포본을 빈 프로젝트에 설치해 확인)·try(자기 키로 체험).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const verify = require('../scripts/verify.cjs') as { STEPS: { name: string; cmd: string; args: string[] }[] };
const smoke = require('../scripts/smoke-pack.cjs') as { packedFileProblems(files: string[]): string[] };

test('package.json: verify·smoke:pack·try 명령, 체험 도구는 npm 패키지에 들어가지 않는다(bin 없음, files는 dist뿐)', () => {
  assert.equal(pkg.scripts.verify, 'node scripts/verify.cjs');
  assert.equal(pkg.scripts['smoke:pack'], 'node scripts/smoke-pack.cjs');
  assert.equal(pkg.scripts.try, 'tsx scripts/try/cli.ts');
  assert.equal(pkg.bin, undefined);
  assert.deepEqual(pkg.files, ['dist', 'NOTICE', 'CHANGELOG.md', 'README.en.md', 'CHANGELOG.en.md']);
});

test('verify: CI와 같은 순서(build → lint → typecheck:test → test) + 공개 전 자동 검사 + 배포본 확인', () => {
  assert.deepEqual(verify.STEPS.map((s) => s.name), [
    'build', 'lint', 'typecheck:test', 'test', 'spec:types(생성 파일 최신)', 'kis:verify(오프라인)', 'audit:public(자동)', 'smoke:pack',
  ]);
  assert.deepEqual(verify.STEPS.find((s) => s.name === 'audit:public(자동)')!.args.slice(-1), ['--auto-only']);
});

test('smoke:pack packedFileProblems: dist·공개 문서만 허용, 소스·스크립트·테스트·spec이 들어가면 문제', () => {
  assert.deepEqual(smoke.packedFileProblems(['package.json', 'README.md', 'LICENSE', 'NOTICE', 'CHANGELOG.md', 'README.en.md', 'CHANGELOG.en.md', 'dist/index.js', 'dist/index.d.ts']), []);
  assert.deepEqual(
    smoke.packedFileProblems(['dist/index.js', 'src/index.ts', 'scripts/try/cli.ts', 'test/a.test.ts', 'spec/watch.json']),
    ['src/index.ts', 'scripts/try/cli.ts', 'test/a.test.ts', 'spec/watch.json'],
  );
});

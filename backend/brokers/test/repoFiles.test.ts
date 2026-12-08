import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// 이 패키지 저장소에 있어야 하는 파일과, 그 안의 꼭 지켜야 할 문장(라이선스·배포·사용자 안내).
const PKG = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(PKG, rel), 'utf8');

const REQUIRED = [
  'LICENSE',
  'NOTICE',
  'README.md',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  '.gitignore',
  '.gitleaks.toml',
  'eslint.config.mjs',
  'CLAUDE.md',
  'AGENTS.md',
  'spec/README.md',
  'notes/명세감시.md',
  '.github/workflows/ci.yml',
  '.github/workflows/spec-watch.yml',
  '.github/workflows/release.yml',
  '.github/dependabot.yml',
  '.github/CODEOWNERS',
  '.github/rulesets/main.json',
  '.github/rulesets/tags.json',
];

test('저장소 파일이 모두 있다', () => {
  const missing = REQUIRED.filter((f) => !fs.existsSync(path.join(PKG, f)));
  assert.deepEqual(missing, []);
});

test('AGENTS.md는 CLAUDE.md를 가리키는 심볼릭 링크다', () => {
  const p = path.join(PKG, 'AGENTS.md');
  assert.ok(fs.lstatSync(p).isSymbolicLink());
  assert.equal(fs.readlinkSync(p), 'CLAUDE.md');
});

test('LICENSE는 MIT이고 저작권 표기가 맞다', () => {
  const text = read('LICENSE');
  assert.equal(text.split('\n')[0], 'MIT License');
  assert.match(text, /Copyright \(c\) 2026 ChangWoo Lee/);
});

test('NOTICE가 MIT 대상이 아닌 증권사 자료를 적는다', () => {
  const text = read('NOTICE');
  for (const p of ['spec/snapshots', 'spec/kis-catalog.json', 'test/fixtures']) assert.ok(text.includes(p), p);
});

test('release.yml은 OIDC(id-token: write)와 --provenance로 배포한다', () => {
  const text = read('.github/workflows/release.yml');
  assert.match(text, /id-token: write/);
  assert.match(text, /--provenance/);
});

test('release.yml: npm CLI는 고정 버전, main에 있는 커밋만, 이미 배포된 버전이면 건너뛴다(첫 버전은 로컬 배포)', () => {
  const text = read('.github/workflows/release.yml');
  assert.doesNotMatch(text, /npm@latest/);
  assert.match(text, /npm install -g npm@11\.\d+\.\d+/);
  assert.match(text, /merge-base --is-ancestor/);
  assert.match(text, /already_published/);
});

test('.gitignore가 .env·문서 예제의 tokens/·cache/ 폴더를 뺀다', () => {
  const text = read('.gitignore');
  for (const p of [/^\.env$/m, /^\/tokens\/$/m, /^\/cache\/$/m]) assert.match(text, p);
});

test('README가 테스트 전용 export·키 보관·소스 조건을 안내한다', () => {
  const text = read('README.md');
  assert.ok(text.includes('테스트 전용'), '테스트 전용');
  assert.ok(text.includes('토큰 파일 옆에 두지'), '토큰 파일 옆에 두지');
  assert.ok(text.includes('@ultracat/source'), '@ultracat/source');
});

test('.gitignore가 점검 자격증명 파일·토큰 폴더를 뺀다', () => {
  const text = read('.gitignore');
  assert.match(text, /live-check\.credentials\.json/);
  assert.match(text, /\.live-check\//);
});

test('package.json이 openapi-typescript의 TypeScript peer를 프로젝트 버전으로 덮는다(단독 저장소 npm install ERESOLVE 방지)', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(PKG, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.overrides, { 'openapi-typescript': { typescript: '$typescript' } });
});

test('npm 패키지에 NOTICE·CHANGELOG가 들어가고, 배포 직전에 항상 다시 빌드한다', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(PKG, 'package.json'), 'utf8'));
  for (const f of ['dist', 'NOTICE', 'CHANGELOG.md']) assert.ok(pkg.files.includes(f), `files에 ${f}`);
  assert.equal(pkg.scripts.prepublishOnly, 'npm run build', '낡은 dist가 배포되지 않게');
});

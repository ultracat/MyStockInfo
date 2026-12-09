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

test('release.yml: OIDC 권한은 publish 잡에만 — 의존성 설치·빌드·캐시는 권한 없는 verify 잡에서', () => {
  const text = read('.github/workflows/release.yml').replace(/^\s*#.*$/gm, ''); // 설명 주석은 빼고 본다
  const [verify, rest] = text.split(/^  publish:$/m);
  assert.ok(rest, 'publish 잡');
  const publish = rest.split(/^  github-release:$/m)[0];
  assert.doesNotMatch(verify, /id-token/);
  assert.match(verify, /npm ci/);
  assert.match(publish, /needs: verify/);
  assert.match(publish, /id-token: write/);
  assert.doesNotMatch(publish, /npm ci|cache: npm|actions\/checkout|npm run /);
});

test('release.yml: 배포 전에 CHANGELOG에 그 버전 섹션이 있는지 verify 잡에서 확인한다', () => {
  const text = read('.github/workflows/release.yml').replace(/^\s*#.*$/gm, '');
  const verify = text.split(/^  publish:$/m)[0];
  assert.match(verify, /CHANGELOG\.md/);
});

test('release.yml: npm 배포가 끝나면 github-release 잡이 CHANGELOG 섹션으로 GitHub Release를 만든다 — 쓰기 권한은 이 잡에만, npm·OIDC 없음', () => {
  const text = read('.github/workflows/release.yml').replace(/^\s*#.*$/gm, '');
  const [head, release] = text.split(/^  github-release:$/m);
  assert.ok(release, 'github-release 잡');
  assert.doesNotMatch(head, /contents: write/, '다른 잡은 읽기 전용');
  assert.match(release, /needs: \[verify, publish\]/);
  assert.match(release, /contents: write/);
  assert.doesNotMatch(release, /id-token/);
  assert.doesNotMatch(release, /\bnpm\b|\bnpx\b|setup-node|cache:/);
  assert.match(release, /actions\/checkout@[0-9a-f]{40}[^\n]*\n\s+with:\n\s+persist-credentials: false/);
  assert.match(release, /^ {10}GH_TOKEN: \$\{\{ github\.token \}\}/m, '토큰은 단계 env에만');
  assert.match(release, /gh release create "\$GITHUB_REF_NAME"[^\n]*--verify-tag/, '새 태그를 만들지 않는다');
  assert.match(release, /gh release view/, '이미 있으면 건너뛴다(다시 실행해도 안전)');
  for (const m of text.matchAll(/uses: (\S+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, m[1]);
});

test('spec-watch.yml: 쓰기 토큰은 잡 전체가 아니라 PR 단계에만, checkout은 자격증명을 남기지 않는다', () => {
  const text = read('.github/workflows/spec-watch.yml');
  assert.match(text, /persist-credentials: false/);
  assert.equal(text.match(/GH_TOKEN: \$\{\{ github\.token \}\}/g)?.length, 1);
  assert.match(text, /^ {10}GH_TOKEN: /m, '단계 env(들여쓰기 10칸)에만');
});

test('spec-watch.yml: 의존성 코드를 돌리는 check 잡(읽기 전용)과 PR을 여는 open-pr 잡(쓰기)을 나눈다 — 쓰기 잡은 npm을 실행하지 않는다', () => {
  const text = read('.github/workflows/spec-watch.yml').replace(/^\s*#.*$/gm, ''); // 설명 주석은 빼고 본다
  const [head, write] = text.split(/^  open-pr:$/m);
  assert.ok(write, 'open-pr 잡');
  const check = head.slice(head.search(/^  check:$/m));
  assert.ok(check.startsWith('  check:'), 'check 잡');
  // check: 읽기 권한만, 토큰 없음, 결과는 아티팩트로
  assert.doesNotMatch(check, /: write/);
  assert.doesNotMatch(check, /GH_TOKEN|github\.token|secrets\./);
  assert.match(check, /npm ci/);
  assert.match(check, /actions\/upload-artifact@[0-9a-f]{40}/);
  // open-pr: 쓰기 권한·토큰은 여기만, 새로 checkout(자격증명 없이), 아티팩트만 받아 적용, npm·setup-node 없음
  assert.match(write, /needs: check/);
  assert.match(write, /contents: write/);
  assert.match(write, /GH_TOKEN: \$\{\{ github\.token \}\}/);
  assert.match(write, /actions\/checkout@[0-9a-f]{40}[^\n]*\n\s+with:\n\s+persist-credentials: false/);
  assert.match(write, /actions\/download-artifact@[0-9a-f]{40}/);
  assert.match(write, /git apply/);
  assert.doesNotMatch(write, /\bnpm\b|\bnpx\b|setup-node|cache:/);
  // 외부 액션은 모두 커밋 해시로 고정
  for (const m of text.matchAll(/uses: (\S+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, m[1]);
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

test('spec-watch.yml 패치 검사: 일반 파일의 생성·삭제는 통과시키고, 모드 변경·실행 권한·심볼릭 링크·이름 바꾸기는 막는다', () => {
  const text = read('.github/workflows/spec-watch.yml');
  const m = /git apply --summary "\$patch" \| grep -Ev '([^']+)'/.exec(text);
  assert.ok(m, '허용 줄을 grep -Ev로 걸러 남는 줄이 있으면 거부하는 형태');
  const allowed = new RegExp(m[1]);
  const odd = (line: string) => !allowed.test(line);
  assert.equal(odd(' create mode 100644 spec/snapshots/new-broker.json'), false);
  assert.equal(odd(' delete mode 100644 src/old/oldSpec.gen.ts'), false);
  assert.equal(odd(' mode change 100644 => 100755 spec/x.json'), true);
  assert.equal(odd(' create mode 100755 spec/run.sh'), true);
  assert.equal(odd(' create mode 120000 spec/link'), true);
  assert.equal(odd(' rename spec/{a.json => b.json} (100%)'), true);
});

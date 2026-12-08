import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 공개 전 점검(scripts/audit-public.cjs) — 개인 정보 모양·앱 낱말이 든 줄을 "판정 필요"로 내놓는다(값 판정은 사람이).
// --scan-only: 줄 검사만(npm pack·dist·gitleaks처럼 패키지 전체가 있어야 하는 검사는 건너뜀).
const SCRIPT = path.join(__dirname, '..', 'scripts', 'audit-public.cjs');

function run(dir: string) {
  const r = spawnSync(process.execPath, [SCRIPT, dir, '--scan-only'], { encoding: 'utf8' });
  return { code: r.status, lines: r.stdout.split('\n').filter((l) => l.trim()) };
}

function tmpTree(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kba-audit-'));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

test('계좌번호·긴 숫자·이메일·전화번호·앱 낱말이 든 줄을 하나씩 판정 필요로 낸다', () => {
  const dir = tmpTree({
    'src/a.ts': [
      "const acct = '123-45-678901';",
      'const n = 1234567890;',
      "const mail = 'a@b.com';",
      "const tel = '010-1234-5678';",
      `// ${'My' + 'Stock'} 화면에서 쓴다`, // 낱말을 쪼개 둔다 — publicText 테스트가 이 파일도 검사한다
      'const ok = 42;',
    ].join('\n'),
  });
  const { code, lines } = run(dir);
  const hits = lines.filter((l) => l.includes('판정 필요'));
  assert.equal(hits.length, 5, lines.join('\n'));
  for (const n of [1, 2, 3, 4, 5]) assert.ok(hits.some((l) => l.includes(`src/a.ts:${n}:`)), `줄 ${n}`);
  assert.ok(!lines.some((l) => l.includes('src/a.ts:6:')));
  assert.equal(code, 0, '판정 필요 줄만으로는 실패하지 않는다');
});

test('깨끗한 폴더는 아무것도 출력하지 않는다', () => {
  const dir = tmpTree({ 'src/a.ts': 'export const x = 1;\n', 'README.md': '# 제목\n' });
  const { code, lines } = run(dir);
  assert.deepEqual(lines, []);
  assert.equal(code, 0);
});

test('테스트 픽스처·실제 응답 기록(*-live.json)도 검사하고, 공식 명세 스냅샷만 건너뛴다', () => {
  const dir = tmpTree({
    'test/fixtures/x.json': '{ "acct": "123-45-678901" }\n',
    'spec/snapshots/toss-live.json': '{ "n": 1234567890 }\n',
    'spec/snapshots/toss.json': '{ "example": "123-45-678901" }\n',
  });
  const hits = run(dir).lines.filter((l) => l.includes('판정 필요'));
  assert.ok(hits.some((l) => l.includes('test/fixtures/x.json:1:')), hits.join('\n'));
  assert.ok(hits.some((l) => l.includes('spec/snapshots/toss-live.json:1:')), hits.join('\n'));
  assert.ok(!hits.some((l) => l.includes('spec/snapshots/toss.json')), '공식 명세 사본은 증권사 자료라 건너뜀');
});

test('--auto-only: 사람이 판정할 줄은 내지 않고 자동 검사만(배포 전·verify용)', () => {
  const dir = tmpTree({ 'src/a.ts': "export const acct = '123-45-678901';\n", 'package.json': '{"name":"x","version":"0.0.0"}\n' });
  const r = spawnSync(process.execPath, [SCRIPT, dir, '--auto-only'], { encoding: 'utf8' });
  const lines = r.stdout.split('\n').filter((l) => l.trim());
  assert.equal(lines.some((l) => l.startsWith('판정 필요')), false, r.stdout);
  assert.ok(lines.some((l) => l.startsWith('실패 dist 없음')), '자동 검사는 그대로 돈다');
  assert.equal(r.status, 1);
});

#!/usr/bin/env node
// PR 전에 한 번에 — CI(.github/workflows/ci.yml)와 같은 검사 + 공개 전 자동 검사 + 배포본 확인. `npm run verify`.
// 첫 실패에서 멈추고 무엇이 실패했는지 알려 준다. 실키·네트워크를 쓰지 않는다(gitleaks는 설치돼 있을 때만).
'use strict';
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const STEPS = [
  { name: 'build', cmd: npm, args: ['run', 'build'] },
  { name: 'lint', cmd: npm, args: ['run', 'lint'] },
  { name: 'typecheck:test', cmd: npm, args: ['run', 'typecheck:test'] },
  { name: 'test', cmd: npm, args: ['test'] },
  // CI(.github/workflows/ci.yml)와 같게: 명세 스냅샷·응답 기록에서 다시 만든 타입이 커밋된 것과 같은지, KIS 묶음 오프라인 대조.
  {
    name: 'spec:types(생성 파일 최신)',
    cmd: process.execPath,
    args: [
      '-e',
      "const {execSync:x}=require('child_process');x('npm run spec:types',{stdio:'inherit'});" +
        "x('git diff --exit-code -- src/*/*.gen.ts src/*.gen.ts',{stdio:'inherit'})",
    ],
  },
  { name: 'kis:verify(오프라인)', cmd: npm, args: ['run', 'kis:verify', '--', '--offline'] },
  { name: 'audit:public(자동)', cmd: process.execPath, args: [path.join(__dirname, 'audit-public.cjs'), '--auto-only'] },
  { name: 'smoke:pack', cmd: process.execPath, args: [path.join(__dirname, 'smoke-pack.cjs'), '--no-build'] },
];

function main() {
  const started = Date.now();
  for (const [i, step] of STEPS.entries()) {
    console.log(`\n▶ [${i + 1}/${STEPS.length}] ${step.name}`);
    const t = Date.now();
    const r = spawnSync(step.cmd, step.args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
    if (r.status !== 0) {
      console.error(`\n✖ ${step.name} 실패 — 위 출력을 보고 고친 뒤 다시: npm run verify`);
      process.exit(r.status || 1);
    }
    console.log(`✔ ${step.name} (${((Date.now() - t) / 1000).toFixed(1)}초)`);
  }
  console.log(`\n✔ 전부 통과 (${((Date.now() - started) / 1000).toFixed(1)}초) — PR을 올려도 됩니다.`);
}

if (require.main === module) main();
module.exports = { STEPS };

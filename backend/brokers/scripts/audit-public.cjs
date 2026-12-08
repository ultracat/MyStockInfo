#!/usr/bin/env node
// 공개 전 점검 — 개인 정보 모양·앱 낱말이 든 줄을 "판정 필요"로 내놓는다(값 판정은 사람이).
// 사용법: node scripts/audit-public.cjs [폴더] [--scan-only | --auto-only]
//   폴더 기본값 = 이 스크립트의 상위 폴더(패키지 루트).
//   --scan-only: 줄 검사만(npm pack·dist·gitleaks처럼 패키지 전체가 있어야 하는 검사는 건너뜀).
//   --auto-only: 자동 검사만(사람이 판정할 줄은 내지 않음) — npm run verify·배포 전 단계용.
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const args = process.argv.slice(2);
const scanOnly = args.includes('--scan-only');
const autoOnly = args.includes('--auto-only');
const folder = path.resolve(args.find((a) => !a.startsWith('--')) || path.join(__dirname, '..'));

// 종류별 정규식 — 순서대로, 한 줄은 첫 번째로 맞은 종류 하나만 내놓는다.
const CHECKS = [
  ['계좌번호', /\b\d{3}-\d{2}-\d{6}\b|\b\d{8}-\d{2}\b/],
  ['긴숫자', /\b\d{10,}\b/],
  ['이메일', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
  ['전화번호', /\b01[016789]-?\d{3,4}-?\d{4}\b/],
  ['앱낱말', /MyStock|유출|backend\/src/],
];

const TEXT_EXTENSIONS = new Set(['.ts', '.cjs', '.js', '.mjs', '.json', '.md', '.yml', '.yaml', '.toml']);
const TEXT_FILENAMES = new Set(['LICENSE', 'NOTICE']);
// 항상 건너뛸 폴더(이름 또는 폴더 기준 상대경로).
const SKIP_DIR_NAMES = new Set(['node_modules', 'dist', '.git', '.live-check']);
const SKIP_DIR_PATHS = new Set();
// 항상 건너뛸 파일(폴더 기준 상대경로).
const SKIP_FILES = new Set(['spec/kis-catalog.json', 'package-lock.json']);

// 폴더 아래 검사할 파일을 상대경로(/구분, 정렬)로 모은다.
function collectFiles(dir) {
  const found = [];
  function walk(absDir, relDir) {
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (SKIP_DIR_NAMES.has(entry.name) || SKIP_DIR_PATHS.has(rel)) continue;
        walk(path.join(absDir, entry.name), rel);
      } else if (entry.isFile()) {
        if (SKIP_FILES.has(rel)) continue;
        if (rel.endsWith('.gen.ts')) continue;
        // 공식 명세 사본(증권사 자료)은 건너뛰고, 실제 응답 기록(*-live.json — 값이 정말 없는지)은 검사한다.
        if (rel.startsWith('spec/snapshots/') && !rel.endsWith('-live.json')) continue;
        if (path.resolve(path.join(absDir, entry.name)) === __filename) continue; // 자기 자신
        if (TEXT_EXTENSIONS.has(path.extname(entry.name)) || TEXT_FILENAMES.has(entry.name)) {
          found.push(rel);
        }
      }
    }
  }
  walk(dir, '');
  return found.sort();
}

// 1) 줄 검사 — 패턴에 걸리는 줄을 "판정 필요"로 내놓는다(종료 코드에 영향 없음).
function scanLines() {
  for (const rel of collectFiles(folder)) {
    let text;
    try {
      text = fs.readFileSync(path.join(folder, rel), 'utf8');
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      for (const [kind, re] of CHECKS) {
        if (re.test(lines[i])) {
          console.log(`판정 필요 ${kind} ${rel}:${i + 1}: ${lines[i].trim().slice(0, 80)}`);
          break;
        }
      }
    }
  }
}

if (!autoOnly) scanLines();
if (scanOnly) process.exit(0);

// 2) 자동 검사 — 하나라도 실패하면 exit 1.
const failures = [];
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

// a. gitleaks — 있으면 패키지 전체, 없으면 건너뜀.
const probe = spawnSync('gitleaks', ['--version'], { encoding: 'utf8' });
if (probe.error && probe.error.code === 'ENOENT') {
  console.log('건너뜀 gitleaks 없음');
} else {
  const r = spawnSync(
    'gitleaks',
    ['dir', folder, '--config', path.join(folder, '.gitleaks.toml'), '--no-banner'],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) failures.push(`gitleaks 종료 코드 ${r.status}`);
}

// b. npm pack — 패키지에 들어가는 파일은 dist 산출물·공개 문서뿐이어야 한다.
const pack = spawnSync(npmCmd, ['pack', '--dry-run', '--json'], { cwd: folder, encoding: 'utf8' });
if (pack.status !== 0) {
  failures.push('npm pack 실행 실패');
} else {
  let files = null;
  try {
    files = JSON.parse(pack.stdout)[0].files;
  } catch {
    failures.push('npm pack 결과 파싱 실패');
  }
  if (files) {
    const allowed = new Set(['package.json', 'README.md', 'LICENSE', 'NOTICE', 'CHANGELOG.md', 'README.en.md', 'CHANGELOG.en.md']);
    for (const f of files) {
      if (!String(f.path).startsWith('dist/') && !allowed.has(f.path)) {
        failures.push(`npm pack에 ${f.path} 포함`);
      }
    }
  }
}

// c. dist 산출물 — 빌드가 주석을 벗겼는지(남은 주석은 파일마다 실패).
const distDir = path.join(folder, 'dist');
if (!fs.existsSync(distDir)) {
  failures.push('dist 없음');
} else {
  for (const rel of collectFiles(distDir)) {
    if (!rel.endsWith('.js')) continue;
    let text;
    try {
      text = fs.readFileSync(path.join(distDir, rel), 'utf8');
    } catch {
      continue;
    }
    if (text.split(/\r?\n/).some((line) => /^\s*\/\/|\/\*/.test(line))) {
      failures.push(`dist/${rel}에 주석 잔존`);
    }
  }
}

// d. package.json — 이메일 모양이 있으면 실패.
try {
  const pkgText = fs.readFileSync(path.join(folder, 'package.json'), 'utf8');
  if (CHECKS[2][1].test(pkgText)) failures.push('package.json에 이메일');
} catch {
  failures.push('package.json 읽기 실패');
}

if (failures.length > 0) {
  for (const f of failures) console.log(`실패 ${f}`);
  process.exit(1);
}
console.log('통과 자동 검사');
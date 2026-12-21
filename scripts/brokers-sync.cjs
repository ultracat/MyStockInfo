#!/usr/bin/env node
'use strict';
// backend/brokers ↔ 공개 저장소(ultracat/korea-broker-api) 동기화와 MyStock 릴리스 관문.
//
//   npm run brokers:sync-status            라이브러리 main과 같은지(같음/MyStock이 앞섬/라이브러리가 앞섬/갈라짐)
//   npm run brokers:push [-- --yes]        git subtree push → 라이브러리의 sync/mystock-<날짜> 브랜치(그다음 라이브러리에 PR)
//                                          --yes 없이는 공개될 커밋 메시지만 보여 준다(메시지도 공개 저장소로 간다)
//   npm run brokers:pull                   git subtree pull --squash ← 라이브러리 main(그다음 MyStock PR)
//   npm run brokers:release-check          릴리스 관문: ① 같음 ② 이 버전이 npm에 있음 ③ 소스 빌드 dist = 배포본 dist(바이트)
//
// 판정은 scripts/lib/brokersSync.cjs(순수 함수, backend/test/brokersSync.test.ts).
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const lib = require('./lib/brokersSync.cjs');
const { BROKERS_PREFIX, BROKERS_PACKAGE, syncState, findBaseTree, compareDist, isSubtreeConnected, classifyNpmView, gateAttempts, gateOverride } = lib;
// 시험용: 다른 원격(예: 로컬 bare 저장소)으로 판정을 돌려 볼 때만. 평소엔 쓰지 않는다.
const BROKERS_REMOTE = process.env.BROKERS_SYNC_REMOTE || lib.BROKERS_REMOTE;

const ROOT = path.join(__dirname, '..');
const REMOTE_REF = 'refs/brokers-sync/remote-main';

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', shell: process.platform === 'win32' && cmd === 'npm', ...opts });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim(), status: r.status };
}
function git(args, opts) {
  const r = run('git', args, opts);
  if (!r.ok) throw new Error(`git ${args.join(' ')} 실패: ${r.err}`);
  return r.out;
}
function fail(msg) {
  console.error(`✖ ${msg}`);
  process.exit(1);
}

const ADVICE = {
  'local-ahead': 'MyStock 쪽 변경이 라이브러리에 없습니다 → npm run brokers:push 후 라이브러리에 PR·머지',
  'remote-ahead': '라이브러리 쪽 변경이 MyStock에 없습니다 → npm run brokers:pull 후 MyStock PR·머지',
  diverged: '양쪽이 따로 바뀌었습니다 → 먼저 npm run brokers:pull(충돌 해결) 후 brokers:push',
};
const LABEL = { same: '같음', 'local-ahead': 'MyStock이 앞섬', 'remote-ahead': '라이브러리가 앞섬', diverged: '갈라짐' };

/** backend/brokers가 있었던 모든 커밋의 그 폴더 트리(최신부터). */
function localTrees() {
  const commits = git(['rev-list', 'HEAD', '--', BROKERS_PREFIX]).split('\n').filter(Boolean);
  if (commits.length === 0) return [];
  const r = run('git', ['cat-file', '--batch-check'], { input: commits.map((c) => `${c}:${BROKERS_PREFIX}`).join('\n') + '\n' });
  return r.out.split('\n').map((l) => l.split(' ')).filter((p) => p[1] === 'tree').map((p) => p[0]);
}

function status() {
  const f = run('git', ['fetch', '--quiet', '--no-tags', BROKERS_REMOTE, `+main:${REMOTE_REF}`]);
  if (!f.ok) fail(`라이브러리 저장소(${BROKERS_REMOTE})의 main을 가져오지 못했습니다: ${f.err}`);
  const local = git(['rev-parse', `HEAD:${BROKERS_PREFIX}`]);
  const remote = git(['rev-parse', `${REMOTE_REF}^{tree}`]);
  const base = findBaseTree(localTrees(), git(['log', '--format=%T', REMOTE_REF]).split('\n').filter(Boolean));
  const dirty = git(['status', '--porcelain', '--', BROKERS_PREFIX]);
  return { state: syncState(local, remote, base), dirty };
}

function printStatus({ state, dirty }) {
  console.log(`${state === 'same' ? '✔' : '✖'} ${BROKERS_PREFIX} ↔ 라이브러리 main: ${LABEL[state]}`);
  if (ADVICE[state]) console.log(`  ${ADVICE[state]}`);
  if (dirty) console.log(`  ⚠ ${BROKERS_PREFIX}에 커밋하지 않은 변경이 있습니다(비교는 HEAD 기준).`);
}

function kstDate() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }).replaceAll('-', '');
}

function push(yes) {
  // subtree로 연결(git-subtree-dir 트레일러가 든 병합 커밋 — backend/notes/검증-명세감시-테스트.md)되기 전에 push하면
  // 이 폴더를 건드린 예전 커밋 전체(메시지 포함)가 공개 저장소로 간다 — 막는다.
  const subtreeLog = git(['log', `--grep=^git-subtree-dir: ${BROKERS_PREFIX}$`, '--format=%B', 'HEAD']);
  if (!isSubtreeConnected(subtreeLog)) {
    fail(`${BROKERS_PREFIX}가 아직 subtree로 연결되지 않았습니다 — 지금 push하면 예전 이력 전체가 공개됩니다.`);
  }
  const branch = `sync/mystock-${kstDate()}`;
  printStatus(status()); // 라이브러리 main을 REMOTE_REF로 가져온다
  const split = git(['subtree', 'split', `--prefix=${BROKERS_PREFIX}`, 'HEAD'], { stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').pop();
  // 두 번째 안전장치 — 라이브러리 main에서 빨리감기로 이어지지 않는 split은 MyStock 이력이 섞인 것이다(연결이 잘못됐거나 끊김).
  if (!run('git', ['merge-base', '--is-ancestor', REMOTE_REF, split]).ok) {
    fail('보낼 이력이 라이브러리 main에서 이어지지 않습니다 — MyStock 이력이 섞였을 수 있어 보내지 않습니다(먼저 brokers:pull).');
  }
  const msgs = git(['log', '--format=--- %h%n%B', `${REMOTE_REF}..${split}`]);
  if (!msgs) {
    console.log('보낼 커밋이 없습니다(라이브러리 main에 이미 있음).');
    return;
  }
  console.log('공개 저장소로 갈 커밋 메시지 전체 — 실데이터·앱 내부 사정이 없는지 보세요:');
  console.log(msgs.split('\n').map((l) => `  ${l}`).join('\n'));
  if (!yes) {
    console.log(`\n확인했으면: npm run brokers:push -- --yes  (→ ${BROKERS_REMOTE} ${branch})`);
    return;
  }
  const r = run('git', ['subtree', 'push', `--prefix=${BROKERS_PREFIX}`, BROKERS_REMOTE, branch], { stdio: 'inherit' });
  if (r.status !== 0) fail('git subtree push 실패');
  console.log(`✔ ${branch}로 보냈습니다 — 라이브러리 저장소에서 PR을 만드세요: gh pr create -R ultracat/korea-broker-api -H ${branch}`);
}

function pull() {
  // 추적 중인 파일의 변경만 막는다(git subtree도 같은 기준) — 미추적 파일·폴더는 상관없다.
  if (git(['status', '--porcelain', '--untracked-files=no'])) fail('작업 트리가 깨끗하지 않습니다 — 커밋하거나 치운 뒤 다시 하세요.');
  const r = run('git', ['subtree', 'pull', `--prefix=${BROKERS_PREFIX}`, BROKERS_REMOTE, 'main', '--squash'], { stdio: 'inherit' });
  if (r.status !== 0) fail('git subtree pull 실패(충돌이면 해결 후 커밋)');
  console.log('✔ 라이브러리 main을 받았습니다 — npm run build && npm test 후 PR을 만드세요.');
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function releaseCheck() {
  // 우회 — 사유를 적은 BROKERS_GATE_OVERRIDE가 있을 때만(앱 긴급 릴리스 등). 사유를 남기고 통과시킨다.
  const override = gateOverride(process.env);
  if (override) {
    console.warn(`⚠ 증권사 패키지 릴리스 관문을 건너뜁니다 — 사유: ${override}`);
    console.warn('  릴리스 노트에 이 사유를 적고, 다음 릴리스 전에 관문을 통과하게 맞추세요.');
    return;
  }
  const problems = [];
  // ① 소스가 같은가 — 다르면 ②·③은 볼 필요가 없다
  const s = status();
  printStatus(s);
  if (s.state !== 'same') problems.push(ADVICE[s.state]);

  // ② 이 버전이 npm에 있는가 — 배포 직후 레지스트리 캐시를 기다리는 건 CI에서만(30초 간격 최대 10분), 로컬은 한 번
  const pkgDir = path.join(ROOT, BROKERS_PREFIX);
  const version = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8')).version;
  const spec = `${BROKERS_PACKAGE}@${version}`;
  let published = false;
  if (!problems.length) {
    const attempts = gateAttempts(process.env);
    let last = 'missing';
    for (let i = 0; i < attempts; i++) {
      const r = spawnSync('npm', ['view', spec, 'version'], { cwd: ROOT, encoding: 'utf8', shell: process.platform === 'win32' });
      last = classifyNpmView({ status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }, version);
      if (last === 'published') { published = true; break; }
      if (i + 1 < attempts) {
        if (i === 0) console.log(`  ${spec}이 아직 안 보입니다 — 30초마다 다시 확인(최대 ${Math.round((attempts * 30) / 60)}분)…`);
        sleep(30_000);
      }
    }
    if (published) console.log(`✔ ${spec}이 npm에 있습니다`);
    else if (last === 'error') problems.push(`npm 레지스트리를 확인하지 못했습니다(네트워크 등) — 잠시 뒤 다시 하세요`);
    else problems.push(`${spec}이 npm에 없습니다 → 라이브러리 저장소에서 v${version} 태그로 배포(release.yml)하거나, 버전을 배포된 것으로 맞추세요`);
  }

  // ③ 소스 빌드 dist = 배포본 dist
  if (published) {
    const b = run('npm', ['run', 'build', '--workspace', BROKERS_PACKAGE]);
    if (!b.ok) problems.push(`증권사 패키지 빌드 실패: ${b.err.slice(-500)}`);
    else {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kba-release-'));
      const p = run('npm', ['pack', spec, '--pack-destination', tmp, '--silent']);
      const tgz = p.ok ? path.join(tmp, p.out.split('\n').pop()) : null;
      if (!tgz || !fs.existsSync(tgz)) problems.push(`npm pack ${spec} 실패: ${p.err}`);
      else {
        const x = run('tar', ['-xzf', tgz, '-C', tmp]);
        if (!x.ok) problems.push(`배포본 압축 풀기 실패: ${x.err}`);
        else {
          const r = compareDist(path.join(pkgDir, 'dist'), path.join(tmp, 'package', 'dist'));
          if (r.same) console.log('✔ 소스 빌드 dist가 npm 배포본과 같습니다');
          else {
            const pub = JSON.parse(fs.readFileSync(path.join(tmp, 'package', 'package.json'), 'utf8'));
            const localTs = require(require.resolve('typescript/package.json', { paths: [pkgDir] })).version;
            const pubTs = (pub.devDependencies || {}).typescript;
            problems.push(
              `소스 빌드 dist가 배포본과 다릅니다(배포본과 다른 코드로 빌드됨) — ${r.diffs.length}개: ${r.diffs.slice(0, 10).join(', ')}` +
                `\n  TypeScript: 로컬 ${localTs} / 배포본 package.json ${pubTs} — 다르면 맞춘 뒤 다시, 같으면 소스가 배포 뒤에 바뀐 것(버전을 올려 다시 배포)`,
            );
          }
        }
      }
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }

  if (problems.length) {
    console.error('\n✖ 증권사 패키지 릴리스 관문 실패:');
    for (const p of problems) console.error(`  - ${p}`);
    console.error('  (앱만 급히 내보내야 하면: BROKERS_GATE_OVERRIDE="사유" npm run release:tag — 사유가 로그에 남는다)');
    process.exit(1);
  }
  console.log('✔ 증권사 패키지 릴리스 관문 통과');
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'status') printStatus(status());
else if (cmd === 'push') push(rest.includes('--yes'));
else if (cmd === 'pull') pull();
else if (cmd === 'release-check') releaseCheck();
else fail('사용법: node scripts/brokers-sync.cjs status | push [--yes] | pull | release-check');

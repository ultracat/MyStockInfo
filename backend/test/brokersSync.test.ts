import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// MyStock의 backend/brokers ↔ 공개 저장소(korea-broker-api) 동기화 판정(scripts/lib/brokersSync.cjs).
// 트리 해시로 비교한다 — subtree는 커밋 해시가 두 저장소에서 다르지만 같은 내용이면 트리 해시가 같다.
const sync = require(path.join(__dirname, '..', '..', 'scripts', 'lib', 'brokersSync.cjs')) as {
  BROKERS_PREFIX: string;
  BROKERS_REMOTE: string;
  syncState(local: string, remote: string, base: string | null): 'same' | 'local-ahead' | 'remote-ahead' | 'diverged';
  findBaseTree(localTrees: string[], remoteTrees: string[]): string | null;
  compareDist(localDir: string, tarballDir: string): { same: boolean; diffs: string[] };
  isSubtreeConnected(subtreeLog: string): boolean;
  classifyNpmView(r: { status: number | null; stdout: string; stderr: string }, version: string): 'published' | 'missing' | 'error';
  gateAttempts(env: Record<string, string | undefined>): number;
  gateOverride(env: Record<string, string | undefined>): string | null;
};

test('상수: subtree 경로와 공개 저장소 주소', () => {
  assert.equal(sync.BROKERS_PREFIX, 'backend/brokers');
  assert.equal(sync.BROKERS_REMOTE, 'https://github.com/ultracat/korea-broker-api.git');
});

test('syncState: 같은 트리면 same, 한쪽만 기준에서 바뀌면 그쪽이 앞섬, 둘 다 바뀌면 diverged', () => {
  assert.equal(sync.syncState('T1', 'T1', 'T0'), 'same');
  assert.equal(sync.syncState('T1', 'T1', null), 'same');
  assert.equal(sync.syncState('T1', 'T0', 'T0'), 'local-ahead');
  assert.equal(sync.syncState('T0', 'T2', 'T0'), 'remote-ahead');
  assert.equal(sync.syncState('T1', 'T2', 'T0'), 'diverged');
  assert.equal(sync.syncState('T1', 'T2', null), 'diverged', '기준을 모르면 갈라진 것으로 본다');
});

test('findBaseTree: 원격 이력(최신부터)에서 로컬이 가졌던 트리 중 가장 최근 것', () => {
  // 로컬 이력 트리 L0→L1(=원격에 보낸 것)→L2, 원격 이력(최신부터) R5→L1→L0
  assert.equal(sync.findBaseTree(['L2', 'L1', 'L0'], ['R5', 'L1', 'L0']), 'L1');
  assert.equal(sync.findBaseTree(['L2'], ['R5', 'R4']), null);
});

function tree(files: Record<string, string | Buffer>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kba-dist-'));
  for (const [rel, data] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), data);
  }
  return dir;
}

test('compareDist: 같은 두 폴더는 same', () => {
  const files = { 'index.js': 'a', 'index.d.ts': 'b', 'toss/x.js': 'c' };
  assert.deepEqual(sync.compareDist(tree(files), tree(files)), { same: true, diffs: [] });
});

test('compareDist: 1바이트 다른 파일과 한쪽에만 있는 파일을 상대 경로로', () => {
  const a = tree({ 'index.js': 'abc', 'toss/x.js': 'c', 'only-local.d.ts': 'z', 'notes.txt': 'ignored' });
  const b = tree({ 'index.js': 'abd', 'toss/x.js': 'c', 'kis/only-remote.js': 'y' });
  const r = sync.compareDist(a, b);
  assert.equal(r.same, false);
  assert.deepEqual(r.diffs.sort(), ['index.js', 'kis/only-remote.js', 'only-local.d.ts']);
});

test('isSubtreeConnected: subtree add/pull 커밋의 git-subtree-dir 줄이 있어야 연결된 것', () => {
  assert.equal(sync.isSubtreeConnected(''), false, '연결 전에 push하면 그 폴더의 예전 이력 전체가 공개 저장소로 간다');
  assert.equal(sync.isSubtreeConnected('Squashed \'backend/brokers/\' content\n\ngit-subtree-dir: backend/brokers\ngit-subtree-split: abc\n'), true);
  assert.equal(sync.isSubtreeConnected('git-subtree-dir: other/dir\n'), false);
});

test('classifyNpmView: 그 버전이 보이면 published, E404면 바로 missing, 그 밖의 실패는 error', () => {
  assert.equal(sync.classifyNpmView({ status: 0, stdout: '0.1.0\n', stderr: '' }, '0.1.0'), 'published');
  assert.equal(sync.classifyNpmView({ status: 1, stdout: '', stderr: 'npm error code E404\nnpm error 404 Not Found' }, '0.1.0'), 'missing');
  assert.equal(sync.classifyNpmView({ status: 0, stdout: '', stderr: '' }, '0.1.0'), 'missing', '버전이 없으면 출력이 빈다');
  assert.equal(sync.classifyNpmView({ status: 1, stdout: '', stderr: 'npm error code ETIMEDOUT' }, '0.1.0'), 'error');
});

test('gateAttempts: 배포 직후 캐시를 기다리는 건 CI에서만(30초 × 20), 로컬은 한 번', () => {
  assert.equal(sync.gateAttempts({ CI: 'true' }), 20);
  assert.equal(sync.gateAttempts({}), 1);
});

test('gateOverride: 사유를 적은 BROKERS_GATE_OVERRIDE만 우회로 인정', () => {
  assert.equal(sync.gateOverride({}), null);
  assert.equal(sync.gateOverride({ BROKERS_GATE_OVERRIDE: '   ' }), null);
  assert.equal(sync.gateOverride({ BROKERS_GATE_OVERRIDE: ' 긴급 핫픽스 — 라이브러리 변경 없음 ' }), '긴급 핫픽스 — 라이브러리 변경 없음');
});

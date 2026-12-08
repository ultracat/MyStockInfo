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

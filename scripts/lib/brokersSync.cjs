'use strict';
// backend/brokers ↔ 공개 저장소(korea-broker-api) 동기화 판정 — 순수 함수(git·npm을 부르지 않음).
// 비교는 **트리 해시**로 한다: subtree로 오간 커밋은 두 저장소에서 커밋 해시가 다르지만, 내용이 같으면 트리 해시가 같다.
const fs = require('node:fs');
const path = require('node:path');

const BROKERS_PREFIX = 'backend/brokers';
const BROKERS_REMOTE = 'https://github.com/ultracat/korea-broker-api.git';
const BROKERS_PACKAGE = '@ultracat/korea-broker-api';

/**
 * @param {string} local  지금 backend/brokers 트리
 * @param {string} remote 공개 저장소 main의 루트 트리
 * @param {string|null} base 마지막으로 두 쪽이 같았던 트리(findBaseTree) — 모르면 null
 * @returns {'same'|'local-ahead'|'remote-ahead'|'diverged'}
 */
function syncState(local, remote, base) {
  if (local === remote) return 'same';
  if (base == null) return 'diverged';
  if (remote === base) return 'local-ahead';
  if (local === base) return 'remote-ahead';
  return 'diverged';
}

/**
 * 원격 이력(최신부터)에서 로컬 이력에도 있었던 트리 중 가장 최근 것 = 마지막 동기화 지점.
 * @param {string[]} localTrees  backend/brokers의 과거·현재 트리들
 * @param {string[]} remoteTrees 원격 main 이력의 루트 트리(최신부터)
 */
function findBaseTree(localTrees, remoteTrees) {
  const seen = new Set(localTrees);
  for (const t of remoteTrees) if (seen.has(t)) return t;
  return null;
}

function listDist(dir) {
  const out = [];
  (function walk(abs, rel) {
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(abs, e.name), r);
      else if (e.isFile() && (r.endsWith('.js') || r.endsWith('.d.ts'))) out.push(r);
    }
  })(dir, '');
  return out;
}

/**
 * 로컬 빌드 dist와 npm 배포본(tarball을 푼 package/dist)의 `.js`·`.d.ts`를 바이트로 비교한다.
 * @returns {{ same: boolean, diffs: string[] }} diffs = 내용이 다르거나 한쪽에만 있는 파일(상대 경로)
 */
function compareDist(localDir, tarballDir) {
  const a = new Set(listDist(localDir));
  const b = new Set(listDist(tarballDir));
  const diffs = [];
  for (const rel of new Set([...a, ...b])) {
    if (!a.has(rel) || !b.has(rel)) { diffs.push(rel); continue; }
    if (!fs.readFileSync(path.join(localDir, rel)).equals(fs.readFileSync(path.join(tarballDir, rel)))) diffs.push(rel);
  }
  diffs.sort();
  return { same: diffs.length === 0, diffs };
}

module.exports = { BROKERS_PREFIX, BROKERS_REMOTE, BROKERS_PACKAGE, syncState, findBaseTree, compareDist };

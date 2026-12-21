#!/usr/bin/env node
// 배포본 확인 — `npm pack`으로 만든 tarball을 빈 임시 프로젝트에 설치해서, npm에서 받은 사람이 겪을 그대로 확인한다. `npm run smoke:pack`.
// 테스트는 소스(src)를 보므로 exports·files·.d.ts 실수는 여기서만 드러난다(같은 버전은 npm에 다시 올릴 수 없다).
//   ① 패키지에 dist·공개 문서만 있는가  ② 세 입구를 require·import로 불러지는가  ③ 깊은 경로는 막히는가  ④ .d.ts로 타입 검사가 되는가
//   (skipLibCheck 없이 @types/node와 함께 .d.ts 자체도 검사 — 문서가 TypeScript 사용자에게 @types/node를 안내한다)
// --no-build: 빌드를 건너뛴다(npm run verify가 이미 빌드했을 때).
'use strict';
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const NAME = '@ultracat/korea-broker-api';
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const ALLOWED = new Set(['package.json', 'README.md', 'LICENSE', 'NOTICE', 'CHANGELOG.md', 'README.en.md', 'CHANGELOG.en.md']);

/** 패키지에 들어가면 안 되는 파일 — dist와 공개 문서 말고는 전부. */
function packedFileProblems(files) {
  return files.filter((f) => !f.startsWith('dist/') && !ALLOWED.has(f));
}

function run(cmd, args, cwd, input) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', input, shell: process.platform === 'win32' && cmd === npm });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}

// 설치한 프로젝트 안에서 돌릴 확인 — CommonJS·ESM 둘 다, 깊은 경로 차단까지.
const CJS_CHECK = `
const lib = require('${NAME}');
const util = require('${NAME}/util');
const stores = require('${NAME}/stores');
for (const n of ['configureBrokers', 'getAdapter', 'CREDENTIAL_FIELDS', 'BrokerCredentialsMissingError', 'isBrokerApiError'])
  if (lib[n] === undefined) throw new Error('입구에 없음: ' + n);
for (const n of ['createEncryptedFileStore', 'createPlainFileStore']) {
  if (stores[n] === undefined) throw new Error('/stores에 없음: ' + n);
  if (lib[n] !== undefined) throw new Error('대표 입구에 파일 저장소가 남아 있음: ' + n);
}
for (const n of ['kstToday', 'redactText', 'fetchWithTimeout']) if (util[n] === undefined) throw new Error('/util에 없음: ' + n);
try { require('${NAME}/dist/registry'); throw new Error('깊은 경로가 열려 있음'); }
catch (e) { if (e.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw e; }
console.log('ok');
`;
const ESM_CHECK = `
import { configureBrokers, getAdapter } from '${NAME}';
import { kstToday } from '${NAME}/util';
import { createPlainFileStore } from '${NAME}/stores';
if (typeof createPlainFileStore !== 'function') throw new Error('ESM /stores 가져오기 실패');
if (typeof configureBrokers !== 'function' || typeof getAdapter !== 'function' || typeof kstToday !== 'function') throw new Error('ESM 이름 가져오기 실패');
console.log('ok');
`;
const TS_CHECK = `
import { configureBrokers, getAdapter, type BrokerAdapter, type PortfolioOverview } from '${NAME}';
import { kstToday } from '${NAME}/util';
import { createEncryptedFileStore, type EncryptedFileStoreOptions } from '${NAME}/stores';
configureBrokers({
  credentials: { get: async () => null, has: () => false },
  secretStore: () => ({ read: async () => null, write: async () => {}, remove: () => {} }),
  cacheStore: <T,>(_f: string, initial: T) => ({ read: () => initial, write: () => {} }),
});
const a: BrokerAdapter = getAdapter('kis');
const total = async (): Promise<number> => ((await a.getPortfolio('x')) satisfies PortfolioOverview).totalMarketValueKrw;
void total; void kstToday; void createEncryptedFileStore; void (null as EncryptedFileStoreOptions | null);
`;

function main() {
  const problems = [];
  const step = (msg) => console.log(`  ${msg}`);
  if (!process.argv.includes('--no-build')) {
    const b = run(npm, ['run', 'build'], ROOT);
    if (!b.ok) throw new Error(`빌드 실패:\n${b.err.slice(-1000)}`);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kba-smoke-'));
  try {
    const p = run(npm, ['pack', '--json', '--pack-destination', tmp], ROOT);
    if (!p.ok) throw new Error(`npm pack 실패:\n${p.err.slice(-1000)}`);
    const info = JSON.parse(p.out)[0];
    const bad = packedFileProblems(info.files.map((f) => f.path));
    if (bad.length) problems.push(`패키지에 들어가면 안 되는 파일: ${bad.join(', ')}`);
    else step(`✔ ① 패키지 파일 ${info.files.length}개 — dist·공개 문서뿐`);
    // JS에는 주석이 없고(removeComments), 타입 선언에는 JSDoc 설명이 남아야 한다(편집기 도움말 — 선언은 따로 빌드).
    const dtsDocs = (fs.readFileSync(path.join(ROOT, 'dist', 'types.d.ts'), 'utf8').match(/\/\*\*/g) || []).length;
    const jsDocs = (fs.readFileSync(path.join(ROOT, 'dist', 'tokenManager.js'), 'utf8').match(/\/\*\*|^\s*\/\//gm) || []).length;
    if (dtsDocs === 0) problems.push('dist/types.d.ts에 JSDoc 설명이 없다(선언 파일도 주석이 지워졌다)');
    else if (jsDocs > 0) problems.push('dist/*.js에 주석이 남아 있다(removeComments)');
    else step(`✔ ① 타입 선언에 JSDoc ${dtsDocs}개, JS에는 주석 없음`);

    const proj = path.join(tmp, 'project');
    fs.mkdirSync(proj);
    fs.writeFileSync(path.join(proj, 'package.json'), JSON.stringify({ name: 'smoke', private: true }));
    const i = run(npm, ['install', path.join(tmp, info.filename), '--no-audit', '--no-fund', '--prefer-offline'], proj);
    if (!i.ok) throw new Error(`빈 프로젝트에 설치 실패:\n${i.err.slice(-1000)}`);

    const cjs = run(process.execPath, ['-e', CJS_CHECK], proj);
    if (cjs.out !== 'ok') problems.push(`require 확인 실패: ${cjs.err.split('\n').find((l) => /Error/.test(l)) || cjs.err.slice(-300)}`);
    else step('✔ ② require — 세 입구의 주요 이름 / ③ 깊은 경로는 막힘');
    const esm = run(process.execPath, ['--input-type=module', '-e', ESM_CHECK], proj);
    if (esm.out !== 'ok') problems.push(`import(ESM) 확인 실패: ${esm.err.split('\n').find((l) => /Error/.test(l)) || esm.err.slice(-300)}`);
    else step('✔ ② import(ESM) — 이름으로 가져오기');

    fs.writeFileSync(path.join(proj, 'check.ts'), TS_CHECK);
    fs.writeFileSync(
      path.join(proj, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { module: 'Node16', moduleResolution: 'Node16', target: 'ES2022', strict: true, noEmit: true, skipLibCheck: true, types: [] }, files: ['check.ts'] }),
    );
    const tsc = require.resolve('typescript/bin/tsc', { paths: [ROOT] });
    const t = run(process.execPath, [tsc, '-p', proj], proj);
    if (!t.ok) problems.push(`.d.ts 타입 검사 실패:\n${(t.out || t.err).slice(0, 1500)}`);
    else step('✔ ④ TypeScript — .d.ts로 타입 검사(node16)');
    // 예전 해석 방식(module: commonjs의 기본 node10)은 exports의 하위 경로(/util)를 모른다 — typesVersions로 이어 준다.
    fs.writeFileSync(
      path.join(proj, 'tsconfig.node10.json'),
      JSON.stringify({ compilerOptions: { module: 'CommonJS', moduleResolution: 'node10', ignoreDeprecations: '6.0', target: 'ES2022', strict: true, noEmit: true, skipLibCheck: true, types: [] }, files: ['check.ts'] }),
    );
    const t10 = run(process.execPath, [tsc, '-p', path.join(proj, 'tsconfig.node10.json')], proj);
    if (!t10.ok) problems.push(`.d.ts 타입 검사 실패(node10 — module: commonjs 기본):\n${(t10.out || t10.err).slice(0, 1500)}`);
    else step('✔ ④ TypeScript — 예전 해석 방식(node10)에서도 세 입구의 타입');
    // skipLibCheck 없이 — .d.ts가 Node 타입(Buffer·RequestInit·URL·Response)을 쓰므로 @types/node를 둔 사용자 프로젝트를 흉내 낸다.
    // 네트워크 없이: 이 패키지의 개발 의존성 @types/node를 임시 프로젝트의 node_modules/@types/node로 링크한다.
    const typesNode = path.dirname(require.resolve('@types/node/package.json', { paths: [ROOT] }));
    fs.mkdirSync(path.join(proj, 'node_modules', '@types'), { recursive: true });
    fs.symlinkSync(typesNode, path.join(proj, 'node_modules', '@types', 'node'), process.platform === 'win32' ? 'junction' : 'dir');
    fs.writeFileSync(
      path.join(proj, 'tsconfig.libcheck.json'),
      JSON.stringify({ compilerOptions: { module: 'Node16', moduleResolution: 'Node16', target: 'ES2022', strict: true, noEmit: true, skipLibCheck: false, types: ['node'] }, files: ['check.ts'] }),
    );
    const tl = run(process.execPath, [tsc, '-p', path.join(proj, 'tsconfig.libcheck.json')], proj);
    if (!tl.ok) problems.push(`.d.ts 타입 검사 실패(skipLibCheck 없이, @types/node):\n${(tl.out || tl.err).slice(0, 1500)}`);
    else step('✔ ④ TypeScript — skipLibCheck 없이 .d.ts 자체도 검사(@types/node)');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  if (problems.length) {
    console.error('✖ 배포본 확인 실패:');
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log('✔ 배포본 확인 통과');
}

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error(`✖ ${e.message}`);
    process.exit(1);
  }
}
module.exports = { packedFileProblems };

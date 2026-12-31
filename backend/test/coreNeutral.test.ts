import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// 코어 오염 막기 — backend/src/core/index.ts에서 시작해 **값 import**(타입 전용 제외)를 따라가며, 닿는 모든 파일이
// Node·Electron·Express 없이(모바일 WebView에서) 돌 수 있는지 본다. 증권사 패키지는 대표 진입점(`@ultracat/korea-broker-api`)과
// `/util`의 소스(@ultracat/source 조건)까지 따라간다 — 노드 파일 저장소(`/stores`)는 코어에서 닿으면 안 된다.
// 노트: backend/notes/코어-분리.md. setup.ts를 import하지 않는다(소스만 읽는다).

const BACKEND = path.resolve(__dirname, '..');
const ENTRY = path.join(BACKEND, 'src/core/index.ts');
const BROKER_PKG = path.join(BACKEND, 'brokers/src');
/** 코어가 import해도 되는 패키지 → 따라갈 소스 입구. 그 밖의 패키지는 전부 실패. */
const ALLOWED_PACKAGES: Record<string, string> = {
  '@ultracat/korea-broker-api': path.join(BROKER_PKG, 'index.ts'),
  '@ultracat/korea-broker-api/util': path.join(BROKER_PKG, 'util/index.ts'),
};
const FORBIDDEN_GLOBALS: Array<[RegExp, string]> = [
  [/\bBuffer\s*\./, 'Buffer.'],
  [/\bBuffer\s*\(/, 'Buffer('],
  [/\bprocess\s*\./, 'process.'],
  [/\b__dirname\b/, '__dirname'],
  [/\b__filename\b/, '__filename'],
  // Node 타이머 — WebView의 setTimeout은 숫자를 돌려준다. `.unref()`는 던지므로 `(t as { unref?: () => void }).unref?.()`만 허용(이 정규식에 안 걸린다).
  [/\.unref\s*\(/, '.unref() (선택 호출 .unref?.()로)'],
  [/\bNodeJS\./, 'NodeJS.* 타입 (ReturnType<typeof setTimeout> 등으로)'],
  [/\bsetImmediate\b/, 'setImmediate'],
  [/\bglobal\./, 'global. (globalThis로)'],
  [/\brequire\.(main|resolve|cache)\b/, 'require.*'],
];

/** 주석을 지운다(문자열·템플릿 안의 '//'는 그대로) — 주석 속 `import ... from 'node:fs'`·`process.env` 설명이 걸리지 않게. 문자열은 남긴다(import 경로). */
function stripComments(src: string): string {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && n === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? src.length : end + 2;
    } else if (c === "'" || c === '"' || c === '`') {
      const start = i++;
      while (i < src.length && src[i] !== c) i += src[i] === '\\' ? 2 : 1;
      out += src.slice(start, ++i);
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** 값 import 지정자 — `import type`·`export type`·`import { type A, type B }`(전부 타입)는 뺀다. `import 'x'`·`import('x')`·`require('x')` 포함. */
function valueImports(code: string): string[] {
  const specs: string[] = [];
  const clauseRe = /\b(import|export)\s+(type\s+)?([^;'"]*?)\s*\bfrom\s*['"]([^'"]+)['"]/g;
  for (const m of code.matchAll(clauseRe)) {
    if (m[2]) continue;
    const clause = m[3].trim();
    const braces = /^\{([^}]*)\}$/.exec(clause);
    if (braces) {
      const items = braces[1].split(',').map((s) => s.trim()).filter(Boolean);
      if (items.length > 0 && items.every((s) => s.startsWith('type '))) continue;
    }
    specs.push(m[4]);
  }
  for (const m of code.matchAll(/\bimport\s*['"]([^'"]+)['"]/g)) specs.push(m[1]);
  for (const m of code.matchAll(/\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) specs.push(m[1]);
  return specs;
}

function resolveRelative(from: string, spec: string): string {
  const base = path.resolve(path.dirname(from), spec);
  for (const candidate of [base, `${base}.ts`, path.join(base, 'index.ts')]) {
    if (candidate.endsWith('.ts') && fs.existsSync(candidate)) return candidate;
  }
  // `.js` 확장자로 쓴 상대 import(ESM 스타일)도 .ts 소스로.
  if (base.endsWith('.js') && fs.existsSync(base.replace(/\.js$/, '.ts'))) return base.replace(/\.js$/, '.ts');
  throw new Error(`해석 못 한 import: '${spec}' (${path.relative(BACKEND, from)})`);
}

function walk(): { files: string[]; problems: string[] } {
  const seen = new Set<string>();
  const problems: string[] = [];
  const queue = [ENTRY];
  while (queue.length) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const rel = path.relative(BACKEND, file);
    const code = stripComments(fs.readFileSync(file, 'utf8'));
    for (const spec of valueImports(code)) {
      if (spec.startsWith('.')) queue.push(resolveRelative(file, spec));
      else if (spec in ALLOWED_PACKAGES) queue.push(ALLOWED_PACKAGES[spec]);
      else problems.push(`${rel}: import '${spec}'`);
    }
    for (const [re, label] of FORBIDDEN_GLOBALS) if (re.test(code)) problems.push(`${rel}: ${label} 사용`);
  }
  return { files: [...seen], problems };
}

test('코어 입구에서 닿는 파일은 Node·Electron·Express 전용 모듈과 Buffer·process·__dirname을 쓰지 않는다', () => {
  const { files, problems } = walk();
  assert.deepEqual(problems, [], `코어 오염(backend/notes/코어-분리.md 참고):\n${problems.join('\n')}`);
  // 그래프가 실제로 따라갔는지(빈 그래프로 통과하지 않게) — 라우트·db 모듈과 증권사 패키지 소스까지 닿아야 한다.
  const rels = files.map((f) => path.relative(BACKEND, f));
  for (const expected of ['src/core/routes/brokers.ts', 'src/db/holdingsStore.ts', 'brokers/src/index.ts', 'brokers/src/util/index.ts']) {
    assert.ok(rels.includes(expected), `${expected}까지 따라가야 한다`);
  }
  assert.ok(!rels.some((r) => r.startsWith('brokers/src/stores/')), '증권사 패키지의 노드 파일 저장소(/stores)는 코어에서 닿으면 안 된다');
  assert.ok(!rels.some((r) => /aiConnection|desktopSettings/.test(r)), 'AI 연결(로컬 MCP 서버)은 휴대폰 번들에 실리면 안 된다');
});

test('검사기 자체: 타입 전용 import는 빼고, 주석 속 import·process는 무시한다', () => {
  const code = stripComments(`
    import type { A } from 'node:fs';
    import { type B, type C } from 'express';
    export type { D } from 'electron';
    import { type E, f } from './f';
    import g from 'node:path'; // import x from 'cors'
    /* process.env */ const url = 'https://x/y'; // process.exit()
    export * from './h';
    const m = await import('./i');
    import './j';
  `);
  assert.deepEqual(valueImports(code).sort(), ['./f', './h', './i', './j', 'node:path'].sort());
  assert.equal(/\bprocess\s*\./.test(code), false);
  const unref = FORBIDDEN_GLOBALS.find(([, label]) => label.startsWith('.unref'))![0];
  assert.equal(unref.test('t.unref();'), true);
  assert.equal(unref.test('(t as { unref?: () => void }).unref?.();'), false, '선택 호출은 허용');
  assert.ok(code.includes("'https://x/y'"));
});

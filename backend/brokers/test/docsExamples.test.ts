// docs/usage.md의 ```ts 예시가 지금 API로 타입 검사되는가 — API가 바뀌면 문서가 틀어졌다는 걸 여기서 안다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PKG = path.join(__dirname, '..');
// 예시가 설명을 위해 쓰는 바깥 이름(앱 쪽 함수·값)
const AMBIENT = 'declare function showMessage(text: string): void;\ndeclare const url: string;\ndeclare const response: unknown;\n';

test('docs/usage.md의 TypeScript 예시가 타입 검사를 통과한다', () => {
  const md = fs.readFileSync(path.join(PKG, 'docs', 'usage.md'), 'utf8');
  const blocks = [...md.matchAll(/```ts\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.ok(blocks.length >= 5, `예시 ${blocks.length}개`);
  const dir = fs.mkdtempSync(path.join(PKG, '.docs-check-'));
  try {
    fs.writeFileSync(path.join(dir, 'ambient.d.ts'), AMBIENT);
    blocks.forEach((code, i) => fs.writeFileSync(path.join(dir, `example${i + 1}.ts`), `${code}\nexport {};\n`));
    fs.writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
      compilerOptions: {
        target: 'ES2022', module: 'Preserve', moduleResolution: 'Bundler', strict: true, noEmit: true, skipLibCheck: true,
        types: ['node'], typeRoots: [path.join(PKG, 'node_modules', '@types'), path.join(PKG, '..', '..', 'node_modules', '@types')],
        paths: { '@ultracat/korea-broker-api': [path.join(PKG, 'src', 'index.ts')], '@ultracat/korea-broker-api/util': [path.join(PKG, 'src', 'util', 'index.ts')] },
      },
      include: ['*.ts'],
    }));
    const tsc = require.resolve('typescript/bin/tsc', { paths: [PKG] });
    const r = spawnSync(process.execPath, [tsc, '-p', dir], { encoding: 'utf8' });
    assert.equal(r.status, 0, (r.stdout + r.stderr).replaceAll(dir, 'docs'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

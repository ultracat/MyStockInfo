import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// 이 폴더는 공개 라이브러리(@ultracat/korea-broker-api)로도 배포된다. 주석은 라이브러리 기준으로 쓴다 —
// 특정 앱의 파일·흐름을 가리키지 않고, 지난 사고 경위는 적지 않는다(증권사 동작의 이유는 남긴다).
const PKG = path.join(__dirname, '..');
// 쓰는 쪽(앱)의 파일·화면 이름: Settings(.tsx)·routes/·rowOwnership·write-through·frontend(KB 공식 저장소 경로 frontend/src/app/openapi-test는 출처라 허용).
const BANNED = /MyStock|backend\/src|brokerSetup|live-check\.cjs|dividendSync|유출|Settings|routes\/|rowOwnership|write-through|frontend(?!\/src\/app\/openapi-test)/;

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : /\.ts$/.test(e.name) ? [p] : [];
  });
}

test('src·test에 앱을 가리키는 표현이나 사고 이력이 없다', () => {
  const bad: string[] = [];
  for (const f of [...walk(path.join(PKG, 'src')), ...walk(path.join(PKG, 'test'))]) {
    if (f === __filename) continue;
    fs.readFileSync(f, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (BANNED.test(line)) bad.push(`${path.relative(PKG, f)}:${i + 1}`);
      });
  }
  assert.deepEqual(bad, []);
});

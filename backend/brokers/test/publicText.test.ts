import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// 이 폴더는 공개 라이브러리(@ultracat/korea-broker-api)로도 배포된다. 주석은 라이브러리 기준으로 쓴다 —
// 특정 앱의 파일·흐름을 가리키지 않고, 지난 사고 경위는 적지 않는다(증권사 동작의 이유는 남긴다).
const PKG = path.join(__dirname, '..');
// 쓰는 쪽(앱)의 파일·화면 이름: Settings(.tsx)·routes/·rowOwnership·write-through·frontend(KB 공식 저장소 경로 frontend/src/app/openapi-test는 출처라 허용).
const BANNED = /MyStock|backend\/src|brokerSetup|live-check\.cjs|dividendSync|유출|Settings|routes\/|rowOwnership|write-through|stockNameResolver|resolveStock|marketInsights|tradesStore|holdingsStore|upcomingDividends|exchangeRateResolver|sheetsSync|Google Sheets|CSV 가져오기|CSV 전용|CSV의|backend\/notes|trades\.json|PrincipalCard|calc\/xirr|프론트|\.tsx\b|백엔드|대시보드|Dashboard|Electron(?!ics)|관심종목|this app\b|이 앱|앱이 |화면 카드|수출입은행|eximbank|Google|설치본|4317|SecretJsonStore|setCredentialFields|frontend(?!\/src\/app\/openapi-test)/;

function walk(dir: string, ext = /\.ts$/): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p, ext) : ext.test(e.name) ? [p] : [];
  });
}

// 이 금지 목록을 정의하는 파일(이 테스트·공개 전 점검의 정규식)은 뺀다.
const SELF = new Set([__filename, path.join(PKG, 'scripts', 'audit-public.cjs')]);
const DOCS = /\.(ts|cjs|md)$/;

test('src·test·scripts·docs·notes·README에 앱을 가리키는 표현이나 사고 이력이 없다', () => {
  const bad: string[] = [];
  const files = [
    ...walk(path.join(PKG, 'src')), ...walk(path.join(PKG, 'test')),
    ...walk(path.join(PKG, 'scripts'), DOCS), ...walk(path.join(PKG, 'docs'), DOCS), ...walk(path.join(PKG, 'notes'), DOCS),
    path.join(PKG, 'README.md'), path.join(PKG, 'CONTRIBUTING.md'), path.join(PKG, 'CHANGELOG.md'),
    ...['README.en.md', 'CHANGELOG.en.md', 'NOTICE', 'spec/README.md', 'spec/README.en.md'].map((f) => path.join(PKG, f)).filter((f) => fs.existsSync(f)),
  ];
  for (const f of files) {
    if (SELF.has(f) || !fs.existsSync(f)) continue;
    fs.readFileSync(f, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (BANNED.test(line)) bad.push(`${path.relative(PKG, f)}:${i + 1}`);
      });
  }
  assert.deepEqual(bad, []);
});

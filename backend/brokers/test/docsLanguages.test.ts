// 문서 언어 규칙 — 기본은 한국어 원본 + 영문판(`<이름>.en.md`)을 따로 둔다. CONTRIBUTING.md·CLAUDE.md·SECURITY.md는 영어로만 관리한다.
// 원본과 영문판은 서로 맨 위에서 링크한다(한쪽만 고치고 잊지 않게).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const PKG = path.join(__dirname, '..');
const HANGUL = /[ㄱ-ㆎ가-힣]/;

function mdIn(dir: string): string[] {
  const abs = path.join(PKG, dir);
  return fs.readdirSync(abs).filter((f) => f.endsWith('.md') && !f.endsWith('.en.md')).map((f) => path.join(dir, f));
}

/** 한국어 원본(영문판을 따로 두는 문서) */
const KOREAN_DOCS = ['README.md', 'CHANGELOG.md', ...mdIn('docs'), ...mdIn('notes'), ...mdIn('spec')];
const ENGLISH_ONLY = ['CONTRIBUTING.md', 'CLAUDE.md', 'SECURITY.md'];

const head = (f: string) => fs.readFileSync(path.join(PKG, f), 'utf8').split('\n').slice(0, 12).join('\n');
const en = (f: string) => f.replace(/\.md$/, '.en.md');

test('한국어 문서마다 영문판(.en.md)이 있고, 서로 맨 위에서 링크한다', () => {
  const problems: string[] = [];
  for (const ko of KOREAN_DOCS) {
    const enFile = en(ko);
    if (!fs.existsSync(path.join(PKG, enFile))) { problems.push(`${enFile} 없음`); continue; }
    if (!head(ko).includes(`](${path.basename(enFile)})`)) problems.push(`${ko} 맨 위에 ${path.basename(enFile)} 링크 없음`);
    if (!head(enFile).includes(`](${encodeURI(path.basename(ko))})`) && !head(enFile).includes(`](${path.basename(ko)})`)) problems.push(`${enFile} 맨 위에 ${path.basename(ko)} 링크 없음`);
  }
  assert.deepEqual(problems, []);
});

test('영어로만 관리하는 문서(CONTRIBUTING.md·CLAUDE.md·SECURITY.md)는 본문에 한글이 없다(링크 주소·코드 제외)', () => {
  for (const f of ENGLISH_ONLY) {
    assert.ok(!fs.existsSync(path.join(PKG, en(f))), `${en(f)}는 두지 않는다`);
    const text = fs.readFileSync(path.join(PKG, f), 'utf8')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/`[^`]*`/g, '')
      .replace(/\]\([^)]*\)/g, ']');
    const bad = text.split('\n').filter((l) => HANGUL.test(l));
    assert.deepEqual(bad, [], f);
  }
});

test('영문판은 npm 패키지에도 들어간다(README.en.md·CHANGELOG.en.md)', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(PKG, 'package.json'), 'utf8'));
  for (const f of ['README.en.md', 'CHANGELOG.en.md']) assert.ok(pkg.files.includes(f), f);
});

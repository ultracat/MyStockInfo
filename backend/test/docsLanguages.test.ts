import './setup';
// 저장소 문서 언어 규칙 — 공개 문서는 한국어 원본 + 영문판(`<이름>.en.md`), CONTRIBUTING.md와 CLAUDE.md(루트·backend·frontend·electron·mobile)는 영어로만.
// notes/는 한국어로만 둔다(유지 부담 — 2026-12-08 결정). 원본과 영문판은 맨 위에서 서로 링크한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(__dirname, '..', '..');
const HANGUL = /[ㄱ-ㆎ가-힣]/;
const KOREAN_DOCS = [
  'README.md', 'CHANGELOG.md', 'CLA.md', 'PRIVACY.md', 'LICENSE-EXCEPTION.md', 'docs/user-manual.md',
  'mobile/CHANGELOG.md', 'docs/store/play-listing.md',
];
const ENGLISH_ONLY = ['CONTRIBUTING.md', 'CLAUDE.md', 'backend/CLAUDE.md', 'frontend/CLAUDE.md', 'electron/CLAUDE.md', 'mobile/CLAUDE.md'];

const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const head = (f: string) => read(f).split('\n').slice(0, 12).join('\n');
const en = (f: string) => f.replace(/\.md$/, '.en.md');
const links = (f: string, target: string) => head(f).includes(`](${target})`) || head(f).includes(`href="${target}"`);

test('공개 문서마다 영문판(.en.md)이 있고, 서로 맨 위에서 링크한다', () => {
  const problems: string[] = [];
  for (const ko of KOREAN_DOCS) {
    const enFile = en(ko);
    if (!fs.existsSync(path.join(ROOT, enFile))) { problems.push(`${enFile} 없음`); continue; }
    if (!links(ko, path.basename(enFile))) problems.push(`${ko} 맨 위에 ${path.basename(enFile)} 링크 없음`);
    if (!links(enFile, path.basename(ko))) problems.push(`${enFile} 맨 위에 ${path.basename(ko)} 링크 없음`);
  }
  assert.deepEqual(problems, []);
});

test('영문판 매뉴얼은 원본과 같은 그림을 같은 개수만큼 쓴다', () => {
  const imgs = (f: string) => [...read(f).matchAll(/!\[[^\]]*\]\(([^)]+)\)|<img src="([^"]+)"/g)].map((m) => m[1] ?? m[2]);
  assert.deepEqual(imgs('docs/user-manual.en.md'), imgs('docs/user-manual.md'));
  assert.deepEqual(imgs('docs/user-manual.md').filter((p) => !fs.existsSync(path.join(ROOT, 'docs', p))), []);
});

test('영어로만 관리하는 문서(CONTRIBUTING.md·CLAUDE.md 5개)는 본문에 한글이 없다(링크 주소·코드 제외)', () => {
  for (const f of ENGLISH_ONLY) {
    assert.ok(!fs.existsSync(path.join(ROOT, en(f))), `${en(f)}는 두지 않는다`);
    const text = read(f).replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '').replace(/\]\([^)]*\)/g, ']');
    assert.deepEqual(text.split('\n').filter((l) => HANGUL.test(l)), [], f);
  }
});

// 제목을 고치면 다른 문서의 `파일.md#제목` 링크가 조용히 깨진다 — GitHub 방식으로 앵커를 만들어 맞춰 본다.
test('공개 문서의 저장소 안 링크는 있는 파일·있는 제목을 가리킨다', () => {
  const anchors = (f: string) => {
    const seen = new Map<string, number>();
    return new Set(read(f).replace(/^```[\s\S]*?^```/gm, '').split('\n').filter((l) => /^#{1,6} /.test(l)).map((l) => {
      const slug = l.replace(/^#+ /, '').trim().replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').toLowerCase().replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, '').replace(/ /g, '-');
      const n = seen.get(slug) ?? 0;
      seen.set(slug, n + 1);
      return n ? `${slug}-${n}` : slug;
    }));
  };
  const broken: string[] = [];
  for (const f of KOREAN_DOCS.flatMap((ko) => [ko, en(ko)])) {
    for (const [, target] of read(f).replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '').matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(https?|mailto):/.test(target)) continue;
      const [file, hash] = target.split('#');
      const to = file ? path.join(path.dirname(f), decodeURIComponent(file)) : f;
      if (!fs.existsSync(path.join(ROOT, to))) broken.push(`${f} → ${target} (파일 없음)`);
      else if (hash && to.endsWith('.md') && !anchors(to).has(decodeURIComponent(hash))) broken.push(`${f} → ${target} (제목 없음)`);
    }
  }
  assert.deepEqual(broken, []);
});

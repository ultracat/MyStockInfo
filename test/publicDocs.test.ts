// 공개 API의 JSDoc — .d.ts로 배포되어 IDE 마우스 오버에 보이는 설명이다. 영어 사용자도 읽을 수 있게 모든 공개 이름에 JSDoc이 있고
// 첫 문단이 영어여야 한다(한국어 원문은 그 아래에 둔다 — 문서 원칙 "한국어 기본 + 영어 추가"를 JSDoc에도).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import ts from 'typescript';

const ROOT = path.join(__dirname, '..');
const ENTRIES = ['src/index.ts', 'src/util/index.ts', 'src/stores/index.ts'];

/** 공개 진입점이 내보내는 이름(네임스페이스 `toss`·`kis` 같은 묶음은 빼고)과 그 JSDoc 본문. */
export function publicDocs(): { name: string; file: string; doc: string }[] {
  const program = ts.createProgram(ENTRIES.map((e) => path.join(ROOT, e)), { strict: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const checker = program.getTypeChecker();
  const out: { name: string; file: string; doc: string }[] = [];
  const seen = new Set<ts.Symbol>();
  for (const entry of ENTRIES) {
    const mod = checker.getSymbolAtLocation(program.getSourceFile(path.join(ROOT, entry))!)!;
    for (const exp of checker.getExportsOfModule(mod)) {
      const sym = exp.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exp) : exp;
      if (sym.flags & ts.SymbolFlags.ValueModule || seen.has(sym)) continue;
      seen.add(sym);
      const decl = sym.declarations?.[0];
      if (!decl) continue;
      out.push({ name: exp.name, file: path.relative(ROOT, decl.getSourceFile().fileName), doc: ts.displayPartsToString(sym.getDocumentationComment(checker)).trim() });
    }
  }
  return out;
}

const englishFirst = (doc: string) => {
  const first = doc.split(/\n\s*\n/)[0];
  const letters = first.replace(/`[^`]*`/g, '').replace(/[^A-Za-z가-힣]/g, '');
  const latin = letters.replace(/[가-힣]/g, '').length;
  return latin >= 12 && latin / Math.max(1, letters.length) > 0.8;
};

test('공개 이름마다 JSDoc이 있고 첫 문단이 영어다(.d.ts 설명 — 영어 사용자용)', () => {
  const bad = publicDocs()
    .filter((d) => !d.doc || !englishFirst(d.doc))
    .map((d) => `${d.file} ${d.name}${d.doc ? '' : ' (JSDoc 없음)'}`);
  assert.deepEqual(bad, [], `영어 첫 문단이 없는 공개 이름 ${bad.length}개`);
});

test('docs/usage(.en).md가 공개 이름을 모두 소개한다(증권사별 함수 목록) — 새로 내보내면 목록에도 넣을 것', async () => {
  const fs = await import('node:fs');
  for (const lang of ['', '.en']) {
    const text = fs.readFileSync(path.join(ROOT, 'docs', `usage${lang}.md`), 'utf8');
    const missing = publicDocs().filter((d) => !new RegExp(`\\b${d.name}\\b`).test(text)).map((d) => d.name);
    assert.deepEqual(missing, [], `usage${lang}.md에 없는 공개 이름 ${missing.length}개`);
  }
});

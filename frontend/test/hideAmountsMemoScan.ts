import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';

// 금액 가리기 소스 검사 — "가려지는 글자를 만들어 넣어 두는 곳은 useMemo가 아니라 useAmountMemo여야 한다".
// 켜고 끌 때 화면을 다시 만들지 않고(데이터를 다시 받지 않고) 다시 그리기만 하므로, useMemo에 든 글자는 의존성이 바뀌어야 새로 만들어진다 —
// useAmountMemo(hideAmounts.ts)가 켜짐/꺼짐을 의존성에 덧붙인다.
//
// 판단(넓게 잡는다 — 필요 없는 곳에 의존성이 하나 더 붙어도 토글할 때 한 번 더 계산할 뿐이다):
//  - "가려지는 이름" = format.ts의 금액 포맷터(별칭 포함)
//  - 그 이름을 쓰는 함수(`won`, `money`, calc/·view/의 글자 만드는 함수)와, 그 함수를 쓰는 함수 — 파일을 넘어 이름 기준으로 따라간다
//  - `useMemo` 본문이 이 가운데 하나라도 쓰면 잡는다(→ `useAmountMemo`로 바꾼다)

export const MASKED_NAMES = new Set([
  'krw',
  'krw2dp',
  'krwCompact',
  'usdFmt',
  'usd4dp',
  'usdCompact',
  'qtyFmt',
  'formatMoneyIn',
  'formatKrw',
  'formatKrwValue',
  'formatSignedKrw',
  'formatDividendMeta',
  'maskAmount',
  'isHidingAmounts',
]);

const FORMAT_FILE = 'frontend/src/format.ts';

function listSources(root: string, dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const path = `${dir}/${e.name}`;
    if (e.isDirectory()) return listSources(root, path);
    return /\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts') ? [path] : [];
  });
}

interface Parsed {
  file: string;
  source: ts.SourceFile;
  /** 가져온 이름(이 파일 안에서 쓰는 이름) → { 어느 파일에서, 원래 이름 }. 타입 전용 import는 뺀다. */
  imports: Map<string, { from: string; name: string }>;
}

function resolveImport(root: string, files: Set<string>, fromFile: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('@frontend/')) base = `frontend/src/${spec.slice('@frontend/'.length)}`;
  else if (spec.startsWith('.')) base = relative(root, resolve(root, dirname(fromFile), spec)).split('\\').join('/');
  else return null;
  for (const candidate of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) if (files.has(candidate)) return candidate;
  return null;
}

function parse(root: string, files: Set<string>, file: string): Parsed {
  const source = ts.createSourceFile(file, readFileSync(join(root, file), 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const imports = new Map<string, { from: string; name: string }>();
  for (const st of source.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || st.importClause?.isTypeOnly) continue;
    const from = resolveImport(root, files, file, st.moduleSpecifier.text);
    const named = st.importClause?.namedBindings;
    if (!from || !named) continue;
    if (ts.isNamespaceImport(named)) imports.set(named.name.text, { from, name: '*' });
    else for (const el of named.elements) if (!el.isTypeOnly) imports.set(el.name.text, { from, name: (el.propertyName ?? el.name).text });
  }
  return { file, source, imports };
}

/** 값으로 쓰인 식별자 이름들(타입 자리·속성 이름은 뺀다). */
function valueIdentifiers(node: ts.Node, out = new Set<string>()): Set<string> {
  const visit = (n: ts.Node): void => {
    if (ts.isTypeNode(n)) return;
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      const isPropertyName = (ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isPropertyAssignment(p) && p.name === n) || (ts.isJsxAttribute(p) && p.name === n);
      if (!isPropertyName) out.add(n.text);
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(node);
  return out;
}

export interface MemoFinding {
  file: string;
  line: number;
  uses: string[];
}

interface Declared {
  name: string;
  body: ts.Node;
}

/** 파일 안의 함수 선언·함수 상수(이름 기준). 컴포넌트(대문자)와 useMemo 결과는 뺀다 — 컴포넌트는 스스로 다시 그리고, useMemo는 의존성으로 검사한다. */
function functionsIn(source: ts.SourceFile): Declared[] {
  const out: Declared[] = [];
  const collect = (n: ts.Node): void => {
    if (ts.isFunctionDeclaration(n) && n.name && n.body) out.push({ name: n.name.text, body: n.body });
    else if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))) {
      out.push({ name: n.name.text, body: n.initializer });
    } else if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && ts.isIdentifier(n.initializer)) {
      out.push({ name: n.name.text, body: n.initializer }); // `const signedWon = formatSignedKrw`
    }
    ts.forEachChild(n, collect);
  };
  collect(source);
  return out.filter((d) => !/^[A-Z]/.test(d.name));
}

/** 가려지는 글자를 만드는데 `useAmountMemo`가 아닌 `useMemo` 목록. */
export function memosMissingHideDep(root: string, dirs: string[]): MemoFinding[] {
  const fileList = dirs.flatMap((d) => listSources(root, d));
  const files = new Set(fileList);
  const parsed = fileList.filter((f) => f !== FORMAT_FILE).map((f) => parse(root, files, f));
  const declared = new Map(parsed.map((p) => [p.file, functionsIn(p.source)]));

  // 파일마다 "가려지는 글자를 만드는 이름" — 가져온 포맷터에서 시작해, 그것을 쓰는 함수와 그 함수를 가져다 쓰는 다른 파일로 더 늘지 않을 때까지 넓힌다.
  const tainted = new Map<string, Set<string>>(parsed.map((p) => [p.file, new Set<string>()]));
  const fromFormat = (i: { from: string; name: string }) => i.from === FORMAT_FILE && (MASKED_NAMES.has(i.name) || i.name === '*');
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of parsed) {
      const mine = tainted.get(p.file)!;
      const add = (name: string) => {
        if (!mine.has(name)) {
          mine.add(name);
          grew = true;
        }
      };
      for (const [local, i] of p.imports) if (fromFormat(i) || tainted.get(i.from)?.has(i.name)) add(local);
      if (mine.size === 0) continue;
      for (const d of declared.get(p.file)!) if (!mine.has(d.name) && [...valueIdentifiers(d.body)].some((id) => mine.has(id))) add(d.name);
    }
  }

  const findings: MemoFinding[] = [];
  for (const p of parsed) {
    const mine = tainted.get(p.file)!;
    if (mine.size === 0) continue;
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'useMemo' && n.arguments.length >= 1) {
        const uses = [...valueIdentifiers(n.arguments[0])].filter((id) => mine.has(id));
        if (uses.length > 0) {
          findings.push({ file: p.file, line: p.source.getLineAndCharacterOfPosition(n.getStart(p.source)).line + 1, uses });
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(p.source);
  }
  return findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

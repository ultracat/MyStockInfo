// 종목코드를 고친 뒤 저장할 종목명 — 매매내역·배당 기록 수정이 같이 쓴다. 테스트 frontend/test/formSaves.test.ts.

/**
 * 코드를 바꿨는데 종목명 칸이 옛 이름 그대로(또는 빈칸)면 null — 새 코드로 다시 찾아야 한다.
 * 안 그러면 새 코드에 옛 종목명이 저장된다.
 */
export function editedName(original: { symbol: string; name: string | null }, draft: { symbol: string; name: string }): string | null {
  const name = draft.name.trim();
  const symbolChanged = draft.symbol.trim().toUpperCase() !== original.symbol.toUpperCase();
  if (symbolChanged && (name === '' || name === (original.name ?? '').trim())) return null;
  return name;
}

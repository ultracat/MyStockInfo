// 여러 줄을 한 표에서 고치는 입력값 — 목록을 다시 읽어도 저장하지 않은 칸을 지우지 않는다. 테스트 frontend/test/formSaves.test.ts.

/**
 * `next`는 새로 읽은 저장값. 저장값(`saved`)과 다르게 고쳐 둔 칸은 그대로 두고 나머지만 새 저장값으로 바꾼다.
 * `done`은 방금 저장·삭제한 줄 — 늘 새 저장값을 쓴다. 목록에서 사라진 줄은 버린다.
 */
export function mergeDrafts(
  drafts: Record<string, string>,
  saved: Record<string, string>,
  next: Record<string, string>,
  done?: string
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(next).map(([key, value]) => {
      const edited = key in drafts && drafts[key] !== (saved[key] ?? '');
      return [key, edited && key !== done ? drafts[key] : value];
    })
  );
}

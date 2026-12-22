// 시트 반영이 끝났다는 신호 — 지금 **보이는** 화면이 다시 읽게(4단계 계획 작업 5). markDataChanged는 숨은 화면만 다음에 보일 때 갱신해서,
// 앱 시작·재개 때 자동 가져오기가 끝나도 보고 있던 화면은 옛 값으로 남았다(작업 4 우려 1). 훅은 useSheetApplied.ts.

const listeners = new Set<() => void>();

export function onSheetApplied(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function emitSheetApplied(): void {
  for (const l of [...listeners]) {
    try {
      l();
    } catch {
      // 한 화면의 오류가 다른 화면의 갱신을 막지 않게
    }
  }
}

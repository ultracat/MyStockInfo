// 증권사별 키 세대 — 키를 바꾸거나 지울 때마다 하나씩 는다(brokerIds.ts invalidateTokensFor). 오래 걸리는 작업이 시작할 때의 세대를 적어 두고
// 저장하기 직전에 견준다: 그사이 다른 로그인의 키로 바뀌었으면 앞부분은 옛 계좌, 뒷부분은 새 계좌의 응답이라 저장하면 섞인다.
const generations = new Map<string, number>();

export function bumpKeyGeneration(broker: string): void {
  generations.set(broker, keyGeneration(broker) + 1);
}

export function keyGeneration(broker: string): number {
  return generations.get(broker) ?? 0;
}

/** 모든 증권사를 합친 세대 — 어느 하나라도 바뀌면 달라진다. */
export function allKeysGeneration(): number {
  let sum = 0;
  for (const g of generations.values()) sum += g;
  return sum;
}

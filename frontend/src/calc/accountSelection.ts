// CSV 전용 증권사의 계좌 선택 규칙(순수 함수, 테스트: frontend/test/accountSelection.test.ts) — 매매내역(useTradesData)·보유 종목(useHoldings) 공용.
// 저장소가 바뀌어 계좌 목록을 다시 만들면 KB 연동 계좌 병합 effect가 다시 돈다. 그래서 선택을 정할 때 "사용자가 고른 선택인가"(userPicked)도
// 같이 정해야 한다 — 빼먹으면 effect가 선택을 연동 계좌로 되돌려, 방금 추가한 행이 화면에 안 보였다(2026-12-27).

import type { BrokerId } from '../types';

/** KB 병합 effect가 쓸 계좌 — 사용자가 고르지 않았으면 연동 계좌, 골랐으면 null(건드리지 않음). */
export function forcedLinkedAccount(linkedId: string, userPicked: boolean): string | null {
  return userPicked ? null : linkedId;
}

/** 가져오기 뒤 — 보던 계좌를 그대로 둔다. 저장된 행이 아직 없는 연동 계좌도 고를 수 있는 계좌라 남긴다. 사라진 계좌만 다른 계좌로 바꾼다. */
export function accountAfterImport(storedIds: string[], current: string | null, linkedId: string | null): string | null {
  if (current && (storedIds.includes(current) || current === linkedId)) return current;
  return storedIds[0] ?? linkedId;
}

/** 직접 추가 뒤 — 추가한 계좌를 보여 준다. 사용자가 고른 것과 같게 쳐서 연동 계좌로 되돌아가지 않게 한다. */
export function accountAfterAdd(
  storedIds: string[],
  added: string,
  current: string | null,
  linkedId: string | null,
  userPicked: boolean
): { accountId: string | null; userPicked: boolean } {
  if (storedIds.includes(added)) return { accountId: added, userPicked: true };
  return { accountId: accountAfterImport(storedIds, current, linkedId), userPicked };
}

/**
 * 키를 저장·삭제한 뒤 보고 있을 증권사 — 지금 증권사를 계속 쓸 수 있으면(키가 있거나 CSV 전용) 그대로, 아니면 쓸 수 있는 첫 증권사, 없으면 null.
 * `canKeep`은 키가 없어도 보여 줄 것이 있는 증권사(휴대폰의 PC 기준 보유).
 */
export function brokerAfterCredentialChange(
  brokers: { id: BrokerId; configured: boolean }[],
  current: BrokerId | null,
  canKeep: (b: BrokerId) => boolean = () => false
): BrokerId | null {
  if (current && (canKeep(current) || brokers.some((b) => b.id === current && b.configured))) return current;
  return brokers.find((b) => b.configured)?.id ?? null;
}

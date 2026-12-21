import type { BrokerId, CredentialFieldSpec, CredentialStatus } from '../../types';

// 증권사 키 입력 폼 규칙 — 데스크톱 ApiKeyCard와 모바일 설정 화면(mobile/src/pages/Settings.tsx)이 함께 쓴다.
// 문구를 바꾸면 두 화면이 같이 바뀐다(frontend/test/credentialForm.test.ts).

/** 비었거나 공백만 있는 칸의 label — 필드 순서대로. */
export function missingFieldLabels(specs: CredentialFieldSpec[], values: Record<string, string>): string[] {
  return specs.filter((f) => !values[f.key]?.trim()).map((f) => f.label);
}

export function missingFieldsMessage(labels: string[]): string {
  return `다음 항목을 입력해주세요: ${labels.join(', ')}`;
}

/** 필드에 있는 키만, 앞뒤 공백을 뗀 값으로. */
export function trimmedFields(specs: CredentialFieldSpec[], values: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of specs) out[f.key] = (values[f.key] ?? '').trim();
  return out;
}

/** 처음 열 때 고를 증권사 — 입력칸이 있고 아직 연결 안 된 첫 증권사. 늘 토스(이미 연결됨)가 떠 있어 "새 키를 넣으려면 바꿔야"
 *  했다(2026-11-18 UX 점검). 모두 연결됐거나 상태를 아직 모르면 토스. */
export function initialBroker(
  order: BrokerId[],
  specs: Record<BrokerId, CredentialFieldSpec[]>,
  status: CredentialStatus | null
): BrokerId {
  if (!status) return 'toss';
  return order.find((id) => (specs[id]?.length ?? 0) > 0 && !status[id]) ?? 'toss';
}

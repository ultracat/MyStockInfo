import type { BrokerId } from '../../types';

// 키를 저장한 뒤 "정말 연결되는지" 한 번 확인한 결과 — 데스크톱 설정과 모바일 설정이 같은 문구를 쓴다. 확인은 백엔드
// `POST /settings/credentials/:broker/verify`가 증권사에 실제 조회를 한 번 한다(core/routes/marketSettings.ts).
// 실패해도 키는 지우지 않는다 — IP 미등록·네트워크 문제일 수 있다.

export type CredentialCheck = { ok: true; accounts: number } | { ok: false; reason: string };

/** 계좌 목록 조회가 곧 연결 확인인 증권사 — 한국투자증권·DB증권은 입력한 계좌번호를 되돌려줄 뿐이고 KB는 목록이 없어 확인이 안 된다. */
export const ACCOUNT_LIST_VERIFIES: ReadonlySet<BrokerId> = new Set<BrokerId>(['toss', 'nh', 'kiwoom', 'ls']);

export async function runCredentialCheck(verify: () => Promise<{ accounts: number }>): Promise<CredentialCheck> {
  try {
    return { ok: true, accounts: (await verify()).accounts };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

export const CHECKING_TEXT = '키를 저장했습니다. 연결을 확인하는 중입니다…';

const verifiedText = (accounts: number) => `연결 확인됨 · 계좌 ${accounts}개`;

/** 저장 직후 안내 문구. */
export function checkNotice(label: string, check: CredentialCheck): string {
  return check.ok
    ? `${label} ${verifiedText(check.accounts)}`
    : `${label} 키는 저장했지만 연결을 확인하지 못했습니다. 키와 허용 IP, 인터넷 연결을 확인해 주세요.\n${check.reason}`;
}

/** 연동 상태 표·목록의 상태 글 — 확인하지 않았거나 실패했으면 "키 저장됨"까지만 말한다. */
export function credentialStateText(configured: boolean, check: CredentialCheck | undefined): string {
  if (!configured) return '미설정';
  return check?.ok ? verifiedText(check.accounts) : '키 저장됨';
}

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

/**
 * 증권사마다 "키 세대"를 센다 — 키를 저장·해제하면 올리고, 옛 세대에 시작한 결과(느린 계좌 목록 조회, 먼저 저장한 키의 확인)는 버린다.
 * 안 그러면 옛 키로 받은 성공이 늦게 와서, 틀린 새 키가 "연결 확인됨"으로 보인다. 데스크톱·모바일 설정이 같이 쓴다.
 */
export function createCheckTracker() {
  const epochs = new Map<BrokerId, number>();
  const checking = new Set<BrokerId>();
  const epochOf = (b: BrokerId) => epochs.get(b) ?? 0;
  return {
    /** 새 키를 저장했다 — 확인을 시작하고 이 확인의 세대를 돌려준다. */
    begin(b: BrokerId): number {
      epochs.set(b, epochOf(b) + 1);
      checking.add(b);
      return epochOf(b);
    },
    /** 확인이 끝났다 — 그사이 키를 다시 저장하거나 해제했으면 false(결과를 버린다). */
    finish(b: BrokerId, epoch: number): boolean {
      if (epochOf(b) !== epoch) return false;
      checking.delete(b);
      return true;
    },
    /** 키를 해제했다. */
    forget(b: BrokerId): void {
      epochs.set(b, epochOf(b) + 1);
      checking.delete(b);
    },
    /** 지금 확인 중 — 이때 계좌 목록까지 물으면 토큰을 한 번 더 받을 수 있다. */
    isChecking: (b: BrokerId) => checking.has(b),
    /** 지금 세대를 기억해 둔다 — 돌려준 함수는 그 증권사의 키가 그대로인지 답한다. */
    snapshot(): (b: BrokerId) => boolean {
      const then = new Map(epochs);
      return (b) => (then.get(b) ?? 0) === epochOf(b);
    },
  };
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

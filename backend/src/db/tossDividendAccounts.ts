import { appStore } from '../core/platform';

// 토스 배당 기록의 계좌 칸은 표시용 번호(별칭)나 API 계좌번호로 저장된다(dividendSync/toss.ts). 표시용 번호를 고치거나 지우면 다음 동기화가
// 옛 표기의 기록을 자기 것으로 알아보지 못해 한 벌을 더 쌓으므로, 계좌마다 **예전에 쓴 표기**를 기억해 둔다(2026-12-31).
// 별칭(accountLabels.json)에 넣지 않는 이유: 별칭을 지워도 남아야 하고, 별칭은 시트·휴대폰·설정 화면으로 나간다.

interface TossAccountNumbers {
  /** 마지막 동기화 때의 API 계좌번호 — 다른 토스 계정의 키로 바꾸면 같은 accountSeq가 다른 계좌라, 달라지면 기억을 버린다. */
  api?: string;
  /** 동기화가 이 계좌의 배당을 실제로 저장한 표기 — 이 표기의 기록은 이 계좌 것이 확실하다. */
  written: string[];
  /** 별칭에서 바뀌거나 지워진 번호 중 위로 확인하지 못한 것 — 잘못 적은 남의 번호일 수 있다. */
  former: string[];
}

export interface TossAccountRef {
  seq: string;
  accountNo?: string | null;
}

/** 이 파일 이름은 백업에 그대로 들어간다(데이터 폴더 전체). */
function store() {
  return appStore<Record<string, TossAccountNumbers>>('tossDividendAccounts.json', {});
}

const union = (list: string[], value: string) => (list.includes(value) ? list : [...list, value]);

/** 계좌마다 배당 기록에 쓸 표기와, 같은 계좌로 볼 표기 전부. 다른 계좌가 지금 쓰는 번호는 넣지 않는다 — 두 계좌가 한 표기를 쓰면
 *  서로의 기록을 지운다. 그래서 표시용 번호가 다른 계좌의 것과 겹치면 그 번호 대신 API 번호로 쓴다. */
export function resolveTossDividendAccounts(
  accounts: TossAccountRef[],
  labelNumbers: Map<string, string>
): Map<string, { accountId: string; aliases: Set<string> }> {
  const history = store().read();
  const current = (a: TossAccountRef) => [a.seq, a.accountNo, labelNumbers.get(a.seq)];
  return new Map(
    accounts.map((a) => {
      const others = new Set(accounts.filter((o) => o.seq !== a.seq).flatMap(current));
      const label = labelNumbers.get(a.seq);
      const ownLabel = label && (label === a.accountNo || !others.has(label)) ? label : undefined;
      const h = history[a.seq];
      const known = h && !(h.api && a.accountNo && h.api !== a.accountNo) ? [...h.written, ...h.former] : [];
      return [
        a.seq,
        {
          accountId: ownLabel || a.accountNo || a.seq,
          aliases: new Set([a.seq, a.accountNo, ownLabel, ...known.filter((n) => !others.has(n))].filter((v): v is string => !!v)),
        },
      ];
    })
  );
}

/** 동기화가 끝난 뒤 — 이 계좌의 기록이 이 표기로 저장됐음을 기억한다. */
export function rememberTossDividendAccount(account: TossAccountRef, accountId: string): void {
  const numbers = [account.accountNo, accountId].filter((n): n is string => !!n && n !== account.seq);
  const before = store().read();
  const h = before[account.seq];
  const same = h && (!account.accountNo || h.api === account.accountNo) && numbers.every((n) => h.written.includes(n));
  if (same) return;
  store().update((all) => {
    const old = all[account.seq];
    const keep = old && !(old.api && account.accountNo && old.api !== account.accountNo) ? old : { written: [], former: [] };
    const next: Record<string, TossAccountNumbers> = {};
    for (const [seq, o] of Object.entries(all)) {
      // 이제 이 계좌의 표기로 확인됐다 — 다른 계좌의 기억에서 뺀다
      next[seq] = { ...o, written: o.written.filter((n) => !numbers.includes(n)), former: o.former.filter((n) => !numbers.includes(n)) };
    }
    next[account.seq] = {
      ...keep,
      ...(account.accountNo ? { api: account.accountNo } : {}),
      written: numbers.reduce(union, keep.written),
      former: keep.former.filter((n) => !numbers.includes(n)),
    };
    return next;
  });
}

/** 별칭의 표시용 번호가 바뀌거나(`to`) 지워질 때(`to` 없음). 이 계좌의 배당이 `from`으로 저장된 것이 확실할 때만 지금 옮길 새 표기를
 *  돌려준다(다음 동기화 전에도 화면이 계좌를 맞추도록). 확실하지 않으면 null — 번호만 기억해 두고 다음 동기화가 정리한다. */
export function changeTossDisplayNumber(seq: string, from: string, to: string | undefined): string | null {
  const all = store().read();
  const h = all[seq];
  if (!h?.written.includes(from)) {
    if (Object.entries(all).some(([s, o]) => s !== seq && o.written.includes(from))) return null;
    store().update((cur) => {
      const old = cur[seq] ?? { written: [], former: [] };
      return { ...cur, [seq]: { ...old, former: union(old.former, from) } };
    });
    return null;
  }
  const taken = to !== undefined && Object.entries(all).some(([s, o]) => s !== seq && (o.api === to || o.written.includes(to)));
  const next = (taken ? undefined : to) ?? h.api ?? seq;
  if (next !== seq && !h.written.includes(next)) {
    store().update((cur) => ({ ...cur, [seq]: { ...cur[seq], written: union(cur[seq].written, next) } }));
  }
  return next;
}

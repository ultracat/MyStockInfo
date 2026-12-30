import { dividendStore, normalizeDividend, syncKey, toDividendRecord, type DividendRecord, type NewDividendInput, type SyncReplaceResult } from './dividends';

// 토스 배당 기록의 계좌 칸(`accountId`)은 사람이 읽는 번호 — 표시용 번호(별칭) > API 계좌번호 — 라서 사용자가 언제든 고치고, 두 계좌가 맞바꾸거나
// 같은 번호를 적을 수도 있다. 그래서 어느 계좌의 기록인지는 계좌 칸이 아니라 동기화가 행에 남긴 `tossAccount`로 가린다(2026-12-31).

export interface TossAccountRef {
  seq: string;
  accountNo?: string | null;
}

/** 이 계좌의 배당에 적을 번호. 표시용 번호를 다른 계좌도 쓰면(잘못 적음·맞바꾸는 중) 구분이 안 되므로 API 번호로 적는다.
 *  `taken`은 지금 키로 보이지 않는 계좌(다른 토스 계정)의 기록이 쓰는 번호 — 키를 바꾼 뒤 남은 별칭은 새 계좌의 것이 아니다. */
function numberFor(acc: TossAccountRef, accounts: TossAccountRef[], labels: Map<string, string>, taken: Set<string>): string {
  const label = labels.get(acc.seq);
  const clash =
    !label ||
    taken.has(label) ||
    accounts.some((o) => o.seq !== acc.seq && (o.seq === label || o.accountNo === label)) ||
    [...labels].some(([seq, n]) => seq !== acc.seq && n === label);
  return (clash ? undefined : label) || acc.accountNo || acc.seq;
}

const foreignNumbers = (records: DividendRecord[]) =>
  new Set(records.flatMap((r) => (r.tossAccount && !r.tossAccount.seq && r.accountId ? [r.accountId] : [])));

/** 토스 계좌 전부의 배당을 API 결과로 한 번에 교체한다. 먼저 저장된 토스 행을 많아야 한 계좌에 배정하고 나서 바꾸므로, 한 계좌의 교체가
 *  다른 계좌의 새 행을 지우거나 주인 없는 행을 남기지 않는다. 배정 순서:
 *  1. `tossAccount`가 있으면 그 계좌. 지금 키에 없는 계좌면 다른 토스 계정 것이라 건드리지 않는다.
 *  2. 없으면(이 필드 전의 기록) 계좌 칸이 API 번호·순번·표시용 번호와 맞는 계좌. 계좌 칸이 비었으면 토스 계좌가 하나뿐일 때만.
 *  3. 그래도 없으면(예전 표시용 번호) 새로 받은 행과 내용이 같은 만큼만 1:1로 그 행의 옛 기록으로 본다.
 *  토스 계좌가 하나뿐이면, 짝이 이미 있는데도 새로 받은 행과 내용이 같은 주인 없는 행은 뺀다(역시 1:1) — v1.8.0까지는 표시용 번호를 고치면
 *  옛 번호의 한 벌이 남았고, 동기화 소유라 화면에서 지울 수도 없다. 계좌가 여럿이면 어느 계좌 것인지 알 수 없어 그대로 둔다. */
export function replaceTossDividends(
  accounts: Array<TossAccountRef & { rows: NewDividendInput[] }>,
  labels: Map<string, string>
): SyncReplaceResult {
  const result: SyncReplaceResult = { added: 0, removed: 0, unchanged: 0 };
  const ownerOf = (r: DividendRecord): TossAccountRef | undefined => {
    const by = r.tossAccount;
    if (by) return accounts.find((a) => (by.accountNo && a.accountNo ? by.accountNo === a.accountNo : by.seq === a.seq));
    if (!r.accountId) return accounts.length === 1 ? accounts[0] : undefined;
    const direct = accounts.find((a) => a.accountNo === r.accountId) ?? accounts.find((a) => a.seq === r.accountId);
    if (direct) return direct;
    const labelled = accounts.filter((a) => labels.get(a.seq) === r.accountId);
    return labelled.length === 1 ? labelled[0] : undefined;
  };

  dividendStore().update((current) => {
    const kept: DividendRecord[] = [];
    const owned = new Map<string, DividendRecord[]>(accounts.map((a) => [a.seq, []]));
    const unclaimed: DividendRecord[] = [];
    for (const r of current.map(normalizeDividend)) {
      const owner = r.broker === 'toss' ? ownerOf(r) : undefined;
      if (owner) owned.get(owner.seq)!.push(r);
      else if (r.broker !== 'toss') kept.push(r);
      else if (r.tossAccount) kept.push({ ...r, tossAccount: { accountNo: r.tossAccount.accountNo } });
      else unclaimed.push(r);
    }
    const taken = foreignNumbers(kept);
    const take = (list: DividendRecord[], key: string) => {
      const i = list.findIndex((r) => syncKey(r) === key);
      return i < 0 ? undefined : list.splice(i, 1)[0];
    };

    const next: DividendRecord[] = [];
    for (const acc of accounts) {
      const accountId = numberFor(acc, accounts, labels, taken);
      const tossAccount = { seq: acc.seq, ...(acc.accountNo ? { accountNo: acc.accountNo } : {}) };
      const mine = owned.get(acc.seq)!;
      // "성공 + 0건" 응답으로는 지우지 않는다(replaceSyncedDividends와 같은 이유). 이 계좌 것이 확실한 행만 번호를 맞춘다.
      if (acc.rows.length === 0) {
        if (mine.length > 0) console.warn(`[dividends] toss 동기화가 0건이라 기존 기록 ${mine.length}건을 그대로 둡니다.`);
        next.push(...mine.map((r) => (r.tossAccount ? { ...r, accountId, tossAccount } : r)));
        result.unchanged += mine.length;
        continue;
      }
      for (const row of acc.rows) {
        const prev = take(mine, syncKey(row)) ?? take(unclaimed, syncKey(row));
        const record: DividendRecord = { ...toDividendRecord({ ...row, accountId }), tossAccount };
        if (!prev) result.added++;
        else {
          record.id = prev.id;
          if (prev.name === record.name && prev.memo === record.memo && prev.accountId === accountId) result.unchanged++;
        }
        next.push(record);
      }
      result.removed += mine.length;
      if (accounts.length === 1) for (const row of acc.rows) if (take(unclaimed, syncKey(row))) result.removed++;
    }
    return [...kept, ...unclaimed, ...next];
  });
  return result;
}

/** 토스 키를 저장하거나 지울 때(brokerIds.ts) — 새 키의 같은 순번은 다른 계좌일 수 있으므로 행에서 순번을 떼고 API 번호만 남긴다. 같은 계정이면
 *  다음 동기화가 API 번호로 다시 잇는다. 배당 파일을 못 읽어도 키 저장은 막지 않는다. */
export function detachTossDividends(): void {
  const attached = (r: DividendRecord) => !!r.tossAccount?.seq && !!r.tossAccount.accountNo;
  try {
    if (!dividendStore().read().some(attached)) return;
    dividendStore().update((current) =>
      current.map((r) => (attached(r) ? { ...r, tossAccount: { accountNo: r.tossAccount!.accountNo } } : r))
    );
  } catch (err) {
    console.warn('[dividends] 토스 배당의 계좌 순번을 떼지 못했습니다:', err instanceof Error ? err.message : err);
  }
}

/** 별칭의 표시용 번호가 바뀐 직후 — 다음 동기화 전에도 화면이 계좌를 맞추도록 동기화가 저장한 행의 번호를 다시 매긴다. */
export function relabelTossDividends(labels: Map<string, string>): void {
  const records = dividendStore().read();
  const accounts = new Map<string, TossAccountRef>();
  for (const { tossAccount: by } of records) if (by?.seq) accounts.set(by.seq, { seq: by.seq, accountNo: by.accountNo });
  const taken = foreignNumbers(records);
  const numbers = new Map([...accounts.values()].map((a) => [a.seq, numberFor(a, [...accounts.values()], labels, taken)]));
  const numberOf = (r: DividendRecord) => (r.tossAccount?.seq ? numbers.get(r.tossAccount.seq)! : r.accountId);
  if (records.every((r) => numberOf(r) === r.accountId)) return;
  dividendStore().update((current) => current.map((r) => (numberOf(r) === r.accountId ? r : { ...r, accountId: numberOf(r) })));
}

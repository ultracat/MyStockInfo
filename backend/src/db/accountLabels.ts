import { appStore } from '../core/platform';
import type { BrokerId } from '../brokerIds';
import { renameDividendAccount } from './dividends';
import { changeTossDisplayNumber } from './tossDividendAccounts';

// (broker, accountId) → 사람이 읽을 수 있는 별칭/표시용 계좌번호. CSV 전용 브로커(KB/삼성/
// 미래에셋)는 실시간 계좌 목록 API가 없어 accountId가 사용자가 CSV/수동 입력에
// 적어넣은 raw 문자열 그대로다("123-45-678901") — Dashboard.tsx/Trades.tsx/
// Dividends.tsx가 계좌를 보여줄 때 이 라벨이 있으면 같이 보여준다(관리는
// Settings.tsx 한 곳에서만, 세 화면은 읽기 전용으로 소비).
//
// `accountNumber`는 accountId가 사람이 읽는 계좌번호가 아닌 브로커(토스증권 —
// accountId가 Open API용 accountSeq라 "1" 같은 값)를 위한 표시용 계좌번호다.
// accountId 자체는 API 호출 키라 바꿀 수 없으므로 화면에 보여줄 때만 대신 쓴다.
// label/accountNumber 둘 중 하나만 있어도 되고, 둘 다 비면 엔트리를 지운다.
export interface AccountLabel {
  broker: BrokerId;
  accountId: string;
  label?: string;
  accountNumber?: string;
}

function store() {
  return appStore<AccountLabel[]>('accountLabels.json', []);
}

/** 토스의 표시용 번호가 바뀌거나 지워지면 그 번호로 저장된 배당 기록의 계좌 표기도 맞춘다(tossDividendAccounts.ts). */
function followTossNumber(broker: BrokerId, accountId: string, from: string | undefined, to: string | undefined): void {
  if (broker !== 'toss' || !from || from === to) return;
  if (store().read().some((l) => l.broker === 'toss' && l.accountId !== accountId && (l.accountNumber === from || (to && l.accountNumber === to)))) {
    changeTossDisplayNumber(accountId, from, undefined); // 두 계좌에 같은 번호가 적혀 있었다 — 기억만 하고 동기화에 맡긴다
    return;
  }
  const next = changeTossDisplayNumber(accountId, from, to);
  if (next) renameDividendAccount('toss', from, next);
}

const numberOf = (broker: BrokerId, accountId: string) =>
  store().read().find((l) => l.broker === broker && l.accountId === accountId)?.accountNumber;

export function listAccountLabels(broker?: BrokerId): AccountLabel[] {
  const all = store().read();
  return broker ? all.filter((a) => a.broker === broker) : all;
}

export function upsertAccountLabel(
  broker: BrokerId,
  accountId: string,
  fields: { label?: string; accountNumber?: string }
): AccountLabel {
  const entry: AccountLabel = { broker, accountId };
  if (fields.label) entry.label = fields.label;
  if (fields.accountNumber) entry.accountNumber = fields.accountNumber;
  const previous = numberOf(broker, accountId);
  store().update((current) => {
    const idx = current.findIndex((a) => a.broker === broker && a.accountId === accountId);
    if (idx === -1) return [...current, entry];
    const next = [...current];
    next[idx] = entry;
    return next;
  });
  followTossNumber(broker, accountId, previous, entry.accountNumber);
  return entry;
}

export function deleteAccountLabel(broker: BrokerId, accountId: string): boolean {
  let removed = false;
  const previous = numberOf(broker, accountId);
  store().update((current) => {
    const next = current.filter((a) => !(a.broker === broker && a.accountId === accountId));
    removed = next.length !== current.length;
    return next;
  });
  followTossNumber(broker, accountId, previous, undefined);
  return removed;
}

/** 폰의 Sheets 반영 전용(mobile/src/sheets/sheetImport.ts) — 별칭 전체를 시트 내용으로 바꾼다(폰은 별칭을 직접 고치지 않고 PC가 출처).
 *  label·accountNumber가 둘 다 빈 항목은 넣지 않는다(위 upsert와 같은 규칙). 데스크톱은 부르지 않는다. */
export function replaceAllAccountLabels(labels: AccountLabel[]): void {
  const next: AccountLabel[] = [];
  for (const l of labels) {
    const entry: AccountLabel = { broker: l.broker, accountId: l.accountId };
    if (l.label) entry.label = l.label;
    if (l.accountNumber) entry.accountNumber = l.accountNumber;
    if (entry.label || entry.accountNumber) next.push(entry);
  }
  store().write(next);
}

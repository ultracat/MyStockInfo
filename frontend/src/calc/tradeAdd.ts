// "매매내역 추가" 폼의 계산(순수 함수, 테스트: frontend/test/tradeAdd.test.ts).
import { findAccountLabel, formatAccountOption } from '../accountLabels';
import { BROKER_LABELS } from '../brokers';
import type { AccountLabel, BrokerId } from '../types';
import type { KnownAccount } from './knownAccounts';

/** 그 증권사에서 이미 쓰는 계좌 id — 기록에 나온 계좌(src/knownAccounts.ts) + KB 연동 계좌. */
export function knownAccountIds(broker: BrokerId, accounts: KnownAccount[], kbLinkedAccountId: string | null): string[] {
  const ids = accounts.filter((a) => a.broker === broker).map((a) => a.accountId);
  if (broker === 'kb' && kbLinkedAccountId) ids.push(kbLinkedAccountId);
  return Array.from(new Set(ids));
}

/** 숫자와 구분 기호(하이픈·공백)로만 된 계좌번호의 숫자 — 글자가 섞인 id는 null(숫자만 뽑아 비교하면 다른 계좌와 겹칠 수 있다). */
function accountDigits(id: string): string | null {
  return /^[\d\s-]+$/.test(id) ? id.replace(/\D/g, '') || null : null;
}

/** 입력한 계좌를 저장할 id로 — 표기만 다르고 숫자가 모두 같은 기존 계좌가 **딱 하나**면 그 id. 숫자가 다르거나 후보가 여럿이면 입력 그대로. */
export function resolveAccountId(typed: string, knownIds: string[]): string {
  const id = typed.trim();
  if (knownIds.includes(id)) return id;
  const digits = accountDigits(id);
  if (!digits) return id;
  const same = knownIds.filter((k) => accountDigits(k) === digits);
  return same.length === 1 ? same[0] : id;
}

/** 지금 화면의 선택 — `month`는 월간 보기일 때만, `years`는 연도 칸에서 고를 수 있는 해. */
export interface TradesView {
  broker: BrokerId | 'ALL' | null;
  accountId: string | null;
  year: number;
  month: number | null;
  years: number[];
}

export interface AddedTrade {
  broker: BrokerId;
  accountId: string;
  executedAt: string;
  /** 기존 계좌와 하나도 안 맞아 새로 생긴 계좌인지 — 번호를 잘못 적은 것을 바로 알아채게 알린다. */
  isNewAccount: boolean;
}

/** 추가 결과 안내 — 어디에 들어갔는지, 지금 목록에 안 보이면 무엇을 바꿔야 보이는지. */
export function addedTradeNotice(
  added: AddedTrade,
  view: TradesView,
  labels: AccountLabel[]
): string {
  const broker = BROKER_LABELS[added.broker];
  const account = formatAccountOption({ id: added.accountId }, findAccountLabel(labels, added.broker, added.accountId));
  const saved = `${broker} ${account} 계좌에 ${added.executedAt} 매매내역을 추가했습니다.${added.isNewAccount ? ' 이 증권사에서 처음 쓰는 계좌번호라 새 계좌로 저장했습니다.' : ''}`;

  const year = Number(added.executedAt.slice(0, 4));
  const month = Number(added.executedAt.slice(5, 7));
  if (!view.years.includes(year)) return `${saved} 지금 목록에는 보이지 않습니다 — ${year}년은 연도 칸에서 고를 수 없는 해입니다.`;

  const change: string[] = [];
  if (view.broker !== 'ALL') {
    if (view.broker !== added.broker) change.push(`증권사 ${broker}`, `계좌 ${account}`);
    else if (view.accountId !== added.accountId) change.push(`계좌 ${account}`);
  }
  if (view.year !== year) change.push(`연도 ${year}년`);
  if (view.month !== null && view.month !== month) change.push(`월 ${month}월`);
  return change.length === 0 ? saved : `${saved} 지금 목록에는 보이지 않습니다. 위에서 이렇게 고르면 보입니다: ${change.join(', ')}`;
}

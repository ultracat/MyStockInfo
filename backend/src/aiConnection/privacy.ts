import { KNOWN_BROKERS } from '../knownBrokers';
import type { BrokerId } from '../brokerIds';
import { listAccountLabels } from '../db/accountLabels';
import { listAccountTaxTypes } from '../db/accountTaxTypes';
import { listCashBalances } from '../db/cashBalances';
import { listDividends } from '../db/dividends';
import { listHoldings } from '../db/holdingsStore';
import { listTrades } from '../db/tradesStore';

// AI 연결이 밖으로 내보내는 글자와 숫자를 거르는 곳. 도구(tools.ts)는 이름·별칭을 여기로만 내보내고, 결과 전체가 마지막에 `sealOutput`을 지난다.

const HIDDEN = '(가려짐)';
const digitsOf = (s: string) => s.normalize('NFKC').replace(/\D/g, '');

interface AccountRef {
  broker: BrokerId;
  accountId: string;
}

export interface Privacy {
  /** 계좌 표시 이름 — 별칭 또는 "증권사 계좌 N". 계좌번호·내부 id는 절대 아니다. */
  accountName(broker: BrokerId, accountId: string | null): string;
  /** 종목명처럼 사용자가 적었을 수도 있는 글. */
  text(raw: string): string;
  /** 종목코드 — 코드 모양이 아니면 null. */
  symbol(raw: string): string | null;
  /** 결과 마지막 검사. */
  hasAccountNumber(s: string): boolean;
}

/** 별칭에 계좌번호(또는 그 일부)·이메일·경로로 보이는 것이 있으면 쓰지 않는다. 연도(ISA 2026)는 괜찮다. */
export function isSafeAlias(alias: string, accountDigits: readonly string[]): boolean {
  const s = alias.normalize('NFKC');
  if (/[@\\/]/.test(s)) return false;
  const digits = digitsOf(s);
  if (digits.length < 4) return true;
  if (!/^(19|20)\d\d$/.test(digits)) return false;
  return !accountDigits.some((d) => d.startsWith(digits) || d.endsWith(digits));
}

function cleanText(raw: string): string {
  const s = raw.normalize('NFKC').replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return s
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, HIDDEN)
    .replace(/(?:[A-Za-z]:\\|\/(?:Users|home)\/)\S*/g, HIDDEN)
    .replace(/\d(?:[-.]?\d){7,}/g, HIDDEN)
    .slice(0, 60);
}

export function loadPrivacy(): Privacy {
  const labels = listAccountLabels();
  const refs: AccountRef[] = [...listHoldings(), ...listTrades(), ...listCashBalances(), ...listAccountTaxTypes(), ...labels];
  const raw = new Set<string>();
  for (const r of refs) raw.add(r.accountId);
  for (const d of listDividends()) {
    if (d.accountId) raw.add(d.accountId);
    if (d.tossAccount?.accountNo) raw.add(d.tossAccount.accountNo);
  }
  for (const l of labels) if (l.accountNumber) raw.add(l.accountNumber);
  const accountDigits = [...new Set([...raw].map(digitsOf).filter((d) => d.length >= 6))];
  const longDigits = accountDigits.filter((d) => d.length >= 8);

  const names = new Map<string, string>();
  for (const b of KNOWN_BROKERS) {
    const ids = [...new Set(refs.filter((r) => r.broker === b.id).map((r) => r.accountId))].sort();
    const own = ids.map((id, i) => {
      const alias = labels.find((l) => l.broker === b.id && l.accountId === id)?.label;
      const usable = alias && isSafeAlias(alias, accountDigits) ? cleanText(alias) : '';
      return usable ? `${b.displayName} ${usable}` : `${b.displayName} 계좌 ${i + 1}`;
    });
    // 별칭이 같은 계좌는 번호를 붙인다 — 이름으로 묶는 곳(보유·배분)에서 한 계좌로 합쳐지지 않게
    ids.forEach((id, i) => {
      const same = own.filter((n) => n === own[i]).length > 1;
      names.set(`${b.id}|${id}`, same ? `${own[i]} (${own.slice(0, i + 1).filter((n) => n === own[i]).length})` : own[i]);
    });
  }
  const hasAccountNumber = (s: string) => {
    const d = digitsOf(s);
    return d.length >= 8 && longDigits.some((n) => d.includes(n));
  };

  return {
    accountName(broker, accountId) {
      const display = KNOWN_BROKERS.find((b) => b.id === broker)?.displayName ?? '기타';
      return (accountId !== null && names.get(`${broker}|${accountId}`)) || `${display} 계좌`;
    },
    text: (s) => (hasAccountNumber(s) ? HIDDEN : cleanText(s)),
    symbol: (s) => (/^[A-Za-z0-9.\-_]{1,20}$/.test(s) && !/^[\d.\-_]{8,}$/.test(s) && !hasAccountNumber(s) ? s : null),
    hasAccountNumber,
  };
}

/** 비중만 보내기에서 나갈 수 있는 숫자 — 정수 수익률과 연도·종목 수뿐이다(몫은 숫자가 아니라 구간 글자, coarse.ts). 다른 숫자가 섞이면 결과를 통째로 버린다. */
const WEIGHTS_ONLY_NUMBER = /^(?:returnPercent|year|stockCount)$/;
const BAND = /^(?:없음|5% 미만|-?\d+~-?\d+%)$/;

/**
 * 도구 결과가 나가기 직전의 마지막 검사(서버에서 강제) — 도구를 고치다 금액 칸을 잘못 넣어도 여기서 멈춘다.
 * - 비중만 보내기: 허용한 이름의 정수 말고는 모두 거부. 구간 칸에는 구간만.
 * - 두 방식 모두: 아는 계좌번호가 든 글자를 가린다(날짜·시각은 뺀다).
 */
export function sealOutput(value: unknown, privacy: Privacy, weightsOnly: boolean, key = ''): unknown {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    if (weightsOnly && !(WEIGHTS_ONLY_NUMBER.test(key) && Number.isInteger(value))) throw new Error(`비중만 보내기에서 나갈 수 없는 숫자: ${key}`);
    return value;
  }
  if (typeof value === 'string' && key.endsWith('Band') && !BAND.test(value)) throw new Error(`구간이 아닌 값: ${key}`);
  if (typeof value === 'string') return !/^\d{4}-\d\d-\d\d(?:T[\d:.]+Z)?$/.test(value) && privacy.hasAccountNumber(value) ? HIDDEN : value;
  if (Array.isArray(value)) return value.map((v) => sealOutput(v, privacy, weightsOnly, key));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, sealOutput(v, privacy, weightsOnly, k)]));
  }
  return value;
}

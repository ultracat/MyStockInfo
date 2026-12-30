import { useCallback, useMemo, useRef, useState } from 'react';
import { api } from '../../api';
import { accountLabelKey } from '../../accountLabels';
import { API_BROKER_IDS, BROKER_ORDER } from '../../brokers';
import { mergeDrafts } from '../../calc/drafts';
import type { KnownAccount } from '../../calc/knownAccounts';
import { loadLocalAccounts } from '../../knownAccounts';
import { ACCOUNT_LIST_VERIFIES, createCheckTracker, type CredentialCheck } from './credentialCheck';
import type { AccountTaxType, AccountTaxTypeEntry, BrokerAccount, BrokerId, CredentialStatus } from '../../types';

/**
 * 설정 화면이 아는 계좌 목록 — "계좌 별칭 · 세금 유형" 카드와 "증권사 연동 상태"(NH 계좌 표시)가 함께 쓴다.
 *
 * (broker, accountId) → 별칭 + 세금 유형(ISA/연금저축/IRP 등). 관리는 여기서만
 * 하고 Dashboard.tsx/Trades.tsx/Dividends.tsx(별칭)/RealizedGains.tsx(세금
 * 유형)는 표시/계산할 때 읽기만 한다. "알려진 계좌" 목록은 이미 라벨/세금
 * 유형이 붙은 계좌 + holdings-store/trades-store/배당 기록에 실제로 나온
 * accountId(CSV 전용 브로커) + 실시간 계좌 목록(API 브로커, 자격증명이 설정된
 * 경우만) 전부의 합집합이다 — 데이터가 없어도 라벨/세금 유형만 미리 등록해둘
 * 수 있고, 반대로 라벨이 없어도 실제 데이터/계좌가 있으면 목록에 뜬다.
 * **API 브로커(토스/KIS)도 포함한다** — 계좌번호 자체는 이미 읽을 수 있는 값이라
 * 별칭은 잘 안 쓰지만, 세금 유형(ISA 등)은 API 브로커 계좌에도 똑같이 필요하다
 * (API 증권사에도 ISA 계좌가 있다 — backend/notes/계좌-별칭-세금유형.md의 "계좌별 세금 유형" 절 참고).
 */
export function useSettingsAccounts() {
  const [knownAccounts, setKnownAccounts] = useState<KnownAccount[]>([]);
  // API 브로커의 실시간 계좌 목록(모의투자 포함) — "증권사 연동 상태"의 계좌 정보 칸과 별칭 표의 모의투자 표시용.
  const [apiAccounts, setApiAccounts] = useState<Partial<Record<BrokerId, BrokerAccount[]>>>({});
  // 증권사별 연결 확인 결과 — 키를 저장한 뒤의 확인(Settings.tsx)과, 계좌 목록 조회(그 자체가 실제 조회인 증권사만)가 채운다.
  const [checks, setChecks] = useState<Partial<Record<BrokerId, CredentialCheck>>>({});
  const [tracker] = useState(createCheckTracker);
  const dropCheck = useCallback((b: BrokerId) => setChecks(({ [b]: _old, ...rest }) => rest), []);
  /** 새 키를 저장한 직후 — 옛 확인 결과를 지워 확인이 끝날 때까지 "키 저장됨"으로 보인다. `finishCheck`에 넘길 세대를 돌려준다. */
  const beginCheck = useCallback(
    (b: BrokerId) => {
      dropCheck(b);
      return tracker.begin(b);
    },
    [tracker, dropCheck]
  );
  /** 확인 결과를 적는다 — 그사이 키를 다시 저장하거나 해제했으면 버리고 false. */
  const finishCheck = useCallback(
    (b: BrokerId, epoch: number, check: CredentialCheck) => {
      if (!tracker.finish(b, epoch)) return false;
      setChecks((prev) => ({ ...prev, [b]: check }));
      return true;
    },
    [tracker]
  );
  /** 연결을 해제했다 — 진행 중이던 확인·조회 결과도 버린다. */
  const forgetCheck = useCallback(
    (b: BrokerId) => {
      tracker.forget(b);
      dropCheck(b);
    },
    [tracker, dropCheck]
  );
  const [labelDrafts, setLabelDrafts] = useState<Record<string, string>>({});
  // 표시용 계좌번호 — accountId가 사람이 읽는 번호가 아닌 브로커(토스증권의
  // accountSeq "1")만 입력칸을 보여준다(ACCOUNT_NUMBER_EDITABLE_BROKERS).
  const [numberDrafts, setNumberDrafts] = useState<Record<string, string>>({});
  const [taxTypes, setTaxTypes] = useState<AccountTaxTypeEntry[]>([]);
  const [loading, setLoading] = useState(true);

  // 마지막으로 읽은 저장값 — 입력칸이 이것과 다르면 아직 저장하지 않은 것이다.
  const savedDrafts = useRef<{ labels: Record<string, string>; numbers: Record<string, string> }>({ labels: {}, numbers: {} });

  // 조회 순번 — 느린 옛 조회가 늦게 끝나 더 새 조회의 결과를 덮지 않게.
  const started = useRef(0);
  const committed = useRef(0);

  /** `done`은 방금 저장·삭제한 계좌 — 다른 계좌의 저장하지 않은 입력은 그대로 둔다(예전엔 하나를 저장하면 모두 지워졌다).
   *  `skip`은 방금 연결 확인에 실패한 증권사 — 곧바로 다시 물으면 토큰만 한 번 더 받는다(한국투자증권 1분에 한 번, NH는 발급마다 알림). */
  const refreshAccounts = useCallback(async (done?: string, skip?: BrokerId) => {
    const order = ++started.current;
    const sameKey = tracker.snapshot();
    const credStatus = await api.getCredentialStatus().catch(() => ({}) as CredentialStatus);
    const [{ labels, taxTypes: taxTypeEntries, accounts: localAccounts }, listed] = await Promise.all([
      loadLocalAccounts(),
      Promise.all(
        API_BROKER_IDS.filter((b) => credStatus[b] && b !== skip && !tracker.isChecking(b)).map((b) =>
          api
            .listAccounts(b, { includePaper: true })
            .then((accounts) => ({ broker: b, check: { ok: true, accounts: accounts.length } as CredentialCheck, accounts, accountIds: new Set(accounts.map((a) => a.id)) }))
            .catch((e) => ({
              broker: b,
              check: { ok: false, reason: (e as Error).message } as CredentialCheck,
              accounts: [] as BrokerAccount[],
              accountIds: new Set<string>(),
            }))
        )
      ),
    ]);

    if (order < committed.current) return;
    committed.current = order;
    // 조회하는 사이 키를 다시 저장하거나 해제한 증권사의 결과는 옛 키의 것이다 — 버린다(그 저장이 끝나면 다시 조회한다).
    const perApiBroker = listed.filter((p) => sameKey(p.broker));
    setApiAccounts(Object.fromEntries(perApiBroker.map((p) => [p.broker, p.accounts])));
    const verified = perApiBroker.filter((p) => ACCOUNT_LIST_VERIFIES.has(p.broker)).map((p) => [p.broker, p.check]);
    setChecks((prev) => ({ ...prev, ...Object.fromEntries(verified) }));
    const known = new Map<string, KnownAccount>();
    for (const { broker: b, accountIds } of perApiBroker) {
      for (const accountId of accountIds) known.set(accountLabelKey(b, accountId), { broker: b, accountId });
    }
    for (const a of localAccounts) known.set(accountLabelKey(a.broker, a.accountId), a);

    const list = Array.from(known.values()).sort(
      (a, b) => BROKER_ORDER.indexOf(a.broker) - BROKER_ORDER.indexOf(b.broker) || a.accountId.localeCompare(b.accountId)
    );
    setKnownAccounts(list);
    setTaxTypes(taxTypeEntries);

    const drafts: Record<string, string> = {};
    const nextNumberDrafts: Record<string, string> = {};
    for (const a of list) {
      const key = accountLabelKey(a.broker, a.accountId);
      const entry = labels.find((l) => l.broker === a.broker && l.accountId === a.accountId);
      drafts[key] = entry?.label ?? '';
      nextNumberDrafts[key] = entry?.accountNumber ?? '';
    }
    const before = savedDrafts.current;
    savedDrafts.current = { labels: drafts, numbers: nextNumberDrafts };
    setLabelDrafts((cur) => mergeDrafts(cur, before.labels, drafts, done));
    setNumberDrafts((cur) => mergeDrafts(cur, before.numbers, nextNumberDrafts, done));
    setLoading(false);
  }, [tracker]);

  const taxTypeByAccount = useMemo(() => {
    const m = new Map<string, AccountTaxType>();
    for (const t of taxTypes) m.set(accountLabelKey(t.broker, t.accountId), t.taxType);
    return m;
  }, [taxTypes]);

  const taxTypeFor = useCallback(
    (b: BrokerId, accountId: string): AccountTaxType => taxTypeByAccount.get(accountLabelKey(b, accountId)) ?? 'GENERAL',
    [taxTypeByAccount]
  );

  // 모의투자 계좌는 세금 계산(실현손익)에 들어가지 않아 세금 유형이 의미 없다.
  const isPaperAccount = useCallback(
    (b: BrokerId, accountId: string) => apiAccounts[b]?.some((x) => x.id === accountId && x.paper) ?? false,
    [apiAccounts]
  );

  return {
    knownAccounts,
    apiAccounts,
    checks,
    beginCheck,
    finishCheck,
    forgetCheck,
    labelDrafts,
    setLabelDrafts,
    numberDrafts,
    setNumberDrafts,
    setTaxTypes,
    loading,
    refreshAccounts,
    taxTypeFor,
    isPaperAccount,
  };
}

export type SettingsAccounts = ReturnType<typeof useSettingsAccounts>;

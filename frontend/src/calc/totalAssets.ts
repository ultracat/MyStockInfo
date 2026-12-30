import { BROKER_LABELS } from '../brokers';
import { lastLiveText } from '../lastLive';
import {
  resolveCash as resolveCashOf,
  summarizeCash as summarizeCashOf,
  type AccountCash as AccountCashOf,
  type CashSummary as CashSummaryOf,
  type TotalAssets as TotalAssetsOf,
} from '../../../backend/src/shared/netWorth';
import type { BrokerId, ManualAsset, ManualAssetKind } from '../types';

// 총자산 = 주식 평가금액 + 증권사 예수금 + 직접 입력 자산 − 대출 — 순수 함수, 테스트 frontend/test/totalAssets.test.ts.
//
// 계산(예수금 채우기·합계·순자산 기록에 남길 총자산)과 그 규칙은 `backend/src/shared/netWorth.ts` — 백엔드의 하루 한 번 자동 기록과 같은 코드다.
// 여기에는 화면 문구(`cashNotes` — 모르는 금액은 어느 증권사가 빠졌는지 알린다)와 직접 입력 자산 편집만 둔다.
export { liveCashOf, MAX_LAST_CASH_AGE_MS, MAX_LAST_KIWOOM_USD_AGE_MS, snapshotOf, snapshotTotal, totalAssets } from '../../../backend/src/shared/netWorth';
export type AccountCash = AccountCashOf<BrokerId>;
export type CashSummary = CashSummaryOf<BrokerId>;
export type TotalAssets = TotalAssetsOf<BrokerId>;
export const resolveCash = resolveCashOf<BrokerId>;
export const summarizeCash = summarizeCashOf<BrokerId>;

const names = (brokers: BrokerId[]) => brokers.map((b) => BROKER_LABELS[b]).join('·');

/** 예수금 합계에서 빠진 것·마지막으로 받은 값을 쓴 것을 알리는 문구. `krwOnly`면 달러 이야기는 뺀다(리밸런싱). */
export function cashNotes(c: CashSummary, opts: { krwOnly?: boolean; usdUnconverted?: boolean } = {}, now: number = Date.now()): string[] {
  const notes: string[] = [];
  if (c.krwUnknown.length) notes.push(`예수금을 받지 못해 일부 또는 전부 빠졌습니다: ${names(c.krwUnknown)}`);
  if (c.unsupported.length) notes.push(`예수금을 알 수 없어 뺐습니다: ${names(c.unsupported)}`);
  if (!opts.krwOnly && c.usdUnknown.length) notes.push(`달러 예수금을 알 수 없어 뺐습니다: ${names(c.usdUnknown)}`);
  if (!opts.krwOnly && opts.usdUnconverted) notes.push('환율이 없어 달러 예수금을 뺐습니다.');
  const stale: Partial<Record<BrokerId, string>> = { ...c.staleKrw };
  if (!opts.krwOnly) {
    for (const [b, at] of Object.entries(c.staleUsd) as [BrokerId, string][]) if (!stale[b] || at < stale[b]) stale[b] = at;
  }
  for (const [b, at] of Object.entries(stale) as [BrokerId, string][]) notes.push(`${BROKER_LABELS[b]} 예수금 — ${lastLiveText(at, now)}`);
  return notes;
}

export const MANUAL_ASSET_LABELS: Record<ManualAssetKind, string> = {
  DEPOSIT: '예금·적금',
  CASH: '현금',
  REAL_ESTATE: '부동산',
  OTHER: '기타 자산',
  LOAN: '대출',
};

export interface ManualAssetDraft {
  id: string | null;
  name: string;
  kind: ManualAssetKind;
  amount: string;
}

/** 입력칸 → 새 목록. 틀리면 `error`. 금액이 바뀌었거나 새 항목이면 기준일을 오늘로 한다. */
export function applyManualAssetDraft(list: ManualAsset[], d: ManualAssetDraft, today: string, newId: string): { list: ManualAsset[] } | { error: string } {
  const name = d.name.trim();
  if (!name || name.length > 50) return { error: '이름을 50자 이내로 입력하세요.' };
  const text = d.amount.replace(/[,\s]/g, '');
  const amountKrw = Math.round(Number(text));
  if (!text || !Number.isFinite(amountKrw) || amountKrw < 0 || amountKrw > 1e13) return { error: '금액을 0 이상의 숫자로 입력하세요. 대출도 빼기 기호 없이 적습니다.' };
  const prev = list.find((a) => a.id === d.id);
  const next: ManualAsset = { id: prev?.id ?? newId, name, kind: d.kind, amountKrw, updatedOn: prev && prev.amountKrw === amountKrw ? prev.updatedOn : today };
  return { list: prev ? list.map((a) => (a === prev ? next : a)) : [...list, next] };
}

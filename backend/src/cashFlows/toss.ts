import { fetchTossCashFlows, type TossAccountCashFlowsBase } from '../../brokers/src/toss/tossCashFlows';
import { listAccountLabels } from '../db/accountLabels';

export interface TossAccountCashFlows extends TossAccountCashFlowsBase {
  label: string | null;
}

/** 모든 토스 계좌의 입출금 요약(토스 API, 1시간 캐시)에 내 계좌 별칭을 붙인다 — 별칭은 앱 저장소(accountLabels)라 증권사 모듈은 모른다. */
export async function getTossCashFlows(opts: { forceRefresh?: boolean } = {}): Promise<TossAccountCashFlows[]> {
  const flows = await fetchTossCashFlows(opts);
  const labels = listAccountLabels('toss');
  return flows.map((f) => ({ ...f, label: labels.find((l) => l.accountId === f.accountSeq)?.label ?? null }));
}

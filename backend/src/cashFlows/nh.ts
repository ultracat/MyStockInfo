import { fetchNhCashFlows, type NhAccountCashFlowsBase } from '../../brokers/src/nh/nhCashFlows';
import type { FetchOpts } from '../../brokers/src/types';
import { listAccountLabels } from '../db/accountLabels';

export interface NhAccountCashFlows extends NhAccountCashFlowsBase {
  label: string | null;
}

/** 실전 계좌별 원금 요약(NH API, 1시간 캐시)에 내 계좌 별칭을 붙인다 — 별칭은 앱 저장소(accountLabels)라 증권사 모듈은 모른다. */
export async function getNhCashFlows(opts: FetchOpts = {}): Promise<NhAccountCashFlows[]> {
  const flows = await fetchNhCashFlows(opts);
  const labels = listAccountLabels().filter((l) => l.broker === 'nh');
  return flows.map((f) => ({ ...f, label: labels.find((l) => l.accountId === f.accountNo)?.label ?? null }));
}

import { API_BROKER_IDS } from '../brokers';
import type { BrokerId } from '../types';

export type HoldingsRefreshTarget = 'accounts' | 'portfolio' | 'none';

/**
 * 보유 화면 새로고침·다시 보기가 무엇을 다시 받을지.
 * - 계좌가 있으면(전체 계좌 포함) 보유.
 * - API 증권사인데 계좌가 없으면 계좌 목록부터 — 처음 열 때 계좌 목록 조회가 실패하면(허용 IP 밖, 일시 장애 등) 계좌가 null로 남는다.
 *   예전엔 이때 아무것도 하지 않아 원인이 풀린 뒤에도 앱을 다시 켜기 전까지 오류 문구가 남았다.
 * - CSV 전용 증권사에 계좌가 없으면 넣어 둔 기록이 없는 것이라 할 일이 없다.
 */
export function holdingsRefreshTarget(broker: BrokerId | null, accountId: string | null): HoldingsRefreshTarget {
  if (!broker) return 'none';
  if (accountId) return 'portfolio';
  return API_BROKER_IDS.includes(broker) ? 'accounts' : 'none';
}

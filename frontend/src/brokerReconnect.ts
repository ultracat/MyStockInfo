import { api } from './api';
import { resetAllHoldingsCache } from './allHoldings';
import { reconnectWith } from './brokerSession';
import { markDataChanged } from './pageActivity';
import type { BrokerId } from './types';

// "다시 연결" — brokerSession.ts `reconnectWith`(순서·중복 막기·실패 표시, 테스트됨)에 api를 붙인 것만 여기 둔다
// (brokerSession.ts는 테스트에서 불러오므로 api를 import하지 않는다).
// 백엔드 POST /accounts/:broker/reconnect(메모리 토큰·캐시·밀려남을 푼다) → 성공한 것만 표시를 지우고 모든 계좌 보유 캐시를 비운 뒤
// 보이는 화면은 reconnected 신호로(useOnReconnected), 숨겨진 화면은 markDataChanged로 다음에 보일 때 다시 받는다.
/** `only`면 그 증권사만(배너 줄의 버튼), 없으면 밀려난 증권사 모두(창 포커스). */
export async function reconnectRevoked(only?: BrokerId): Promise<void> {
  const any = await reconnectWith((b) => api.reconnectBroker(b), only, resetAllHoldingsCache);
  if (any) markDataChanged();
}

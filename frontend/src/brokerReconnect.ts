import { api } from './api';
import { resetAllHoldingsCache } from './allHoldings';
import { clearRevoked, revokedBrokers } from './brokerSession';
import { markDataChanged } from './pageActivity';

// "다시 연결" — brokerSession.ts에서 api를 쓰는 부분만 떼어 둔 것(그쪽은 테스트에서 불러오므로 api를 import하지 않는다).
// 밀려난 증권사마다 백엔드 POST /accounts/:broker/reconnect(메모리 토큰·캐시·밀려남을 푼다) → 성공한 것만 표시를 지우고,
// 모든 계좌 보유 캐시를 비운 뒤 다른 화면이 다시 보일 때 새로 받게 한다. 실패한 증권사는 배너에 그대로 남는다.
let running: Promise<void> | null = null;

export function reconnectRevoked(): Promise<void> {
  // 버튼과 창 포커스가 겹쳐도 한 번만.
  running ??= (async () => {
    try {
      for (const b of revokedBrokers()) {
        try {
          await api.reconnectBroker(b);
          clearRevoked(b);
        } catch {
          // 남겨 둔다 — 다음 버튼·포커스 때 다시.
        }
      }
      resetAllHoldingsCache();
      markDataChanged();
    } finally {
      running = null;
    }
  })();
  return running;
}

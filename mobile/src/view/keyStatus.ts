import type { BrokerId } from '@frontend/types';

// 키 있는 증권사 조회(useKeyedBrokers)의 상태 전이 — 대시보드·보유·배당 화면의 바깥이 같이 쓴다. React 없이 테스트하려고 순수 함수로 뺐다.
// 규칙: 첫 조회 실패는 "키 없음"이 아니라 failed(키가 있는 사용자에게 설정 안내가 뜨면 안 된다), 다시 볼 때 조회가 실패하면 이전 값을 둔다.

export interface KeyInfo {
  /** `keyedBrokers` 결과 — API 증권사(configured) + KB 키가 있으면 KB + 시트에서 받은 증권사(`sheetBrokerIds`). */
  keyed: BrokerId[];
  /** KB 키 여부(`getKbLinkStatus().configured`) — `/accounts`는 KB를 늘 configured로 주므로 따로 본다. */
  kbKey: boolean;
}

export interface KeyStatus {
  /** null = 아직 모름(첫 조회 중 또는 실패). */
  value: KeyInfo | null;
  failed: boolean;
}

export type KeyStatusEvent =
  | { type: 'retry' }
  | { type: 'loaded'; value: KeyInfo }
  | { type: 'loadFailed' }
  | { type: 'resumed'; value: KeyInfo }
  | { type: 'resumeFailed' };

export const INITIAL_KEY_STATUS: KeyStatus = { value: null, failed: false };

export function keyStatusReducer(state: KeyStatus, event: KeyStatusEvent): KeyStatus {
  switch (event.type) {
    case 'retry':
      return { ...state, failed: false };
    case 'loaded':
    case 'resumed':
      return { value: event.value, failed: false };
    case 'loadFailed':
      return { ...state, failed: true };
    case 'resumeFailed':
      return state;
  }
}

/** 화면 바깥이 무엇을 보일지 — 값이 있으면 안쪽(ready), 없으면 불러오는 중 또는 오류 + 다시 시도. */
export function keyGate(state: KeyStatus): 'loading' | 'failed' | 'ready' {
  if (state.value !== null) return 'ready';
  return state.failed ? 'failed' : 'loading';
}

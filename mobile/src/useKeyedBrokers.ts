import { useCallback, useEffect, useReducer } from 'react';
import { api } from '@frontend/api';
import { holdingsFallbackFor } from '@frontend/allHoldings';
import { getKbLinkStatus } from '@frontend/kbSync';
import { RESUME_REFRESH_MS, useResumeRefresh } from '@frontend/pageActivity';
import type { BrokerId } from '@frontend/types';
import { useSheetApplied } from './useSheetApplied';
import { keyedBrokers, sheetBrokerIds } from './view/holdings';
import { INITIAL_KEY_STATUS, keyStatusReducer, type KeyInfo } from './view/keyStatus';

// 키 있는 증권사 — 대시보드·보유·배당 화면의 바깥이 같이 쓴다. `/accounts`(listBrokers)는 CSV 전용(KB 포함)을 늘 configured로 주므로
// KB 키는 `getKbLinkStatus`로 따로 본다. 마운트 때 한 번 + 다시 볼 때(useResumeRefresh — 간격·dataChanged, 설정에서 키를 넣고 돌아오는 경우).
// 상태 전이(첫 조회 실패 = failed, 다시 볼 때 실패 = 이전 값 유지)는 view/keyStatus.ts.
// 시트에서 받은 증권사(키 없는 API 증권사의 PC 행, 로컬 행이 있는 CSV 전용)도 "보여 줄 증권사"에 넣는다 — 시트 반영 뒤 다시 읽는다(4단계 작업 5).

/** 앱 첫 탭 고르기(App.tsx)도 같은 판단을 쓴다. */
export function fetchKeyInfo(): Promise<KeyInfo> {
  return Promise.all([
    api.listBrokers(),
    getKbLinkStatus(),
    api.listHoldingsStore().catch(() => []), // 로컬 저장소 읽기 실패는 "시트 증권사 없음"으로(키 있는 증권사는 그대로 보인다)
  ]).then(([brokers, kb, stored]) => {
    const sheet = sheetBrokerIds(brokers, [...new Set(stored.map((r) => r.broker))], (b) => holdingsFallbackFor(b, 'no-key') !== null);
    return { keyed: keyedBrokers(brokers, kb.configured, sheet), kbKey: kb.configured };
  });
}

export interface KeyedBrokersState {
  /** null = 아직 모름(첫 조회 중 또는 실패). */
  keyed: BrokerId[] | null;
  kbKey: boolean | null;
  failed: boolean;
  retry: () => void;
}

export function useKeyedBrokers(): KeyedBrokersState {
  const [state, dispatch] = useReducer(keyStatusReducer, INITIAL_KEY_STATUS);

  const load = useCallback(() => {
    dispatch({ type: 'retry' });
    fetchKeyInfo()
      .then((value) => dispatch({ type: 'loaded', value }))
      .catch(() => dispatch({ type: 'loadFailed' })); // "키 없음"으로 보지 않는다 — 키가 있는 사용자에게 설정 안내가 뜨면 안 된다
  }, []);
  useEffect(load, [load]);

  useResumeRefresh(
    () =>
      fetchKeyInfo()
        .then((value) => dispatch({ type: 'resumed', value }))
        .catch(() => dispatch({ type: 'resumeFailed' })),
    RESUME_REFRESH_MS,
  );

  useSheetApplied(() =>
    void fetchKeyInfo()
      .then((value) => dispatch({ type: 'resumed', value }))
      .catch(() => dispatch({ type: 'resumeFailed' })),
  );

  return { keyed: state.value?.keyed ?? null, kbKey: state.value?.kbKey ?? null, failed: state.failed, retry: load };
}

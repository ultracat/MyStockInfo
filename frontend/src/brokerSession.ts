import { useSyncExternalStore } from 'react';
import { API_BROKER_IDS } from './brokers';
import type { BrokerId } from './types';

// 증권사 연결 "다른 기기에 밀려남" 상태(지금은 토스만 — 백엔드 brokerSetup.ts tokenRevocation).
// 같은 키로 다른 기기·PC가 토큰을 새로 받으면 백엔드가 재발급하지 않고 409 `code: 'BROKER_TOKEN_REVOKED'`로 알린다.
// api.ts `request()`가 그 응답을 보면 markRevoked → App.tsx의 RevokedBanner가 문구와 "다시 연결"을 보여 준다.
// 다시 연결(brokerReconnect.ts)은 버튼을 누를 때와 창이 포커스를 받을 때만 — 자동으로 부르면 다른 기기와 서로 밀어낸다.
// 이 모듈은 api를 import하지 않는다(api.ts가 window를 읽어 테스트에서 못 불러온다, frontend/test/brokerSession.test.ts).

/** 409 + `code: 'BROKER_TOKEN_REVOKED'` + 알려진 API 증권사 id일 때만 그 id — 다른 이유의 409는 null. */
export function parseRevoked(status: number, body: unknown): BrokerId | null {
  if (status !== 409 || typeof body !== 'object' || body === null) return null;
  const { code, broker } = body as { code?: unknown; broker?: unknown };
  if (code !== 'BROKER_TOKEN_REVOKED' || typeof broker !== 'string') return null;
  return API_BROKER_IDS.find((id) => id === broker) ?? null;
}

let revoked: BrokerId[] = [];
const listeners = new Set<() => void>();

function set(next: BrokerId[]): void {
  revoked = next;
  for (const l of listeners) l();
}

export function markRevoked(b: BrokerId): void {
  if (!revoked.includes(b)) set([...revoked, b]);
}

export function clearRevoked(b: BrokerId): void {
  if (revoked.includes(b)) set(revoked.filter((id) => id !== b));
}

/** 지금 밀려난 증권사들 — 바뀔 때마다 새 배열이라 useSyncExternalStore 스냅샷으로 그대로 쓴다. */
export function revokedBrokers(): BrokerId[] {
  return revoked;
}

export function subscribeRevoked(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useRevokedBrokers(): BrokerId[] {
  return useSyncExternalStore(subscribeRevoked, revokedBrokers);
}

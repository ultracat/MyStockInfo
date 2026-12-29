import { useEffect, useRef, useSyncExternalStore } from 'react';
import { API_BROKER_IDS } from './brokers';
import type { BrokerId } from './types';

// 증권사 연결 "다른 기기에 밀려남" 상태(지금은 토스만 — 백엔드 brokerSetup.ts tokenRevocation).
// 같은 키로 다른 기기·PC가 토큰을 새로 받으면 백엔드가 재발급하지 않고 409 `code: 'BROKER_TOKEN_REVOKED'`로 알린다.
// api.ts `request()`가 그 응답을 보면 markRevoked → App.tsx의 RevokedBanner가 문구와 "다시 연결"을 보여 준다.
// 다시 연결은 버튼을 누를 때와 창이 포커스를 받을 때만(brokerReconnect.ts) — 자동으로 부르면 다른 기기와 서로 밀어낸다.
// 이 모듈은 api를 import하지 않는다(api.ts가 window를 읽어 테스트에서 못 불러온다, frontend/test/brokerSession.test.ts).
// 그래서 다시 연결의 순서·중복 막기는 `reconnectWith`(호출 함수를 받는다)에 두고, api를 붙이는 건 brokerReconnect.ts가 한다.

/** 409 + `code: 'BROKER_TOKEN_REVOKED'` + 알려진 API 증권사 id일 때만 그 id — 다른 이유의 409는 null. */
export function parseRevoked(status: number, body: unknown): BrokerId | null {
  if (status !== 409 || typeof body !== 'object' || body === null) return null;
  const { code, broker } = body as { code?: unknown; broker?: unknown };
  if (code !== 'BROKER_TOKEN_REVOKED' || typeof broker !== 'string') return null;
  return API_BROKER_IDS.find((id) => id === broker) ?? null;
}

let revoked: BrokerId[] = [];
let failed: BrokerId[] = [];
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

// 늦게 온 409 걸러내기 — 다시 연결이 끝나기 전에 보낸 요청이 그 뒤에 409로 돌아오면 배너가 다시 떴다. 요청은 보낼 때
// `revocationClock()`을 적어 두고, 그 값이 그 증권사를 마지막으로 푼 시점보다 앞이면 표시하지 않는다.
// 시각(ms) 대신 순번을 쓴다 — 같은 밀리초 안에 보낸 요청과 푼 시점이 섞여도 순서가 분명하다.
let clock = 0;
const clearedAt = new Map<BrokerId, number>();

/** 지금 순번 — 요청을 보내기 직전에 적어 두고 `markRevoked(b, sentAt)`에 넘긴다. */
export function revocationClock(): number {
  return clock;
}

/** `sentAt`(그 요청을 보낸 때의 `revocationClock()`)이 마지막으로 푼 뒤가 아니면 무시한다. 생략하면 항상 표시. */
export function markRevoked(b: BrokerId, sentAt?: number): void {
  if (sentAt !== undefined && sentAt < (clearedAt.get(b) ?? 0)) return;
  if (revoked.includes(b)) return;
  revoked = [...revoked, b];
  emit();
}

/** 표시를 지운다(다시 연결 성공·키 저장·삭제). 표시가 없었어도 "푼 시점"은 남긴다 — 그 전에 보낸 요청의 409를 거르려고. */
export function clearRevoked(b: BrokerId): void {
  clearedAt.set(b, ++clock);
  let changed = false;
  if (revoked.includes(b)) {
    revoked = revoked.filter((id) => id !== b);
    changed = true;
  }
  if (failed.includes(b)) {
    failed = failed.filter((id) => id !== b);
    changed = true;
  }
  if (changed) emit();
}

/** 지금 밀려난 증권사들 — 바뀔 때마다 새 배열이라 useSyncExternalStore 스냅샷으로 그대로 쓴다. */
export function revokedBrokers(): BrokerId[] {
  return revoked;
}

/** 마지막 다시 연결이 실패한 증권사들(배너의 "다시 연결하지 못했습니다") — 다음 시도를 시작하면 빠진다. */
export function reconnectFailedBrokers(): BrokerId[] {
  return failed;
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

export function useReconnectFailedBrokers(): BrokerId[] {
  return useSyncExternalStore(subscribeRevoked, reconnectFailedBrokers);
}

// ---- 키가 바뀜 ------------------------------------------------------------------------------------------------------------

/** 키를 저장(`configured`)·삭제한 증권사. `broker: null`은 백업 복원 — 어느 증권사든 바뀌었을 수 있다. */
export type CredentialChange = { broker: BrokerId | null; configured: boolean };
const credentialListeners = new Set<(c: CredentialChange) => void>();

/** 메모리에 든 그 증권사의 값(다른 계좌의 것일 수 있다)을 버릴 때 — allHoldings.ts의 캐시, overviewStore.ts의 앞서 받은 보유. */
export function subscribeCredentialChange(fn: (c: CredentialChange) => void): () => void {
  credentialListeners.add(fn);
  return () => {
    credentialListeners.delete(fn);
  };
}

export function credentialsChanged(c: CredentialChange): void {
  if (c.broker) clearRevoked(c.broker);
  for (const l of credentialListeners) l(c);
}

// ---- 다시 연결 ------------------------------------------------------------------------------------------------------------

const reconnectedListeners = new Set<(b: BrokerId) => void>();

/** 다시 연결에 성공한 증권사마다 한 번 — 지금 보이는 화면이 그 자리에서 다시 받는다(useOnReconnected). */
export function subscribeReconnected(fn: (b: BrokerId) => void): () => void {
  reconnectedListeners.add(fn);
  return () => {
    reconnectedListeners.delete(fn);
  };
}

/**
 * 다시 연결이 성공하면 `fn`을 부른다. 숨겨진 화면은 `markDataChanged()`로 다음에 보일 때 갱신하므로, 보이는 화면만 쓰면 된다 —
 * `markDataChanged()`는 지금 보이는 화면을 "스스로 반영했다"고 보고 건너뛰기 때문에(pageActivity.tsx) 이 신호가 따로 있다.
 */
export function useOnReconnected(fn: (b: BrokerId) => void): void {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => subscribeReconnected((b) => ref.current(b)), []);
}

const inFlight = new Map<BrokerId, Promise<boolean>>();

/**
 * 밀려난 증권사(`only`면 그 하나만)를 `reconnect`로 다시 연결한다. 성공하면 표시를 지우고 `beforeSignal`(캐시 비우기 등) 뒤
 * reconnected 신호를, 실패하면 표시를 남기고 "다시 연결하지 못했습니다"로 둔다. 같은 증권사를 이미 연결 중이면(버튼과 창 포커스가 겹침)
 * 그 결과를 같이 기다린다. 하나라도 성공했으면 true.
 */
export async function reconnectWith(
  reconnect: (b: BrokerId) => Promise<void>,
  only?: BrokerId,
  beforeSignal?: () => void
): Promise<boolean> {
  const targets = revoked.filter((b) => only === undefined || b === only);
  const results = await Promise.all(
    targets.map((b) => {
      const running = inFlight.get(b);
      if (running) return running;
      const p = (async () => {
        if (failed.includes(b)) {
          failed = failed.filter((id) => id !== b);
          emit();
        }
        try {
          await reconnect(b);
        } catch {
          failed = [...failed, b];
          emit();
          return false;
        }
        clearRevoked(b);
        beforeSignal?.();
        for (const l of reconnectedListeners) l(b);
        return true;
      })().finally(() => inFlight.delete(b));
      inFlight.set(b, p);
      return p;
    })
  );
  return results.some(Boolean);
}

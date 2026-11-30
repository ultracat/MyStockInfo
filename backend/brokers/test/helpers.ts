// 증권사 테스트 공용 — 앱(backend/src)·MYSTOCK_DATA_DIR·test/setup.ts에 기대지 않는다. 자격증명·토큰·캐시 저장소를 메모리로 꽂는다.
// 테스트 파일은 맨 위에서 `useMemoryBrokers()`를 부른다(각 파일은 별도 프로세스라 저장소도 파일마다 새로 시작).
import { configureBrokers } from '../src/config';
import { invalidateBrokerTokens } from '../src/tokenManager';
import type { ApiBrokerId } from '../src/types';

const credentials = new Map<ApiBrokerId, Record<string, string>>();
const secrets = new Map<string, unknown>();
const caches = new Map<string, unknown>();

/** 메모리 deps로 `configureBrokers`를 부른다 — 테스트 파일 맨 위에서. 다시 불러도 저장소는 그대로(비우려면 `resetStores`). */
export function useMemoryBrokers(): void {
  configureBrokers({
    credentials: {
      get: async (broker) => credentials.get(broker) ?? null,
      has: (broker) => credentials.has(broker),
    },
    secretStore<T extends object>(fileName: string) {
      return {
        read: async () => (secrets.get(fileName) as T | undefined) ?? null,
        write: async (value: T) => void secrets.set(fileName, value),
        remove: () => void secrets.delete(fileName),
      };
    },
    cacheStore<T>(fileName: string, initial: T) {
      return {
        read: () => (caches.has(fileName) ? (caches.get(fileName) as T) : initial),
        write: (value: T) => void caches.set(fileName, value),
      };
    },
  });
}

function changed(prev: Record<string, string> | undefined, next: Record<string, string>): boolean {
  if (!prev) return false; // 처음 입력은 무효화하지 않는다(앱 credentials.ts와 같게)
  for (const k of new Set([...Object.keys(prev), ...Object.keys(next)])) if (prev[k] !== next[k]) return true;
  return false;
}

/** 앱의 `setCredentialFields`와 같게 — 값이 달라졌을 때만 그 브로커의 토큰·응답 캐시를 버린다. */
export function setTestCredentials(broker: ApiBrokerId, fields: Record<string, string>): void {
  const didChange = changed(credentials.get(broker), fields);
  credentials.set(broker, { ...fields });
  if (didChange) invalidateBrokerTokens(broker);
}

/** 앱의 `clearCredential`과 같게 — 지우면 토큰도 버린다. */
export function clearTestCredentials(broker: ApiBrokerId): void {
  credentials.delete(broker);
  invalidateBrokerTokens(broker);
}

/** 메모리 비밀 저장소(토큰 파일)의 값 — 없으면 null. 봉투 형식 검사는 backend/test/brokerStorage.test.ts가 맡는다. */
export function readStoredSecret<T>(fileName: string): T | null {
  return (secrets.get(fileName) as T | undefined) ?? null;
}

/** 예전 버전이 남긴 토큰 파일 같은 상태를 만든다. */
export function writeStoredSecret(fileName: string, value: object): void {
  secrets.set(fileName, value);
}

export function hasStoredSecret(fileName: string): boolean {
  return secrets.has(fileName);
}

/** 테스트 사이에 저장소(토큰·캐시·자격증명)를 비운다 — 모듈 메모리 상태(토큰 캐시·응답 캐시)는 그대로다. */
export function resetStores(): void {
  credentials.clear();
  secrets.clear();
  caches.clear();
}

/** 메모리 캐시 저장소(휴장일·상품유형 등 다시 받으면 되는 값)의 값 — 없으면 null. */
export function readStoredCache<T>(fileName: string): T | null {
  return caches.has(fileName) ? (caches.get(fileName) as T) : null;
}

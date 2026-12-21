import type { ApiBrokerId } from '@ultracat/korea-broker-api';
import { invalidatesTokensOnSave, invalidateTokensFor } from '../brokerIds';
import type { KvStore, Platform, SecretName, StockNameEntry } from './platform';

// 메모리 Platform — 저장소·종목명 캐시·자격증명·비밀값을 전부 Map에 둔다. 테스트가 쓰고, 6단계 모바일 앱의 출발점이다:
// 저장소는 시작할 때 앱 저장소에서 읽어 `initialData`로 채우고, 쓸 때마다 `onWrite`로 받아 비동기 파일 쓰기 큐에 넣는다(읽기·쓰기는 동기 그대로).
// 자격증명은 메모리뿐 — 모바일은 6단계에서 보안 저장 플러그인 구현으로 바꾼다(그때도 아래 토큰 무효화 규칙은 그대로 지킨다).

export interface MemoryPlatformOptions {
  /** 저장소에 쓸 때마다(write·update) 파일 이름과 새 값 — 모바일 영속 저장이 붙을 자리. */
  onWrite?: (fileName: string, value: unknown) => void;
  /** 처음 저장소 내용(파일 이름 → 값). 없는 파일은 각 store()의 initial. */
  initialData?: Record<string, unknown>;
  /** 처음 저장된 자격증명(증권사 → 필드). */
  credentials?: Partial<Record<ApiBrokerId, Record<string, string>>>;
  /** OS 알림 대신 — 없으면 버린다. */
  notify?: (title: string, body: string) => void;
}

export function createMemoryPlatform(opts: MemoryPlatformOptions = {}): Platform {
  const data = new Map<string, unknown>(Object.entries(opts.initialData ?? {}));
  const names = new Map<string, StockNameEntry>();
  const creds = new Map<ApiBrokerId, Record<string, string>>(
    Object.entries(opts.credentials ?? {}).map(([b, f]) => [b as ApiBrokerId, { ...f }]),
  );
  const secrets = new Map<SecretName, string>();

  return {
    // 손상 처리(onCorrupt)는 없다 — 메모리 값은 손상될 일이 없고, 모바일은 읽어 올 때(initialData를 만들 때) 판단한다.
    store<T>(fileName: string, initial: T): KvStore<T> {
      const read = () => (data.has(fileName) ? (data.get(fileName) as T) : initial);
      const write = (value: T) => {
        data.set(fileName, value);
        opts.onWrite?.(fileName, value);
      };
      return {
        read,
        write,
        update(fn) {
          const next = fn(read());
          write(next);
          return next;
        },
      };
    },
    stockNames: {
      get: (symbol) => names.get(symbol) ?? null,
      put: (entry) => void names.set(entry.symbol, entry),
    },
    // 데스크톱 credentials.ts와 같은 의미: `changed` = 이미 저장된 값과 다름(처음 저장은 false), 저장 뒤 토큰 무효화는
    // invalidatesTokensOnSave(바뀜 또는 토스), 지우면 늘 무효화 — 이전 키로 받은 접속 토큰·응답 캐시·밀려남 상태가 남지 않게.
    credentials: {
      has: (broker) => creds.has(broker),
      list: () => [...creds.keys()],
      get: async (broker) => {
        const fields = creds.get(broker);
        return fields ? { ...fields } : null;
      },
      set: async (broker, fields) => {
        const prev = creds.get(broker);
        const changed = prev !== undefined && !sameFields(prev, fields);
        creds.set(broker, { ...fields });
        if (invalidatesTokensOnSave(broker, changed)) invalidateTokensFor(broker);
        return { changed };
      },
      clear: async (broker) => {
        creds.delete(broker);
        invalidateTokensFor(broker);
      },
    },
    secrets: {
      get: async (name) => secrets.get(name) ?? null,
      set: async (name, value) => void (value === null ? secrets.delete(name) : secrets.set(name, value)),
    },
    notify: (title, body) => opts.notify?.(title, body),
  };
}

function sameFields(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
}

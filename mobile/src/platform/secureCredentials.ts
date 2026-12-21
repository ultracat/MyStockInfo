import {
  invalidatesTokensOnSave,
  invalidateTokensFor,
  isApiBrokerId,
  SecureStorageUnavailableError,
  type CredentialsPort,
} from '@mystock/backend/core';
import type { SecureStoragePluginPlugin } from 'capacitor-secure-storage-plugin';

// 증권사 자격증명 — 기기 보안 저장소(Android Keystore로 암호화하는 capacitor-secure-storage-plugin)에 `cred:<broker>` → 필드 JSON.
// 코어의 CredentialsPort는 has/list가 동기라, 시작할 때 키 목록을 읽어 메모리에 둔다. 시작 때 저장소를 못 읽으면(기기 잠금 등)
// "자격증명 없음"으로 시작한다 — 앱은 뜨고, 사용자가 키를 다시 넣으면 된다(로그엔 오류 종류만).
// 저장·삭제 뒤 접속 토큰 무효화는 포트가 맡는다 — 데스크톱 credentials.ts·코어 createMemoryPlatform과 같은 규칙(invalidatesTokensOnSave).
// 노트: mobile/notes/ (6단계)

/** 보안 저장소 — 문자열 키·값. `get`은 없으면 null(플러그인은 없는 키를 거부로 알린다 — secureStorageFromPlugin이 바꾼다). */
export interface SecureStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  /** 없는 키면 아무것도 안 한다. */
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

/**
 * 플러그인을 SecureStorage 모양으로. 플러그인의 get·remove는 없는 키를 "Item with given key does not exist"로 **거부**한다 —
 * 문구에 기대지 않고 키 목록으로 정말 없는지 확인한다(있는데 못 읽으면 그대로 던져서, 빈 값으로 보고 덮어쓰지 않게).
 */
export function secureStorageFromPlugin(plugin: SecureStoragePluginPlugin): SecureStorage {
  const has = async (key: string) => (await plugin.keys()).value.includes(key);
  return {
    async get(key) {
      try {
        return (await plugin.get({ key })).value;
      } catch (err) {
        if (!(await has(key))) return null;
        throw err;
      }
    },
    async set(key, value) {
      await plugin.set({ key, value });
    },
    async remove(key) {
      try {
        await plugin.remove({ key });
      } catch (err) {
        if (await has(key)) throw err;
      }
    },
    async keys() {
      return (await plugin.keys()).value;
    },
  };
}

const PREFIX = 'cred:';

/** 오류 종류만 남긴다 — 메시지에 키 값이 섞일 수 있다. */
function errorKind(err: unknown): string {
  return err instanceof Error ? err.name : typeof err;
}

function sameFields(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
}

export async function createSecureCredentials(storage: SecureStorage): Promise<CredentialsPort> {
  type Broker = Parameters<CredentialsPort['has']>[0];
  const brokers = new Set<Broker>();
  /** 풀어 둔 값 — KIS·KB는 요청마다 get을 부른다(보안 저장소 복호화를 매번 하지 않게). */
  const cache = new Map<Broker, Record<string, string>>();

  try {
    for (const key of await storage.keys()) {
      const id = key.startsWith(PREFIX) ? key.slice(PREFIX.length) : null;
      if (id !== null && isApiBrokerId(id)) brokers.add(id);
    }
  } catch (err) {
    console.error('[credentials] 보안 저장소 목록을 읽지 못해 자격증명 없이 시작합니다:', errorKind(err));
  }

  async function get(broker: Broker): Promise<Record<string, string> | null> {
    if (!brokers.has(broker)) return null;
    const cached = cache.get(broker);
    if (cached) return { ...cached };
    const raw = await storage.get(PREFIX + broker);
    if (raw === null) {
      brokers.delete(broker);
      return null;
    }
    let fields: Record<string, string>;
    try {
      fields = JSON.parse(raw) as Record<string, string>;
    } catch {
      throw new Error(`[credentials] "${broker}" 자격증명 데이터가 손상되었습니다. 설정 화면에서 자격증명을 다시 입력해주세요.`);
    }
    cache.set(broker, fields);
    return { ...fields };
  }

  async function changedFromStored(broker: Broker, fields: Record<string, string>): Promise<boolean> {
    if (!brokers.has(broker)) return false;
    try {
      const prev = await get(broker);
      return prev !== null && !sameFields(prev, fields);
    } catch {
      return true; // 풀 수 없으면 바뀐 것으로 본다(데스크톱과 같게)
    }
  }

  return {
    has: (broker) => brokers.has(broker),
    list: () => [...brokers],
    get,
    async set(broker, fields) {
      const changed = await changedFromStored(broker, fields);
      try {
        await storage.set(PREFIX + broker, JSON.stringify(fields));
      } catch (err) {
        console.error('[credentials] 보안 저장소에 쓰지 못했습니다:', errorKind(err));
        throw new SecureStorageUnavailableError(
          '기기 보안 저장소에 API 키를 저장하지 못했습니다. 기기 잠금을 푼 상태에서 다시 시도해주세요.',
        );
      }
      brokers.add(broker);
      cache.set(broker, { ...fields });
      if (invalidatesTokensOnSave(broker, changed)) invalidateTokensFor(broker);
      return { changed };
    },
    async clear(broker) {
      await storage.remove(PREFIX + broker);
      brokers.delete(broker);
      cache.delete(broker);
      invalidateTokensFor(broker);
    },
  };
}

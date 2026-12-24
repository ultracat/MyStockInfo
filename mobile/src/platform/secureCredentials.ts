import {
  invalidatesTokensOnSave,
  invalidateTokensFor,
  isApiBrokerId,
  SecureStorageUnavailableError,
  type CredentialsPort,
} from '@mystock/backend/core';
import type { SecureStoragePluginPlugin } from 'capacitor-secure-storage-plugin';

// 증권사 자격증명 — 기기 보안 저장소(capacitor-secure-storage-plugin — 보통 Android Keystore 키로 암호화, ⚠ Keystore 초기화가 실패한 기기에선
// 플러그인이 조용히 Base64 평문 SharedPreferences로 내려간다: JS에서 알 수 없다, 노트 "알려진 한계")에 `cred:<broker>` → 필드 JSON.
// 코어의 CredentialsPort는 has/list가 동기라, 시작할 때 키 목록을 읽어 메모리에 둔다. 시작 때 저장소를 못 읽어도(기기 잠금 등) 앱은 뜬다 —
// 다만 그 상태는 "키 없음"이 아니라 **"아직 모름"**이다: `ensureListed()`가 다시 읽고(앱 안 전송이 요청마다 부른다 — boot.ts), 그래도 못 읽으면
// 키 상태를 묻는 요청은 오류 + 다시 시도로 답한다(키가 있는 사용자에게 "키를 넣으세요"가 보이지 않게, 2026-12-24). 로그엔 오류 종류만.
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

/** 쓴 뒤 다시 읽어 같은지 확인한다 — 다르거나 못 읽으면 던진다(값은 오류에 넣지 않는다). */
export async function assertStored(get: (key: string) => Promise<string | null>, key: string, value: string): Promise<void> {
  let stored: string | null;
  try {
    stored = await get(key);
  } catch {
    stored = null;
  }
  if (stored !== value) throw new Error('보안 저장소에 쓴 값을 다시 읽지 못했습니다.');
}

/**
 * 플러그인을 SecureStorage 모양으로. ⚠ Android 플러그인의 set은 암호화·저장 오류를 삼키고 성공으로 답한다(PasswordStorageHelper_SDK18.setData)
 * → 쓴 뒤 다시 읽어 같은지 확인하고, 다르면 던진다(값은 오류에 넣지 않는다). 플러그인의 get·remove는 없는 키를 "Item with given key does not exist"로 **거부**한다 —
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
      await assertStored(async () => (await plugin.get({ key })).value, key, value);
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

/** iOS 키체인 `errSecInteractionNotAllowed` — 기기가 잠겨 있어 못 읽고 못 쓰는 경우. */
const KEYCHAIN_LOCKED = '-25308';

/** 키체인 플러그인이 거부에 싣는 OSStatus(숫자 문자열). 그 밖의 오류(Android 플러그인 등)는 null. */
function keychainStatus(err: unknown): string | null {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^-?\d+$/.test(code) ? code : null;
}

/** 저장 실패 문구 — 잠금이 원인이 아닌 키체인 오류에는 잠금을 풀라고 하지 않고 상태 코드를 보인다(값은 넣지 않는다). */
function saveFailureMessage(err: unknown): string {
  const base = '기기 보안 저장소에 API 키를 저장하지 못했습니다.';
  const status = keychainStatus(err);
  return status === null || status === KEYCHAIN_LOCKED
    ? `${base} 기기 잠금을 푼 상태에서 다시 시도해주세요.`
    : `${base} 앱을 완전히 닫았다가 다시 열어 시도해주세요. (키체인 오류 ${status})`;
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

/** 키 목록을 아직 못 읽었을 때 키 상태를 묻는 요청에 보이는 문구. */
export const KEYS_UNREAD_MESSAGE = '기기 보안 저장소를 읽지 못했습니다. 기기 잠금을 푼 상태에서 다시 시도해 주세요.';

export interface SecureCredentials extends CredentialsPort {
  /** 키 목록을 읽었는가 — 아니면 한 번 다시 읽는다. 여전히 못 읽으면 false(던지지 않는다). */
  ensureListed(): Promise<boolean>;
}

export async function createSecureCredentials(storage: SecureStorage): Promise<SecureCredentials> {
  type Broker = Parameters<CredentialsPort['has']>[0];
  const brokers = new Set<Broker>();
  /** 풀어 둔 값 — KIS·KB는 요청마다 get을 부른다(보안 저장소 복호화를 매번 하지 않게). */
  const cache = new Map<Broker, Record<string, string>>();
  /** set·clear마다 올린다 — 그 전에 시작한 get이 끝나며 옛 값을 캐시에 넣거나 목록에서 지우지 않게. */
  const generation = new Map<Broker, number>();
  const bump = (broker: Broker) => generation.set(broker, (generation.get(broker) ?? 0) + 1);

  /** 키 목록을 읽었는가 — false면 `brokers`는 "없음"이 아니라 "모름"(이번 실행에서 저장한 것만 들어 있다). */
  let listed = false;
  let listing: Promise<boolean> | null = null;

  function ensureListed(): Promise<boolean> {
    if (listed) return Promise.resolve(true);
    listing ??= (async () => {
      // 읽는 사이 저장·삭제된 증권사는 그 결과가 더 새롭다 — 목록으로 덮지 않는다.
      const startedAt = new Map(generation);
      try {
        for (const key of await storage.keys()) {
          const id = key.startsWith(PREFIX) ? key.slice(PREFIX.length) : null;
          if (id !== null && isApiBrokerId(id) && (generation.get(id) ?? 0) === (startedAt.get(id) ?? 0)) brokers.add(id);
        }
        listed = true;
      } catch (err) {
        console.error('[credentials] 보안 저장소 목록을 읽지 못했습니다(다음 요청 때 다시 읽습니다):', errorKind(err));
      } finally {
        listing = null;
      }
      return listed;
    })();
    return listing;
  }

  await ensureListed();

  async function get(broker: Broker): Promise<Record<string, string> | null> {
    // 목록을 못 읽은 동안에는 목록에 없다고 "없음"으로 답하지 않고 저장소에 직접 묻는다.
    if (!brokers.has(broker) && (await ensureListed()) && !brokers.has(broker)) return null;
    const cached = cache.get(broker);
    if (cached) return { ...cached };
    const startedAt = generation.get(broker) ?? 0;
    const raw = await storage.get(PREFIX + broker);
    const unchanged = (generation.get(broker) ?? 0) === startedAt;
    if (raw === null) {
      if (unchanged) brokers.delete(broker);
      return null;
    }
    let fields: Record<string, string>;
    try {
      fields = JSON.parse(raw) as Record<string, string>;
    } catch {
      throw new Error(`[credentials] "${broker}" 자격증명 데이터가 손상되었습니다. 설정 화면에서 자격증명을 다시 입력해주세요.`);
    }
    if (unchanged) {
      cache.set(broker, fields);
      brokers.add(broker); // 목록을 못 읽은 동안 직접 읽어 찾은 경우
    }
    return { ...fields };
  }

  async function changedFromStored(broker: Broker, fields: Record<string, string>): Promise<boolean> {
    if (listed && !brokers.has(broker)) return false;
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
    ensureListed,
    get,
    async set(broker, fields) {
      const changed = await changedFromStored(broker, fields);
      try {
        await storage.set(PREFIX + broker, JSON.stringify(fields));
      } catch (err) {
        console.error('[credentials] 보안 저장소에 쓰지 못했습니다:', errorKind(err), keychainStatus(err) ?? '');
        throw new SecureStorageUnavailableError(saveFailureMessage(err));
      }
      bump(broker);
      brokers.add(broker);
      cache.set(broker, { ...fields });
      if (invalidatesTokensOnSave(broker, changed)) invalidateTokensFor(broker);
      return { changed };
    },
    async clear(broker) {
      await storage.remove(PREFIX + broker);
      bump(broker);
      brokers.delete(broker);
      cache.delete(broker);
      invalidateTokensFor(broker);
    },
  };
}

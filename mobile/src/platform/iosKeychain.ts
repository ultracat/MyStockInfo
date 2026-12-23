import { assertStored, type SecureStorage } from './secureCredentials';

// iOS 보안 저장소 — 앱 안 플러그인 `MyStockKeychain`(ios/App/App/KeychainPlugin.swift)을 감싼다. 항목은 이 기기 전용
// (`AfterFirstUnlockThisDeviceOnly`, iCloud 동기화 안 함)이라 백업·기기 이전으로 옮겨지지 않는다. capacitor-secure-storage-plugin은
// ThisDeviceOnly를 고를 수 없어 iOS에서는 쓰지 않는다. 노트: mobile/notes/모바일-골격.md "iOS"

/** 네이티브 플러그인 모양. `get`은 없는 키면 `value` 없이 답하고, 읽기 실패(기기 잠금 등)는 거부한다. */
export interface KeychainPlugin {
  get(options: { key: string }): Promise<{ value?: string }>;
  set(options: { key: string; value: string }): Promise<unknown>;
  remove(options: { key: string }): Promise<unknown>;
  keys(): Promise<{ value: string[] }>;
}

export function secureStorageFromKeychain(plugin: KeychainPlugin): SecureStorage {
  const get = async (key: string) => (await plugin.get({ key })).value ?? null;
  return {
    get,
    async set(key, value) {
      await plugin.set({ key, value });
      await assertStored(get, key, value);
    },
    async remove(key) {
      await plugin.remove({ key });
    },
    async keys() {
      return (await plugin.keys()).value;
    },
  };
}

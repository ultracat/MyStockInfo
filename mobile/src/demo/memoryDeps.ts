import type { FileBackend } from '../platform/fileStore';
import type { SecureStorage } from '../platform/secureCredentials';

// 메모리에만 있는 파일·보안 저장소 — 예시 모드(demoBoot.ts)와 개발용 데모(devDemo.ts)가 실제 boot()에 기기 저장소 대신 넣는다.
// 기기의 Filesystem·보안 저장소 플러그인을 부르지 않으므로 실제 기록·키를 읽지도 쓰지도 않는다. 화면을 다시 불러오면 사라진다.

export function memoryFiles(seed: Record<string, unknown> = {}): FileBackend {
  const files = new Map<string, string>(Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    list: async () => [...files.keys()],
    read: async (name) => files.get(name) ?? null,
    write: async (name, data) => {
      files.set(name, data);
    },
    rename: async (from, to) => {
      const v = files.get(from);
      if (v === undefined) throw new Error(`없는 파일: ${from}`);
      files.set(to, v);
      files.delete(from);
    },
    clear: async () => files.clear(),
  };
}

export function memorySecureStorage(seed: Record<string, string> = {}): SecureStorage {
  const values = new Map(Object.entries(seed));
  return {
    get: async (k) => values.get(k) ?? null,
    set: async (k, v) => {
      values.set(k, v);
    },
    remove: async (k) => {
      values.delete(k);
    },
    keys: async () => [...values.keys()],
  };
}

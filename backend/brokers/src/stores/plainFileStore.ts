// 평문 파일 저장소 — 테스트·개발용. 토큰이 **암호화되지 않은 채** 파일에 남는다(운영에는 createEncryptedFileStore).
// cacheStore는 다시 받으면 되는 값(휴장일 등)이라 평문이어도 되고, 없거나 손상된 파일은 initial로 읽는다.
import type { AsyncKeyValueStore, KeyValueStore } from '../config';
import { assertPlainFileName, readFileOrNull, removeFile, writeFileAtomic } from './fsUtil';

export interface PlainFileStore {
  secretStore<T extends object>(fileName: string): AsyncKeyValueStore<T>;
  cacheStore<T>(fileName: string, initial: T): KeyValueStore<T>;
}

function parseOr<T>(text: string | null, fallback: T): T {
  if (text === null) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

export function createPlainFileStore(opts: { dir: string }): PlainFileStore {
  const dir = opts.dir;
  return {
    secretStore<T extends object>(fileName: string): AsyncKeyValueStore<T> {
      assertPlainFileName(fileName);
      return {
        read: async () => parseOr<T | null>(readFileOrNull(dir, fileName), null),
        write: async (value: T) => writeFileAtomic(dir, fileName, JSON.stringify(value)),
        remove: () => removeFile(dir, fileName),
      };
    },
    cacheStore<T>(fileName: string, initial: T): KeyValueStore<T> {
      assertPlainFileName(fileName);
      return {
        read: () => parseOr<T>(readFileOrNull(dir, fileName), initial),
        write: (value: T) => writeFileAtomic(dir, fileName, JSON.stringify(value)),
      };
    },
  };
}
